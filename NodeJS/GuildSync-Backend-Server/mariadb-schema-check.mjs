// Verifies the shipped diagnostics migrations against a disposable MariaDB
// server: every index the runtime schema expects must exist after applying the
// migration files, the administrator log filters must be answered from those
// indexes rather than a full table scan, and the retention overflow deletes
// must use a primary-key range. Fails with a non-zero exit status so CI catches
// this drift before review.
//
// The database named by MARIADB_CHECK_DATABASE (default guildsync_migration_check)
// is dropped and recreated, so it must look disposable.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { SYSTEM_LOG_SCHEMA, createSystemLogStore } from './system-log-store.js';
import { createSystemLogQuery } from './system-log-query.js';
import { createSystemHealthStore } from './system-health-store.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const database = process.env.MARIADB_CHECK_DATABASE || 'guildsync_migration_check';
const server = {
  host: process.env.MARIADB_HOST || '127.0.0.1',
  port: Number(process.env.MARIADB_PORT || 3306),
  user: process.env.MARIADB_USER || 'root',
  password: process.env.MARIADB_PASSWORD || ''
};
const LOG_ROWS = 3000, LOG_CAP = 2995, HEALTH_ROWS = 200, HEALTH_CAP = 195, FILTER_ROWS = 20000;
const failures = [];

const check = (condition, message, detail = '') => {
  if (condition) console.log(`ok - ${message}`);
  else { failures.push(message); console.log(`not ok - ${message}${detail ? `: ${detail}` : ''}`); }
  return condition;
};
const planOf = async (connection, sql, params) => {
  const [rows] = await connection.execute('EXPLAIN ' + sql, params || []);
  return rows || [];
};
const describe = rows => rows.map(row => `${row.type}${row.key ? '/' + row.key : ''} rows=${row.rows}`).join(' + ') || 'no plan';
const applyMigrations = async connection => {
  const files = fs.readdirSync(path.join(here, 'migrations')).filter(name => name.endsWith('.sql')).sort();
  for (const file of files) await connection.query(fs.readFileSync(path.join(here, 'migrations', file), 'utf8'));
  return files.length;
};
const seedNumbers = async (connection, count) => {
  await connection.query('DROP TABLE IF EXISTS migration_check_numbers');
  await connection.query('CREATE TABLE migration_check_numbers (n INT PRIMARY KEY)');
  await connection.query('INSERT INTO migration_check_numbers VALUES (1)');
  for (let size = 1; size < count; size *= 2) await connection.query('INSERT INTO migration_check_numbers SELECT n+(SELECT MAX(n) FROM migration_check_numbers) FROM migration_check_numbers');
  await connection.query('DELETE FROM migration_check_numbers WHERE n > ?', [count]);
};

if (!/(?:^|_)(?:check|test|ci)(?:_|$)/i.test(database)) {
  console.error(`Refusing to drop "${database}": set MARIADB_CHECK_DATABASE to a disposable name such as guildsync_migration_check.`);
  process.exit(2);
}

let connection;
try {
  const admin = await mysql.createConnection(server);
  await admin.query(`DROP DATABASE IF EXISTS \`${database}\``);
  await admin.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  const [[{ version }]] = await admin.query('SELECT VERSION() AS version');
  await admin.end();
  console.log(`MariaDB ${version}, check database ${database}`);

  connection = await mysql.createConnection({ ...server, database, multipleStatements: true, timezone: 'Z', charset: 'utf8mb4' });

  // 1. Migrations apply cleanly, and again (additive files must be idempotent).
  const fileCount = await applyMigrations(connection);
  await applyMigrations(connection);
  check(fileCount >= 3, `all ${fileCount} migration files applied twice without error`);

  // 2. The migration alone must create every index the runtime schema expects.
  const [indexRows] = await connection.query(
    "SELECT DISTINCT INDEX_NAME AS name FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'guildsync_system_logs'");
  const actual = new Set(indexRows.map(row => String(row.name)));
  const expected = new Set([...SYSTEM_LOG_SCHEMA.matchAll(/(?:UNIQUE KEY|INDEX)\s+([A-Za-z0-9_]+)\s*\(/g)].map(match => match[1]));
  const missing = [...expected].filter(name => !actual.has(name));
  const unexpected = [...actual].filter(name => name !== 'PRIMARY' && !expected.has(name));
  check(missing.length === 0, 'migration creates every guildsync_system_logs index in SYSTEM_LOG_SCHEMA', missing.join(', '));
  if (unexpected.length) console.log(`note - indexes not in the runtime schema: ${unexpected.join(', ')}`);

  // 3. The log retention overflow must delete by primary-key range.
  await seedNumbers(connection, LOG_ROWS);
  await connection.query(`INSERT INTO guildsync_system_logs
   (event_id,occurred_at,received_at,severity,message,service,instance_id,hostname,metadata_json,error_stack,correlation_id,application_version,format_version)
   SELECT UUID(), t, t, 'INFO', CONCAT('check n=',n), 'backend', CONCAT('instance-',n%10), CONCAT('host-',n%7), NULL, NULL, NULL, '0.0.0-check', 1
   FROM (SELECT n, UTC_TIMESTAMP(3) - INTERVAL n SECOND AS t FROM migration_check_numbers) AS seeded`);
  const logStatements = [];
  const logPool = {
    query: (sql, params) => connection.query(sql, params),
    execute: (sql, params) => { logStatements.push({ sql, params }); return connection.execute(sql, params); }
  };
  const logStore = createSystemLogStore({ pool: logPool, settings: { enabled: true, level: 'INFO', retentionDays: 30, maxRows: LOG_CAP, serviceLevels: {}, liveEnabled: false } });
  const pruned = await logStore.prune();
  const logDelete = logStatements.find(entry => /^DELETE FROM guildsync_system_logs WHERE row_id <= \?/.test(entry.sql));
  const logCutoff = logStatements.find(entry => /^SELECT row_id FROM guildsync_system_logs/.test(entry.sql));
  if (check(Boolean(logCutoff && logDelete), 'log prune reads a cutoff row and deletes with a bounded row_id')) {
    const rows = await planOf(connection, logDelete.sql, logDelete.params);
    check(rows.length === 1 && rows[0].type === 'range' && rows[0].key === 'PRIMARY',
      'log overflow delete is a PRIMARY range scan', describe(rows));
    const [[{ remaining }]] = await connection.query('SELECT COUNT(*) AS remaining FROM guildsync_system_logs');
    check(pruned.deleted === LOG_ROWS - LOG_CAP && Number(remaining) === LOG_CAP,
      `log row cap enforced (${LOG_ROWS} seeded, ${pruned.deleted} deleted, ${remaining} kept)`);
  }

  // 4. The health history overflow uses the same plan.
  await connection.query(`INSERT INTO guildsync_health_history
   (event_id,producer_service,producer_instance,collector_id,service,instance_id,component,from_state,to_state,observed_at,received_at,snapshot_json)
   SELECT UUID(), 'backend', CONCAT('instance-',n%4), CONCAT('instance-',n%4), 'backend', CONCAT('instance-',n%4), 'database', 'Healthy', 'Warning',
    UTC_TIMESTAMP(3) - INTERVAL n SECOND, UTC_TIMESTAMP(3) - INTERVAL n SECOND, '{}'
   FROM migration_check_numbers WHERE n <= ?`, [HEALTH_ROWS]);
  const healthStatements = [];
  const healthPool = {
    query: (sql, params) => connection.query(sql, params),
    execute: (sql, params) => { healthStatements.push({ sql, params }); return connection.execute(sql, params); }
  };
  await createSystemHealthStore({ pool: healthPool, settings: { retentionDays: 30, maxHistoryRows: HEALTH_CAP } }).prune();
  const healthDelete = healthStatements.find(entry => /^DELETE FROM guildsync_health_history WHERE row_id <= \?/.test(entry.sql));
  if (check(Boolean(healthDelete), 'health history prune deletes with a bounded row_id')) {
    const rows = await planOf(connection, healthDelete.sql, healthDelete.params);
    check(rows.length === 1 && rows[0].type === 'range' && rows[0].key === 'PRIMARY',
      'health history overflow delete is a PRIMARY range scan', describe(rows));
  }

  // 5. Every administrator filter must be answered from its read-path index.
  // The plans come from the real query text, so a rewritten WHERE clause that
  // defeats an index fails here even when the index still exists.
  await connection.query('TRUNCATE TABLE guildsync_system_logs');
  await seedNumbers(connection, FILTER_ROWS);
  await connection.query(`INSERT INTO guildsync_system_logs
   (event_id,occurred_at,received_at,severity,message,service,instance_id,hostname,correlation_id,application_version,format_version)
   SELECT UUID(), t, t, ELT(n%3+1,'INFO','WARN','ERROR'), CONCAT('filter check n=',n), ELT(n%3+1,'backend','discord-bot','desktop'),
    CONCAT('instance-',n%200), CONCAT('host-',n%100), CONCAT('corr-',n%200), CONCAT('1.0.',n%20), 1
   FROM (SELECT n, UTC_TIMESTAMP(3) - INTERVAL n SECOND AS t FROM migration_check_numbers) AS seeded`);
  await connection.query('ANALYZE TABLE guildsync_system_logs');

  const filterStatements = [];
  const filterPool = { execute: (sql, params) => { filterStatements.push({ sql, params }); return connection.execute(sql, params); } };
  const logQuery = createSystemLogQuery({ getPool: () => filterPool });
  // The paged read must use the filter's index. The COUNT(*) that runs beside it
  // may pick a narrower covering index, but it must not scan the table either.
  const indexed = rows => rows.length === 1 && rows[0].type !== 'ALL' && Boolean(rows[0].key);
  const unindexedCounts = [];

  const filters = [
    ['time range', { period: '24h' }, 'idx_system_logs_time'],
    ['service', { period: '24h', services: 'backend' }, 'idx_system_logs_service_time'],
    ['severity', { period: '24h', severities: 'ERROR' }, 'idx_system_logs_severity_time'],
    ['service and severity', { period: '24h', services: 'backend', severities: 'ERROR' }, 'idx_system_logs_service_severity_time'],
    ['instance', { period: '24h', instanceId: 'instance-7' }, 'idx_system_logs_instance_time'],
    ['hostname', { period: '24h', hostname: 'host-7' }, 'idx_system_logs_hostname_time'],
    ['version', { period: '24h', version: '1.0.7' }, 'idx_system_logs_version_time'],
    ['correlation', { period: '24h', correlationId: 'corr-7' }, 'idx_system_logs_correlation_time']
  ];
  for (const [label, input, expectedKey] of filters) {
    filterStatements.length = 0;
    await logQuery.list(input);
    const page = filterStatements.find(entry => /ORDER BY received_at/.test(entry.sql));
    const count = filterStatements.find(entry => /COUNT\(\*\) AS total/.test(entry.sql));
    const pagePlan = page ? await planOf(connection, page.sql, page.params) : [];
    const countPlan = count ? await planOf(connection, count.sql, count.params) : [];
    check(pagePlan.length === 1 && pagePlan[0].type !== 'ALL' && pagePlan[0].key === expectedKey,
      `${label} filter reads ${expectedKey}`, describe(pagePlan));
    if (!indexed(countPlan)) unindexedCounts.push(`${label} (${describe(countPlan)})`);
  }
  check(unindexedCounts.length === 0, 'every log filter total is counted from an index', unindexedCounts.join(', '));

  // The filter dropdowns read distinct values; they must not sort or scan the table.
  filterStatements.length = 0;
  await logQuery.filterValues();
  for (const [label, column, expectedKey] of [
    ['hostname', 'hostname', 'idx_system_logs_hostname_time'],
    ['version', 'application_version', 'idx_system_logs_version_time'],
    ['instance', 'instance_id', 'idx_system_logs_instance_time']
  ]) {
    const entry = filterStatements.find(item => item.sql.includes(`DISTINCT ${column} AS value`));
    const rows = entry ? await planOf(connection, entry.sql, entry.params) : [];
    check(Boolean(entry) && rows.length === 1 && rows[0].type !== 'ALL' && rows[0].key === expectedKey,
      `${label} filter values read ${expectedKey}`, entry ? describe(rows) : 'query not emitted');
  }

  await connection.query('DROP TABLE IF EXISTS migration_check_numbers');
} catch (error) {
  failures.push(String(error?.message || error));
  console.error(`not ok - check aborted: ${error?.stack || error}`);
} finally {
  if (connection) await connection.end().catch(() => {});
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log('\nAll MariaDB diagnostics migration checks passed.');
