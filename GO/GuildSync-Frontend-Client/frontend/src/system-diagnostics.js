// Shared administration surfaces for System Health and System Logs.
// The server is the authority: every request and live subscription re-checks the
// deployment's system-administrator allowlist, so this module only decides what to
// show and never treats a cached role as permission.
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
const list = value => Array.isArray(value) ? value : [];
const text = value => String(value ?? '').trim();
const numeric = value => { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : null; };
const count = value => { const parsed = Number(value); return Number.isFinite(parsed) ? parsed.toLocaleString() : '—'; };
const plural = (value, one, many) => `${value} ${value === 1 ? one : many}`;

export const HEALTH_PERIODS = ['1h', '24h', '7d', '30d'];
export const HEALTH_PERIOD_LABELS = { '1h': 'Last hour', '24h': 'Last 24 hours', '7d': 'Last 7 days', '30d': 'Last 30 days' };
export const LOG_SERVICES = [{ id: 'backend', label: 'Backend server' }, { id: 'discord-bot', label: 'Discord bot' }];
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
 database: 'MariaDB'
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
 for (const state of ['Offline', 'Unreachable', 'Stopping', 'Degraded', 'Warning', 'Starting', 'Unknown', 'Operational', 'Disabled']) {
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
  sort: 'desc', instanceId: '', hostname: '', version: '', correlationId: ''
 };
}

export function normalizeLogFilter(input = {}) {
 const filter = emptyLogFilter();
 filter.services = list(input.services).map(text).filter(Boolean).slice(0, 16);
 filter.severities = list(input.severities).map(value => text(value).toUpperCase()).filter(value => LOG_SEVERITIES.includes(value)).slice(0, 16);
 filter.search = text(input.search).slice(0, 200);
 filter.phrase = text(input.phrase).slice(0, 500);
 filter.period = HEALTH_PERIODS.includes(input.period) ? input.period : '24h';
 filter.from = text(input.from);
 filter.to = text(input.to);
 filter.sort = input.sort === 'asc' ? 'asc' : 'desc';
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
 if (normalized.from || normalized.to) {
  const from = normalized.from ? new Date(normalized.from) : null;
  const to = normalized.to ? new Date(normalized.to) : null;
  if (from && Number.isFinite(from.getTime())) query.from = from.toISOString();
  if (to && Number.isFinite(to.getTime())) query.to = to.toISOString();
  if (!query.from && !query.to) query.period = normalized.period;
 } else {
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
 else parts.push(HEALTH_PERIOD_LABELS[normalized.period] || normalized.period);
 if (normalized.instanceId) parts.push(`Instance: ${normalized.instanceId}`);
 if (normalized.hostname) parts.push(`Host: ${normalized.hostname}`);
 if (normalized.version) parts.push(`Version: ${normalized.version}`);
 if (normalized.correlationId) parts.push(`Correlation: ${normalized.correlationId}`);
 parts.push(normalized.sort === 'asc' ? 'Oldest first' : 'Newest first');
 return parts.join(' · ');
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
 const filter = { period: '24h', severities: ['WARN', 'ERROR', 'FATAL'] };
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
    connected: row.connected, alive: row.alive ?? null, uptimeSeconds: row.uptimeSeconds ?? null, lastHeartbeat: row.lastHeartbeat || null,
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
 const states = {};
 for (const row of components) states[row.state] = (states[row.state] || 0) + 1;
 return {
  ...(previous || {}),
  generatedAt: snapshot?.generatedAt || previous?.generatedAt || new Date().toISOString(),
  overall: overallFromStates(states),
  components: components.length,
  states,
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

function renderServiceDetail(service, entry = {}, period = '24h') {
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
   <td>${components.map(row => statusBadge(row.state)).join(' ')}</td>
   <td>${components.some(row => row.connected === true) ? 'Connected' : 'Not connected'}</td>
   <td>${escape(formatDuration(Math.max(0, ...components.map(row => numeric(row.uptimeSeconds) || 0))))}</td>
   <td>${escape(formatRelative(components.map(row => row.lastHeartbeat).filter(Boolean).sort().at(-1)))}</td>
  </tr>`).join('');
 const componentRows = rows.map(row => `<tr>
   <td>${escape(row.component || '—')}</td>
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
  <dl class="diag-detail-grid">${metrics.map(([label, value]) => `<div><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl>
  <h4>Connected instances</h4>
  <div class="diag-table-shell"><table class="diag-table"><caption class="diag-visually-hidden">Instances reporting ${escape(name)}</caption>
   <thead><tr><th scope="col">Instance</th><th scope="col">Host</th><th scope="col">Version</th><th scope="col">Components</th><th scope="col">Connection</th><th scope="col">Uptime</th><th scope="col">Last heartbeat</th></tr></thead>
   <tbody>${instanceRows || '<tr><td colspan="7">No instances are reporting.</td></tr>'}</tbody></table></div>
  <h4>Component metrics</h4>
  <div class="diag-table-shell"><table class="diag-table"><caption class="diag-visually-hidden">Component diagnostics for ${escape(name)}</caption>
   <thead><tr><th scope="col">Component</th><th scope="col">Status</th><th scope="col">Latency</th><th scope="col">Pending</th><th scope="col">Failed</th><th scope="col">Last heartbeat</th><th scope="col">Last message</th></tr></thead>
   <tbody>${componentRows || '<tr><td colspan="7">No component metrics are available.</td></tr>'}</tbody></table></div>
  <div class="diag-detail-split">
   <section><h4>Recent state changes</h4>
    ${transitionRows.length ? `<ul class="diag-events">${transitionRows.slice(0, 8).map(row => {
     const to = row.to_state || row.toState || 'Unknown';
     const meta = statusMeta(to);
     const target = transitionLogFilter(row);
     return `<li><button type="button" class="diag-event-link" data-diag-action="open-logs" data-service="${escape(target.services?.[0] || '')}" data-severities="${escape((target.severities || []).join(','))}" data-period="${escape(target.period)}" data-from="${escape(target.from || '')}" data-to="${escape(target.to || '')}">
       <span class="diag-status diag-tone-${meta.tone}">${escape(row.from_state || row.fromState || 'Unknown')} → ${escape(meta.label)}</span>
       <small>${escape(formatClock(row.observed_at || row.observedAt))} · ${escape(row.component || 'service')}</small>${chevron}</button></li>`;
    }).join('')}</ul>` : '<p class="diag-empty">No state changes are recorded in the retained history.</p>'}
   </section>
   <section><h4>Recent warnings and errors</h4>
    ${eventRows.length ? `<ul class="diag-log-list">${eventRows.slice(0, 6).map(row => `<li>${severityBadge(row.severity)}<span class="diag-log-text">${escape(row.message)}</span><small>${escape(formatClock(row.receivedAt))}</small></li>`).join('')}</ul>` : '<p class="diag-empty">No warnings or errors were logged for this service in the selected period.</p>'}
   </section>
  </div>
 </div>`;
}

export function renderSystemHealth(view = {}) {
 const {
  summary = null, period = '24h', loading = false, error = '', errors = {},
  accessDenied = false, accessMessage = '', expanded = new Set(), details = new Map(),
  transitions = [], transitionsError = '', recentErrors = [], recentErrorsError = '',
  series = [], seriesError = '', live = false, connected = true, autoRefresh = true,
  lastUpdated = 0, now = Date.now()
 } = view;
 if (accessDenied) return `<div class="system-diagnostics" data-system-diagnostics data-diag-section="health">${renderAccessDenied({ accessMessage, section: 'health' })}</div>`;
 ensurePeriod(period);
 const totals = healthTotals(summary);
 const overall = statusMeta(summary?.overall);
 const fresh = freshness({ lastUpdated, connected, live, autoRefresh, now });
 const services = list(summary?.services);
 const logCounts = severityTotals(summary?.logs?.bySeverity);
   const desktop = services.filter(service => service.service === 'desktop');
 const desktopRows = desktop.flatMap(service => list(service.components)).sort((left, right) => String(right.lastHeartbeat || '').localeCompare(String(left.lastHeartbeat || '')));
 // Recoveries (anything back to Operational) matter as much as outages, so both
 // directions are listed while uninformative Unknown/Disabled rows are dropped.
 const recentTransitions = list(transitions).filter(row => {
  const from = row.from_state || row.fromState || 'Unknown';
  const to = row.to_state || row.toState || 'Unknown';
  return !['Unknown', 'Disabled'].includes(to) && (to !== 'Operational' || from !== 'Operational');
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
    const filter = logLinkForState(item.state, { period });
    const tag = value > 0 ? 'button' : 'div';
    const attrs = value > 0 ? ` type="button" data-diag-action="open-logs" data-period="${escape(filter.period)}" data-severities="${escape(filter.severities.join(','))}" title="Open ${escape(item.label.toLowerCase())} entries in System Logs"` : '';
    return `<${tag} class="diag-count diag-tone-${item.tone}"${attrs}><span class="diag-count-label">${escape(item.label)}</span><strong>${count(value)}</strong><span class="diag-count-note">${escape(item.note)}</span></${tag}>`;
   }).join('')}
  </section>
  <p class="diag-period-note">Log statistics and charts cover ${escape(HEALTH_PERIOD_LABELS[period] || period).toLowerCase()}.</p>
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
      <div id="${id}" class="diag-service-detail" ${isOpen ? '' : 'hidden'}>${isOpen ? renderServiceDetail(service, details.get(service.service) || {}, period) : ''}</div>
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
     return `<li><button type="button" class="diag-event-link" data-diag-action="open-logs" data-service="${escape(target.services?.[0] || '')}" data-severities="${escape((target.severities || []).join(','))}" data-period="${escape(target.period)}" data-from="${escape(target.from || '')}" data-to="${escape(target.to || '')}">
      <span class="diag-event-kind diag-tone-${recovered ? 'ok' : meta.tone}">${recovered ? 'Recovery' : 'Outage'}</span>
      <span class="diag-event-copy"><strong>${escape(serviceLabel(row.service))} · ${escape(row.component || 'service')}</strong><small>${escape(from)} → ${escape(meta.label)} · ${escape(formatClock(row.observed_at || row.observedAt))} (${escape(formatRelative(row.observed_at || row.observedAt))})</small></span>${chevron}</button></li>`;
    }).join('')}</ul>` : '<p class="diag-empty">No outages or recoveries are recorded in the retained history.</p>'}
   </section>
   <section class="diag-section" aria-labelledby="diagErrorsHeading">
    <div class="diag-section-head"><div><h3 id="diagErrorsHeading">Recent significant errors</h3><p>Errors and fatal entries in the selected period</p></div><button type="button" class="diag-link" data-diag-action="open-logs" data-period="${escape(period)}" data-severities="ERROR,FATAL">Open all</button></div>
    ${recentErrorsError ? errorLine(recentErrorsError, 'refresh-health') : list(recentErrors).length ? `<ul class="diag-log-list">${list(recentErrors).slice(0, 8).map(row => `<li class="diag-log-entry">
      <div class="diag-log-entry-head">${severityBadge(row.severity)}<span>${escape(serviceLabel(row.service))}</span><small>${escape(formatRelative(row.receivedAt))}</small></div>
      <p>${escape(row.message)}</p>
      <div class="diag-log-entry-actions"><button type="button" class="diag-link" data-diag-action="open-logs" data-period="${escape(period)}" data-services="${escape(row.service)}" data-severities="ERROR,FATAL">Matching logs</button>${row.correlationId ? `<button type="button" class="diag-link" data-diag-action="open-logs" data-period="${escape(period)}" data-correlation-id="${escape(row.correlationId)}">Correlation ${escape(row.correlationId)}</button>` : ''}<button type="button" class="diag-link" data-diag-action="open-health" data-service="${escape(row.service)}">Service health</button></div>
     </li>`).join('')}</ul>` : '<p class="diag-empty">No errors or fatal entries were logged in this period.</p>'}
   </section>
  </div>
  <section class="diag-section" aria-labelledby="diagDesktopHeading">
   <div class="diag-section-head"><div><h3 id="diagDesktopHeading">Desktop clients</h3><p>Active connections, versions and last activity. Account names and tokens are not shown here.</p></div><span class="diag-section-note">${desktopRows.filter(row => row.connected === true).length} active</span></div>
   ${desktopRows.length ? `<div class="diag-table-shell"><table class="diag-table"><caption class="diag-visually-hidden">Desktop client connections</caption>
    <thead><tr><th scope="col">Connection</th><th scope="col">Status</th><th scope="col">Version</th><th scope="col">Last activity</th><th scope="col">Uptime</th><th scope="col">Diagnostics</th></tr></thead>
    <tbody>${desktopRows.map(row => `<tr><td>${escape(row.instanceId || 'Desktop connection')}</td><td>${statusBadge(row.state)}</td><td>${escape(row.version ? `v${row.version}` : 'Not reported')}</td><td>${escape(formatRelative(row.lastHeartbeat))}</td><td>${escape(formatDuration(row.uptimeSeconds))}</td><td>${row.connected === true ? 'Connected to GuildSync' : 'Disconnected'}${row.alive === false ? ' · process not observed' : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="diag-empty">No desktop clients are currently reporting health.</p>'}
  </section>` : ''}
 </div>`;
}

function ensurePeriod(period) {
 return HEALTH_PERIODS.includes(period) ? period : '24h';
}

function renderLogFilters(filter, filterValues, limit) {
 const services = LOG_SERVICES.concat(list(filterValues?.services).filter(service => !LOG_SERVICES.some(item => item.id === service)).map(service => ({ id: service, label: service })));
   const options = (values, current = '') => list(values).map(value => `<option value="${escape(value)}"${value === current ? ' selected' : ''}>${escape(value)}</option>`).join('');
 return `<form class="diag-log-filters" data-diag-log-form>
  <div class="diag-filter-primary">
   <label class="diag-field diag-search-field">Search messages and stack traces
    <input type="search" name="search" maxlength="200" value="${escape(filter.search)}" placeholder="Words to find, e.g. timeout sheets">
   </label>
   <label class="diag-check"><input type="checkbox" name="phrase" ${filter.phrase ? 'checked' : ''}> Match exact phrase</label>
   <label class="diag-field">Period
    <select name="period">${HEALTH_PERIODS.map(value => `<option value="${value}" ${value === filter.period ? 'selected' : ''}>${escape(HEALTH_PERIOD_LABELS[value])}</option>`).join('')}</select>
   </label>
   <label class="diag-field">Sort
    <select name="sort"><option value="desc" ${filter.sort === 'desc' ? 'selected' : ''}>Newest first</option><option value="asc" ${filter.sort === 'asc' ? 'selected' : ''}>Oldest first</option></select>
   </label>
   <label class="diag-field">Rows
    <select data-diag-log-limit>${LOG_PAGE_SIZES.map(size => `<option value="${size}" ${size === limit ? 'selected' : ''}>${size} per page</option>`).join('')}</select>
   </label>
  </div>
  <div class="diag-filter-groups">
   <fieldset class="diag-filter-group"><legend>Service</legend>${services.map(service => `<label class="diag-check"><input type="checkbox" name="service" value="${escape(service.id)}" ${filter.services.includes(service.id) ? 'checked' : ''}> ${escape(service.label)}</label>`).join('')}</fieldset>
   <fieldset class="diag-filter-group"><legend>Severity</legend>${LOG_SEVERITIES.map(severity => `<label class="diag-check diag-tone-${severityMeta(severity).tone}"><input type="checkbox" name="severity" value="${severity}" ${filter.severities.includes(severity) ? 'checked' : ''}> ${escape(severityMeta(severity).label)}</label>`).join('')}</fieldset>
  </div>
  <div class="diag-filter-actions">
   <button type="submit" class="refresh-discord-button">Apply filters</button>
   <button type="button" class="diag-secondary" data-diag-action="reset-log-filters">Reset</button>
   <p class="diag-filter-summary">${escape(describeLogFilter(filter))}</p>
  </div>
  <details class="diag-advanced">
   <summary>More filters (instance, host, version, correlation ID, custom range)</summary>
   <div class="diag-advanced-grid">
    <label class="diag-field">Custom from<input type="datetime-local" name="from" value="${escape(filter.from)}"></label>
    <label class="diag-field">Custom to<input type="datetime-local" name="to" value="${escape(filter.to)}"></label>
    <label class="diag-field">Instance<select name="instanceId"><option value="">Any instance</option>${options(filterValues?.instances, filter.instanceId)}</select></label>
    <label class="diag-field">Hostname<select name="hostname"><option value="">Any host</option>${options(filterValues?.hostnames, filter.hostname)}</select></label>
    <label class="diag-field">Application version<select name="version"><option value="">Any version</option>${options(filterValues?.versions, filter.version)}</select></label>
    <label class="diag-field">Correlation ID<input name="correlationId" maxlength="128" value="${escape(filter.correlationId)}" placeholder="Exact correlation ID"></label>
   </div>
   <p class="diag-hint">A custom range replaces the period when either date is set. Choose an exact phrase or a word search, not both.</p>
  </details>
 </form>`;
}

function renderLogDetail(row) {
 const metadata = row.metadata && typeof row.metadata === 'object' ? JSON.stringify(row.metadata, null, 2) : '';
 const received = Date.parse(String(row.receivedAt || ''));
 const around = filter => Number.isFinite(received)
  ? { ...filter, period: 'custom', from: new Date(received - 5 * 60000).toISOString(), to: new Date(received + 5 * 60000).toISOString() }
  : filter;
 const correlationLink = around({ correlationId: row.correlationId, severities: [] });
 return `<td colspan="5"><div class="diag-log-detail">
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
  <h4>Message</h4><p class="diag-log-full">${escape(row.message)}</p>
  ${row.stack ? `<h4>Stack trace</h4><pre class="diag-log-stack">${escape(row.stack)}</pre>` : ''}
  ${metadata ? `<h4>Metadata</h4><pre class="diag-log-stack">${escape(metadata)}</pre>` : ''}
  <div class="diag-log-entry-actions">
   ${row.correlationId ? `<button type="button" class="diag-link" data-diag-action="open-logs" data-correlation-id="${escape(row.correlationId)}" data-period="${escape(correlationLink.period)}" data-from="${escape(correlationLink.from || '')}" data-to="${escape(correlationLink.to || '')}">All entries with this correlation ID</button>` : ''}
   <button type="button" class="diag-link" data-diag-action="open-health" data-service="${escape(row.service)}">View service health</button>
  </div>
 </div></td>`;
}

export function renderSystemLogs(view = {}) {
 const {
  filter = emptyLogFilter(), rows = [], pagination = null, stats = null, statsError = '',
  loading = false, error = '', accessDenied = false, accessMessage = '', expanded = new Set(),
  live = false, connected = true, autoRefresh = false, lastUpdated = 0, now = Date.now(),
  exporting = false, exportMessage = '', exportError = '', filterValues = null, limit = 50,
  liveCount = 0, liveError = ''
 } = view;
 if (accessDenied) return `<div class="system-diagnostics" data-system-diagnostics data-diag-section="logs">${renderAccessDenied({ accessMessage, section: 'logs' })}</div>`;
 const fresh = freshness({ lastUpdated, connected, live, autoRefresh, now });
 const totals = severityTotals(stats?.bySeverity);
 const total = Number(pagination?.total ?? stats?.total ?? 0);
 const page = Math.max(1, Number(pagination?.page) || 1);
 const pageSize = Math.max(1, Number(pagination?.limit) || limit);
 const pages = Math.max(1, Math.ceil(total / pageSize));
 const serviceStats = list(stats?.byService);
 return `<div class="system-diagnostics" data-system-diagnostics data-diag-section="logs">
  <section class="diag-banner diag-tone-${fresh.tone}" aria-live="polite">
   <div class="diag-banner-main">
    <span class="diag-hero-glyph" aria-hidden="true">▤</span>
    <div><h3>${total ? `${count(total)} matching ${total === 1 ? 'entry' : 'entries'}` : 'System logs'}</h3>
     <p>${escape(describeLogFilter(filter))}</p>
     <p class="diag-banner-meta"><span class="diag-freshness diag-tone-${fresh.tone}">${escape(fresh.label)}</span> ${escape(fresh.detail)}${liveCount ? ` · ${count(liveCount)} live ${liveCount === 1 ? 'entry' : 'entries'} received` : ''}</p>
    </div>
   </div>
   <div class="diag-banner-actions">
    <label class="diag-check"><input type="checkbox" data-diag-live-logs ${live ? 'checked' : ''} ${connected ? '' : 'disabled'}> Live tail</label>
    <label class="diag-check"><input type="checkbox" data-diag-auto-logs ${autoRefresh ? 'checked' : ''}> Automatic refresh</label>
    <button type="button" class="diag-secondary" data-diag-action="export-logs" ${exporting || loading ? 'disabled' : ''}>${exporting ? 'Exporting…' : 'Export CSV'}</button>
    <button type="button" class="refresh-discord-button" data-diag-action="refresh-logs" ${loading ? 'disabled' : ''}>${loading ? 'Refreshing…' : 'Refresh'}</button>
   </div>
  </section>
  ${liveError ? `<p class="diag-warning" role="status">${escape(liveError)}</p>` : ''}
  ${!connected ? '<p class="diag-warning" role="status">The GuildSync websocket is disconnected. Filters and exported rows use the last known connection; live tail is paused until it reconnects.</p>' : ''}
  ${error ? `<div class="diag-banner diag-banner-error" role="status"><strong>Log request failed.</strong> ${escape(error)}${rows.length ? ' Showing the last loaded rows.' : ''} <button type="button" class="diag-link" data-diag-action="refresh-logs">Retry</button></div>` : ''}
  ${exportMessage ? `<p class="diag-success" role="status">${escape(exportMessage)}</p>` : ''}
  ${exportError ? `<p class="diag-error" role="status">${escape(exportError)}</p>` : ''}
  ${renderLogFilters(filter, filterValues, limit)}
  <section class="diag-log-stats" aria-label="Matching log entry counts">
   <button type="button" class="diag-log-count" data-diag-action="filter-severity" data-severity=""><span>All severities</span><strong>${count(total)}</strong></button>
   ${LOG_SEVERITIES.map(severity => `<button type="button" class="diag-log-count diag-tone-${severityMeta(severity).tone}" data-diag-action="filter-severity" data-severity="${severity}"><span>${escape(severityMeta(severity).label)}</span><strong>${count(totals[severity])}</strong></button>`).join('')}
  </section>
  ${statsError ? `<p class="diag-error" role="status">${escape(statsError)}</p>` : ''}
  ${serviceStats.length ? `<p class="diag-note">Matching services: ${serviceStats.map(row => `${escape(serviceLabel(row.service))} ${count(row.count)}`).join(' · ')}</p>` : ''}
  <section class="diag-log-results" aria-busy="${loading}" aria-label="System log entries">
   ${rows.length ? `<div class="diag-table-shell"><table class="diag-table diag-log-table">
    <thead><tr><th scope="col">Received</th><th scope="col">Severity</th><th scope="col">Service</th><th scope="col">Message</th><th scope="col">Instance</th></tr></thead>
    <tbody>${rows.map(row => {
     const isOpen = expanded.has(row.rowId);
     const id = `diag-log-${row.rowId}`;
     return `<tr class="diag-log-row diag-tone-${severityMeta(row.severity).tone}${isOpen ? ' is-open' : ''}">
      <td class="diag-log-time"><button type="button" class="diag-log-toggle" data-diag-action="toggle-log" data-row="${escape(row.rowId)}" aria-expanded="${isOpen}" aria-controls="${id}">${chevron}<time datetime="${escape(row.receivedAt || '')}" title="${escape(formatClock(row.receivedAt))}">${escape(formatRelative(row.receivedAt, now))}</time></button></td>
      <td>${severityBadge(row.severity)}</td>
      <td>${escape(serviceLabel(row.service))}</td>
      <td class="diag-log-message">${escape(row.message)}</td>
      <td>${escape(row.instanceId || '—')}</td>
     </tr>${isOpen ? `<tr class="diag-log-detail-row" id="${id}">${renderLogDetail(row)}</tr>` : ''}`;
    }).join('')}</tbody></table></div>` : loading ? '<p class="diag-loading" role="status">Loading matching log entries…</p>' : `<div class="diag-empty-state"><h3>No log entries match these filters</h3><p>${escape(describeLogFilter(filter))}</p><button type="button" class="diag-secondary" data-diag-action="reset-log-filters">Reset filters</button></div>`}
  </section>
  <nav class="diag-pagination" aria-label="System log pages">
   <button type="button" class="diag-secondary" data-diag-action="page-prev" ${page <= 1 || loading ? 'disabled' : ''}>Previous</button>
   <span>Page ${count(page)} of ${count(pages)} · ${count(total)} ${total === 1 ? 'entry' : 'entries'}</span>
   <button type="button" class="diag-secondary" data-diag-action="page-next" ${page >= pages || loading ? 'disabled' : ''}>Next</button>
  </nav>
 </div>`;
}

function saveCsv(csv, filename) {
 try {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') return false;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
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

export function createSystemDiagnosticsPanel({
 request, getSessionKey = () => 'default', canAccess = () => false, now = Date.now,
 onChange = () => {}, download = saveCsv,
 schedule = (work, delay) => (typeof setInterval === 'function' ? setInterval(work, delay) : null),
 cancel = timer => { if (timer && typeof clearInterval === 'function') clearInterval(timer); }
} = {}) {
 let section = 'overview';
 let active = false;
 let sessionKey = getSessionKey();
 let generation = 0;
 const timers = { health: null, logs: null };
 const wired = new WeakSet();
 let health, logs;

 const freshHealth = () => ({
  summary: null, loading: false, error: '', errors: {}, accessDenied: false, accessMessage: '',
  period: '24h', series: [], seriesError: '', transitions: [], transitionsError: '',
  recentErrors: [], recentErrorsError: '', expanded: new Set(), details: new Map(),
  lastUpdated: 0, live: true, subscribed: false, liveError: '', connected: true, autoRefresh: true
 });
 const freshLogs = () => ({
  filter: emptyLogFilter(), rows: [], pagination: null, stats: null, statsError: '',
  loading: false, error: '', accessDenied: false, accessMessage: '', expanded: new Set(),
  limit: 50, live: false, subscribed: false, liveCount: 0, liveError: '', exportBusy: false,
  exportMessage: '', exportError: '', filterValues: null, lastUpdated: 0, connected: true, autoRefresh: false
 });
 health = freshHealth();
 logs = freshLogs();

 const permissionMessage = error => String(error?.message || error || 'System administrator access is required.');
 const markDenied = (error, target) => {
  if (!permissionFailure(error)) return false;
  target.accessDenied = true;
  target.accessMessage = permissionMessage(error);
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
  if (!canAccess()) section = 'overview';
  return key;
 };
 function stopTimer(kind) {
  cancel(timers[kind]);
  timers[kind] = null;
 }
 const stopTimers = () => { stopTimer('health'); stopTimer('logs'); };
 const connected = () => health.connected;

 async function unsubscribe(kind) {
  try {
   if (kind === 'health' && health.subscribed) await request('guildsync:unsubscribe-system-health', {});
   if (kind === 'logs' && logs.subscribed) await request('guildsync:unsubscribe-system-logs', {});
  } catch { /* A disconnected socket has nothing left to unsubscribe. */ }
  if (kind === 'health') health.subscribed = false;
  if (kind === 'logs') logs.subscribed = false;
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
  if (logs.subscribed) return;
  try {
   const response = await request('guildsync:subscribe-system-logs', buildLogQuery(logs.filter, { page: 1, limit: 1 }));
   if (!response?.ok || !response.subscription) throw Error(response?.message || 'Live log streaming is unavailable.');
   logs.subscribed = true;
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
  if (!active || section !== 'logs' || !logs.autoRefresh || !canAccess()) return;
  timers.logs = schedule(() => {
   if (!active || section !== 'logs') return;
   if (typeof document !== 'undefined' && (document.hidden || document.activeElement?.closest?.('[data-system-diagnostics]'))) return;
   void loadLogs({ quiet: true });
  }, LOGS_REFRESH_MS);
 }

 async function loadHealth({ quiet = false } = {}) {
  ensureSession();
  if (!canAccess()) {
   health.accessDenied = true;
   health.accessMessage = 'System administrator access is required to view system health.';
   onChange();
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
   request('guildsync:request-system-health-transitions', { limit: 20 }),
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

 async function loadService(service, { quiet = false } = {}) {
  if (!canAccess() || !service) return false;
  const current = generation;
  const entry = { loading: true, error: '', detail: health.details.get(service)?.detail || null, events: health.details.get(service)?.events || [], transitions: health.details.get(service)?.transitions || [], eventsError: '', transitionsError: '' };
  health.details.set(service, entry);
  if (!quiet) onChange();
  const [detail, events, transitions] = await Promise.allSettled([
   request('guildsync:request-system-health-service', { service, period: health.period }),
   request('guildsync:request-system-health-events', { service, period: health.period }),
   request('guildsync:request-system-health-transitions', { service, limit: 10 })
  ]);
  if (current !== generation) return false;
  if (detail.status === 'fulfilled' && detail.value?.ok) entry.detail = detail.value;
  else {
   entry.error = permissionMessage(detail.status === 'rejected' ? detail.reason : detail.value?.message || 'Service details are unavailable.');
   markDenied(detail.status === 'rejected' ? detail.reason : detail.value, health);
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
   logs.accessDenied = true;
   logs.accessMessage = 'System administrator access is required to view system logs.';
   onChange();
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
  const page = Math.max(1, Number(logs.page) || 1);
  const listQuery = buildLogQuery(logs.filter, { page, limit: logs.limit });
  const statsQuery = buildLogQuery(logs.filter, { page: 1, limit: 1 });
  const [rows, stats, filters] = await Promise.allSettled([
   request('guildsync:request-system-logs', listQuery),
   request('guildsync:request-system-log-statistics', statsQuery),
   request('guildsync:request-system-log-filters', {})
  ]);
  if (current !== generation) return false;
  if (rows.status === 'fulfilled' && rows.value?.ok) {
   logs.rows = list(rows.value.logs);
   logs.pagination = rows.value.pagination || { page, limit: logs.limit, total: logs.rows.length, hasMore: false };
   logs.page = Number(logs.pagination.page) || page;
   logs.liveCount = 0;
   logs.error = '';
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
  if (logs.live && active && section === 'logs') void syncLogSubscription();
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
  logs.filter = normalizeLogFilter(filter);
  logs.page = 1;
  logs.expanded = new Set();
  logs.rows = [];
  logs.pagination = null;
  logs.stats = null;
  logs.statsError = '';
  logs.error = '';
  logs.accessDenied = false;
  logs.exportMessage = '';
  logs.exportError = '';
  logs.liveCount = 0;
  logs.lastUpdated = 0;
  if (active) void loadLogs();
  return true;
 }

 function openHealth(service = '') {
  section = 'health';
  if (service) health.expanded.add(service);
  if (active) {
   if (!health.summary) void loadHealth();
   else if (service) void loadService(service);
  }
  return true;
 }

 function setSection(next, { load = true } = {}) {
  if (!['overview', 'health', 'logs'].includes(next)) return false;
  section = next;
  if (active && load) void activate();
  return true;
 }

 async function activate() {
  stopTimers();
  if (!canAccess()) {
   if (section === 'health') { health.accessDenied = true; health.accessMessage = 'System administrator access is required to view system health.'; }
   if (section === 'logs') { logs.accessDenied = true; logs.accessMessage = 'System administrator access is required to view system logs.'; }
   onChange();
   return;
  }
  if (section === 'health') {
   startHealthTimer();
   if (!health.summary && !health.loading) void loadHealth();
   else if (health.live && !health.subscribed) void syncHealthSubscription();
   return;
  }
  if (section === 'logs') {
   startLogsTimer();
   if (!logs.lastUpdated && !logs.loading) void loadLogs();
   else if (logs.live && !logs.subscribed) void syncLogSubscription();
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
  if (section === 'health' && !health.summary && !health.loading) void loadHealth();
  if (section === 'logs' && !logs.lastUpdated && !logs.loading) void loadLogs();
 }

 function applyHealthUpdate(payload) {
  if (!payload?.ok || !payload.health || !active || section !== 'health' || !canAccess()) return false;
  health.summary = mergeHealthSnapshot(health.summary, payload.health);
  health.lastUpdated = now();
  health.error = '';
  health.accessDenied = false;
  onChange();
  return true;
 }

 function applyLogEvents(payload) {
  if (!payload?.ok || !active || section !== 'logs' || !canAccess() || !Array.isArray(payload.logs)) return false;
  const existing = new Set(logs.rows.map(row => row.rowId));
  let added = 0;
  for (const row of payload.logs) {
   if (!row || existing.has(row.rowId)) continue;
   logs.rows.unshift(row);
   existing.add(row.rowId);
   added += 1;
  }
  logs.rows = logs.rows.slice(0, 500);
  logs.liveCount += added + (Number(payload.dropped) || 0);
  logs.lastUpdated = now();
  if (added) onChange();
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
  if (section === 'logs') { void loadLogs({ quiet: true }); if (logs.live) void syncLogSubscription(); }
  onChange();
 }

 function onSocketDisconnected() {
  if (!setConnected(false)) return;
  if (active && (section === 'health' || section === 'logs')) onChange();
 }

 async function exportLogs() {
  if (!canAccess() || logs.exportBusy) return false;
  logs.exportBusy = true;
  logs.exportMessage = '';
  logs.exportError = '';
  onChange();
  try {
   const response = await request('guildsync:request-system-log-export', buildLogQuery(logs.filter, { page: 1, limit: logs.limit }));
   if (!response?.ok) throw Error(response?.message || 'The log export could not be created.');
   const saved = download(response.csv || '', response.filename || 'guildsync-system-logs.csv');
   logs.exportMessage = `${saved ? 'Exported' : 'Prepared'} ${count(response.rows)} ${Number(response.rows) === 1 ? 'row' : 'rows'}${response.truncated ? ' (the live connection export stops at its row limit)' : ''}.`;
  } catch (error) {
   if (markDenied(error, logs)) logs.exportError = '';
   else logs.exportError = permissionMessage(error);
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

 function setLiveLogs(value) {
  logs.live = Boolean(value);
  if (logs.live) void syncLogSubscription();
  else void unsubscribe('logs');
 }

 function filterBySeverity(severity) {
  logs.filter = { ...logs.filter, severities: severity ? [String(severity).toUpperCase()] : [] };
  logs.page = 1;
  logs.expanded = new Set();
  return loadLogs();
 }

 function setPage(page) {
  logs.page = Math.max(1, Math.floor(Number(page) || 1));
  logs.expanded = new Set();
  return loadLogs();
 }

 function resetFilters() {
  logs.filter = emptyLogFilter();
  logs.page = 1;
  logs.expanded = new Set();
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
   case 'open-logs': {
    const severities = (element.dataset.severities || '').split(',').map(text).filter(Boolean);
    openLogs({
     period: element.dataset.period || '24h',
     services: service ? [service] : (element.dataset.services || '').split(',').map(text).filter(Boolean),
     severities,
     from: element.dataset.from || '', to: element.dataset.to || '',
     correlationId: element.dataset.correlationId || ''
    });
    onChange();
    return;
   }
   case 'open-health': openHealth(service); onChange(); return;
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
   default: return;
  }
 }

 function wire({ root = typeof document === 'undefined' ? null : document, rerender = onChange } = {}) {
  ensureSession();
  const container = root?.querySelector?.('[data-system-diagnostics]');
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
    logs.page = 1;
    logs.expanded = new Set();
    void loadLogs();
   });
   container.addEventListener('change', event => {
    const target = event.target;
    if (target.matches?.('[data-diag-health-period]')) { void setPeriod(target.value); return; }
    if (target.matches?.('[data-diag-auto-health]')) { setAutoRefresh('health', target.checked); rerender(); return; }
    if (target.matches?.('[data-diag-auto-logs]')) { setAutoRefresh('logs', target.checked); rerender(); return; }
    if (target.matches?.('[data-diag-live-logs]')) { setLiveLogs(target.checked); rerender(); return; }
    if (target.matches?.('[data-diag-log-limit]')) {
     logs.limit = Math.max(1, Math.min(200, Number(target.value) || 50));
     logs.page = 1;
     void loadLogs();
    }
   });
  }
  ensureSectionLoaded();
 }

 function reset() {
  generation += 1;
  stopTimers();
  health = freshHealth();
  logs = freshLogs();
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
   now: now(),
   accessDenied: logs.accessDenied || !canAccess(),
   accessMessage: logs.accessMessage || 'System administrator access is required to view system logs.'
  };
 };

 return {
  render: () => section === 'logs' ? renderSystemLogs(logsView()) : section === 'health' ? renderSystemHealth(healthView()) : '',
  renderHealth: () => renderSystemHealth(healthView()),
  renderLogs: () => renderSystemLogs(logsView()),
  wire, reset, loadHealth, loadLogs, loadService, exportLogs,
  applyHealthUpdate, applyLogEvents, healthRevoked, logsRevoked,
  setConnected, onSocketConnected, onSocketDisconnected,
  setSection, setActive, setPeriod, setLiveLogs, refreshActive: () => section === 'health' ? loadHealth() : section === 'logs' ? loadLogs() : Promise.resolve(false),
  toggleService, openLogs, openHealth, filterBySeverity, setPage, resetFilters,
  get section() { return section; },
  get active() { return active; },
  get state() { return { health, logs }; }
 };
}
