import test from 'node:test';
import assert from 'node:assert/strict';
import {createSystemLogQuery, parseLogFilter, matchesLogFilter} from './system-log-query.js';

const NOW = Date.parse('2026-12-03T12:00:00.000Z');
const row = (overrides = {}) => ({
 row_id: 10, event_id: '11111111-1111-4111-8111-111111111111', occurred_at: new Date('2026-12-03T11:59:00Z'), received_at: new Date('2026-12-03T11:59:01Z'),
 severity: 'ERROR', service: 'backend', instance_id: 'backend-one', hostname: 'host-a', application_version: '2.2.5',
 correlation_id: 'req-1', message: 'Upload failed', error_stack: 'Error: Upload failed', metadata_json: '{"attempt":1}', ...overrides
});
const recordingPool = (rows = []) => {
 const calls = [];
 const pool = { calls, async execute(sql, params = []) { calls.push({ sql, params }); return [typeof rows === 'function' ? rows(sql, params) : rows]; } };
 return pool;
};
const queryFor = (rows = [], options = {}) => {
 const pool = recordingPool(rows);
 return { pool, query: createSystemLogQuery({ getPool: () => pool, now: () => NOW, ...options }) };
};

test('filters accept multiple services and severities and clamp pagination', () => {
 const filter = parseLogFilter({ services: 'backend, discord-bot', severities: ['error', 'warn'], page: '3', limit: '25', sort: 'asc' }, { now: NOW });
 assert.deepEqual(filter.services, ['backend', 'discord-bot']);
 assert.deepEqual(filter.severities, ['ERROR', 'WARN']);
 assert.equal(filter.sort, 'asc');
 assert.equal(filter.limit, 25);
 assert.equal(filter.offset, 50);
 assert.equal(filter.page, 3);
});

test('filter limits and ranges are enforced instead of trusting the request', () => {
 assert.throws(() => parseLogFilter({ services: 'backend,unknown' }, { now: NOW }), /Unknown service/);
 assert.throws(() => parseLogFilter({ severities: 'LOUD' }, { now: NOW }), /Unknown severity/);
 assert.throws(() => parseLogFilter({ search: 'one two three four five six seven eight nine' }, { now: NOW }), /at most 8 words/);
 assert.throws(() => parseLogFilter({ search: 'failed', phrase: 'upload failed' }, { now: NOW }), /either text search or exact phrase/);
 assert.throws(() => parseLogFilter({ limit: 5000 }, { now: NOW }), /numeric filter/);
 assert.throws(() => parseLogFilter({ page: 900 }, { now: NOW }), /numeric filter/);
 assert.throws(() => parseLogFilter({ from: '2026-01-01', to: '2025-01-01' }, { now: NOW }), /before its start/);
 assert.throws(() => parseLogFilter({ from: '2024-01-01T00:00:00Z' }, { now: NOW }), /at most 366 days/);
 assert.throws(() => parseLogFilter({ period: '90d' }, { now: NOW }), /Period must be/);
 assert.throws(() => parseLogFilter({ from: 'yesterday' }, { now: NOW }), /valid date/);
});

test('list binds every filter as a parameter and never interpolates request text', async () => {
 const pool = recordingPool(sql => sql.includes('COUNT(*)') ? [{ total: 7 }] : [row()]);
 const query = createSystemLogQuery({ getPool: () => pool, now: () => NOW });
 const result = await query.list({ services: ['backend'], severities: ['ERROR'], instanceId: 'backend-one', hostname: "host' OR 1=1 --", version: '2.2.5',
  correlationId: 'req-1', search: 'upload 100%', from: '2026-12-03T00:00:00Z', to: '2026-12-03T23:59:59Z', sort: 'asc', page: 2, limit: 10 });
 const select = pool.calls[0];
 assert.match(select.sql, /WHERE service IN \(\?\) AND severity IN \(\?\)/);
 assert.match(select.sql, /instance_id = \?/);
 assert.match(select.sql, /hostname = \?/);
 assert.match(select.sql, /correlation_id = \?/);
 assert.match(select.sql, /message LIKE \? OR error_stack LIKE \?/);
 assert.match(select.sql, /ORDER BY received_at ASC, row_id ASC LIMIT 10 OFFSET 10/);
 assert.ok(!select.sql.includes('1=1'));
 assert.ok(!select.sql.includes('upload'));
 assert.ok(!select.sql.includes('backend,one'));
 assert.equal(select.params[0], 'backend');
 assert.ok(select.params.includes("host' OR 1=1 --"));
 assert.ok(select.params.includes('%upload%'));
 assert.ok(select.params.includes('%100\\%%'));
 assert.equal(result.logs[0].rowId, 10);
 assert.deepEqual(result.logs[0].metadata, { attempt: 1 });
 assert.equal(result.pagination.total, 7);
 assert.equal(result.pagination.hasMore, false);
});

test('two words search across message and stack while phrase search stays contiguous', async () => {
 const { pool, query } = queryFor([]);
 await query.list({ search: 'database timeout', limit: 5 }, { now: NOW });
 assert.equal(pool.calls[0].params.filter(value => value === '%database%' || value === '%timeout%').length, 4);
 pool.calls.length = 0;
 await query.list({ phrase: 'database timeout', limit: 5 });
 assert.equal(pool.calls[0].params.filter(value => value === '%database timeout%').length, 2);
});

test('statistics and series aggregate in SQL and return bounded groups', async () => {
 const stats = queryFor(() => [
  { severity: 'ERROR', service: 'backend', total: 3 }, { severity: 'INFO', service: 'backend', total: 2 }, { severity: 'WARN', service: 'discord-bot', total: 1 }
 ]);
 const result = await stats.query.statistics({ period: '24h' });
 assert.match(stats.pool.calls[0].sql, /GROUP BY severity,service/);
 assert.equal(result.total, 6);
 assert.deepEqual(result.bySeverity.map(item => item.severity), ['INFO', 'WARN', 'ERROR']);
 assert.deepEqual(result.byService[0], { service: 'backend', count: 5 });

 const series = queryFor(() => [{ bucket: '2026-12-03 11:00:00', severity: 'WARN', service: 'backend', total: 4 }]);
 const points = await series.query.series({ period: '1h', bucket: 'minute' });
 assert.match(series.pool.calls[0].sql, /DATE_FORMAT\(received_at, '%Y-%m-%d %H:%i:00'\)/);
 assert.deepEqual(points.points, [{ bucket: '2026-12-03 11:00:00', severity: 'WARN', service: 'backend', count: 4 }]);
 await assert.rejects(series.query.series({ from: '2026-01-01T00:00:00Z', to: '2026-12-01T00:00:00Z', bucket: 'minute' }), /shorter range/);
});

test('filter values and individual entries are bounded and validated', async () => {
 const { pool, query } = queryFor(sql => sql.includes('DISTINCT hostname') ? [{ value: 'host-a' }] : sql.includes('DISTINCT application_version') ? [{ value: '2.2.5' }] : [{ value: 'backend-one' }]);
 const values = await query.filterValues();
 assert.deepEqual(values.hostnames, ['host-a']);
 assert.equal(pool.calls.length, 3);
 assert.ok(pool.calls.every(call => /LIMIT 100/.test(call.sql)));

 const single = queryFor([row()]);
 assert.equal((await single.query.get('10')).log.rowId, 10);
 assert.equal(single.pool.calls[0].params[0], 10);
 await assert.rejects(single.query.get('1; DROP TABLE guildsync_system_logs'), /numeric filter/);
 const missing = queryFor([]);
 await assert.rejects(missing.query.get(999), /not found/);
});

test('exports are row-capped, redacted, CSV-safe and flagged when clipped', async () => {
 const rows = [
  row({ message: 'CLIENT_SECRET=private-value', metadata_json: '{"password":"private-value"}', error_stack: 'Error: token=abc123' }),
  row({ row_id: 11, message: '=HYPERLINK("http://example")', error_stack: '', metadata_json: null }),
  row({ row_id: 12, message: 'third', error_stack: '', metadata_json: null })
 ];
 const { query, pool } = queryFor(rows);
 const result = await query.exportCsv({ services: ['backend'], limit: 1 }, { maxRows: 2 });
 assert.equal(result.rows, 2);
 assert.equal(result.truncated, true);
 assert.match(pool.calls[0].sql, /LIMIT 3$/);
 assert.ok(!result.csv.includes('private-value'));
 assert.ok(!result.csv.includes('abc123'));
 assert.match(result.csv, /'=HYPERLINK/);
 assert.equal(result.filename, 'guildsync-system-logs-2026-12-03T12-00-00-000Z.csv');
 const quoted = await queryFor([row({ message: 'a, "quoted" line' })]).query.exportCsv({}, { maxRows: 5 });
 assert.match(quoted.csv, /"a, ""quoted"" line"/);
});

test('live matching applies every filter and is case-insensitive', () => {
 const filter = parseLogFilter({ services: ['backend'], severities: ['ERROR'], hostname: 'host-a', search: 'UPLOAD', correlationId: 'req-1' }, { now: NOW });
 const event = { service: 'backend', severity: 'ERROR', instanceId: 'backend-one', hostname: 'host-a', version: '', correlationId: 'req-1', message: 'Upload failed', stack: 'Error: upload failed', timestamp: '2026-12-03T11:59:00Z' };
 assert.equal(matchesLogFilter(event, filter), true);
 assert.equal(matchesLogFilter({ ...event, severity: 'INFO' }, filter), false);
 assert.equal(matchesLogFilter({ ...event, message: 'other', stack: 'other' }, filter), false);
 assert.equal(matchesLogFilter({ ...event, correlationId: 'req-2' }, filter), false);
 const phrase = parseLogFilter({ phrase: 'upload failed', period: '24h' }, { now: NOW });
 assert.equal(matchesLogFilter({ ...event, stack: 'Error: UPLOAD FAILED' }, phrase), true);
});

test('cursor recovery and text/JSON exports use the same bounded, redacted query', async () => {
 const { pool, query } = queryFor([row({ message: 'CLIENT_SECRET=private-value' })]);
 await query.list({ afterRowId: 9, limit: 5 });
 const select = pool.calls.find(call => /ORDER BY/.test(call.sql));
 assert.match(select.sql, /row_id > \?/);
 assert.ok(select.params.includes(9));

 const json = await query.exportFormatted({ afterRowId: 9 }, { maxRows: 5, format: 'json' });
 assert.equal(json.format, 'json');
 assert.match(json.filename, /\.json$/);
 const parsed = JSON.parse(json.content);
 assert.equal(parsed.length, 1);
 assert.ok(!json.content.includes('private-value'));

 const text = await query.exportFormatted({}, { maxRows: 5, format: 'text' });
 assert.equal(text.format, 'text');
 assert.match(text.filename, /\.txt$/);
 assert.match(text.content, /ERROR backend/);
 assert.match(text.content, /\[redacted\]/i);

 await assert.rejects(query.exportFormatted({}, { maxRows: 5, format: 'xml' }), /Unknown export format/);
});

test('history exposes its navigable limit on very large result sets',async()=>{
 const {query}=queryFor(sql=>sql.includes('COUNT(*)')?[{total:500000}]:[row()]);
 const result=await query.list({page:250,limit:50});
 assert.equal(result.pagination.maxPage,250);
 assert.equal(result.pagination.total,500000);
 assert.equal(result.pagination.hasMore,false);
});
