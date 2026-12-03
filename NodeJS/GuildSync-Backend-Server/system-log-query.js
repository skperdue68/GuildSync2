// Bounded, parameterized read/aggregate layer for the administrator log viewer.
// The browser never receives unfiltered rows: every query is clamped here.
import { LOG_LEVELS, redact } from './system-log-core.js';

export const SYSTEM_LOG_SERVICES = ['backend', 'discord-bot', 'desktop'];
export const SYSTEM_LOG_SEVERITIES = Object.keys(LOG_LEVELS);
export const SYSTEM_LOG_PERIODS = { '1h': 3600000, '24h': 86400000, '7d': 604800000, '30d': 2592000000 };
const MAX_PAGE = 250, MAX_LIMIT = 200, MAX_OFFSET = 50000, MAX_RANGE_MS = 366 * 86400000;
const MAX_SEARCH_TERMS = 8, MAX_EXPORT_ROWS = 50000;
const BUCKETS = {
 minute: { ms: 60000, format: '%Y-%m-%d %H:%i:00' },
 hour: { ms: 3600000, format: '%Y-%m-%d %H:00:00' },
 day: { ms: 86400000, format: '%Y-%m-%d' }
};
export const SELECT_COLUMNS = 'row_id,event_id,occurred_at,received_at,severity,message,service,instance_id,hostname,metadata_json,error_stack,correlation_id,application_version';

const bad = message => { const error = new Error(message); error.status = 400; return error; };
const text = (value, max) => String(value ?? '').slice(0, max).trim();
const oneOf = (value, allowed, label) => {
 const found = String(value ?? '').trim().toLowerCase();
 if (!found) return '';
 const match = allowed.find(option => option.toLowerCase() === found);
 if (!match) throw bad(`Unknown ${label}: ${found.slice(0, 32)}.`);
 return match;
};
const list = (value, allowed, label, max = 16) => {
 if (value === undefined || value === null || value === '') return [];
 const raw = Array.isArray(value) ? value : String(value).split(',');
 const values = [...new Set(raw.map(item => String(item ?? '').trim()).filter(Boolean))];
 if (values.length > max) throw bad(`Select at most ${max} ${label} values.`);
 return values.map(item => oneOf(item, allowed, label));
};
const integer = (value, fallback, min, max) => {
 if (value === undefined || value === null || String(value).trim() === '') return fallback;
 const number = Number(value);
 if (!Number.isSafeInteger(number) || number < min || number > max) throw bad('A numeric filter is outside its allowed range.');
 return number;
};
const timestamp = (value, label) => {
 if (value === undefined || value === null || String(value).trim() === '') return 0;
 const ms = Date.parse(String(value));
 if (!Number.isFinite(ms)) throw bad(`The ${label} value is not a valid date and time.`);
 return ms;
};
const sqlDate = ms => new Date(ms).toISOString().slice(0, 23).replace('T', ' ');
const likeValue = value => '%' + value.replace(/[\\%_]/g, '\\$&') + '%';
const iso = value => {
 if (value === undefined || value === null || value === '') return null;
 const date = value instanceof Date ? value : new Date(value);
 return Number.isFinite(date.getTime()) ? date.toISOString() : null;
};
const safeJson = value => {
 if (!value) return null;
 try { const parsed = JSON.parse(value); return parsed && typeof parsed === 'object' ? parsed : null; } catch { return null; }
};

export function parseLogFilter(input = {}, { now = Date.now() } = {}) {
 if (!input || typeof input !== 'object' || Array.isArray(input)) throw bad('Invalid log filter.');
 const services = list(input.services ?? input.service, SYSTEM_LOG_SERVICES, 'service');
 const severities = list(input.severities ?? input.severity, SYSTEM_LOG_SEVERITIES, 'severity');
 const instanceId = text(input.instanceId ?? input.instance_id ?? input.instance, 128);
 const hostname = text(input.hostname, 255);
 const version = text(input.version ?? input.applicationVersion, 64);
 const correlationId = text(input.correlationId ?? input.correlation_id, 128);
 // Live reconnects resume after the newest row they already hold; the id is a
 // stored primary key, so a gap cannot be hidden by an equal timestamp.
 const afterRowId = integer(input.afterRowId ?? input.after_row_id, 0, 0, Number.MAX_SAFE_INTEGER);
 const phrase = text(input.phrase, 500);
 const termsText = text(input.search, 200);
 if (termsText && phrase) throw bad('Use either text search or exact phrase search, not both.');
 const searchTerms = termsText ? [...new Set(termsText.split(/\s+/).filter(Boolean))] : [];
 if (searchTerms.length > MAX_SEARCH_TERMS) throw bad(`Search for at most ${MAX_SEARCH_TERMS} words at once.`);

 const requestedPeriod = input.period === undefined || input.period === '' ? '' : String(input.period).trim();
 if (requestedPeriod && !Object.hasOwn(SYSTEM_LOG_PERIODS, requestedPeriod)) throw bad('Period must be 1h, 24h, 7d, 30d, or a custom range.');
 let fromMs = timestamp(input.from, 'from');
 let toMs = timestamp(input.to, 'to');
 if (fromMs && toMs && toMs < fromMs) throw bad('The end of the range is before its start.');
 if (!fromMs && !toMs) fromMs = now - SYSTEM_LOG_PERIODS[requestedPeriod || '24h'];
 if ((toMs || now) - fromMs > MAX_RANGE_MS) throw bad('Select a range of at most 366 days.');

 const sort = oneOf(input.sort, ['desc', 'asc'], 'sort order') || 'desc';
 const limit = integer(input.limit, 50, 1, MAX_LIMIT);
 const page = integer(input.page, 1, 1, MAX_PAGE);
 const offset = integer(input.offset, (page - 1) * limit, 0, MAX_OFFSET);
 return { services, severities, instanceId, hostname, version, correlationId, afterRowId, phrase, searchTerms, fromMs, toMs, sort, limit, page, offset };
}

function whereFor(filter) {
 const clauses = [], params = [];
 if (filter.services.length) { clauses.push(`service IN (${filter.services.map(() => '?').join(',')})`); params.push(...filter.services); }
 if (filter.severities.length) { clauses.push(`severity IN (${filter.severities.map(() => '?').join(',')})`); params.push(...filter.severities); }
 if (filter.instanceId) { clauses.push('instance_id = ?'); params.push(filter.instanceId); }
 if (filter.hostname) { clauses.push('hostname = ?'); params.push(filter.hostname); }
 if (filter.version) { clauses.push('application_version = ?'); params.push(filter.version); }
 if (filter.correlationId) { clauses.push('correlation_id = ?'); params.push(filter.correlationId); }
 if (filter.afterRowId) { clauses.push('row_id > ?'); params.push(filter.afterRowId); }
 if (filter.fromMs) { clauses.push('received_at >= ?'); params.push(sqlDate(filter.fromMs)); }
 if (filter.toMs) { clauses.push('received_at <= ?'); params.push(sqlDate(filter.toMs)); }
 for (const term of filter.searchTerms) {
  clauses.push('(message LIKE ? OR error_stack LIKE ?)');
  params.push(likeValue(term), likeValue(term));
 }
 if (filter.phrase) {
  clauses.push('(message LIKE ? OR error_stack LIKE ?)');
  params.push(likeValue(filter.phrase), likeValue(filter.phrase));
 }
 return { sql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

export function normalizeSystemLogRow(row = {}) {
 return {
  rowId: Number(row.row_id),
  id: String(row.event_id || ''),
  occurredAt: iso(row.occurred_at),
  receivedAt: iso(row.received_at),
  severity: String(row.severity || ''),
  service: String(row.service || ''),
  instanceId: String(row.instance_id || ''),
  hostname: String(row.hostname || ''),
  version: String(row.application_version || ''),
  correlationId: String(row.correlation_id || ''),
  message: String(row.message || ''),
  stack: String(row.error_stack || ''),
  metadata: safeJson(row.metadata_json)
 };
}

export function matchesLogFilter(event, filter) {
 if (!event || !filter) return false;
 if (filter.services.length && !filter.services.includes(event.service)) return false;
 if (filter.severities.length && !filter.severities.includes(event.severity)) return false;
 if (filter.instanceId && event.instanceId !== filter.instanceId) return false;
 if (filter.hostname && event.hostname !== filter.hostname) return false;
 if (filter.version && (event.version || '') !== filter.version) return false;
 if (filter.correlationId && (event.correlationId || '') !== filter.correlationId) return false;
 const time = Date.parse(event.receivedAt || event.timestamp);
 if (!Number.isFinite(time)) return false;
 if (filter.fromMs && time < filter.fromMs) return false;
 if (filter.toMs && time > filter.toMs) return false;
 const body = `${event.message || ''}\n${event.stack || ''}`.toLowerCase();
 for (const term of filter.searchTerms) if (!body.includes(term.toLowerCase())) return false;
 if (filter.phrase && !body.includes(filter.phrase.toLowerCase())) return false;
 return true;
}

const csvCell = value => {
 const clean = String(redact(value ?? ''));
 const safe = /^[=+\-@\t\r]/.test(clean) ? "'" + clean : clean;
 return /[",\r\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
};

export function createSystemLogQuery({ getPool, now = Date.now, maxExportRows = 10000, maxSocketExportRows = 2000 } = {}) {
 const pool = () => {
  const value = typeof getPool === 'function' ? getPool() : getPool;
  if (!value) throw Error('System log storage is unavailable.');
  return value;
 };
 const exportLimit = Math.max(1, Math.min(MAX_EXPORT_ROWS, Math.floor(Number(maxExportRows) || 10000)));
 const socketExportLimit = Math.max(1, Math.min(exportLimit, Math.floor(Number(maxSocketExportRows) || 2000)));

 return {
  async list(input = {}) {
   const filter = parseLogFilter(input, { now });
   const where = whereFor(filter), direction = filter.sort === 'asc' ? 'ASC' : 'DESC';
   const [rows] = await pool().execute(`SELECT ${SELECT_COLUMNS} FROM guildsync_system_logs ${where.sql}
    ORDER BY received_at ${direction}, row_id ${direction} LIMIT ${filter.limit} OFFSET ${filter.offset}`, where.params);
   const [counts] = await pool().execute(`SELECT COUNT(*) AS total FROM guildsync_system_logs ${where.sql}`, where.params);
   const total = Number(counts?.[0]?.total) || 0;
   const maxPage = Math.min(MAX_PAGE, Math.floor(MAX_OFFSET / filter.limit) + 1);
   return {
    logs: (rows || []).map(normalizeSystemLogRow),
    pagination: { page: filter.page, limit: filter.limit, offset: filter.offset, total, maxPage,
     hasMore: filter.page < maxPage && filter.offset + (rows?.length || 0) < total },
    range: { from: filter.fromMs ? new Date(filter.fromMs).toISOString() : null, to: filter.toMs ? new Date(filter.toMs).toISOString() : null }
   };
  },

  async get(rowId) {
   const id = integer(rowId, 0, 1, Number.MAX_SAFE_INTEGER);
   if (!id) throw bad('A log entry id is required.');
   const [rows] = await pool().execute(`SELECT ${SELECT_COLUMNS} FROM guildsync_system_logs WHERE row_id = ? LIMIT 1`, [id]);
   if (!rows?.length) { const error = Error('System log entry was not found.'); error.status = 404; throw error; }
   return { log: normalizeSystemLogRow(rows[0]) };
  },

  async statistics(input = {}) {
   const filter = parseLogFilter(input, { now });
   const where = whereFor(filter);
   const [rows] = await pool().execute(`SELECT severity,service,COUNT(*) AS total FROM guildsync_system_logs ${where.sql}
    GROUP BY severity,service`, where.params);
   const bySeverity = new Map(), byService = new Map();
   let total = 0;
   for (const row of rows || []) {
    const count = Number(row.total) || 0;
    total += count;
    bySeverity.set(row.severity, (bySeverity.get(row.severity) || 0) + count);
    byService.set(row.service, (byService.get(row.service) || 0) + count);
   }
   const order = value => SYSTEM_LOG_SEVERITIES.indexOf(value);
   return {
    total,
    bySeverity: [...bySeverity].map(([severity, count]) => ({ severity, count })).sort((a, b) => order(a.severity) - order(b.severity)),
    byService: [...byService].map(([service, count]) => ({ service, count })).sort((a, b) => b.count - a.count),
    range: { from: filter.fromMs ? new Date(filter.fromMs).toISOString() : null, to: filter.toMs ? new Date(filter.toMs).toISOString() : null }
   };
  },

  async series(input = {}) {
   const filter = parseLogFilter(input, { now });
   const requested = input.bucket === undefined || input.bucket === '' ? '' : oneOf(input.bucket, Object.keys(BUCKETS), 'interval');
   const span = Math.max(1, (filter.toMs || now()) - filter.fromMs);
   const bucketName = requested || (span <= 2 * 3600000 ? 'minute' : span <= 48 * 3600000 ? 'hour' : 'day');
   const bucket = BUCKETS[bucketName];
   if (Math.ceil(span / bucket.ms) > 2000) throw bad('Select a shorter range or a coarser interval.');
   const where = whereFor(filter);
   const [rows] = await pool().execute(`SELECT DATE_FORMAT(received_at, '${bucket.format}') AS bucket,severity,service,COUNT(*) AS total
    FROM guildsync_system_logs ${where.sql} GROUP BY bucket,severity,service ORDER BY bucket ASC`, where.params);
   return {
    bucket: bucketName,
    points: (rows || []).map(row => ({ bucket: String(row.bucket), severity: row.severity, service: row.service, count: Number(row.total) || 0 })),
    range: { from: filter.fromMs ? new Date(filter.fromMs).toISOString() : null, to: filter.toMs ? new Date(filter.toMs).toISOString() : null }
   };
  },

  async filterValues() {
   const distinct = async (column, extra = '') => {
    const [rows] = await pool().execute(`SELECT DISTINCT ${column} AS value FROM guildsync_system_logs WHERE ${column} IS NOT NULL AND ${column} <> '' ${extra} ORDER BY value LIMIT 100`);
    return (rows || []).map(row => String(row.value || '')).filter(Boolean);
   };
   // Sequential: the diagnostics pool deliberately has only two connections.
   const hostnames = await distinct('hostname'), versions = await distinct('application_version'), instances = await distinct('instance_id');
   return { services: SYSTEM_LOG_SERVICES, severities: SYSTEM_LOG_SEVERITIES, hostnames, versions, instances };
  },

  async exportFormatted(input = {}, { maxRows = exportLimit, format = 'csv' } = {}) {
   const filter = parseLogFilter(input, { now });
   const requested = oneOf(format, ['csv', 'text', 'json'], 'export format') || 'csv';
   const rowsLimit = Math.max(1, Math.min(exportLimit, Math.floor(Number(maxRows) || exportLimit)));
   const where = whereFor(filter);
   const direction = filter.sort === 'asc' ? 'ASC' : 'DESC';
   // One extra row tells the administrator their export was clipped without counting the table.
   const [rows] = await pool().execute(`SELECT ${SELECT_COLUMNS} FROM guildsync_system_logs ${where.sql}
    ORDER BY received_at ${direction}, row_id ${direction} LIMIT ${rowsLimit + 1}`, where.params);
   const truncated = (rows?.length || 0) > rowsLimit;
   const selected = (rows || []).slice(0, rowsLimit).map(normalizeSystemLogRow).map(row => ({
    ...row,
    message: redact(row.message),
    stack: redact(row.stack),
    metadata: row.metadata === null ? null : redact(row.metadata)
   }));
   const stamp = new Date(now()).toISOString().replace(/[:.]/g, '-');
   let content;
   if (requested === 'json') {
    content = JSON.stringify(selected, null, 2) + '\n';
   } else if (requested === 'text') {
    content = selected.map(row => {
     const head = [row.receivedAt, row.severity, row.service, row.instanceId ? `(${row.instanceId})` : ''].filter(Boolean).join(' ');
     const lines = [head, row.message];
     if (row.correlationId) lines.push(`Correlation: ${row.correlationId}`);
     if (row.stack) lines.push('Stack:', row.stack);
     if (row.metadata !== null) lines.push(`Metadata: ${JSON.stringify(row.metadata)}`);
     return lines.join('\n');
    }).join('\n\n') + (selected.length ? '\n' : '');
   } else {
    const header = ['received_at', 'occurred_at', 'severity', 'service', 'instance_id', 'hostname', 'application_version', 'correlation_id', 'event_id', 'message', 'error_stack', 'metadata_json'];
    const lines = [header.join(',')];
    for (const row of selected) {
     lines.push([row.receivedAt, row.occurredAt, row.severity, row.service, row.instanceId, row.hostname, row.version, row.correlationId, row.id,
      row.message, row.stack, row.metadata === null ? '' : JSON.stringify(row.metadata)].map(csvCell).join(','));
    }
    content = lines.join('\r\n') + '\r\n';
   }
   const extension = requested === 'json' ? 'json' : requested === 'text' ? 'txt' : 'csv';
   return { content, format: requested, rows: selected.length, truncated, maxRows: rowsLimit, filename: `guildsync-system-logs-${stamp}.${extension}` };
  },

  async exportCsv(input = {}, options = {}) {
   const result = await this.exportFormatted(input, { ...options, format: 'csv' });
   return { ...result, csv: result.content };
  }
 };
}
