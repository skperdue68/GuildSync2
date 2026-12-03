// Shared administration surfaces for System Health and System Logs.
// The server is the authority: every request and live subscription re-checks the
// deployment's system-administrator allowlist, so this module only decides what to
// show and never treats a cached role as permission.
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
const list = value => Array.isArray(value) ? value : [];
const text = value => String(value ?? '').trim();
const numeric = value => { if (value === null || value === undefined || value === '') return null; const parsed = Number(value); return Number.isFinite(parsed) ? parsed : null; };
const count = value => { const parsed = Number(value); return Number.isFinite(parsed) ? parsed.toLocaleString() : '—'; };
const plural = (value, one, many) => `${value} ${value === 1 ? one : many}`;

// System diagnostics need a deployment allowlist entry, not just the guild admin
// role, and the server refuses them while another account is in use. The session
// reports that result as system_admin. A backend that predates the field omits it,
// so visibility falls back to the guild role and the server's access-required
// state answers instead.
export function canViewSystemDiagnostics(user) {
 return Boolean(user) && user.role === 'admin' && !user.user_switch?.active && user.system_admin !== false;
}

export const HEALTH_PERIODS = ['1h', '24h', '7d', '30d'];
export const HEALTH_PERIOD_LABELS = { '1h': 'Last hour', '24h': 'Last 24 hours', '7d': 'Last 7 days', '30d': 'Last 30 days' };
// 15 minutes and a custom range are sent as explicit bounds; the query layer only
// names the four fixed periods.
export const LOG_PERIODS = ['15m', '1h', '24h', '7d', '30d', 'custom'];
export const LOG_PERIOD_LABELS = { ...HEALTH_PERIOD_LABELS, '15m': 'Last 15 minutes', custom: 'Custom range' };
export const LOG_VIEWS = ['table', 'console'];
export const LOG_MODES = ['live', 'history'];
export const LOG_PREFERENCES_KEY = 'guildsync-system-logs-preferences';
export const LOG_SERVICES = [{ id: 'backend', label: 'Backend server' }, { id: 'discord-bot', label: 'Discord bot' }, { id: 'desktop', label: 'Desktop clients' }];
export const LOG_SEVERITIES = ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL'];
export const LOG_PAGE_SIZES = [25, 50, 100, 200];
export const HEALTH_REFRESH_MS = 60000;
export const LOGS_REFRESH_MS = 60000;

// Every state keeps a word and a glyph, so colour is never the only signal.
export const SYSTEM_STATUS_META = {
 Operational: { label: 'Operational', tone: 'ok', glyph: '✓', headline: 'Overall system operational' },
 Starting: { label: 'Starting', tone: 'info', glyph: '…', headline: 'Services are starting' },
 Stopping: { label: 'Stopping', tone: 'info', glyph: '…', headline: 'Services are stopping' },
 Warning: { label: 'Warning', tone: 'warn', glyph: '!', headline: 'Overall system warning' },
 Degraded: { label: 'Degraded', tone: 'warn', glyph: '!', headline: 'Overall system degraded' },
 Unreachable: { label: 'Unreachable', tone: 'bad', glyph: '✕', headline: 'Overall system unreachable' },
 Offline: { label: 'Offline', tone: 'bad', glyph: '✕', headline: 'Overall system offline' },
 Unknown: { label: 'Unknown', tone: 'idle', glyph: '?', headline: 'Overall system status unknown' },
 Disabled: { label: 'Disabled', tone: 'idle', glyph: '–', headline: 'Monitoring is disabled' }
};

export const SEVERITY_META = {
 TRACE: { label: 'Trace', tone: 'idle', glyph: '·' },
 DEBUG: { label: 'Debug', tone: 'idle', glyph: '·' },
 INFO: { label: 'Informational', tone: 'info', glyph: 'i' },
 WARN: { label: 'Warning', tone: 'warn', glyph: '!' },
 ERROR: { label: 'Error', tone: 'bad', glyph: '✕' },
 FATAL: { label: 'Fatal', tone: 'fatal', glyph: '✕' }
};

export const SERVICE_LABELS = {
 backend: 'Backend Server',
 'discord-bot': 'Discord Bot',
 desktop: 'Desktop Clients',
 database: 'MariaDB',
 sheets: 'Sheets Exports'
};

export function statusMeta(state) {
 return SYSTEM_STATUS_META[state] || { label: text(state) || 'Unknown', tone: 'idle', glyph: '?', headline: `Overall system ${text(state) || 'unknown'}` };
}

export function severityMeta(severity) {
 return SEVERITY_META[String(severity || '').toUpperCase()] || { label: text(severity) || 'Unknown', tone: 'idle', glyph: '·' };
}

export function serviceLabel(name) {
 return SERVICE_LABELS[name] || text(name) || 'Unknown service';
}

export function tonesForSeverity(severity) {
 const label = severityMeta(severity).label;
 return { label, tone: severityMeta(severity).tone, glyph: severityMeta(severity).glyph };
}

export function formatDuration(seconds) {
 const total = seconds === null || seconds === undefined || seconds === '' ? null : numeric(seconds);
 if (total === null || total < 0) return '—';
 if (total < 60) return `${Math.round(total)}s`;
 const minutes = Math.floor(total / 60);
 if (minutes < 60) return `${minutes}m ${Math.round(total % 60)}s`;
 const hours = Math.floor(minutes / 60);
 if (hours < 24) return `${hours}h ${minutes % 60}m`;
 const days = Math.floor(hours / 24);
 return `${days}d ${hours % 24}h`;
}

export function formatRelative(value, now = Date.now()) {
 if (!value) return 'Never';
 const time = Date.parse(String(value));
 if (!Number.isFinite(time)) return 'Unknown';
 const difference = Math.max(0, Number(now) - time);
 if (difference < 5000) return 'just now';
 if (difference < 60000) return `${Math.round(difference / 1000)} seconds ago`;
 const minutes = Math.floor(difference / 60000);
 if (minutes < 60) return `${plural(minutes, 'minute', 'minutes')} ago`;
 const hours = Math.floor(minutes / 60);
 if (hours < 24) return `${plural(hours, 'hour', 'hours')} ago`;
 const days = Math.floor(hours / 24);
 if (days < 30) return `${plural(days, 'day', 'days')} ago`;
 return `${plural(Math.floor(days / 30), 'month', 'months')} ago`;
}

export function formatClock(value) {
 if (!value) return 'Not recorded';
 const time = Date.parse(String(value));
 return Number.isFinite(time) ? new Date(time).toLocaleString(undefined, { timeZoneName: 'short' }) : 'Not recorded';
}

export function healthTotals(summary) {
 const states = summary?.states || {};
 const value = name => Number(states[name]) || 0;
 const totals = {
  operational: value('Operational'),
  degraded: value('Degraded'),
  warning: value('Warning'),
  offline: value('Offline') + value('Unreachable'),
  unknown: value('Unknown') + value('Starting') + value('Stopping'),
  disabled: value('Disabled')
 };
 const reported = Number(summary?.components) || 0;
 const accounted = Object.values(totals).reduce((sum, item) => sum + item, 0);
 return { ...totals, other: Math.max(0, reported - accounted), total: reported || accounted };
}

export function healthSummaryLine(summary) {
 if (!summary) return 'Waiting for the first health snapshot.';
 const totals = healthTotals(summary);
 if (!totals.total) return 'No services have reported their health yet.';
 const parts = [`${totals.operational} of ${plural(totals.total, 'component', 'components')} operational`];
 if (totals.degraded) parts.push(`${totals.degraded} degraded`);
 if (totals.warning) parts.push(`${totals.warning} warning`);
 if (totals.offline) parts.push(`${totals.offline} offline or unreachable`);
 if (totals.unknown) parts.push(`${totals.unknown} unknown`);
 if (totals.disabled) parts.push(`${totals.disabled} disabled`);
 return parts.join(' · ');
}

export function overallFromStates(states = {}) {
 // Unknown means "no evidence yet", so a working component outranks it.
 for (const state of ['Offline', 'Unreachable', 'Stopping', 'Degraded', 'Warning', 'Starting', 'Operational', 'Unknown', 'Disabled']) {
  if (Number(states[state]) > 0) return state;
 }
 return 'Operational';
}

export function freshness({ lastUpdated = 0, connected = true, live = false, autoRefresh = false, now = Date.now() } = {}) {
 if (!lastUpdated) return { tone: 'idle', label: 'Unavailable', detail: 'No snapshot has loaded yet.' };
 const age = Math.max(0, Number(now) - Number(lastUpdated));
 const relative = formatRelative(new Date(lastUpdated).toISOString(), now);
 if (!connected) return { tone: 'warn', label: 'Stale — disconnected', detail: `Last refreshed ${relative}. Reconnect to resume updates.` };
 if (age > Math.max(120000, HEALTH_REFRESH_MS * 3)) return { tone: 'warn', label: 'Stale', detail: `Last refreshed ${relative}. Automatic refresh may have failed.` };
 if (live) return { tone: 'ok', label: 'Live', detail: `Updated ${relative}. Live updates are connected.` };
 if (autoRefresh) return { tone: 'info', label: 'Auto refresh', detail: `Updated ${relative}. Refreshes every minute.` };
 return { tone: 'idle', label: 'Manual', detail: `Updated ${relative}. Refresh to get newer data.` };
}

export function severityTotals(bySeverity = []) {
 const totals = Object.fromEntries(LOG_SEVERITIES.map(severity => [severity, 0]));
 for (const row of list(bySeverity)) {
  const severity = String(row?.severity || '').toUpperCase();
  if (Object.hasOwn(totals, severity)) totals[severity] += Number(row?.count) || 0;
 }
 return { ...totals, total: Object.values(totals).reduce((sum, item) => sum + item, 0) };
}

export function emptyLogFilter() {
 return {
  services: [], severities: [], search: '', phrase: '', period: '24h', from: '', to: '',
  sort: 'desc', instanceId: '', hostname: '', version: '', correlationId: '', afterRowId: 0
 };
}

export function normalizeLogFilter(input = {}) {
 const filter = emptyLogFilter();
 filter.services = list(input.services).map(text).filter(Boolean).slice(0, 16);
 filter.severities = list(input.severities).map(value => text(value).toUpperCase()).filter(value => LOG_SEVERITIES.includes(value)).slice(0, 16);
 filter.search = text(input.search).slice(0, 200);
 filter.phrase = text(input.phrase).slice(0, 500);
 filter.period = LOG_PERIODS.includes(input.period) ? input.period : '24h';
 filter.from = text(input.from);
 filter.to = text(input.to);
 filter.sort = input.sort === 'asc' ? 'asc' : 'desc';
 filter.afterRowId = Math.max(0, Number(input.afterRowId) || 0);
 for (const key of ['instanceId', 'hostname', 'version', 'correlationId']) filter[key] = text(input[key]);
 // A word search and an exact phrase are mutually exclusive in the query layer.
 if (filter.phrase) filter.search = '';
 return filter;
}

export function buildLogQuery(filter = {}, { page = 1, limit = 50 } = {}) {
 const normalized = normalizeLogFilter(filter);
 const query = { sort: normalized.sort, page: Math.max(1, Math.floor(Number(page) || 1)), limit: Math.max(1, Math.min(200, Math.floor(Number(limit) || 50))) };
 if (normalized.services.length) query.services = normalized.services;
 if (normalized.severities.length) query.severities = normalized.severities;
 for (const key of ['search', 'phrase', 'instanceId', 'hostname', 'version', 'correlationId']) if (normalized[key]) query[key] = normalized[key];
 if (normalized.afterRowId) query.afterRowId = normalized.afterRowId;
 if (normalized.period === '15m') {
  const to = Date.now();
  query.from = new Date(to - 15 * 60000).toISOString();
  query.to = new Date(to).toISOString();
 } else if (normalized.from || normalized.to) {
  const from = normalized.from ? new Date(normalized.from) : null;
  const to = normalized.to ? new Date(normalized.to) : null;
  if (from && Number.isFinite(from.getTime())) query.from = from.toISOString();
  if (to && Number.isFinite(to.getTime())) query.to = to.toISOString();
  if (!query.from && !query.to && normalized.period !== 'custom') query.period = normalized.period;
 } else if (normalized.period !== 'custom') {
  query.period = normalized.period;
 }
 return query;
}

export function describeLogFilter(filter = {}) {
 const normalized = normalizeLogFilter(filter);
 const parts = [];
 if (normalized.services.length) parts.push(`Service: ${normalized.services.map(serviceLabel).join(', ')}`);
 if (normalized.severities.length) parts.push(`Severity: ${normalized.severities.map(value => severityMeta(value).label).join(', ')}`);
 if (normalized.search) parts.push(`Search: "${normalized.search}"`);
 if (normalized.phrase) parts.push(`Exact phrase: "${normalized.phrase}"`);
 if (normalized.from || normalized.to) parts.push(`Range: ${normalized.from ? formatClock(normalized.from) : 'start'} to ${normalized.to ? formatClock(normalized.to) : 'now'}`);
 else parts.push(LOG_PERIOD_LABELS[normalized.period] || normalized.period);
 if (normalized.instanceId) parts.push(`Instance: ${normalized.instanceId}`);
 if (normalized.hostname) parts.push(`Host: ${normalized.hostname}`);
 if (normalized.version) parts.push(`Version: ${normalized.version}`);
 if (normalized.correlationId) parts.push(`Correlation: ${normalized.correlationId}`);
 parts.push(normalized.sort === 'asc' ? 'Oldest first' : 'Newest first');
 return parts.join(' · ');
}

export function defaultLogPreferences() {
 return { mode: 'history', view: 'table', sort: 'desc', limit: 50, autoScroll: true, monospace: false };
}

const preferenceStorage = storage => {
 if (storage !== undefined) return storage;
 try { return globalThis.localStorage || null; } catch { return null; }
};

export function readLogPreferences(storage) {
 const base = defaultLogPreferences();
 const store = preferenceStorage(storage);
 if (!store || typeof store.getItem !== 'function') return base;
 try {
  const parsed = JSON.parse(store.getItem(LOG_PREFERENCES_KEY) || '{}') || {};
  return {
   mode: LOG_MODES.includes(parsed.mode) ? parsed.mode : base.mode,
   view: LOG_VIEWS.includes(parsed.view) ? parsed.view : base.view,
   sort: parsed.sort === 'asc' ? 'asc' : 'desc',
   limit: LOG_PAGE_SIZES.includes(Number(parsed.limit)) ? Number(parsed.limit) : base.limit,
   autoScroll: parsed.autoScroll === undefined ? base.autoScroll : Boolean(parsed.autoScroll),
   monospace: Boolean(parsed.monospace)
  };
 } catch { return base; }
}

export function saveLogPreferences(storage, preferences = {}) {
 const store = preferenceStorage(storage);
 if (!store || typeof store.setItem !== 'function') return false;
 try { store.setItem(LOG_PREFERENCES_KEY, JSON.stringify(preferences)); return true; } catch { return false; }
}

const escapeRegExp = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Highlighting works on the raw value and escapes every segment separately, so log
// text can never introduce markup while matches still get a <mark>.
export function highlightLogText(value, filter = {}) {
 const source = String(value ?? '');
 const phrase = text(filter.phrase);
 const terms = phrase ? [phrase] : text(filter.search).split(/\s+/).filter(Boolean);
 if (!source || !terms.length) return escape(source);
 const pattern = new RegExp(terms.map(escapeRegExp).join('|'), 'gi');
 let output = '', last = 0, marks = 0, match;
 while ((match = pattern.exec(source)) && marks < 80) {
  if (match.index < last) { pattern.lastIndex += 1; continue; }
  output += escape(source.slice(last, match.index));
  output += `<mark class="diag-highlight">${escape(match[0])}</mark>`;
  last = match.index + match[0].length;
  marks += 1;
 }
 return output + escape(source.slice(last));
}

export function formatLogEntryText(row = {}) {
 const head = [formatClock(row.receivedAt || row.occurredAt), severityMeta(row.severity).label, serviceLabel(row.service)].filter(Boolean).join(' · ');
 const lines = [head, String(row.message ?? '')];
 if (row.instanceId) lines.push(`Instance: ${row.instanceId}`);
 if (row.hostname) lines.push(`Host: ${row.hostname}`);
 if (row.version) lines.push(`Version: ${row.version}`);
 if (row.correlationId) lines.push(`Correlation: ${row.correlationId}`);
 if (row.stack) lines.push('Stack:', String(row.stack));
 if (row.metadata !== null && row.metadata !== undefined) lines.push(`Metadata: ${JSON.stringify(row.metadata)}`);
 return lines.join('\n');
}

// Health cards link into System Logs with the same period and a sensible severity
// set for the state that was clicked.
const STATE_LOG_SEVERITIES = {
 operational: [], degraded: ['WARN', 'ERROR', 'FATAL'], warning: ['WARN'],
 offline: ['ERROR', 'FATAL'], unknown: ['WARN', 'ERROR', 'FATAL'], disabled: []
};

export function logLinkForState(state, { period = '24h', service = '' } = {}) {
 const key = String(state || '').toLowerCase();
 const filter = { period: HEALTH_PERIODS.includes(period) ? period : '24h', severities: STATE_LOG_SEVERITIES[key] || [] };
 if (service) filter.services = [service];
 return filter;
}

export function transitionLogFilter(row = {}) {
 const observed = row.observed_at || row.observedAt || row.received_at || row.receivedAt;
 const time = Date.parse(String(observed || ''));
 const filter = { period: '24h', severities: (row.to_state || row.toState) === 'Operational' ? ['INFO', 'WARN', 'ERROR', 'FATAL'] : ['WARN', 'ERROR', 'FATAL'] };
 const instance = text(row.instance_id || row.instanceId);
 if (instance) filter.instanceId = instance;
 const service = text(row.service);
 if (service) filter.services = [service];
 if (Number.isFinite(time)) {
  filter.period = 'custom';
  filter.from = new Date(time - 5 * 60000).toISOString();
  filter.to = new Date(time + 5 * 60000).toISOString();
 }
 return filter;
}

export function groupServiceHealth(components = []) {
 const groups = new Map();
 for (const row of list(components)) {
  if (!row?.service) continue;
  if (!groups.has(row.service)) groups.set(row.service, []);
  groups.get(row.service).push(row);
 }
 return [...groups].map(([service, rows]) => {
  const instances = new Set(rows.map(row => row.instanceId).filter(Boolean));
  const versions = [...new Set(rows.map(row => row.version).filter(Boolean))];
  const latencies = rows.map(row => numeric(row.responseLatencyMs)).filter(value => value !== null);
  const pending = rows.map(row => numeric(row.pendingWorkCount)).filter(value => value !== null);
  const states = {};
  for (const row of rows) states[row.state] = (states[row.state] || 0) + 1;
  return {
   service,
   state: overallFromStates(states),
   instances: instances.size,
   versions,
   components: rows.map(row => ({
    component: row.component, state: row.state, instanceId: row.instanceId, version: row.version || '',
    connected: row.connected, alive: row.alive ?? null, clientType: row.metrics?.clientType || '', uptimeSeconds: row.uptimeSeconds ?? null, lastHeartbeat: row.lastHeartbeat || null,
    lastSuccessfulOperation: row.lastSuccessfulOperation || null, lastFailedOperation: row.lastFailedOperation || null,
    responseLatencyMs: numeric(row.responseLatencyMs), pendingWorkCount: numeric(row.pendingWorkCount),
    failedWorkCount: numeric(row.failedWorkCount) || 0, hostname: row.hostname || '', lastError: row.lastError || null, reason: row.reason || ''
   })),
   lastSeen: rows.map(row => row.lastHeartbeat).filter(Boolean).sort().at(-1) || null,
   lastSuccessfulOperation: rows.map(row => row.lastSuccessfulOperation).filter(Boolean).sort().at(-1) || null,
   lastFailedOperation: rows.map(row => row.lastFailedOperation).filter(Boolean).sort().at(-1) || null,
   startedAt: rows.map(row => row.startedAt).filter(Boolean).sort().at(0) || null,
   uptimeSeconds: Math.max(0, ...rows.map(row => numeric(row.uptimeSeconds) || 0)),
   responseLatencyMs: latencies.length ? Math.max(...latencies) : null,
   pendingWorkCount: pending.length ? pending.reduce((sum, item) => sum + item, 0) : null,
   failedWorkCount: rows.reduce((sum, row) => sum + (numeric(row.failedWorkCount) || 0), 0),
   connected: rows.some(row => row.connected === true),
   hostnames: [...new Set(rows.map(row => row.hostname).filter(Boolean))]
  };
 }).sort((left, right) => left.service.localeCompare(right.service));
}

export function mergeHealthSnapshot(previous, snapshot) {
 const components = list(snapshot?.components);
 // Client connections are not service health: they are listed in the Desktop clients
 // section, so a departed client neither sets the overall state nor counts as an
 // offline component.
 const serviceComponents = components.filter(row => row.service !== 'desktop');
 const serviceStates = {};
 for (const row of serviceComponents) serviceStates[row.state] = (serviceStates[row.state] || 0) + 1;
 return {
  ...(previous || {}),
  generatedAt: snapshot?.generatedAt || previous?.generatedAt || new Date().toISOString(),
  overall: overallFromStates(serviceStates),
  components: serviceComponents.length,
  states: serviceStates,
  services: groupServiceHealth(components),
  dropped: snapshot?.dropped ?? previous?.dropped ?? 0,
  logs: previous?.logs ?? null
 };
}

export function chartBucketLabel(value) {
 const bucket = String(value || '');
 if (/^\d{4}-\d{2}-\d{2}$/.test(bucket)) {
  const [year, month, day] = bucket.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
 }
 const match = bucket.match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
 if (match) return `${match[4]}:${match[5]}`;
 return bucket;
}

export function chartModel(points = []) {
 const buckets = new Map();
 for (const point of list(points)) {
  const severity = String(point?.severity || '').toUpperCase();
  if (!['WARN', 'ERROR', 'FATAL'].includes(severity)) continue;
  const key = String(point?.bucket || '');
  if (!key) continue;
  const entry = buckets.get(key) || { bucket: key, WARN: 0, ERROR: 0, FATAL: 0 };
  entry[severity] += Number(point?.count) || 0;
  buckets.set(key, entry);
 }
 const rows = [...buckets.values()].sort((left, right) => left.bucket.localeCompare(right.bucket));
 const totals = { WARN: 0, ERROR: 0, FATAL: 0 };
 let max = 1;
 for (const row of rows) {
  for (const severity of Object.keys(totals)) totals[severity] += row[severity];
  max = Math.max(max, row.WARN + row.ERROR + row.FATAL);
 }
 return { buckets: rows, totals, max, total: totals.WARN + totals.ERROR + totals.FATAL };
}

export function renderLogChart(points = []) {
 const model = chartModel(points);
 if (!model.buckets.length) return '<p class="diag-empty">No warnings, errors or fatal entries were logged in this period.</p>';
 const width = 640;
 const height = 180;
 const padding = { left: 34, right: 8, top: 12, bottom: 28 };
 const plotWidth = width - padding.left - padding.right;
 const plotHeight = height - padding.top - padding.bottom;
 const slot = plotWidth / model.buckets.length;
 const barWidth = Math.max(3, Math.min(28, slot * 0.62));
 const colors = { WARN: '#fbbf24', ERROR: '#f87171', FATAL: '#b91c1c' };
 const bars = model.buckets.map((row, index) => {
  const x = padding.left + slot * index + (slot - barWidth) / 2;
  let stack = 0;
  const label = chartBucketLabel(row.bucket);
  return ['WARN', 'ERROR', 'FATAL'].map(severity => {
   const value = row[severity];
   if (!value) return '';
   const barHeight = Math.max(1, (value / model.max) * plotHeight);
   const y = padding.top + plotHeight - stack - barHeight;
   stack += barHeight;
   return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barWidth.toFixed(1)}" height="${barHeight.toFixed(1)}" rx="2" fill="${colors[severity]}"><title>${escape(`${label} · ${severity}: ${count(value)}`)}</title></rect>`;
  }).join('');
 }).join('');
 const labels = model.buckets.map((row, index) => {
  const every = Math.max(1, Math.ceil(model.buckets.length / 8));
  if (index % every) return '';
  const x = padding.left + slot * index + slot / 2;
  return `<text x="${x.toFixed(1)}" y="${height - 8}" text-anchor="middle" fill="#94a3b8" font-size="10">${escape(chartBucketLabel(row.bucket))}</text>`;
 }).join('');
 const grid = [0, 0.5, 1].map(fraction => {
  const y = padding.top + plotHeight - plotHeight * fraction;
  return `<line x1="${padding.left}" y1="${y}" x2="${width - padding.right}" y2="${y}" stroke="rgba(148,163,184,.18)" stroke-width="1"/><text x="${padding.left - 6}" y="${y + 3}" text-anchor="end" fill="#94a3b8" font-size="10">${Math.round(model.max * fraction)}</text>`;
 }).join('');
 const dataRows = model.buckets.map(row => `<tr><td>${escape(chartBucketLabel(row.bucket))}</td><td>${count(row.WARN)}</td><td>${count(row.ERROR)}</td><td>${count(row.FATAL)}</td></tr>`).join('');
 return `<div class="diag-chart">
  <ul class="diag-chart-legend" aria-label="Chart legend">
   <li><span class="diag-chart-swatch" style="background:${colors.WARN}" aria-hidden="true"></span>Warnings <strong>${count(model.totals.WARN)}</strong></li>
   <li><span class="diag-chart-swatch" style="background:${colors.ERROR}" aria-hidden="true"></span>Errors <strong>${count(model.totals.ERROR)}</strong></li>
   <li><span class="diag-chart-swatch" style="background:${colors.FATAL}" aria-hidden="true"></span>Fatal <strong>${count(model.totals.FATAL)}</strong></li>
  </ul>
  <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Warnings and errors per interval. ${escape(`Warnings ${model.totals.WARN}, errors ${model.totals.ERROR}, fatal ${model.totals.FATAL}.`)}">${grid}${bars}${labels}</svg>
  <details class="diag-chart-data"><summary>Chart data</summary><div class="diag-table-shell"><table class="diag-table"><caption class="diag-visually-hidden">Warnings and errors per interval</caption><thead><tr><th scope="col">Interval</th><th scope="col">Warnings</th><th scope="col">Errors</th><th scope="col">Fatal</th></tr></thead><tbody>${dataRows}</tbody></table></div></details>
 </div>`;
}

export function renderAccessDenied({ accessMessage = '', section = 'health' } = {}) {
 return `<section class="diag-access" role="alert" data-diag-access-denied>
  <h3>System administrator access required</h3>
  <p>${escape(accessMessage || 'Only configured GuildSync system administrators can view system health and logs.')}</p>
  <p class="diag-hint">A guild administrator role alone does not grant this access. The deployment's GUILDSYNC_SYSTEM_ADMIN_IDS list must include your Discord account, and your current role and account view must remain administrator.</p>
  <button type="button" class="refresh-discord-button" data-diag-action="${section === 'logs' ? 'refresh-logs' : 'refresh-health'}">Try again</button>
 </section>`;
}

const statusBadge = state => {
 const meta = statusMeta(state);
 return `<span class="diag-status diag-tone-${meta.tone}"><span class="diag-status-glyph" aria-hidden="true">${meta.glyph}</span>${escape(meta.label)}</span>`;
};
const severityBadge = severity => {
 const meta = severityMeta(severity);
 return `<span class="diag-severity diag-tone-${meta.tone}"><span aria-hidden="true">${meta.glyph}</span>${escape(meta.label)}</span>`;
};
const chevron = '<span class="diag-chevron" aria-hidden="true">›</span>';
const errorLine = (message, retryAction) => message ? `<p class="diag-error" role="status">${escape(message)}${retryAction ? ` <button type="button" class="diag-link" data-diag-action="${retryAction}">Retry</button>` : ''}</p>` : '';

function serviceMetrics(service) {
 const parts = [];
 if (list(service.versions).length) parts.push(list(service.versions).map(version => `v${version}`).join(', '));
 parts.push(`Uptime ${formatDuration(service.uptimeSeconds)}`);
 if (service.lastSeen) parts.push(`Heartbeat ${formatRelative(service.lastSeen)}`);
 const latency = numeric(service.responseLatencyMs);
 if (latency !== null) parts.push(`${Math.round(latency)} ms response`);
 const pending = numeric(service.pendingWorkCount);
 if (pending) parts.push(`${count(pending)} pending`);
 const failed = numeric(service.failedWorkCount);
 if (failed) parts.push(`${count(failed)} failed`);
 return parts.join(' · ');
}

function renderServiceDetail(service, entry = {}, period = '24h', stateFilter = '') {
 const name = serviceLabel(service.service);
 if (entry.loading && !entry.detail) return `<div class="diag-service-detail-body"><p class="diag-loading" role="status">Loading ${escape(name)} details…</p></div>`;
 if (entry.error) return `<div class="diag-service-detail-body">${errorLine(entry.error, 'refresh-health')}</div>`;
 const detail = entry.detail || service;
 const rows = list(detail.details).length ? list(detail.details) : list(service.components);
 const instances = new Map();
 for (const row of rows) {
  const key = row.instanceId || row.instance_id || 'unknown';
  if (!instances.has(key)) instances.set(key, []);
  instances.get(key).push(row);
 }
 const metrics = [
  ['Version', list(detail.versions).length ? list(detail.versions).map(version => `v${version}`).join(', ') : 'Not reported'],
  ['Uptime', formatDuration(detail.uptimeSeconds)],
  ['Last heartbeat', detail.lastSeen || service.lastSeen ? `${formatRelative(detail.lastSeen || service.lastSeen)} (${formatClock(detail.lastSeen || service.lastSeen)})` : 'Not recorded'],
  ['Last successful operation', detail.lastSuccessfulOperation ? `${formatRelative(detail.lastSuccessfulOperation)} (${formatClock(detail.lastSuccessfulOperation)})` : 'Not recorded'],
  ['Last failed operation', detail.lastFailedOperation ? `${formatRelative(detail.lastFailedOperation)} (${formatClock(detail.lastFailedOperation)})` : 'None recorded'],
  ['Response latency', numeric(detail.responseLatencyMs) === null ? 'Not applicable' : `${Math.round(detail.responseLatencyMs)} ms`],
  ['Pending work', numeric(detail.pendingWorkCount) === null ? 'Not applicable' : count(detail.pendingWorkCount)],
  ['Failed work', count(detail.failedWorkCount || 0)],
  ['Instances', count(detail.instances ?? instances.size)],
  ['Hosts', list(detail.hostnames).length ? list(detail.hostnames).join(', ') : 'Not reported']
 ];
 const instanceRows = [...instances].map(([instanceId, components]) => `<tr>
   <td>${escape(instanceId)}</td>
   <td>${escape(components[0]?.hostname || components[0]?.host || '—')}</td>
   <td>${escape(components[0]?.version ? `v${components[0].version}` : '—')}</td>
   <td>${statusBadge(overallFromStates(Object.fromEntries(components.map(row => [row.state, 1]))))}<small class="diag-component-count">${plural(components.length, 'component', 'components')}</small></td>
   <td>${components.some(row => row.connected === true) ? 'Connected' : 'Not connected'}</td>
   <td>${escape(formatDuration(Math.max(0, ...components.map(row => numeric(row.uptimeSeconds) || 0))))}</td>
   <td>${escape(formatRelative(components.map(row => row.lastHeartbeat).filter(Boolean).sort().at(-1)))}</td>
  </tr>`).join('');
 const componentRows = rows.filter(row => matchesHealthState(row.state,stateFilter)).map(row => `<tr>
   <td>${escape(row.component || '—')}<button type="button" class="diag-link diag-component-logs" data-diag-action="open-logs" data-services="${escape(service.service)}" data-instance-id="${escape(row.instanceId || '')}" data-period="${escape(period)}" title="Open logs for this component's instance">Instance logs</button></td>
   <td>${statusBadge(row.state)}</td>
   <td>${numeric(row.responseLatencyMs) === null ? '—' : `${Math.round(row.responseLatencyMs)} ms`}</td>
   <td>${row.pendingWorkCount === null || row.pendingWorkCount === undefined ? '—' : count(row.pendingWorkCount)}</td>
   <td>${count(row.failedWorkCount || 0)}</td>
   <td>${escape(formatRelative(row.lastHeartbeat))}</td>
   <td class="diag-cell-wrap">${escape(row.lastError || row.reason || '—')}</td>
  </tr>`).join('');
 const transitionRows = list(entry.transitions);
 const eventRows = list(entry.events);
 const logSeverities = service.state === 'Operational' ? '' : 'WARN,ERROR,FATAL';
 return `<div class="diag-service-detail-body">
  <div class="diag-service-detail-actions"><button type="button" class="diag-secondary" data-diag-action="open-logs" data-services="${escape(service.service)}" data-period="${escape(period)}" data-severities="${logSeverities}">Open logs for this service</button></div>
  ${entry.eventsError ? errorLine(entry.eventsError) : ''}
  ${entry.transitionsError ? errorLine(entry.transitionsError) : ''}
  <dl class="diag-detail-grid">${metrics.filter(([label]) => ['Last successful operation','Last failed operation','Pending work','Failed work'].includes(label)).map(([label, value]) => `<div><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl>
  <h4>Service instances</h4>
  <div class="diag-table-shell"><table class="diag-table"><caption class="diag-visually-hidden">Instances reporting ${escape(name)}</caption>
   <thead><tr><th scope="col">Instance</th><th scope="col">Host</th><th scope="col">Version</th><th scope="col">Components</th><th scope="col">Connection</th><th scope="col">Uptime</th><th scope="col">Last heartbeat</th></tr></thead>
   <tbody>${instanceRows || '<tr><td colspan="7">No instances are reporting.</td></tr>'}</tbody></table></div>
  <h4>Component metrics</h4>
  <div class="diag-table-shell"><table class="diag-table"><caption class="diag-visually-hidden">Component diagnostics for ${escape(name)}</caption>
   <thead><tr><th scope="col">Component</th><th scope="col">Status</th><th scope="col">Latency</th><th scope="col">Pending</th><th scope="col">Failed</th><th scope="col">Last heartbeat</th><th scope="col">Last message</th></tr></thead>
   <tbody>${componentRows || '<tr><td colspan="7">No component metrics are available.</td></tr>'}</tbody></table></div>
  <details class="diag-service-history"><summary>Service history · state changes and recent warnings</summary><div class="diag-detail-split">
   <section><h4>Recent state changes</h4>
    ${transitionRows.length ? `<ul class="diag-events">${transitionRows.slice(0, 8).map(row => {
     const to = row.to_state || row.toState || 'Unknown';
     const meta = statusMeta(to);
     const target = transitionLogFilter(row);
     return `<li><button type="button" class="diag-event-link" data-diag-action="open-logs" data-service="${escape(target.services?.[0] || '')}" data-severities="${escape((target.severities || []).join(','))}" data-instance-id="${escape(target.instanceId || '')}" data-period="${escape(target.period)}" data-from="${escape(target.from || '')}" data-to="${escape(target.to || '')}">
       <span class="diag-status diag-tone-${meta.tone}">${escape(row.from_state || row.fromState || 'Unknown')} → ${escape(meta.label)}</span>
       <small>${escape(formatClock(row.observed_at || row.observedAt))} · ${escape(row.component || 'service')}</small>${chevron}</button></li>`;
    }).join('')}</ul>` : '<p class="diag-empty">No state changes are recorded in the retained history.</p>'}
   </section>
   <section><h4>Recent warnings and errors</h4>
    ${eventRows.length ? `<ul class="diag-log-list">${eventRows.slice(0, 6).map(row => `<li>${severityBadge(row.severity)}<span class="diag-log-text">${escape(row.message)}</span><small>${escape(formatClock(row.receivedAt))}</small></li>`).join('')}</ul>` : '<p class="diag-empty">No warnings or errors were logged for this service in the selected period.</p>'}
   </section>
  </div></details>
 </div>`;
}

const HEALTH_STATE_GROUPS = { operational:['Operational'],degraded:['Degraded'],warning:['Warning'],offline:['Offline','Unreachable'],unknown:['Unknown','Starting','Stopping'],disabled:['Disabled'] };
const matchesHealthState = (state, filter) => !HEALTH_STATE_GROUPS[filter] || HEALTH_STATE_GROUPS[filter].includes(state);

export function renderSystemHealth(view = {}) {
 const {
  summary = null, period = '24h', loading = false, error = '', errors = {},
  accessDenied = false, accessMessage = '', expanded = new Set(), details = new Map(),
  transitions = [], transitionsError = '', recentErrors = [], recentErrorsError = '',
  series = [], seriesError = '', live = false, connected = true, autoRefresh = true,
  lastUpdated = 0, now = Date.now(), stateFilter = ''
 } = view;
 if (accessDenied) return `<div class="system-diagnostics" data-system-diagnostics data-diag-section="health">${renderAccessDenied({ accessMessage, section: 'health' })}</div>`;
 ensurePeriod(period);
 const totals = healthTotals(summary);
 const overall = statusMeta(summary?.overall);
 const fresh = freshness({ lastUpdated, connected, live, autoRefresh, now });
 const allServices = list(summary?.services);
 // Desktop clients are connections, not services; they have their own section below.
 const services = allServices.filter(service => service.service !== 'desktop' && (!stateFilter || list(service.components).some(row => matchesHealthState(row.state,stateFilter))));
 const logCounts = severityTotals(summary?.logs?.bySeverity);
 const desktop = allServices.filter(service => service.service === 'desktop');
 const desktopRows = desktop.flatMap(service => list(service.components)).sort((left, right) => String(right.lastHeartbeat || '').localeCompare(String(left.lastHeartbeat || '')));
 // Recoveries (anything back to Operational) matter as much as outages, so both
 // directions are listed while uninformative Unknown/Disabled rows are dropped.
 const recentTransitions = list(transitions).filter(row => {
  const from = row.from_state || row.fromState || 'Unknown';
  const to = row.to_state || row.toState || 'Unknown';
  return ['Warning','Degraded','Unreachable','Offline'].includes(to) || to === 'Operational' && ['Warning','Degraded','Unreachable','Offline'].includes(from);
 }).slice(0, 8);
 const counts = [
  { key: 'operational', label: 'Operational', state: 'Operational', tone: 'ok', note: 'Healthy components' },
  { key: 'degraded', label: 'Degraded', state: 'Degraded', tone: 'warn', note: 'Impacted components' },
  { key: 'warning', label: 'Warning', state: 'Warning', tone: 'warn', note: 'Needs attention' },
  { key: 'offline', label: 'Offline', state: 'Offline', tone: 'bad', note: 'Offline or unreachable' },
  { key: 'unknown', label: 'Unknown', state: 'Unknown', tone: 'idle', note: 'No current evidence' },
  { key: 'disabled', label: 'Disabled', state: 'Disabled', tone: 'idle', note: 'Intentionally off' }
 ];
 return `<div class="system-diagnostics" data-system-diagnostics data-diag-section="health">
  <section class="diag-banner diag-tone-${overall.tone}" aria-live="polite">
   <div class="diag-banner-main">
    <span class="diag-hero-glyph" aria-hidden="true">${overall.glyph}</span>
    <div>
     <h3>${escape(summary ? overall.headline : loading ? 'Loading system health…' : 'System health is unavailable')}</h3>
     <p>${escape(healthSummaryLine(summary))}</p>
     <p class="diag-banner-meta"><span class="diag-freshness diag-tone-${fresh.tone}">${escape(fresh.label)}</span> ${escape(fresh.detail)}</p>
    </div>
   </div>
   <div class="diag-banner-actions">
    <label class="diag-field diag-field-inline">Time period
     <select data-diag-health-period>${HEALTH_PERIODS.map(value => `<option value="${value}" ${value === period ? 'selected' : ''}>${escape(HEALTH_PERIOD_LABELS[value])}</option>`).join('')}</select>
    </label>
    <label class="diag-check"><input type="checkbox" data-diag-auto-health ${autoRefresh ? 'checked' : ''}> Automatic refresh</label>
    <button type="button" class="refresh-discord-button" data-diag-action="refresh-health" ${loading ? 'disabled' : ''}>${loading ? 'Refreshing…' : 'Refresh'}</button>
   </div>
  </section>
  ${error ? `<div class="diag-banner diag-banner-error" role="status"><strong>Refresh failed.</strong> ${escape(error)}${summary ? ' Showing the last successful snapshot.' : ''} <button type="button" class="diag-link" data-diag-action="refresh-health">Retry</button></div>` : ''}
  ${!summary && loading ? '<div class="diag-skeleton" role="status" aria-live="polite"><span></span><span></span><span></span><p>Loading health snapshots and log statistics…</p></div>' : ''}
  ${!summary && !loading && !error ? '<div class="diag-empty-state"><h3>No health snapshot is available</h3><p>The backend has not reported service health yet. Refresh to try again.</p><button type="button" class="refresh-discord-button" data-diag-action="refresh-health">Refresh</button></div>' : ''}
  ${summary ? `
  <section class="diag-counts" aria-label="Component status summary">
   ${counts.map(item => {
    const value = totals[item.key];
    const tag = value > 0 ? 'button' : 'div';
    const attrs = value > 0 ? ` type="button" data-diag-action="filter-health" data-state="${item.key}" aria-pressed="${stateFilter === item.key}" title="Show ${escape(item.label.toLowerCase())} components"` : '';
    return `<${tag} class="diag-count diag-tone-${item.tone}"${attrs}><span class="diag-count-label">${escape(item.label)}</span><strong>${count(value)}</strong><span class="diag-count-note">${escape(item.note)}</span></${tag}>`;
   }).join('')}
  </section>
  ${stateFilter ? `<p class="diag-state-filter" role="status">Showing ${escape(stateFilter)} components <button type="button" class="diag-link" data-diag-action="filter-health" data-state="">Show all components</button></p>` : ''}
  <p class="diag-period-note">Current component status; log statistics, charts and history cover ${escape(HEALTH_PERIOD_LABELS[period] || period).toLowerCase()}.</p>
  <section class="diag-section" aria-labelledby="diagServicesHeading">
   <div class="diag-section-head"><div><h3 id="diagServicesHeading">Services</h3><p>${services.length ? `${plural(services.length, 'service', 'services')} reporting ${plural(totals.total, 'component', 'components')}` : 'No services have reported'}</p></div><span class="diag-section-note">${escape(fresh.label)}</span></div>
   <ul class="diag-service-list">
    ${services.map(service => {
     const isOpen = expanded.has(service.service);
     const meta = statusMeta(service.state);
     const id = `diag-service-${service.service.replace(/[^a-z0-9-]/gi, '-')}`;
     return `<li class="diag-service diag-tone-${meta.tone}${isOpen ? ' is-open' : ''}">
      <button type="button" class="diag-service-row" data-diag-action="toggle-service" data-service="${escape(service.service)}" aria-expanded="${isOpen}" aria-controls="${id}">
       <span class="diag-service-icon" aria-hidden="true">${service.service === 'desktop' ? '▣' : '▤'}</span>
       <span class="diag-service-main"><span class="diag-service-name">${escape(serviceLabel(service.service))}${Number(service.instances) > 1 ? ` <small>${count(service.instances)} instances</small>` : ''}</span>
        <span class="diag-service-meta">${escape(serviceMetrics(service))}</span></span>
       <span class="diag-service-right">${statusBadge(service.state)}${chevron}</span>
      </button>
      <div id="${id}" class="diag-service-detail" ${isOpen ? '' : 'hidden'}>${isOpen ? renderServiceDetail(service, details.get(service.service) || {}, period, stateFilter) : ''}</div>
     </li>`;
    }).join('') || '<li class="diag-empty">No services have reported health yet.</li>'}
   </ul>
  </section>
  <section class="diag-section" aria-labelledby="diagLogActivityHeading">
   <div class="diag-section-head"><div><h3 id="diagLogActivityHeading">Log activity</h3><p>${escape(HEALTH_PERIOD_LABELS[period] || period)} across all services</p></div><span class="diag-section-note">${summary.logs?.unavailable ? 'Unavailable' : 'Log storage connected'}</span></div>
   ${summary.logs?.unavailable ? '<p class="diag-error" role="status">Log statistics are unavailable. Health data above is still current.</p>' : `
   <div class="diag-log-counts">
    <button type="button" class="diag-log-count" data-diag-action="open-logs" data-period="${escape(period)}" title="Open all entries in System Logs"><span>Total entries</span><strong>${count(summary.logs?.total ?? logCounts.total)}</strong></button>
    ${LOG_SEVERITIES.map(severity => `<button type="button" class="diag-log-count diag-tone-${severityMeta(severity).tone}" data-diag-action="open-logs" data-period="${escape(period)}" data-severities="${severity}" title="Open ${escape(severityMeta(severity).label.toLowerCase())} entries in System Logs"><span>${escape(severityMeta(severity).label)}</span><strong>${count(logCounts[severity])}</strong></button>`).join('')}
   </div>
   ${list(summary.logs?.byService).length ? `<p class="diag-note">Busiest: ${list(summary.logs.byService).slice(0, 3).map(row => `${escape(serviceLabel(row.service))} ${count(row.count)}`).join(' · ')}</p>` : ''}`}
  </section>
  <section class="diag-section" aria-labelledby="diagChartHeading">
   <div class="diag-section-head"><div><h3 id="diagChartHeading">Warnings and errors over time</h3><p>${escape(HEALTH_PERIOD_LABELS[period] || period)}</p></div></div>
   ${seriesError ? errorLine(seriesError, 'refresh-health') : renderLogChart(series)}
  </section>
  <div class="diag-split">
   <section class="diag-section" aria-labelledby="diagOutagesHeading">
    <div class="diag-section-head"><div><h3 id="diagOutagesHeading">Recent outages and recoveries</h3><p>State changes recorded by the health history</p></div></div>
    ${transitionsError ? errorLine(transitionsError, 'refresh-health') : recentTransitions.length ? `<ul class="diag-events">${recentTransitions.map(row => {
     const to = row.to_state || row.toState || 'Unknown';
     const from = row.from_state || row.fromState || 'Unknown';
     const meta = statusMeta(to);
     const recovered = to === 'Operational';
     const target = transitionLogFilter(row);
     return `<li><button type="button" class="diag-event-link" data-diag-action="open-logs" data-service="${escape(target.services?.[0] || '')}" data-severities="${escape((target.severities || []).join(','))}" data-instance-id="${escape(target.instanceId || '')}" data-period="${escape(target.period)}" data-from="${escape(target.from || '')}" data-to="${escape(target.to || '')}">
      <span class="diag-event-kind diag-tone-${recovered ? 'ok' : meta.tone}">${recovered ? 'Recovery' : 'Outage'}</span>
      <span class="diag-event-copy"><strong>${escape(serviceLabel(row.service))} · ${escape(row.component || 'service')}</strong><small>${escape(from)} → ${escape(meta.label)} · ${escape(formatClock(row.observed_at || row.observedAt))} (${escape(formatRelative(row.observed_at || row.observedAt))})</small></span>${chevron}</button></li>`;
    }).join('')}</ul>` : '<p class="diag-empty">No outages or recoveries are recorded in the retained history.</p>'}
   </section>
   <section class="diag-section" aria-labelledby="diagErrorsHeading">
    <div class="diag-section-head"><div><h3 id="diagErrorsHeading">Recent significant errors</h3><p>Historical errors and fatal entries in the selected period; these may already be resolved.</p></div><button type="button" class="diag-link" data-diag-action="open-logs" data-period="${escape(period)}" data-severities="ERROR,FATAL">Open all</button></div>
    ${recentErrorsError ? errorLine(recentErrorsError, 'refresh-health') : list(recentErrors).length ? `<ul class="diag-log-list">${list(recentErrors).slice(0, 8).map(row => `<li class="diag-log-entry">
      <div class="diag-log-entry-head">${severityBadge(row.severity)}<span>${escape(serviceLabel(row.service))}</span><small>${escape(formatRelative(row.receivedAt))}</small></div>
      <p>${escape(row.message)}</p>
      <div class="diag-log-entry-actions"><button type="button" class="diag-link" data-diag-action="open-logs" data-period="${escape(period)}" data-services="${escape(row.service)}" data-severities="ERROR,FATAL">Matching logs</button>${row.correlationId ? `<button type="button" class="diag-link" data-diag-action="open-logs" data-period="${escape(period)}" data-correlation-id="${escape(row.correlationId)}">Correlation ${escape(row.correlationId)}</button>` : ''}<button type="button" class="diag-link" data-diag-action="open-health" data-service="${escape(row.service)}">Service health</button></div>
     </li>`).join('')}</ul>` : '<p class="diag-empty">No errors or fatal entries were logged in this period.</p>'}
   </section>
  </div>
  <section class="diag-section" aria-labelledby="diagDesktopHeading">
   <div class="diag-section-head"><div><h3 id="diagDesktopHeading">Client connections</h3><p>Active web and desktop sessions, versions and last activity. Account names and tokens are not shown here.</p></div><span class="diag-section-note">${desktopRows.filter(row => row.connected === true).length} active</span></div>
   ${desktopRows.length ? `<div class="diag-table-shell"><table class="diag-table"><caption class="diag-visually-hidden">Client connections</caption>
    <thead><tr><th scope="col">Connection</th><th scope="col">Type</th><th scope="col">Status</th><th scope="col">Version</th><th scope="col">Last activity</th><th scope="col">Uptime</th><th scope="col">Diagnostics</th></tr></thead>
    <tbody>${desktopRows.map(row => `<tr><td>${escape(row.instanceId || 'Client connection')}</td><td>${escape(row.clientType === 'web' ? 'Web' : 'Desktop')}</td><td>${statusBadge(row.state)}</td><td>${escape(row.version ? `v${row.version}` : 'Not reported')}</td><td>${escape(formatRelative(row.lastHeartbeat))}</td><td>${escape(formatDuration(row.uptimeSeconds))}</td><td>${row.connected === true ? 'Connected to GuildSync' : 'Disconnected'}${row.alive === false ? ' · process not observed' : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="diag-empty">No clients are currently reporting health.</p>'}
  </section>` : ''}
 </div>`;
}

function ensurePeriod(period) {
 return HEALTH_PERIODS.includes(period) ? period : '24h';
}

function renderLogFilters(filter, filterValues, limit, state = {}) {
 const services = LOG_SERVICES.concat(list(filterValues?.services).filter(service => !LOG_SERVICES.some(item => item.id === service)).map(service => ({ id: service, label: service })));
 const mode = state.mode === 'live' ? 'live' : 'history';
 const view = state.view === 'console' ? 'console' : 'table';
 const selectedServices = filter.services.length ? `${filter.services.length} selected` : 'All services';
 const selectedSeverities = filter.severities.length ? `${filter.severities.length} selected` : 'All levels';
 const option = (value, label, current = '') => `<option value="${escape(value)}"${value === current ? ' selected' : ''}>${escape(label)}</option>`;
 return `<form class="diag-log-filters" data-diag-log-form>
  <div class="diag-log-modebar">
   <div class="diag-segmented" role="group" aria-label="Log viewing mode">
    <button type="button" class="diag-segment${mode === 'live' ? ' is-active' : ''}" data-diag-action="set-mode" data-mode="live" aria-pressed="${mode === 'live'}">Live</button>
    <button type="button" class="diag-segment${mode === 'history' ? ' is-active' : ''}" data-diag-action="set-mode" data-mode="history" aria-pressed="${mode === 'history'}">Historical</button>
   </div>
   <span class="diag-mode-hint">${mode === 'live' ? 'Follow newly arriving entries that match these filters.' : 'Search and page through stored entries.'}</span>
   <div class="diag-log-viewbar">
    <label class="diag-check"><input type="checkbox" data-diag-autoscroll ${state.autoScroll === false ? '' : 'checked'}> Auto-scroll</label>
    <label class="diag-check"><input type="checkbox" data-diag-monospace ${state.monospace ? 'checked' : ''}> Monospace</label>
    <div class="diag-segmented" role="group" aria-label="Log layout">
     <button type="button" class="diag-segment${view === 'table' ? ' is-active' : ''}" data-diag-action="set-view" data-view="table" aria-pressed="${view === 'table'}">Table</button>
     <button type="button" class="diag-segment${view === 'console' ? ' is-active' : ''}" data-diag-action="set-view" data-view="console" aria-pressed="${view === 'console'}">Console</button>
    </div>
   </div>
  </div>
  <div class="diag-filter-primary">
   <label class="diag-field diag-search-field">Search messages and stack traces
    <input type="search" name="search" maxlength="200" value="${escape(filter.phrase || filter.search)}" placeholder="Words to find, e.g. timeout sheets" autocomplete="off">
   </label>
   <label class="diag-check"><input type="checkbox" name="phrase" ${filter.phrase ? 'checked' : ''}> Match exact phrase</label>
   <label class="diag-field">Time range
    <select name="period" data-diag-log-quick>${LOG_PERIODS.map(value => option(value, LOG_PERIOD_LABELS[value], filter.period)).join('')}</select>
   </label>
   <label class="diag-field">Sort
    <select name="sort" data-diag-log-quick>${option('desc', 'Newest first', filter.sort)}${option('asc', 'Oldest first', filter.sort)}</select>
   </label>
   <label class="diag-field">Rows
    <select data-diag-log-limit>${LOG_PAGE_SIZES.map(size => option(String(size), `${size} per page`, String(limit))).join('')}</select>
   </label>
  </div>
  <p class="diag-hint">Search is case-insensitive. An exact phrase replaces the word search; matches are highlighted in the results.</p>
  <div class="diag-filter-groups">
   <details class="diag-multi">
    <summary><span>Service</span><strong>${escape(selectedServices)}</strong></summary>
    <fieldset class="diag-multi-list"><legend class="diag-visually-hidden">Services</legend>${services.map(service => `<label class="diag-check"><input type="checkbox" name="service" value="${escape(service.id)}" ${filter.services.includes(service.id) ? 'checked' : ''}> ${escape(service.label)}</label>`).join('')}</fieldset>
   </details>
   <details class="diag-multi">
    <summary><span>Severity</span><strong>${escape(selectedSeverities)}</strong></summary>
    <fieldset class="diag-multi-list"><legend class="diag-visually-hidden">Severities</legend>${LOG_SEVERITIES.map(severity => `<label class="diag-check diag-tone-${severityMeta(severity).tone}"><input type="checkbox" name="severity" value="${severity}" ${filter.severities.includes(severity) ? 'checked' : ''}> ${escape(severityMeta(severity).label)}</label>`).join('')}</fieldset>
   </details>
  </div>
  <div class="diag-filter-actions">
   <button type="submit" class="refresh-discord-button">Apply filters</button>
   <button type="button" class="diag-secondary" data-diag-action="reset-log-filters">Clear all filters</button>
   <p class="diag-filter-summary">${escape(describeLogFilter(filter))}</p>
  </div>
  <details class="diag-advanced">
   <summary>More filters (instance, host, version, correlation ID, custom range)</summary>
   <div class="diag-advanced-grid">
    <label class="diag-field">Custom from<input type="datetime-local" name="from" value="${escape(filter.from)}"></label>
    <label class="diag-field">Custom to<input type="datetime-local" name="to" value="${escape(filter.to)}"></label>
    <label class="diag-field">Service instance<select name="instanceId"><option value="">Any instance</option>${list(filterValues?.instances).map(value => option(value, value, filter.instanceId)).join('')}</select></label>
    <label class="diag-field">Hostname<select name="hostname"><option value="">Any host</option>${list(filterValues?.hostnames).map(value => option(value, value, filter.hostname)).join('')}</select></label>
    <label class="diag-field">Application version<select name="version"><option value="">Any version</option>${list(filterValues?.versions).map(value => option(value, value, filter.version)).join('')}</select></label>
    <label class="diag-field">Correlation ID<input name="correlationId" maxlength="128" value="${escape(filter.correlationId)}" placeholder="Exact correlation ID"></label>
   </div>
   <p class="diag-hint">A custom range replaces the quick range when either date is set. The retained window is bounded by the deployment's retention settings.</p>
  </details>
 </form>`;
}

function renderLogDetailBody(row, filter) {
 const metadata = row.metadata && typeof row.metadata === 'object' ? JSON.stringify(row.metadata, null, 2) : '';
 const received = Date.parse(String(row.receivedAt || ''));
 const around = target => Number.isFinite(received)
  ? { ...target, period: 'custom', from: new Date(received - 5 * 60000).toISOString(), to: new Date(received + 5 * 60000).toISOString() }
  : target;
 const correlationLink = around({ correlationId: row.correlationId, severities: [] });
 return `<div class="diag-log-detail">
  <dl class="diag-detail-grid">
   <div><dt>Received</dt><dd>${escape(formatClock(row.receivedAt))}</dd></div>
   <div><dt>Occurred</dt><dd>${escape(formatClock(row.occurredAt))}</dd></div>
   <div><dt>Service</dt><dd>${escape(serviceLabel(row.service))}</dd></div>
   <div><dt>Instance</dt><dd>${escape(row.instanceId || '—')}</dd></div>
   <div><dt>Host</dt><dd>${escape(row.hostname || '—')}</dd></div>
   <div><dt>Version</dt><dd>${escape(row.version ? `v${row.version}` : '—')}</dd></div>
   <div><dt>Correlation ID</dt><dd>${escape(row.correlationId || '—')}</dd></div>
   <div><dt>Event ID</dt><dd>${escape(row.id || '—')}</dd></div>
  </dl>
  <h4>Message</h4><pre class="diag-log-full">${highlightLogText(row.message, filter)}</pre>
  ${row.stack ? `<h4>Stack trace</h4><pre class="diag-log-stack">${highlightLogText(row.stack, filter)}</pre>` : ''}
  ${metadata ? `<h4>Metadata</h4><pre class="diag-log-stack">${escape(metadata)}</pre>` : ''}
  <div class="diag-log-entry-actions">
   <button type="button" class="diag-link" data-diag-action="copy-log" data-row="${escape(row.rowId)}">Copy entry</button>
   ${row.correlationId ? `<button type="button" class="diag-link" data-diag-action="open-logs" data-correlation-id="${escape(row.correlationId)}" data-period="${escape(correlationLink.period)}" data-from="${escape(correlationLink.from || '')}" data-to="${escape(correlationLink.to || '')}">All entries with this correlation ID</button>` : ''}
   <button type="button" class="diag-link" data-diag-action="open-health" data-service="${escape(row.service)}">View service health</button>
  </div>
 </div>`;
}

function renderLogDetail(row, filter) {
 return `<td colspan="6">${renderLogDetailBody(row, filter)}</td>`;
}

function selectionBox(row, selected, label = 'Select entry') {
 return `<input type="checkbox" class="diag-select" data-diag-select-row data-row="${escape(row.rowId)}" ${selected.has(Number(row.rowId)) ? 'checked' : ''} aria-label="${escape(label)}">`;
}

function renderLogTable(rows, { filter, expanded, selected, monospace, now = Date.now() }) {
 return `<div class="diag-table-shell"><table class="diag-table diag-log-table">
  <thead><tr>
   <th scope="col" class="diag-select-col"><input type="checkbox" class="diag-select" data-diag-select-all ${rows.length && rows.every(row => selected.has(Number(row.rowId))) ? 'checked' : ''} aria-label="Select all loaded entries"></th>
   <th scope="col">Received</th><th scope="col">Severity</th><th scope="col">Service</th><th scope="col">Message</th><th scope="col">Instance</th>
  </tr></thead>
  <tbody>${rows.map(row => {
   const isOpen = expanded.has(Number(row.rowId));
   const isSelected = selected.has(Number(row.rowId));
   const id = `diag-log-${row.rowId}`;
   return `<tr class="diag-log-row diag-tone-${severityMeta(row.severity).tone}${isOpen ? ' is-open' : ''}${isSelected ? ' is-selected' : ''}">
    <td class="diag-select-cell">${selectionBox(row, selected)}</td>
    <td class="diag-log-time"><button type="button" class="diag-log-toggle" data-diag-action="toggle-log" data-row="${escape(row.rowId)}" aria-expanded="${isOpen}" aria-controls="${id}">${chevron}<time datetime="${escape(row.receivedAt || '')}" title="${escape(formatClock(row.receivedAt))}">${escape(formatRelative(row.receivedAt, now))}</time></button></td>
    <td>${severityBadge(row.severity)}</td>
    <td>${escape(serviceLabel(row.service))}</td>
    <td class="diag-log-message${monospace ? ' is-monospace' : ''}"><span class="diag-log-text">${highlightLogText(row.message, filter)}</span> <button type="button" class="diag-link diag-row-copy" data-diag-action="copy-log" data-row="${escape(row.rowId)}" title="Copy this log entry">Copy</button></td>
    <td>${escape(row.instanceId || '—')}</td>
   </tr>${isOpen ? `<tr class="diag-log-detail-row" id="${id}">${renderLogDetail(row, filter)}</tr>` : ''}`;
  }).join('')}</tbody></table></div>`;
}

function renderLogConsole(rows, { filter, expanded, selected, monospace }) {
 return `<ol class="diag-console" aria-label="System log entries">
  ${rows.map(row => {
   const isOpen = expanded.has(Number(row.rowId));
   const isSelected = selected.has(Number(row.rowId));
   const id = `diag-console-${row.rowId}`;
   return `<li class="diag-console-entry diag-tone-${severityMeta(row.severity).tone}${isSelected ? ' is-selected' : ''}" id="${id}">
    <div class="diag-console-head">
     ${selectionBox(row, selected)}
     <button type="button" class="diag-console-toggle" data-diag-action="toggle-log" data-row="${escape(row.rowId)}" aria-expanded="${isOpen}" aria-controls="${id}-detail">
      <time datetime="${escape(row.receivedAt || '')}">${escape(formatClock(row.receivedAt))}</time>
      ${severityBadge(row.severity)}
      <span class="diag-console-service">${escape(serviceLabel(row.service))}</span>
      ${row.instanceId ? `<small>${escape(row.instanceId)}</small>` : ''}
      ${chevron}
     </button>
     <button type="button" class="diag-link" data-diag-action="copy-log" data-row="${escape(row.rowId)}">Copy</button>
    </div>
    <pre class="diag-console-message${monospace ? ' is-monospace' : ''}">${highlightLogText(row.message, filter)}</pre>
    ${isOpen ? `<div class="diag-console-detail" id="${id}-detail">${renderLogDetailBody(row, filter)}</div>` : ''}
   </li>`;
  }).join('')}
 </ol>`;
}

export function renderSystemLogs(view = {}) {
 const {
  filter = emptyLogFilter(), rows = [], pagination = null, stats = null, statsError = '',
  loading = false, error = '', accessDenied = false, accessMessage = '', expanded = new Set(),
  live = false, connected = true, autoRefresh = false, lastUpdated = 0, now = Date.now(),
  exporting = false, exportMessage = '', exportError = '', filterValues = null, limit = 50,
  liveCount = 0, liveError = '', mode = 'history', viewStyle = 'table', paused = false,
  following = true, autoScroll = true, monospace = false, selected = new Set(),
  copyMessage = '', copyError = '', retentionNote = '', streamGap = false
 } = view;
 if (accessDenied) return `<div class="system-diagnostics" data-system-diagnostics data-diag-section="logs">${renderAccessDenied({ accessMessage, section: 'logs' })}</div>`;
 const activeMode = LOG_MODES.includes(mode) ? mode : 'history';
 const activeView = LOG_VIEWS.includes(viewStyle) ? viewStyle : 'table';
 const fresh = freshness({ lastUpdated, connected, live, autoRefresh, now });
 const totals = severityTotals(stats?.bySeverity);
 const total = Number(pagination?.total ?? stats?.total ?? 0);
 const countedTotal = Number(stats?.total ?? total);
 const page = Math.max(1, Number(pagination?.page) || 1);
 const pageSize = Math.max(1, Number(pagination?.limit) || limit);
 const totalPages = Math.max(1, Math.ceil(total / pageSize));
 const pages = Math.min(totalPages, Math.max(1, Number(pagination?.maxPage) || totalPages));
 const serviceStats = list(stats?.byService);
 const selectedCount = selected.size;
 const activeSeverity = filter.severities.length === 1 ? filter.severities[0] : '';
 const liveLabel = activeMode !== 'live' ? 'Historical mode' : paused ? 'Live paused' : connected ? 'Live mode' : 'Live disconnected';
 const showPill = activeMode === 'live' && liveCount > 0 && (paused || !following);
 const resultRows = list(rows);
 const emptyText = activeMode === 'live' ? 'Waiting for matching live entries' : 'No log entries match these filters';
 return `<div class="system-diagnostics" data-system-diagnostics data-diag-section="logs" data-log-mode="${activeMode}" data-log-view="${activeView}">
  <section class="diag-banner diag-tone-${fresh.tone}" aria-live="polite">
   <div class="diag-banner-main">
    <span class="diag-hero-glyph" aria-hidden="true">▤</span>
    <div><h3>${total ? `${count(total)} matching ${total === 1 ? 'entry' : 'entries'}` : 'System logs'}</h3>
     <p>${escape(describeLogFilter(filter))}</p>
     <p class="diag-banner-meta"><span class="diag-freshness diag-tone-${fresh.tone}">${escape(fresh.label)}</span> ${escape(fresh.detail)} · ${escape(liveLabel)}${liveCount ? ` · ${count(liveCount)} new ${liveCount === 1 ? 'entry' : 'entries'}` : ''}</p>
    </div>
   </div>
   <div class="diag-banner-actions">
    ${activeMode === 'live' ? `<button type="button" class="diag-secondary" data-diag-action="toggle-pause">${paused ? 'Resume live' : 'Pause live'}</button>` : ''}
    ${activeMode === 'history' ? `<label class="diag-check"><input type="checkbox" data-diag-auto-logs ${autoRefresh ? 'checked' : ''}> Automatic refresh</label>` : ''}
    <button type="button" class="refresh-discord-button" data-diag-action="refresh-logs" ${loading ? 'disabled' : ''}>${loading ? 'Refreshing…' : 'Refresh'}</button>
   </div>
  </section>
  ${liveError ? `<p class="diag-warning" role="status">${escape(liveError)}</p>` : ''}
  ${activeMode === 'live' && streamGap ? '<p class="diag-warning" role="status">Some entries were skipped in the live feed. Switch to Historical with the same filters to find stored entries.</p>' : ''}
  ${!connected ? '<p class="diag-warning" role="status">The GuildSync websocket is disconnected. Filters and downloaded rows use the last known connection; live mode reconnects and fills the gap when the socket returns.</p>' : ''}
  ${error ? `<div class="diag-banner diag-banner-error" role="status"><strong>Log request failed.</strong> ${escape(error)}${resultRows.length ? ' Showing the last loaded rows.' : ''} <button type="button" class="diag-link" data-diag-action="refresh-logs">Retry</button></div>` : ''}
  ${exportMessage ? `<p class="diag-success" role="status">${escape(exportMessage)}</p>` : ''}
  ${exportError ? `<p class="diag-error" role="status">${escape(exportError)}</p>` : ''}
  ${copyMessage ? `<p class="diag-success" role="status">${escape(copyMessage)}</p>` : ''}
  ${copyError ? `<p class="diag-error" role="status">${escape(copyError)}</p>` : ''}
  ${retentionNote ? `<p class="diag-warning" role="status">${escape(retentionNote)}</p>` : ''}
  ${renderLogFilters(filter, filterValues, limit, { mode: activeMode, view: activeView, autoScroll, monospace })}
  <section class="diag-log-counters" aria-label="Matching log entry counts">
   <div class="diag-log-stats">
    <button type="button" class="diag-log-count${filter.severities.length ? '' : ' is-active'}" data-diag-action="filter-severity" data-severity="" aria-pressed="${filter.severities.length ? 'false' : 'true'}"><span>Matching entries</span><strong>${count(countedTotal)}</strong></button>
    ${LOG_SEVERITIES.map(severity => `<button type="button" class="diag-log-count diag-tone-${severityMeta(severity).tone}${activeSeverity === severity ? ' is-active' : ''}" data-diag-action="filter-severity" data-severity="${severity}" aria-pressed="${activeSeverity === severity}"><span>${escape(severityMeta(severity).label)}</span><strong>${count(totals[severity])}</strong></button>`).join('')}
   </div>
   <p class="diag-note">Counters apply the current search, service and time filters; severity counters ignore the severity selection so they stay useful for switching levels.</p>
  </section>
  ${statsError ? `<p class="diag-error" role="status">${escape(statsError)}</p>` : ''}
  ${serviceStats.length ? `<p class="diag-note">Matching services: ${serviceStats.map(row => `${escape(serviceLabel(row.service))} ${count(row.count)}`).join(' · ')}</p>` : ''}
  <div class="diag-log-toolbar">
   <div class="diag-copy-actions">
    <button type="button" class="diag-secondary" data-diag-action="copy-selected" ${selectedCount ? '' : 'disabled'}>Copy selected${selectedCount ? ` (${count(selectedCount)})` : ''}</button>
    <button type="button" class="diag-secondary" data-diag-action="copy-results" ${loading || (!total && !resultRows.length) ? 'disabled' : ''}>Copy filtered results</button>
    <span class="diag-download-group" role="group" aria-label="Download filtered logs"><span>Download</span>
     <button type="button" class="diag-secondary" data-diag-action="download-logs" data-format="csv" ${exporting || (!total && !resultRows.length) ? 'disabled' : ''}>CSV</button>
     <button type="button" class="diag-secondary" data-diag-action="download-logs" data-format="text" ${exporting || (!total && !resultRows.length) ? 'disabled' : ''}>Text</button>
     <button type="button" class="diag-secondary" data-diag-action="download-logs" data-format="json" ${exporting || (!total && !resultRows.length) ? 'disabled' : ''}>JSON</button>
    </span>
   </div>
   <span class="diag-toolbar-note">${activeMode === 'live' ? (paused ? 'Live updates are paused; resume to stream new matches.' : 'New matching entries stream in automatically.') : 'Showing one page of stored entries; use Table or Console for a different layout.'}</span>
  </div>
  ${showPill ? `<button type="button" class="diag-new-entries" data-diag-action="follow-live"><span aria-hidden="true">↓</span> ${count(liveCount)} new ${liveCount === 1 ? 'entry' : 'entries'} · ${paused ? 'Resume and jump to latest' : 'Jump to latest'}</button>` : ''}
  <section class="diag-log-results" aria-busy="${loading}" aria-label="System log entries">
   ${resultRows.length
    ? activeView === 'console'
     ? renderLogConsole(resultRows, { filter, expanded, selected, monospace })
     : renderLogTable(resultRows, { filter, expanded, selected, monospace, now })
    : loading ? '<p class="diag-loading" role="status">Loading matching log entries…</p>'
    : `<div class="diag-empty-state"><h3>${escape(emptyText)}</h3><p>${escape(describeLogFilter(filter))}</p><button type="button" class="diag-secondary" data-diag-action="reset-log-filters">Clear all filters</button></div>`}
  </section>
  ${activeMode === 'live'
   ? `<p class="diag-pagination-note">Showing the latest ${count(resultRows.length)} matching ${resultRows.length === 1 ? 'entry' : 'entries'}${total ? ` of ${count(total)} in this window` : ''}${selectedCount ? ` · ${count(selectedCount)} selected` : ''}. Downloads include matching stored entries up to the connection's export limit.</p>`
   : `${totalPages > pages ? `<p class="diag-note" role="status">Showing up to ${count(pages)} pages. Narrow the time range or filters to browse the remaining matches.</p>` : ''}<nav class="diag-pagination" aria-label="System log pages">
   <span>${count(resultRows.length)} of ${count(total)} entries${selectedCount ? ` · ${count(selectedCount)} selected` : ''}</span>
   <div class="diag-pagination-controls">
    <button type="button" class="diag-secondary" data-diag-action="page-prev" ${page <= 1 || loading ? 'disabled' : ''}>Previous</button>
    <span>Page ${count(page)} of ${count(pages)}</span>
    <button type="button" class="diag-secondary" data-diag-action="page-next" ${page >= pages || loading ? 'disabled' : ''}>Next</button>
   </div>
  </nav>`}
 </div>`;
}

function saveCsv(content, filename) {
 try {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') return false;
  const type = /\.json$/i.test(filename || '') ? 'application/json;charset=utf-8' : /\.txt$/i.test(filename || '') ? 'text/plain;charset=utf-8' : 'text/csv;charset=utf-8';
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename || 'guildsync-system-logs.csv';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
  return true;
 } catch { return false; }
}

const permissionFailure = error => /system administrator|administrator access|system diagnostics|permission|not authorized|forbidden|access is required/i.test(String(error?.message || error || ''));

const copyToClipboard = async value => {
 if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
  await navigator.clipboard.writeText(String(value));
  return true;
 }
 if (typeof document === 'undefined') return false;
 const area = document.createElement('textarea');
 area.value = String(value);
 area.setAttribute('readonly', '');
 area.style.position = 'fixed';
 area.style.opacity = '0';
 document.body.append(area);
 area.select();
 const copied = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
 area.remove();
 return copied;
};

const formatBytes = value => {
 const bytes=Number(value);if(!Number.isFinite(bytes)||bytes<0)return '—';
 if(bytes<1024)return `${bytes} B`;
 if(bytes<1048576)return `${(bytes/1024).toFixed(1)} KiB`;
 if(bytes<1073741824)return `${(bytes/1048576).toFixed(1)} MiB`;
 return `${(bytes/1073741824).toFixed(2)} GiB`;
};
const diagnosticSource = setting => ({default:'Built-in default',environment:'.env',override:'GuildSync override'}[setting.sourceKind] || setting.source || 'Built-in default');
const diagnosticValue = setting => {
 if(setting.type==='boolean')return setting.value===true?'Enabled':'Disabled';
 return setting.value===undefined||setting.value===null||setting.value===''?'Not set':String(setting.value);
};

function renderDiagnosticSetting(setting = {}) {
 const value=setting.value, key=escape(setting.key);
 let input;
 if(setting.type==='boolean')input=`<select id="diag-${key}" data-diag-setting="${key}"><option value="true" ${value===true?'selected':''}>Enabled</option><option value="false" ${value!==true?'selected':''}>Disabled</option></select>`;
 else if(setting.type==='select')input=`<select id="diag-${key}" data-diag-setting="${key}">${list(setting.options).map(option=>`<option value="${escape(option)}" ${String(option)===String(value)?'selected':''}>${escape(option)}</option>`).join('')}</select>`;
 else input=`<input id="diag-${key}" data-diag-setting="${key}" type="number" min="${escape(setting.min ?? '')}" max="${escape(setting.max ?? '')}" step="1" value="${escape(value)}" />`;
 return `<div class="diagnostics-setting" role="group" aria-labelledby="diag-label-${key}">
  <div class="diagnostics-setting-header"><label id="diag-label-${key}" for="diag-${key}">${escape(setting.label)}</label><span class="diagnostics-setting-badges">
   <span class="diagnostics-source diagnostics-source-${escape(setting.sourceKind||'default')}">${escape(diagnosticSource(setting))}</span>
   <span class="diagnostics-apply ${setting.restartRequired?'is-restart':'is-live'}">${setting.restartRequired?'Restart required':'Applies live'}</span></span></div>
  <small class="diagnostics-env">.env: <code>${key}</code> · default: ${escape(diagnosticValue({...setting,value:setting.defaultValue}))}</small>
  <p class="diagnostics-help" id="diag-help-${key}">${escape(setting.help||'')}</p>
  <div class="diagnostics-value"><span>Effective value</span>${input}</div>
  ${setting.applyNote?`<small class="diagnostics-note">${escape(setting.applyNote)}</small>`:''}
 </div>`;
}

export function renderSystemDiagnosticsSettings(view = {}) {
 const settings=list(view.settings),groups=['Logging','Health monitoring'].filter(group=>settings.some(setting=>setting.section===group));
 const stats=view.stats||{},fallback=stats.fallback||{},audit=list(view.audit);
 const confirm=view.confirm;
 const stat=(label,value,note='')=>`<div class="diagnostics-stat"><span>${escape(label)}</span><strong>${escape(value)}</strong>${note?`<small>${escape(note)}</small>`:''}</div>`;
 return `<div class="system-diagnostics-settings" data-system-diagnostics-settings>
  <article class="report-option-card diagnostics-card"><div class="report-option-copy">
   <h3>System Diagnostics Settings</h3>
   <p>Routine logging and health monitoring controls, stored with GuildSync's administrator configuration. Built-in defaults come from the server's <code>.env</code> at startup; saved administrator overrides take effect live and are recorded in the audit log.</p>
   <p class="configuration-readonly-notice">${view.accessDenied?'Read-only. System administrator access is required to change these settings.':'Settings marked <strong>Applies live</strong> need no service restart. The Discord bot receives logging and health changes over its authenticated connection and applies them without a restart.'}</p>
   ${view.error?`<p class="diagnostics-error" role="alert">${escape(view.error)}</p>`:''}
   ${view.message?`<p class="diagnostics-success" role="status">${escape(view.message)}</p>`:''}
   ${view.loading&&!settings.length?'<p>Loading diagnostic settings...</p>':''}
   ${!settings.length&&!view.loading?`<button type="button" data-diag-action="refresh-diagnostics">Load diagnostic settings</button>`:`
   <form data-diag-settings-form>
    ${groups.map(group=>`<section class="diagnostics-group" aria-labelledby="diag-group-${escape(group.replace(/\s+/g,'-'))}"><h4 id="diag-group-${escape(group.replace(/\s+/g,'-'))}">${escape(group)}</h4>
     <div class="diagnostics-settings-grid">${settings.filter(setting=>setting.section===group).map(renderDiagnosticSetting).join('')}</div></section>`).join('')}
    <div class="configuration-actions diagnostics-actions"><button type="button" data-diag-action="save-diagnostics" ${view.saving||view.accessDenied?'disabled':''}>${view.saving?'Saving...':'Save diagnostic settings'}</button><button type="button" data-diag-action="refresh-diagnostics" ${view.saving?'disabled':''}>Discard edits and reload</button></div>
   </form>`}
  </div></article>
  <article class="report-option-card diagnostics-card"><div class="report-option-copy"><div class="diagnostics-card-heading"><h3>Storage and collection</h3><button type="button" data-diag-action="refresh-diagnostics">Refresh statistics</button></div>
   <div class="diagnostics-stats">
    ${stat('Stored entries',count(stats.storedEntries ?? 0))}
    ${stat('Oldest entry',stats.oldestEntry?formatClock(stats.oldestEntry):'None')}
    ${stat('Newest entry',stats.newestEntry?formatClock(stats.newestEntry):'None')}
    ${stat('Database storage',stats.databaseBytes===null||stats.databaseBytes===undefined?'Not reported':formatBytes(stats.databaseBytes),stats.databaseAvailable===false?'Database unavailable':'Approximate table size')}
    ${stat('Pending queue',count(stats.pendingQueue ?? 0),stats.pendingQueueBytes?formatBytes(stats.pendingQueueBytes):'')}
    ${stat('Dropped entries',count(stats.droppedEntries ?? 0))}
    ${stat('Failed writes',count(stats.failedWrites ?? 0))}
    ${stat('Last successful flush',stats.lastSuccessfulFlush?formatClock(stats.lastSuccessfulFlush):'None')}
    ${stat('Fallback storage',fallback.enabled===false?'Disabled':fallback.available===false?'Unavailable':`${count(fallback.files ?? 0)} files · ${formatBytes(fallback.bytes)}`,fallback.oldest?`Oldest ${formatClock(fallback.oldest)}`:'')}
    ${stat('Last retention cleanup',stats.lastRetentionCleanup?formatClock(stats.lastRetentionCleanup):'Not yet run',stats.lastRetentionDeleted?`${count(stats.lastRetentionDeleted)} removed last pass`:'')}
   </div>
   ${fallback.error?`<p class="diagnostics-error">Fallback storage: ${escape(fallback.error)}</p>`:''}
   ${stats.lastFailure?`<p class="diagnostics-error">Last log failure: ${escape(stats.lastFailure)}</p>`:''}
  </div></article>
  <article class="report-option-card diagnostics-card"><div class="report-option-copy"><h3>Administrative actions</h3>
   <p>Export before a cleanup so retained records can be recovered outside the database. Destructive actions require a second confirmation and are recorded in the audit log; ordinary log retention never removes audit records.</p>
   <div class="diagnostics-action-row"><button type="button" data-diag-action="export-before" ${view.exportBusy?'disabled':''}>${view.exportBusy?'Preparing export...':'Export logs'}</button><label>Cutoff date <input type="date" data-diag-delete-date value="${escape(view.deleteDate||'')}" /></label><button type="button" class="diagnostics-danger" data-diag-action="request-delete">Delete logs older than date</button></div>
   <div class="diagnostics-action-row"><button type="button" data-diag-action="request-cleanup">Run retention cleanup</button><button type="button" data-diag-action="request-reset" class="diagnostics-danger">Reset diagnostic statistics</button><button type="button" data-diag-action="export-before-date">Export logs before cutoff</button></div>
   ${view.actionMessage?`<p class="diagnostics-success" role="status">${escape(view.actionMessage)}</p>`:''}
   ${view.actionError?`<p class="diagnostics-error" role="alert">${escape(view.actionError)}</p>`:''}
   ${confirm?`<div class="diagnostics-confirm" role="alertdialog" aria-label="Confirm diagnostic action"><p><strong>Confirm ${escape(confirm.label)}?</strong> This cannot be undone from the log viewer${confirm.date?` for entries before ${escape(confirm.date)}`:''}.</p><div class="diagnostics-action-row"><button type="button" class="diagnostics-danger" data-diag-action="confirm-destructive">Yes, ${escape(confirm.label.toLowerCase())}</button><button type="button" data-diag-action="cancel-destructive">Cancel</button></div></div>`:''}
  </div></article>
  <article class="report-option-card diagnostics-card"><div class="report-option-copy"><h3>Recent audit records</h3><p>Settings changes and destructive diagnostic actions are retained separately from log cleanups.</p>
   ${audit.length?`<div class="diagnostics-audit">${audit.map(entry=>`<div class="diagnostics-audit-row"><span>${escape(entry.action)}</span><small>${escape(entry.createdAt?formatClock(entry.createdAt):'')} · ${escape(entry.actorId||'unknown')}</small>${entry.details?.key?`<code>${escape(entry.details.key)}</code>`:''}</div>`).join('')}</div>`:'<p class="configuration-readonly-notice">No diagnostic audit records yet.</p>'}
  </div></article>
 </div>`;
}

export function createSystemDiagnosticsPanel({
 request, getSessionKey = () => 'default', canAccess = () => false, now = Date.now,
 onChange = () => {}, download = saveCsv, copy = copyToClipboard, storage,
 schedule = (work, delay) => (typeof setInterval === 'function' ? setInterval(work, delay) : null),
 cancel = timer => { if (timer && typeof clearInterval === 'function') clearInterval(timer); }
} = {}) {
 let section = 'overview';
 let active = false;
 let sessionKey = getSessionKey();
 let generation = 0;
 const preferences = readLogPreferences(storage);
 const timers = { health: null, logs: null };
 const wired = new WeakSet();
 const scrollBound = new WeakSet();
 let health, logs;

 const freshHealth = () => ({
  summary: null, loading: false, error: '', errors: {}, accessDenied: false, accessMessage: '',
  period: '24h', stateFilter: '', snapshotRevision: 0, series: [], seriesError: '', transitions: [], transitionsError: '',
  recentErrors: [], recentErrorsError: '', expanded: new Set(), details: new Map(),
  lastUpdated: 0, live: true, subscribed: false, liveError: '', connected: true, autoRefresh: true
 });
 const freshLogs = () => ({
  filter: { ...emptyLogFilter(), sort: preferences.sort }, rows: [], pagination: null, stats: null, statsError: '',
  loading: false, error: '', accessDenied: false, accessMessage: '', expanded: new Set(), selected: new Set(),
  limit: preferences.limit, live: preferences.mode === 'live', mode: preferences.mode, viewStyle: preferences.view,
  subscribed: false, subscribedQuery: '', paused: false, following: true, autoScroll: preferences.autoScroll, monospace: preferences.monospace,
  liveCount: 0, liveError: '', streamGap: false, exportBusy: false, exportMessage: '', exportError: '', copyMessage: '', copyError: '',
  filterValues: null, lastUpdated: 0, connected: true, autoRefresh: false, lastRowId: 0, retentionNote: ''
 });
 const freshDiagnostics=()=>({settings:[],revision:0,stats:null,audit:[],loading:false,error:'',message:'',saving:false,accessDenied:false,
  exportBusy:false,deleteDate:'',confirm:null,actionMessage:'',actionError:'',lastUpdated:0});
 health = freshHealth();
 logs = freshLogs();
 let diagnostics = freshDiagnostics();

 const permissionMessage = error => String(error?.message || error || 'System administrator access is required.');
 const markDenied = (error, target) => {
  if (!permissionFailure(error)) return false;
  target.accessDenied = true;
  target.accessMessage = permissionMessage(error);
  // A refused identity must not keep polling: each failed load re-rendered, and the
  // render asked for the same data again, which froze the page for admins outside
  // the deployment allowlist. Reconnect or an account change clears the state.
  if (target === health) stopTimer('health');
  if (target === logs) stopTimer('logs');
  return true;
 };
 const ensureSession = () => {
  const key = getSessionKey();
  if (key === sessionKey) return key;
  sessionKey = key;
  generation += 1;
  stopTimer('health');
  stopTimer('logs');
  health = { ...freshHealth(), connected: health.connected };
  logs = { ...freshLogs(), connected: logs.connected };
  diagnostics = freshDiagnostics();
  if (!canAccess()) section = 'overview';
  return key;
 };
 function stopTimer(kind) {
  cancel(timers[kind]);
  timers[kind] = null;
 }
 const stopTimers = () => { stopTimer('health'); stopTimer('logs'); };
 const connected = () => health.connected;

 const savePreferences = () => saveLogPreferences(storage, {
  mode: logs.mode, view: logs.viewStyle, sort: logs.filter.sort,
  limit: logs.limit, autoScroll: logs.autoScroll, monospace: logs.monospace
 });

 const byReceived = (left, right) => {
  const a = Date.parse(left.receivedAt || left.occurredAt || '') || 0;
  const b = Date.parse(right.receivedAt || right.occurredAt || '') || 0;
  return a - b || (Number(left.rowId) || 0) - (Number(right.rowId) || 0);
 };

 // Live batches and reconnect catch-up share one merge so a row can never be
 // inserted twice, and old rows fall away without changing the sort order.
 function mergeLiveRows(incoming, { countNew = false } = {}) {
  const existing = new Set(logs.rows.map(row => Number(row.rowId)));
  const fresh = list(incoming).filter(row => {
   const id = Number(row?.rowId);
   if (!Number.isSafeInteger(id) || id <= 0 || existing.has(id)) return false;
   existing.add(id); return true;
  });
  if (!fresh.length) return 0;
  const combined = [...logs.rows, ...fresh].sort(byReceived);
  logs.rows = combined.slice(-500);
  logs.lastRowId = logs.rows.reduce((max, row) => Math.max(max, Number(row.rowId) || 0), logs.lastRowId);
  if (countNew && (!logs.following || !logs.autoScroll || logs.paused)) logs.liveCount += fresh.length;
  return fresh.length;
 }

 function logScrollHost() {
  if (typeof document === 'undefined') return null;
  return document.querySelector('.reports-scroll-area');
 }

 function atNewest(host) {
  if (!host) return true;
  if (logs.filter.sort === 'asc') return host.scrollHeight - host.scrollTop - host.clientHeight < 96;
  return host.scrollTop < 96;
 }

 function scrollToNewest() {
  const host = logScrollHost();
  if (!host) return;
  host.scrollTop = logs.filter.sort === 'asc' ? host.scrollHeight : 0;
 }

 async function catchUpLive() {
  if (logs.mode !== 'live' || logs.paused || !logs.lastRowId || !connected()) return 0;
  let after = logs.lastRowId, added = 0;
  for (let round = 0; round < 10; round += 1) {
   const query = { ...buildLogQuery(logs.filter, { page: 1, limit: 200 }), sort: 'asc', afterRowId: after };
   const response = await request('guildsync:request-system-logs', query);
   if (!response?.ok) throw Error(response?.message || 'Missed live entries could not be recovered.');
   const batch = list(response.logs);
   added += mergeLiveRows(batch);
   const next = batch.reduce((max, row) => Math.max(max, Number(row.rowId) || 0), after);
   if (batch.length < 200 || next <= after || response.pagination?.hasMore === false) break;
   if (round === 9) logs.streamGap = true;
   after = next;
  }
  return added;
 }

 async function unsubscribe(kind) {
  try {
   if (kind === 'health' && health.subscribed) await request('guildsync:unsubscribe-system-health', {});
   if (kind === 'logs' && logs.subscribed) await request('guildsync:unsubscribe-system-logs', {});
  } catch { /* A disconnected socket has nothing left to unsubscribe. */ }
  if (kind === 'health') health.subscribed = false;
  if (kind === 'logs') { logs.subscribed = false; logs.subscribedQuery = ''; }
 }

 async function syncHealthSubscription() {
  if (!health.live || !active || section !== 'health' || !connected() || !canAccess()) { await unsubscribe('health'); return; }
  if (health.subscribed) return;
  try {
   const response = await request('guildsync:subscribe-system-health', {});
   if (!response?.ok || !response.subscription) throw Error(response?.message || 'Live health updates are unavailable.');
   health.subscribed = true;
   health.liveError = '';
  } catch (error) {
   health.subscribed = false;
   health.liveError = permissionMessage(error);
   markDenied(error, health);
  }
 }

 async function syncLogSubscription() {
  if (!logs.live || !active || section !== 'logs' || !connected() || !canAccess()) { await unsubscribe('logs'); return; }
  const query = buildLogQuery(logs.filter, { page: 1, limit: 1 });
  // A live subscription follows new rows; a fixed time window would stop
  // matching as soon as it elapsed, so the historical range stays on the load.
  delete query.period;
  delete query.from;
  delete query.to;
  const key = JSON.stringify(query);
  // A filter change must replace the server-side subscription, not reuse the old one.
  if (logs.subscribed && logs.subscribedQuery !== key) await unsubscribe('logs');
  if (logs.subscribed) return;
  try {
   const response = await request('guildsync:subscribe-system-logs', query);
   if (!response?.ok || !response.subscription) throw Error(response?.message || 'Live log streaming is unavailable.');
   logs.subscribed = true;
   logs.subscribedQuery = key;
   logs.liveError = '';
  } catch (error) {
   logs.subscribed = false;
   logs.liveError = permissionMessage(error);
   markDenied(error, logs);
  }
 }

 function startHealthTimer() {
  stopTimer('health');
  if (!active || section !== 'health' || !health.autoRefresh || !canAccess()) return;
  timers.health = schedule(() => {
   if (!active || section !== 'health') return;
   if (typeof document !== 'undefined' && (document.hidden || document.activeElement?.closest?.('[data-system-diagnostics]'))) return;
   void loadHealth({ quiet: true });
  }, HEALTH_REFRESH_MS);
 }
 function startLogsTimer() {
  stopTimer('logs');
  // Live mode has the socket subscription; polling would replace the buffered rows.
  if (!active || section !== 'logs' || logs.mode === 'live' || !logs.autoRefresh || !canAccess()) return;
  timers.logs = schedule(() => {
   if (!active || section !== 'logs') return;
   if (typeof document !== 'undefined' && (document.hidden || document.activeElement?.closest?.('[data-system-diagnostics]'))) return;
   void loadLogs({ quiet: true });
  }, LOGS_REFRESH_MS);
 }

 async function loadHealth({ quiet = false } = {}) {
  ensureSession();
  if (!canAccess()) {
   if (!health.accessDenied) {
    health.accessDenied = true;
    health.accessMessage = 'System administrator access is required to view system health.';
    onChange();
   }
   return false;
  }
  if (health.loading) return false;
  const current = generation;
  health.loading = true;
  health.error = '';
  health.errors = {};
  health.accessDenied = false;
  if (!quiet) onChange();
  const period = health.period;
  const query = filter => ({ period, ...filter });
  const [summary, series, transitions, recent] = await Promise.allSettled([
   request('guildsync:request-system-health-summary', { period }),
   request('guildsync:request-system-log-series', query({ severities: ['WARN', 'ERROR', 'FATAL'] })),
   request('guildsync:request-system-health-transitions', { limit: 20, since: new Date(now() - ({'1h':1,'24h':24,'7d':168,'30d':720}[health.period] || 24)*3600000).toISOString() }),
   request('guildsync:request-system-logs', query({ severities: ['ERROR', 'FATAL'], limit: 10, sort: 'desc' }))
  ]);
  if (current !== generation) return false;
  if (summary.status === 'fulfilled' && summary.value?.ok) {
   health.summary = summary.value;
   health.lastUpdated = now();
  } else {
   const reason = summary.status === 'rejected' ? summary.reason : Error(summary.value?.message || 'System health is unavailable.');
   health.error = permissionMessage(reason);
   markDenied(reason, health);
   health.errors.summary = health.error;
  }
  if (series.status === 'fulfilled' && series.value?.ok) health.series = list(series.value.points);
  else {
   health.seriesError = permissionMessage(series.status === 'rejected' ? series.reason : series.value?.message || 'The warning and error chart is unavailable.');
   health.errors.series = health.seriesError;
  }
  if (transitions.status === 'fulfilled' && transitions.value?.ok) health.transitions = list(transitions.value.transitions);
  else {
   health.transitionsError = permissionMessage(transitions.status === 'rejected' ? transitions.reason : transitions.value?.message || 'Health history is unavailable.');
   health.errors.transitions = health.transitionsError;
  }
  if (recent.status === 'fulfilled' && recent.value?.ok) health.recentErrors = list(recent.value.logs);
  else {
   health.recentErrorsError = permissionMessage(recent.status === 'rejected' ? recent.reason : recent.value?.message || 'Recent errors are unavailable.');
   health.errors.errors = health.recentErrorsError;
  }
  health.loading = false;
  onChange();
  for (const service of [...health.expanded]) void loadService(service, { quiet: true });
  return true;
 }

async function loadDiagnostics({quiet=false}={}){
 ensureSession();
 if(!canAccess()){if(!diagnostics.accessDenied){diagnostics.accessDenied=true;diagnostics.error='System administrator access is required to change diagnostic settings.';onChange();}return false;}
 if(diagnostics.loading)return false;
 diagnostics.loading=true;diagnostics.error='';
 if(!quiet)onChange();
 try{
  const response=await request('guildsync:request-system-diagnostics-settings',{});
  if(!response?.ok)throw Error(response?.message||'Diagnostic settings are unavailable.');
  diagnostics.settings=list(response.settings);diagnostics.revision=Number(response.revision)||0;diagnostics.stats=response.stats||null;diagnostics.audit=list(response.audit);
  diagnostics.accessDenied=false;diagnostics.lastUpdated=now();
 }catch(error){
  diagnostics.error=permissionMessage(error);
  if(permissionFailure(error))diagnostics.accessDenied=true;
 }finally{diagnostics.loading=false;onChange();}
 return true;
}

const diagnosticFormChanges=()=>{
 if(typeof document==='undefined')return {};
 const changes={};
 for(const input of document.querySelectorAll('[data-diag-setting]')){
  const setting=diagnostics.settings.find(item=>item.key===input.dataset.diagSetting);if(!setting)continue;
  let value=input.value;
  if(setting.type==='boolean')value=value==='true';
  else if(setting.type==='number')value=Number(value);
  if(String(value)!==String(setting.value))changes[setting.key]=value;
 }
 return changes;
};

const applyDiagnosticsSnapshot=response=>{
 diagnostics.settings=list(response.settings);diagnostics.revision=Number(response.revision)||diagnostics.revision;
 diagnostics.stats=response.stats||diagnostics.stats;diagnostics.audit=list(response.audit);diagnostics.lastUpdated=now();
};

async function saveDiagnostics(){
 if(!canAccess()||diagnostics.saving)return false;
 const changes=diagnosticFormChanges();
 diagnostics.message='';diagnostics.error='';
 if(!Object.keys(changes).length){diagnostics.message='No diagnostic settings changed.';onChange();return false;}
 diagnostics.saving=true;onChange();
 try{
  const response=await request('guildsync:save-system-diagnostics-settings',{revision:diagnostics.revision,changes});
  if(!response?.ok)throw Error(response?.message||'Diagnostic settings could not be saved.');
  applyDiagnosticsSnapshot(response);diagnostics.message='Diagnostic settings saved and applied.';
 }catch(error){diagnostics.error=permissionMessage(error);if(permissionFailure(error))diagnostics.accessDenied=true;}
 finally{diagnostics.saving=false;onChange();}
 return true;
}

const confirmLabel={cleanup:'Run retention cleanup',delete:'Delete logs older than the selected date',reset:'Reset diagnostic statistics'};
function askDestructive(action){
 if(action==='delete'){
  const date=typeof document==='undefined'?'':document.querySelector('[data-diag-delete-date]')?.value||'';
  if(!date){diagnostics.actionError='Choose a cutoff date before deleting logs.';onChange();return;}
  diagnostics.deleteDate=date;diagnostics.confirm={action:'delete',label:confirmLabel.delete,date};
 }else diagnostics.confirm={action,label:confirmLabel[action]};
 diagnostics.actionError='';onChange();
}

async function confirmDestructive(){
 const pending=diagnostics.confirm;if(!pending)return false;
 diagnostics.confirm=null;diagnostics.actionMessage='';diagnostics.actionError='';diagnostics.saving=true;onChange();
 try{
  const event=pending.action==='cleanup'?'guildsync:run-system-log-cleanup':pending.action==='delete'?'guildsync:delete-system-logs-before':'guildsync:reset-system-diagnostics-stats';
  const payload=pending.action==='delete'?{confirm:true,date:diagnostics.deleteDate}:{confirm:true};
  const response=await request(event,payload);
  if(!response?.ok)throw Error(response?.message||'The diagnostic action failed.');
  applyDiagnosticsSnapshot(response);
  diagnostics.actionMessage=pending.action==='cleanup'?`Retention cleanup finished${Number(response.stats?.lastRetentionDeleted)?`: ${count(response.stats.lastRetentionDeleted)} entries removed`:''}.`:
   pending.action==='delete'?`Logs older than ${pending.date} were deleted.`:'Diagnostic statistics were reset.';
 }catch(error){diagnostics.actionError=permissionMessage(error);if(permissionFailure(error))diagnostics.accessDenied=true;}
 finally{diagnostics.saving=false;onChange();}
 return true;
}

async function exportDiagnostics(){
 if(!canAccess()||diagnostics.exportBusy)return false;
 const date=typeof document==='undefined'?'':document.querySelector('[data-diag-delete-date]')?.value||'';
 diagnostics.deleteDate=date;diagnostics.exportBusy=true;diagnostics.actionMessage='';diagnostics.actionError='';onChange();
 try{
  const query=date?{period:'custom',to:new Date(`${date}T00:00:00.000Z`).toISOString(),format:'csv'}:{period:'30d',format:'csv'};
  const response=await request('guildsync:request-system-log-export',query);
  if(!response?.ok)throw Error(response?.message||'The log export could not be created.');
  const saved=download(response.content??response.csv??'',response.filename||`guildsync-system-logs-${date||'recent'}.csv`);
  diagnostics.actionMessage=`${saved?'Downloaded':'Prepared'} ${count(response.rows)} ${Number(response.rows)===1?'entry':'entries'}${date?` before ${date}`:''}.`;
  if(response.truncated)diagnostics.actionError=`The export stopped at the connection's ${count(response.maxRows||2000)} row limit; narrow the cutoff or export in smaller ranges.`;
 }catch(error){diagnostics.actionError=permissionMessage(error);if(permissionFailure(error))diagnostics.accessDenied=true;}
 finally{diagnostics.exportBusy=false;onChange();}
 return true;
}

 async function loadService(service, { quiet = false } = {}) {
  if (!canAccess() || !service) return false;
  const current = generation, snapshotRevision = health.snapshotRevision;
  const entry = { loading: true, error: '', detail: health.details.get(service)?.detail || null, events: health.details.get(service)?.events || [], transitions: health.details.get(service)?.transitions || [], eventsError: '', transitionsError: '' };
  health.details.set(service, entry);
  if (!quiet) onChange();
  const [detail, events, transitions] = await Promise.allSettled([
   request('guildsync:request-system-health-service', { service, period: health.period }),
   request('guildsync:request-system-health-events', { service, period: health.period }),
   request('guildsync:request-system-health-transitions', { service, limit: 10, since: new Date(now() - ({'1h':1,'24h':24,'7d':168,'30d':720}[health.period] || 24)*3600000).toISOString() })
  ]);
  if (current !== generation) return false;
  if (detail.status === 'fulfilled' && detail.value?.ok) {
   if (health.snapshotRevision === snapshotRevision) entry.detail = detail.value;
  }
  else {
   const reason = detail.status === 'rejected' ? detail.reason : detail.value?.message || 'Service details are unavailable.';
   if (health.snapshotRevision === snapshotRevision || permissionFailure(reason)) entry.error = permissionMessage(reason);
   markDenied(reason, health);
  }
  if (events.status === 'fulfilled' && events.value?.ok) entry.events = list(events.value.logs);
  else entry.eventsError = permissionMessage(events.status === 'rejected' ? events.reason : events.value?.message || 'Recent service errors are unavailable.');
  if (transitions.status === 'fulfilled' && transitions.value?.ok) entry.transitions = list(transitions.value.transitions);
  else entry.transitionsError = permissionMessage(transitions.status === 'rejected' ? transitions.reason : transitions.value?.message || 'Service state history is unavailable.');
  entry.loading = false;
  health.lastUpdated = now();
  onChange();
  return true;
 }

 async function loadLogs({ quiet = false } = {}) {
  ensureSession();
  if (!canAccess()) {
   if (!logs.accessDenied) {
    logs.accessDenied = true;
    logs.accessMessage = 'System administrator access is required to view system logs.';
    onChange();
   }
   return false;
  }
  if (logs.loading) return false;
  const current = generation;
  logs.loading = true;
  logs.error = '';
  logs.exportError = '';
  logs.exportMessage = '';
  logs.accessDenied = false;
  if (!quiet) onChange();
  const page = logs.mode === 'live' ? 1 : Math.max(1, Number(logs.page) || 1);
  const listQuery = buildLogQuery(logs.filter, { page, limit: logs.limit });
  // Counters deliberately ignore the severity selection: the totals must still
  // show how many entries each severity would offer when switching filters.
  const statsQuery = buildLogQuery({ ...logs.filter, severities: [] }, { page: 1, limit: 1 });
  const [rows, stats, filters] = await Promise.allSettled([
   request('guildsync:request-system-logs', listQuery),
   request('guildsync:request-system-log-statistics', statsQuery),
   request('guildsync:request-system-log-filters', {})
  ]);
  if (current !== generation) return false;
  if (rows.status === 'fulfilled' && rows.value?.ok) {
   logs.rows = list(rows.value.logs).sort(byReceived);
   logs.pagination = rows.value.pagination || { page, limit: logs.limit, total: logs.rows.length, hasMore: false };
   logs.page = Number(logs.pagination.page) || page;
   logs.lastRowId = logs.rows.reduce((max, row) => Math.max(max, Number(row.rowId) || 0), 0);
   logs.liveCount = 0;
   logs.streamGap = false;
   logs.selected = new Set();
   if (!quiet) logs.following = true;
   logs.error = '';
   logs.retentionNote = '';
  } else {
   const reason = rows.status === 'rejected' ? rows.reason : Error(rows.value?.message || 'System logs are unavailable.');
   logs.error = permissionMessage(reason);
   markDenied(reason, logs);
  }
  if (stats.status === 'fulfilled' && stats.value?.ok) { logs.stats = stats.value; logs.statsError = ''; }
  else logs.statsError = permissionMessage(stats.status === 'rejected' ? stats.reason : stats.value?.message || 'Log statistics are unavailable.');
  if (filters.status === 'fulfilled' && filters.value?.ok) logs.filterValues = filters.value;
  logs.loading = false;
  logs.lastUpdated = now();
  onChange();
    if (logs.live && !logs.paused && active && section === 'logs') void syncLogSubscription();
  return true;
}

 function setPeriod(period) {
  health.period = ensurePeriod(period);
  health.details.clear();
  return loadHealth();
 }

 function toggleService(service) {
  if (health.expanded.has(service)) { health.expanded.delete(service); onChange(); return false; }
  health.expanded.add(service);
  void loadService(service);
  return true;
 }

 function openLogs(filter = {}) {
  section = 'logs';
  // Preserve the administrator's sort choice when another page links here.
  logs.filter = normalizeLogFilter({ sort: logs.filter.sort, ...filter });
  logs.page = 1;
  logs.expanded = new Set();
  logs.selected = new Set();
  logs.rows = [];
  logs.pagination = null;
  logs.stats = null;
  logs.statsError = '';
  logs.error = '';
  logs.accessDenied = false;
  logs.exportMessage = '';
  logs.exportError = '';
  logs.copyMessage = '';
  logs.copyError = '';
  logs.retentionNote = '';
  logs.liveCount = 0;
  logs.streamGap = false;
  logs.lastRowId = 0;
  logs.paused = false;
  logs.following = true;
  logs.lastUpdated = 0;
  if (active) void loadLogs();
  return true;
 }

 function openHealth(service = '') {
  section = 'health';health.stateFilter = '';
  if (service) health.expanded.add(service);
  if (active) {
   if (!health.summary) void loadHealth();
   else if (service) void loadService(service);
  }
  return true;
 }

 function setSection(next, { load = true } = {}) {
  if (!['overview', 'health', 'logs', 'settings'].includes(next)) return false;
  section = next;
  if (active && load) void activate();
  return true;
 }

 async function activate() {
  stopTimers();
  if (!canAccess()) {
   if (section === 'health') { health.accessDenied = true; health.accessMessage = 'System administrator access is required to view system health.'; }
   if (section === 'logs') { logs.accessDenied = true; logs.accessMessage = 'System administrator access is required to view system logs.'; }
   if (section === 'settings') { diagnostics.accessDenied = true; diagnostics.error = 'System administrator access is required to change diagnostic settings.'; }
   onChange();
   return;
  }
  if (section === 'health') {
   await unsubscribe('logs');
   if (health.accessDenied) return;
   startHealthTimer();
   if (!health.summary && !health.loading) void loadHealth();
   else if (health.live && !health.subscribed) void syncHealthSubscription();
   return;
  }
  if (section === 'logs') {
   await unsubscribe('health');
   if (logs.accessDenied) return;
   startLogsTimer();
   if (!logs.lastUpdated && !logs.loading) void loadLogs();
   else if (logs.live && !logs.paused && !logs.subscribed) void syncLogSubscription();
   return;
  }
  if (section === 'settings') {
   await unsubscribe('health');
   await unsubscribe('logs');
   if (!diagnostics.accessDenied && !diagnostics.lastUpdated && !diagnostics.loading) void loadDiagnostics();
   return;
  }
  await unsubscribe('health');
  await unsubscribe('logs');
 }

 function setActive(value) {
  const next = Boolean(value);
  if (next === active) return;
  active = next;
  if (!active) { stopTimers(); void unsubscribe('health'); void unsubscribe('logs'); return; }
  void activate();
 }

 function ensureSectionLoaded() {
  if (!active || !canAccess()) return;
  // A section the server refused keeps its access-required state instead of
  // reloading on every render, which is what made the page freeze.
  if (section === 'health' && !health.accessDenied && !health.summary && !health.loading) void loadHealth();
  if (section === 'logs' && !logs.accessDenied && !logs.lastUpdated && !logs.loading) void loadLogs();
  if (section === 'settings' && !diagnostics.accessDenied && !diagnostics.lastUpdated && !diagnostics.loading) void loadDiagnostics();
 }

 function applyHealthUpdate(payload) {
  if (!payload?.ok || !payload.health || !active || section !== 'health' || !canAccess()) return false;
  health.snapshotRevision += 1;
  health.summary = mergeHealthSnapshot(health.summary, payload.health);
  for (const service of health.summary.services) {
   const entry = health.details.get(service.service);
   if (entry) { entry.error = ''; entry.detail = { ...service, details: list(payload.health.components).filter(row => row.service === service.service) }; }
  }
  for (const name of health.details.keys()) if (!health.summary.services.some(service => service.service === name)) health.details.delete(name);
  health.lastUpdated = now();
  health.error = '';
  health.accessDenied = false;
  onChange();
  return true;
 }

 function applyLogEvents(payload) {
  if (!payload?.ok || logs.mode !== 'live' || !active || section !== 'logs' || !canAccess() || !Array.isArray(payload.logs)) return false;
  const dropped = Number(payload.dropped) || 0;
  if (dropped > 0) logs.streamGap = true;
  if (logs.paused) {
   const arrivals = payload.logs.filter(row => Number(row?.rowId) > logs.lastRowId).length;
   if (arrivals || dropped) { logs.liveCount += arrivals; logs.lastUpdated = now(); onChange(); }
   return false;
  }
  const added = mergeLiveRows(payload.logs, { countNew: true });
  logs.lastUpdated = now();
  if (added || dropped) {
   onChange();
   if (added && logs.following && logs.autoScroll) queueMicrotask(scrollToNewest);
  }
  return added > 0;
 }

 function healthRevoked(payload = {}) {
  health.subscribed = false;
  health.live = false;
  health.liveError = payload.reason || 'Live health updates stopped.';
  if (permissionFailure(payload.reason)) { health.accessDenied = true; health.accessMessage = payload.reason; }
  if (active && section === 'health') onChange();
 }

 function logsRevoked(payload = {}) {
  logs.subscribed = false;
  logs.live = false;
  logs.liveError = payload.reason || 'Live log streaming stopped.';
  if (permissionFailure(payload.reason)) { logs.accessDenied = true; logs.accessMessage = payload.reason; }
  if (active && section === 'logs') onChange();
 }

 function setConnected(value) {
  const next = Boolean(value);
  const changed = health.connected !== next;
  health.connected = next;
  logs.connected = next;
  if (!next) { health.subscribed = false; logs.subscribed = false; }
  return changed;
 }

 function onSocketConnected() {
  setConnected(true);
  if (!active) return;
  if (section === 'health') { void loadHealth({ quiet: true }); if (health.live) void syncHealthSubscription(); }
  if (section === 'logs') {
   if (logs.mode === 'live') {
    void (async () => {
     try { await catchUpLive(); } catch (error) { logs.liveError = permissionMessage(error); }
     if (!logs.lastUpdated && !logs.loading) await loadLogs({ quiet: true });
     else await syncLogSubscription();
     onChange();
    })();
   } else {
    void loadLogs({ quiet: true });
   }
  }
  if (section === 'settings') void loadDiagnostics({ quiet: true });
  onChange();
 }

 function onSocketDisconnected() {
  if (!setConnected(false)) return;
  if (active && (section === 'health' || section === 'logs' || section === 'settings')) onChange();
 }

 async function downloadLogs(format = 'csv') {
  if (!canAccess() || logs.exportBusy) return false;
  const requested = ['csv', 'text', 'json'].includes(String(format).toLowerCase()) ? String(format).toLowerCase() : 'csv';
  logs.exportBusy = true;
  logs.exportMessage = '';
  logs.exportError = '';
  logs.retentionNote = '';
  onChange();
  try {
   const response = await request('guildsync:request-system-log-export', { ...buildLogQuery(logs.filter, { page: 1, limit: logs.limit }), format: requested });
   if (!response?.ok) throw Error(response?.message || 'The log download could not be created.');
   const content = response.content ?? response.csv ?? '';
   const fallback = `guildsync-system-logs.${requested === 'json' ? 'json' : requested === 'text' ? 'txt' : 'csv'}`;
   const saved = download(content, response.filename || fallback);
   logs.exportMessage = `${saved ? 'Downloaded' : 'Prepared'} ${count(response.rows)} ${Number(response.rows) === 1 ? 'entry' : 'entries'} as ${requested.toUpperCase()}.`;
   if (response.truncated) logs.retentionNote = `The download stopped at the connection's ${count(response.maxRows || 2000)} row limit; narrow the filters for a complete file.`;
  } catch (error) {
   if (markDenied(error, logs)) logs.exportError = '';
   else logs.exportError = permissionMessage(error);
  } finally {
   logs.exportBusy = false;
   onChange();
  }
  return true;
 }

 async function exportLogs() {
  return downloadLogs('csv');
 }

 async function copyEntries(rows, message) {
  const values = list(rows);
  if (!values.length) return false;
  logs.copyError = '';
  logs.copyMessage = '';
  try {
   const copied = await copy(values.map(formatLogEntryText).join('\n\n'));
   if (!copied) throw Error('The clipboard is unavailable in this window.');
   logs.copyMessage = message(values.length);
  } catch (error) {
   logs.copyError = permissionMessage(error);
  }
  onChange();
  return true;
 }

 async function copyLog(rowId) {
  const row = logs.rows.find(item => Number(item.rowId) === Number(rowId));
  return row ? copyEntries([row], () => 'Copied the selected log entry.') : false;
 }

 function copySelected() {
  const rows = logs.rows.filter(row => logs.selected.has(Number(row.rowId)));
  return rows.length ? copyEntries(rows, number => `Copied ${count(number)} selected ${number === 1 ? 'entry' : 'entries'}.`) : false;
 }

 async function copyResults() {
  if (!canAccess() || logs.exportBusy) return false;
  logs.copyError = '';
  logs.copyMessage = '';
  logs.exportBusy = true;
  onChange();
  try {
   const response = await request('guildsync:request-system-log-export', { ...buildLogQuery(logs.filter, { page: 1, limit: logs.limit }), format: 'text' });
   if (!response?.ok) throw Error(response?.message || 'The filtered log text could not be created.');
   const copied = await copy(response.content ?? response.text ?? '');
   if (!copied) throw Error('The clipboard is unavailable in this window.');
   logs.copyMessage = `Copied ${count(response.rows)} filtered ${Number(response.rows) === 1 ? 'entry' : 'entries'}.`;
   if (response.truncated) logs.retentionNote = `The clipboard copy stopped at the connection's ${count(response.maxRows || 2000)} row limit; narrow the filters for complete results.`;
  } catch (error) {
   if (markDenied(error, logs)) logs.copyError = '';
   else logs.copyError = permissionMessage(error);
  } finally {
   logs.exportBusy = false;
   onChange();
  }
  return true;
 }

 function setAutoRefresh(kind, value) {
  if (kind === 'health') { health.autoRefresh = Boolean(value); startHealthTimer(); }
  else { logs.autoRefresh = Boolean(value); startLogsTimer(); }
 }

 async function setMode(next, { load = true } = {}) {
  if (!LOG_MODES.includes(next)) return false;
  if (logs.mode === next) return true;
  logs.mode = next;
  logs.live = next === 'live';
  logs.paused = false;
  logs.liveCount = 0;
  logs.liveError = '';
  logs.following = true;
  logs.selected = new Set();
  logs.expanded = new Set();
  logs.rows = [];
  logs.lastRowId = 0;
  logs.copyMessage = '';
  logs.copyError = '';
  savePreferences();
  startLogsTimer();
  if (next === 'history') await unsubscribe('logs');
  if (active && section === 'logs' && load) return loadLogs();
  onChange();
  return true;
 }

 function setLiveLogs(value) {
  return setMode(value ? 'live' : 'history');
 }

 function setView(next) {
  if (!LOG_VIEWS.includes(next)) return false;
  logs.viewStyle = next;
  savePreferences();
  onChange();
  return true;
 }

 function setAutoScroll(value) {
  logs.autoScroll = Boolean(value);
  logs.following = logs.autoScroll;
  if (logs.autoScroll) logs.liveCount = 0;
  savePreferences();
  onChange();
  if (logs.autoScroll) queueMicrotask(scrollToNewest);
  return true;
 }

 function setMonospace(value) {
  logs.monospace = Boolean(value);
  savePreferences();
  onChange();
  return true;
 }

 async function togglePause() {
  if (logs.mode !== 'live') return false;
  if (logs.paused) {
   logs.paused = false;
   logs.following = true;
   logs.liveCount = 0;
   try { await catchUpLive(); } catch (error) { logs.liveError = permissionMessage(error); }
   if (active && section === 'logs' && connected() && !logs.subscribed) await syncLogSubscription();
   onChange();
   if (logs.autoScroll) queueMicrotask(scrollToNewest);
  } else {
   logs.paused = true;
   // Keep the subscription so the paused view can count arrivals; rows are
   // recovered by cursor when the administrator resumes.
   onChange();
  }
  return true;
 }

 async function followLive() {
  if (logs.paused) await togglePause();
  logs.following = true;
  logs.liveCount = 0;
  onChange();
  queueMicrotask(scrollToNewest);
  return true;
 }

 function toggleSelected(rowId) {
  const id = Number(rowId);
  if (!id) return false;
  if (logs.selected.has(id)) logs.selected.delete(id); else logs.selected.add(id);
  onChange();
  return true;
 }

 function selectVisible(value) {
  logs.selected = value ? new Set(logs.rows.map(row => Number(row.rowId))) : new Set();
  onChange();
  return true;
 }

 function filterBySeverity(severity) {
  const target = String(severity || '').toUpperCase();
  const already = target && logs.filter.severities.length === 1 && logs.filter.severities[0] === target;
  logs.filter = { ...logs.filter, severities: target && !already ? [target] : [] };
  logs.page = 1;
  logs.expanded = new Set();
  logs.selected = new Set();
  logs.lastRowId = 0;
  return loadLogs();
 }

 function setPage(page) {
  logs.page = Math.max(1, Math.floor(Number(page) || 1));
  logs.expanded = new Set();
  logs.selected = new Set();
  return loadLogs();
 }

 function resetFilters() {
  logs.filter = { ...emptyLogFilter(), sort: logs.filter.sort };
  logs.page = 1;
  logs.expanded = new Set();
  logs.selected = new Set();
  logs.lastRowId = 0;
  return loadLogs();
 }

 function readFilterForm(form) {
  if (!form) return logs.filter;
  const data = new FormData(form);
  const filter = { ...emptyLogFilter() };
  const searchText = text(data.get('search'));
  // An exact phrase replaces the word search; the query layer rejects both.
  filter.search = data.has('phrase') ? '' : searchText;
  filter.phrase = data.has('phrase') ? searchText : '';
  filter.services = data.getAll('service').map(text).filter(Boolean);
  filter.severities = data.getAll('severity').map(text).filter(Boolean);
  filter.period = text(data.get('period')) || '24h';
  filter.sort = text(data.get('sort')) || 'desc';
  filter.afterRowId = 0;
  filter.from = text(data.get('from'));
  filter.to = text(data.get('to'));
  filter.instanceId = text(data.get('instanceId'));
  filter.hostname = text(data.get('hostname'));
  filter.version = text(data.get('version'));
  filter.correlationId = text(data.get('correlationId'));
    return normalizeLogFilter(filter);
}

 async function handleAction(action, element) {
  const service = element.dataset.service || '';
  switch (action) {
   case 'refresh-health': await loadHealth(); return;
   case 'refresh-logs': await loadLogs(); return;
   case 'toggle-service': toggleService(service); return;
   case 'filter-health': {
    const next = element.dataset.state || '';
    health.stateFilter = next === health.stateFilter ? '' : next;
    if (health.stateFilter) for (const item of list(health.summary?.services)) {
     if (item.service === 'desktop' || !list(item.components).some(row => matchesHealthState(row.state,health.stateFilter))) continue;
     health.expanded.add(item.service); void loadService(item.service,{quiet:true});
    }
    onChange(); return;
   }
   case 'open-logs': {
    const severities = (element.dataset.severities || '').split(',').map(text).filter(Boolean);
    openLogs({
     period: element.dataset.period || '24h',
     services: service ? [service] : (element.dataset.services || '').split(',').map(text).filter(Boolean),
     severities,
     from: element.dataset.from || '', to: element.dataset.to || '',
     correlationId: element.dataset.correlationId || '', instanceId: element.dataset.instanceId || ''
    });
    onChange();
    queueMicrotask(() => { if (typeof document !== 'undefined') { const host = document.querySelector('[data-diag-section="logs"]')?.closest('.reports-scroll-area'); if (host) host.scrollTop = 0; } });
    return;
   }
   case 'open-health': openHealth(service); onChange();
    queueMicrotask(() => {
     const target = typeof document === 'undefined' ? null : document.getElementById(`diag-service-${service.replace(/[^a-z0-9-]/gi, '-')}`)?.closest('.diag-service');
     const host = target?.closest('.reports-scroll-area');
     if (host) host.scrollTop += target.getBoundingClientRect().top - host.getBoundingClientRect().top - 12;
    }); return;
   case 'toggle-log': {
    const rowId = Number(element.dataset.row);
    if (logs.expanded.has(rowId)) logs.expanded.delete(rowId); else logs.expanded.add(rowId);
    onChange();
    return;
   }
   case 'page-prev': await setPage(logs.page - 1); return;
   case 'page-next': await setPage(logs.page + 1); return;
   case 'reset-log-filters': await resetFilters(); return;
   case 'filter-severity': await filterBySeverity(element.dataset.severity || ''); return;
   case 'export-logs': await exportLogs(); return;
   case 'download-logs': await downloadLogs(element.dataset.format || 'csv'); return;
   case 'copy-log': await copyLog(element.dataset.row); return;
   case 'copy-selected': await copySelected(); return;
   case 'copy-results': await copyResults(); return;
   case 'refresh-diagnostics': await loadDiagnostics(); return;
   case 'save-diagnostics': await saveDiagnostics(); return;
   case 'request-cleanup': askDestructive('cleanup'); return;
   case 'request-delete': askDestructive('delete'); return;
   case 'request-reset': askDestructive('reset'); return;
   case 'cancel-destructive': diagnostics.confirm=null; onChange(); return;
   case 'confirm-destructive': await confirmDestructive(); return;
   case 'export-before': await exportDiagnostics(); return;
   case 'export-before-date': await exportDiagnostics(); return;
   case 'set-mode': await setMode(element.dataset.mode, { load: active }); return;
   case 'set-view': setView(element.dataset.view); return;
   case 'toggle-pause': await togglePause(); return;
   case 'follow-live': await followLive(); return;
   default: return;
  }
 }

 function wire({ root = typeof document === 'undefined' ? null : document, rerender = onChange } = {}) {
  ensureSession();
  const container = root?.querySelector?.('[data-system-diagnostics], [data-system-diagnostics-settings]');
  if (!container) return;
  if (!wired.has(container)) {
   wired.add(container);
   container.addEventListener('click', event => {
    const target = event.target?.closest?.('[data-diag-action]');
    if (!target || !container.contains(target)) return;
    event.preventDefault();
    void handleAction(target.dataset.diagAction, target);
   });
   container.addEventListener('submit', event => {
    const form = event.target?.closest?.('[data-diag-log-form]');
    if (!form) return;
    event.preventDefault();
    logs.filter = readFilterForm(form);
    if (logs.filter.period === 'custom' && !logs.filter.from && !logs.filter.to) {
     logs.retentionNote = 'Choose a start or end time for the custom range before applying.';
     onChange();
     return;
    }
    logs.page = 1;
    logs.expanded = new Set();
    logs.selected = new Set();
    logs.lastRowId = 0;
    logs.retentionNote = '';
    savePreferences();
    void loadLogs();
   });
   container.addEventListener('change', event => {
    const target = event.target;
    if (target.matches?.('[data-diag-health-period]')) { void setPeriod(target.value); return; }
    if (target.matches?.('[data-diag-auto-health]')) { setAutoRefresh('health', target.checked); rerender(); return; }
    if (target.matches?.('[data-diag-auto-logs]')) { setAutoRefresh('logs', target.checked); rerender(); return; }
    if (target.matches?.('[data-diag-live-logs]')) { void setLiveLogs(target.checked); rerender(); return; }
    if (target.matches?.('[data-diag-autoscroll]')) { setAutoScroll(target.checked); rerender(); return; }
    if (target.matches?.('[data-diag-monospace]')) { setMonospace(target.checked); rerender(); return; }
    if (target.matches?.('[data-diag-select-all]')) { selectVisible(target.checked); return; }
    if (target.matches?.('[data-diag-select-row]')) { toggleSelected(target.dataset.row); return; }
    if (target.matches?.('[data-diag-log-quick]')) {
     // A custom range needs its two date fields, so wait for Apply instead of
     // immediately querying an empty custom window.
     if (target.name === 'period' && target.value === 'custom') return;
     const form = target.closest('[data-diag-log-form]');
     if (form?.requestSubmit) form.requestSubmit();
     else form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
     return;
    }
    if (target.matches?.('[data-diag-log-limit]')) {
     logs.limit = Math.max(1, Math.min(200, Number(target.value) || 50));
     logs.page = 1;
     logs.selected = new Set();
     savePreferences();
     void loadLogs();
    }
   });
   const scrollHost = container.closest?.('.reports-scroll-area');
   if (scrollHost && !scrollBound.has(scrollHost)) {
    scrollBound.add(scrollHost);
    scrollHost.addEventListener('scroll', () => {
     if (section !== 'logs' || logs.mode !== 'live') return;
     if (!logs.autoScroll) { logs.following = false; return; }
     logs.following = atNewest(scrollHost);
     if (logs.following) logs.liveCount = 0;
    }, { passive: true });
   }
  }
  ensureSectionLoaded();
 }

 function reset() {
  generation += 1;
  stopTimers();
  health = freshHealth();
  logs = freshLogs();
  diagnostics = freshDiagnostics();
  section = 'overview';
  active = false;
 }

 const healthView = () => {
  ensureSession();
  return {
   ...health,
   now: now(),
   accessDenied: health.accessDenied || !canAccess(),
   accessMessage: health.accessMessage || 'System administrator access is required to view system health.'
  };
 };
 const logsView = () => {
  ensureSession();
  return {
   ...logs,
   rows: logs.filter.sort === 'asc' ? logs.rows : [...logs.rows].reverse(),
   now: now(),
   accessDenied: logs.accessDenied || !canAccess(),
   accessMessage: logs.accessMessage || 'System administrator access is required to view system logs.'
  };
 };
 const diagnosticsView = () => ({...diagnostics,accessDenied:diagnostics.accessDenied||!canAccess(),accessMessage:'System administrator access is required to change diagnostic settings.',now:now()});

 return {
  render: () => section === 'logs' ? renderSystemLogs(logsView()) : section === 'health' ? renderSystemHealth(healthView()) : section === 'settings' ? renderSystemDiagnosticsSettings(diagnosticsView()) : '',
  renderHealth: () => renderSystemHealth(healthView()),
  renderLogs: () => renderSystemLogs(logsView()),
  renderSettings: () => renderSystemDiagnosticsSettings(diagnosticsView()),
  wire, reset, loadHealth, loadLogs, loadDiagnostics, loadService, exportLogs, downloadLogs,
  applyHealthUpdate, applyLogEvents, healthRevoked, logsRevoked,
  setConnected, onSocketConnected, onSocketDisconnected,
  setSection, setActive, setPeriod, setLiveLogs, setMode, setView, setAutoScroll, setMonospace,
  togglePause, followLive, toggleSelected, selectVisible, copyLog, copySelected, copyResults,
  refreshActive: () => section === 'health' ? loadHealth() : section === 'logs' ? loadLogs() : section === 'settings' ? loadDiagnostics() : Promise.resolve(false),
  toggleService, openLogs, openHealth, filterBySeverity, setPage, resetFilters,
  get section() { return section; },
  get active() { return active; },
  get state() { return { health, logs, diagnostics }; }
 };
}
