import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
 renderSystemHealth, renderSystemLogs, renderSystemDiagnosticsSettings, createSystemDiagnosticsPanel,
 buildLogQuery, describeLogFilter, healthTotals, healthSummaryLine, chartModel, renderLogChart,
 mergeHealthSnapshot, groupServiceHealth, formatDuration, formatRelative, transitionLogFilter,
 statusMeta, severityMeta, SYSTEM_STATUS_META, emptyLogFilter, normalizeLogFilter,
 LOG_PREFERENCES_KEY, readLogPreferences, highlightLogText, canViewSystemDiagnostics
} from './web/src/system-diagnostics.js';

const NOW = Date.parse('2026-12-03T12:00:00.000Z');
const stamp = offset => new Date(NOW + offset).toISOString();

const summary = () => ({
 ok: true,
 generatedAt: stamp(-5000),
 overall: 'Offline',
 components: 6,
 states: { Operational: 2, Warning: 1, Offline: 1, Unknown: 1, Disabled: 1 },
 logs: {
  total: 120,
  bySeverity: [{ severity: 'INFO', count: 100 }, { severity: 'WARN', count: 15 }, { severity: 'ERROR', count: 4 }, { severity: 'FATAL', count: 1 }],
  byService: [{ service: 'backend', count: 110 }, { service: 'discord-bot', count: 10 }]
 },
 services: [
  {
   service: 'backend', state: 'Operational', instances: 1, versions: ['2.2.1'], uptimeSeconds: 388800,
   lastSeen: stamp(-5000), lastSuccessfulOperation: stamp(-4000), lastFailedOperation: null,
   responseLatencyMs: 3, pendingWorkCount: 2, failedWorkCount: 1,
   components: [{ component: 'database', state: 'Operational', instanceId: 'backend-1', version: '2.2.1', connected: true, alive: true, uptimeSeconds: 388800, lastHeartbeat: stamp(-5000), hostname: 'host-a' }]
  },
  {
   service: 'discord-bot', state: 'Degraded', instances: 1, versions: ['2.2.0'], uptimeSeconds: 600,
   lastSeen: stamp(-600000), lastSuccessfulOperation: stamp(-700000), lastFailedOperation: stamp(-600000),
   responseLatencyMs: 42, pendingWorkCount: 0, failedWorkCount: 3,
   components: [{ component: 'gateway', state: 'Degraded', instanceId: 'bot-1', version: '2.2.0', connected: false, alive: true, uptimeSeconds: 600, lastHeartbeat: stamp(-600000), hostname: 'host-b' }]
  },
  {
   service: 'desktop', state: 'Operational', instances: 2, versions: ['2.2.1'], uptimeSeconds: 1200,
   lastSeen: stamp(-15000), lastSuccessfulOperation: null, responseLatencyMs: null, pendingWorkCount: null, failedWorkCount: 0,
   components: [
    { component: 'desktop', state: 'Operational', instanceId: 'desktop-1', version: '2.2.1', connected: true, alive: true, uptimeSeconds: 1200, lastHeartbeat: stamp(-15000) },
    { component: 'desktop', state: 'Operational', instanceId: 'desktop-2', version: '2.2.0', connected: true, alive: true, uptimeSeconds: 900, lastHeartbeat: stamp(-25000) }
   ]
  }
 ]
});

const series = () => [
 { bucket: '2026-12-03 10:00:00', severity: 'WARN', service: 'backend', count: 2 },
 { bucket: '2026-12-03 10:00:00', severity: 'ERROR', service: 'backend', count: 1 },
 { bucket: '2026-12-03 11:00:00', severity: 'ERROR', service: 'discord-bot', count: 3 },
 { bucket: '2026-12-03 11:00:00', severity: 'INFO', service: 'backend', count: 40 }
];

const transitions = () => [
 { row_id: 3, service: 'discord-bot', component: 'gateway', from_state: 'Operational', to_state: 'Degraded', observed_at: stamp(-3600000), received_at: stamp(-3600000) },
 { row_id: 2, service: 'backend', component: 'database', from_state: 'Offline', to_state: 'Operational', observed_at: stamp(-7200000), received_at: stamp(-7200000) }
];

const logRows = () => [{
 rowId: 1, id: 'event-1', severity: 'ERROR', service: 'discord-bot', instanceId: 'bot-1', hostname: 'host-b', version: '2.2.0',
 correlationId: 'corr-1', message: 'Gateway reconnect failed', stack: 'Error: timeout', metadata: { attempt: 2 },
 occurredAt: stamp(-650000), receivedAt: stamp(-600000)
}];

const routes = () => ({
 'guildsync:request-system-health-summary': () => summary(),
 'guildsync:request-system-log-series': () => ({ ok: true, bucket: 'hour', points: series() }),
 'guildsync:request-system-health-transitions': payload => ({ ok: true, transitions: payload.service ? transitions().filter(row => row.service === payload.service) : transitions() }),
 'guildsync:request-system-logs': payload => ({
  ok: true,
  logs: payload.severities?.includes('ERROR') ? logRows() : [...logRows(), { ...logRows()[0], rowId: 2, severity: 'INFO', message: 'Routine sweep finished' }],
  pagination: { page: payload.page || 1, limit: payload.limit || 50, total: payload.limit === 10 ? 1 : 3, hasMore: false }
 }),
 'guildsync:request-system-log-statistics': () => ({ ok: true, total: 3, bySeverity: [{ severity: 'INFO', count: 2 }, { severity: 'ERROR', count: 1 }], byService: [{ service: 'discord-bot', count: 2 }] }),
 'guildsync:request-system-log-filters': () => ({ ok: true, services: ['backend', 'discord-bot'], severities: ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL'], hostnames: ['host-b'], versions: ['2.2.0'], instances: ['bot-1'] }),
 'guildsync:request-system-log-export': () => ({ ok: true, csv: 'received_at,message\r\n2026-12-03,x\r\n', filename: 'guildsync-system-logs-test.csv', rows: 3, truncated: false }),
 'guildsync:request-system-health-service': () => ({ ok: true, ...summary().services[1] }),
 'guildsync:request-system-health-events': () => ({ ok: true, logs: logRows() }),
 'guildsync:subscribe-system-health': () => ({ ok: true, subscription: { services: [] } }),
 'guildsync:subscribe-system-logs': () => ({ ok: true, subscription: { services: [], severities: [] } }),
 'guildsync:unsubscribe-system-logs': () => ({ ok: true }),
 'guildsync:unsubscribe-system-health': () => ({ ok: true })
});

function panelFor({ overrides = {}, canAccess = () => true, session = () => 'session-a', storage, copy } = {}) {
 const calls = [], downloads = [], copies = [];
 const table = { ...routes(), ...overrides };
 const request = async (event, payload = {}) => {
  calls.push({ event, payload });
  const handler = table[event];
  if (!handler) throw Error(`Unexpected event ${event}`);
  return handler(payload);
 };
 const panel = createSystemDiagnosticsPanel({
  request, getSessionKey: session, canAccess, now: () => NOW,
  schedule: () => null, cancel: () => {}, onChange: () => {}, storage,
  copy: copy || (async value => { copies.push(String(value)); return true; }),
  download: (csv, filename) => downloads.push({ csv, filename })
 });
 return { panel, calls, downloads, copies };
}

test('status vocabulary keeps a written label and glyph for every state', () => {
 for (const state of Object.keys(SYSTEM_STATUS_META)) {
  const meta = statusMeta(state);
  assert.ok(meta.label, `${state} needs a label`);
  assert.ok(meta.glyph, `${state} needs a glyph`);
  assert.ok(meta.tone, `${state} needs a tone`);
  assert.ok(meta.headline, `${state} needs a headline`);
 }
 assert.equal(statusMeta('MadeUp').label, 'MadeUp');
 assert.equal(severityMeta('fatal').label, 'Fatal');
 assert.equal(severityMeta('WARN').tone, 'warn');
 assert.equal(formatDuration(388800), '4d 12h');
 assert.equal(formatDuration(8), '8s');
 assert.equal(formatDuration(null), '—');
 assert.equal(formatRelative(stamp(-5000), NOW), '5 seconds ago');
 assert.equal(formatRelative(stamp(-600000), NOW), '10 minutes ago');
});

test('summary counts group startup states without hiding offline components', () => {
 const totals = healthTotals({ components: 7, states: { Operational: 2, Warning: 1, Unreachable: 1, Starting: 1, Disabled: 1, Degraded: 1 } });
 assert.deepEqual(totals, { operational: 2, degraded: 1, warning: 1, offline: 1, unknown: 1, disabled: 1, other: 0, total: 7 });
 assert.match(healthSummaryLine({ components: 7, states: { Operational: 2, Warning: 1, Unreachable: 1, Starting: 1, Disabled: 1, Degraded: 1 } }), /2 of 7 components operational · 1 degraded · 1 warning · 1 offline or unreachable · 1 unknown · 1 disabled/);
});

test('the health page states its purpose, every metric, and links into filtered logs', () => {
 const html = renderSystemHealth({
  summary: summary(), period: '24h', series: series(), transitions: transitions(), recentErrors: logRows(),
  lastUpdated: NOW - 5000, now: NOW, live: true,
  expanded: new Set(['backend']),
  details: new Map([['backend', { detail: { ...summary().services[0], details: summary().services[0].components }, events: logRows(), transitions: transitions() }]])
 });
 assert.match(html, /Overall system offline/);
 assert.match(html, /2 of 6 components operational · 1 warning · 1 offline or unreachable · 1 unknown · 1 disabled/);
 assert.match(html, /Live/);
 assert.match(html, /Backend Server/);
 assert.match(html, /Discord Bot/);
 assert.match(html, /v2\.2\.1/);
 assert.match(html, /4d 12h/);
 assert.match(html, /3 ms response/);
 assert.match(html, /2 pending/);
 assert.match(html, /1 failed/);
 assert.match(html, /Log activity/);
 assert.match(html, /Total entries<\/span><strong>120<\/strong>/);
 assert.match(html, /Informational<\/span><strong>100<\/strong>/);
 assert.match(html, /Warnings and errors over time/);
 assert.match(html, /<svg viewBox="0 0 640 180"/);
 assert.match(html, /Recent outages and recoveries/);
 assert.match(html, /Outage/);
 assert.match(html, /Recovery/);
 assert.match(html, /Recent significant errors/);
 assert.match(html, /Gateway reconnect failed/);
 assert.match(html, /Client connections/);
 assert.match(html, /Active web and desktop sessions/);
 assert.match(html, /Account names and tokens are not shown here/);
 assert.match(html, /<th scope="col">Type<\/th>/);
 assert.match(html, /<td>Desktop<\/td>/);
 assert.match(html, /desktop-1/);
 assert.doesNotMatch(html, /diag-service-desktop/, 'client connections are not listed as a service');
 assert.match(html, /Connected to GuildSync/);
 assert.match(html, /data-diag-action="open-logs" data-services="backend" data-period="24h" data-severities=""/, 'an expanded service links into its logs');
 assert.match(html, /data-diag-action="open-logs" data-service="discord-bot" data-severities="WARN,ERROR,FATAL" data-instance-id="" data-period="custom"/, 'a state change links into a filtered range');
 assert.match(html, /data-diag-action="filter-health" data-state="warning"/, 'status counts filter current components');
 assert.match(html, /Service instances/);
 assert.match(html, /Component metrics/);
 assert.match(html, /Open logs for this service/);
 assert.match(html, /Recent state changes/);
 assert.match(html, /Recent warnings and errors/);
});

test('health states, empty states and partial failures stay readable', () => {
 assert.match(renderSystemHealth({ loading: false }), /No health snapshot is available/);
 assert.match(renderSystemHealth({ loading: true }), /Loading health snapshots/);
 const failed = renderSystemHealth({ summary: summary(), error: 'System health request failed.', lastUpdated: NOW - 5000, now: NOW });
 assert.match(failed, /Refresh failed/);
 assert.match(failed, /Showing the last successful snapshot/);
 assert.match(failed, /Backend Server/);
 const partial = renderSystemHealth({ summary: summary(), seriesError: 'Series storage is unavailable.', lastUpdated: NOW - 5000, now: NOW });
 assert.match(partial, /Series storage is unavailable/);
 assert.match(partial, /Backend Server/);
 assert.match(renderSystemHealth({ summary: { ...summary(), logs: { unavailable: true } } }), /Log statistics are unavailable/);
 assert.match(renderSystemHealth({ summary: { ...summary(), services: [], transitions: [], recentErrors: [] } }), /No services have reported health yet/);
});

test('chart buckets combine severity series and explain missing data', () => {
 const model = chartModel(series());
 assert.equal(model.buckets.length, 2);
 assert.deepEqual(model.totals, { WARN: 2, ERROR: 4, FATAL: 0 });
 assert.equal(model.total, 6);
 assert.equal(model.max, 3, 'the INFO bucket must not set the chart scale');
 assert.match(renderLogChart([]), /No warnings, errors or fatal entries/);
 const svg = renderLogChart(series());
 assert.match(svg, /Warnings <strong>2<\/strong>/);
 assert.match(svg, /Errors <strong>4<\/strong>/);
 assert.match(svg, /<title>10:00 · WARN: 2<\/title>/);
 assert.match(svg, /Chart data/);
});

test('log query building applies services, severities, search, sort and custom ranges', () => {
 assert.deepEqual(buildLogQuery({ period: '7d', services: ['backend'], severities: ['error'], search: 'timeout' }, { page: 2, limit: 100 }), {
  sort: 'desc', page: 2, limit: 100, services: ['backend'], severities: ['ERROR'], search: 'timeout', period: '7d'
 });
 const custom = buildLogQuery({ period: 'custom', from: '2026-12-01T00:00:00Z', to: '2026-12-02T00:00:00Z' });
 assert.equal(custom.period, undefined);
 assert.equal(custom.from, '2026-12-01T00:00:00.000Z');
 assert.equal(custom.to, '2026-12-02T00:00:00.000Z');
 const phrase = buildLogQuery({ search: 'gateway timeout', phrase: 'gateway timeout' });
 assert.equal(phrase.search, undefined, 'an exact phrase replaces the word search');
 assert.equal(phrase.phrase, 'gateway timeout');
 assert.equal(normalizeLogFilter({ period: 'nonsense' }).period, '24h');
 assert.match(describeLogFilter({ services: ['backend'], severities: ['WARN'], period: '1h' }), /Service: Backend Server · Severity: Warning · Last hour · Newest first/);
 const around = transitionLogFilter({ service: 'backend', observed_at: '2026-12-03T11:00:00.000Z' });
 assert.equal(around.period, 'custom');
 assert.equal(around.from, '2026-12-03T10:55:00.000Z');
 assert.equal(around.to, '2026-12-03T11:05:00.000Z');
});

test('a health load requests every summary, chart and incident source once', async () => {
 const { panel, calls } = panelFor();
 panel.setActive(true);
 panel.setSection('health', { load: false });
 await panel.loadHealth();
 const events = calls.map(call => call.event);
 for (const event of ['guildsync:request-system-health-summary', 'guildsync:request-system-log-series', 'guildsync:request-system-health-transitions', 'guildsync:request-system-logs']) {
  assert.ok(events.includes(event), event);
 }
 assert.equal(calls.find(call => call.event === 'guildsync:request-system-health-summary').payload.period, '24h');
 assert.deepEqual(calls.find(call => call.event === 'guildsync:request-system-log-series').payload.severities, ['WARN', 'ERROR', 'FATAL']);
 const html = panel.renderHealth();
 assert.match(html, /Backend Server/);
 assert.match(html, /Overall system offline/);
 await panel.setPeriod('7d');
 assert.equal(calls.filter(call => call.event === 'guildsync:request-system-health-summary').at(-1).payload.period, '7d');
});

test('a partial health failure keeps the working sections', async () => {
 const { panel } = panelFor({ overrides: { 'guildsync:request-system-log-series': () => { throw Error('Series storage is unavailable.'); } } });
 panel.setActive(true);
 panel.setSection('health', { load: false });
 await panel.loadHealth();
 const html = panel.renderHealth();
 assert.match(html, /Series storage is unavailable/);
 assert.match(html, /Backend Server/);
 assert.match(html, /Log activity/);
});

test('system administrator refusals replace the data with an explicit access state', async () => {
 const denied = () => { const error = Error('System administrator access is required to view system diagnostics.'); error.status = 403; throw error; };
 const { panel } = panelFor({ overrides: Object.fromEntries(Object.keys(routes()).map(event => [event, denied])) });
 panel.setActive(true);
 panel.setSection('health', { load: false });
 await panel.loadHealth();
 const html = panel.renderHealth();
 assert.match(html, /System administrator access required/);
 assert.match(html, /GUILDSYNC_SYSTEM_ADMIN_IDS/);
 assert.match(html, /Try again/);
 assert.doesNotMatch(html, /Backend Server/);
});

test('live health snapshots merge without dropping log totals, and disconnects are marked stale', async () => {
 const { panel } = panelFor();
 panel.setActive(true);
 panel.setSection('health', { load: false });
 await panel.loadHealth();
 panel.applyHealthUpdate({
  ok: true,
  health: {
   generatedAt: stamp(-1000),
   components: [
    { service: 'backend', component: 'backend', instanceId: 'backend-1', version: '2.2.1', state: 'Warning', connected: true, uptimeSeconds: 100, lastHeartbeat: stamp(-1000) },
    { service: 'discord-bot', component: 'bot', instanceId: 'bot-1', version: '2.2.0', state: 'Operational', connected: true, uptimeSeconds: 100, lastHeartbeat: stamp(-1000) }
   ]
  }
 });
 let html = panel.renderHealth();
 assert.match(html, /Overall system warning/);
 assert.match(html, /1 of 2 components operational/);
 assert.match(html, /Total entries<\/span><strong>120<\/strong>/, 'log totals survive a component-only update');
 panel.onSocketDisconnected();
 html = panel.renderHealth();
 assert.match(html, /Stale — disconnected/);
 assert.match(html, /Reconnect to resume updates/);
});

test('health state grouping and live merges follow the backend aggregation', () => {
 const grouped = groupServiceHealth([
  { service: 'backend', component: 'database', instanceId: 'b1', hostname: 'host-a', version: '2.2.1', state: 'Operational', connected: true, uptimeSeconds: 100, lastHeartbeat: stamp(-1000), responseLatencyMs: 3, pendingWorkCount: 2, failedWorkCount: 1 },
  { service: 'backend', component: 'api', instanceId: 'b1', hostname: 'host-a', version: '2.2.1', state: 'Warning', connected: true, uptimeSeconds: 100, lastHeartbeat: stamp(-2000), responseLatencyMs: 9, pendingWorkCount: 4, failedWorkCount: 0 }
 ]);
 assert.equal(grouped[0].state, 'Warning');
 assert.equal(grouped[0].responseLatencyMs, 9);
 assert.equal(grouped[0].pendingWorkCount, 6);
 assert.equal(grouped[0].failedWorkCount, 1);
 assert.deepEqual(grouped[0].versions, ['2.2.1']);
 const merged = mergeHealthSnapshot({ logs: { total: 5 }, states: { Operational: 1 } }, { generatedAt: stamp(-1000), components: [{ service: 'backend', component: 'backend', instanceId: 'b1', state: 'Offline' }] });
 assert.equal(merged.overall, 'Offline');
 assert.deepEqual(merged.logs, { total: 5 });
 const withClients = mergeHealthSnapshot(null, { generatedAt: stamp(-1000), components: [
  { service: 'backend', component: 'backend', instanceId: 'b1', state: 'Operational' },
  { service: 'backend', component: 'roster-sync', instanceId: 'b1', state: 'Unknown' },
  { service: 'desktop', component: 'desktop', instanceId: 'd1', state: 'Offline', metrics: { clientType: 'web' } }
 ] });
 assert.equal(withClients.overall, 'Operational', 'a closed desktop client and an unrun component do not degrade the banner');
 assert.equal(withClients.services.find(service => service.service === 'desktop').components[0].clientType, 'web', 'the client type reaches the connection table');
 assert.deepEqual(withClients.states, { Operational: 1, Unknown: 1 }, 'client connections are not counted as components');
 assert.equal(withClients.components, 2, 'component total excludes client connections');
});

test('a logs load uses the selected filters and exposes totals, rows and paging', async () => {
 const { panel, calls } = panelFor();
 panel.setActive(true);
 panel.setSection('logs', { load: false });
 await panel.loadLogs();
 const listCall = calls.filter(call => call.event === 'guildsync:request-system-logs').at(-1);
 assert.equal(listCall.payload.period, '24h');
 let html = panel.renderLogs();
 assert.match(html, /Gateway reconnect failed/);
 assert.match(html, /Informational|Error/);
 assert.match(html, /Apply filters/);
 assert.match(html, /More filters/);
 assert.match(html, /Page 1 of 1/);
 await panel.filterBySeverity('ERROR');
 assert.deepEqual(calls.filter(call => call.event === 'guildsync:request-system-logs').at(-1).payload.severities, ['ERROR']);
 await panel.setPage(2);
 assert.equal(calls.filter(call => call.event === 'guildsync:request-system-logs').at(-1).payload.page, 2);
 await panel.openLogs({ services: ['discord-bot'], severities: ['WARN', 'ERROR', 'FATAL'], period: '7d' });
 await panel.loadLogs();
 const filtered = calls.filter(call => call.event === 'guildsync:request-system-logs').at(-1).payload;
 assert.deepEqual(filtered.services, ['discord-bot']);
 assert.deepEqual(filtered.severities, ['WARN', 'ERROR', 'FATAL']);
 assert.equal(filtered.period, '7d');
 html = panel.renderLogs();
 assert.match(html, /Service: Discord Bot/);
});

test('log rows expand in place with stack, metadata and correlation controls', () => {
 const html = renderSystemLogs({
  filter: normalizeLogFilter({ services: ['discord-bot'] }), rows: logRows(),
  pagination: { page: 1, limit: 50, total: 1 }, expanded: new Set([1]), lastUpdated: NOW - 2000, now: NOW,
  stats: { total: 1, bySeverity: [{ severity: 'ERROR', count: 1 }], byService: [{ service: 'discord-bot', count: 1 }] }
 });
 assert.match(html, /Stack trace/);
 assert.match(html, /Error: timeout/);
 assert.match(html, /attempt/);
 assert.match(html, /corr-1/);
 assert.match(html, /All entries with this correlation ID/);
 assert.match(html, /View service health/);
 assert.match(html, /1 matching entry/);
 const escaped = renderSystemLogs({ filter: emptyLogFilter(), rows: [{ ...logRows()[0], message: '<script>alert(1)</script>' }], pagination: { page: 1, limit: 50, total: 1 }, lastUpdated: NOW, now: NOW });
 assert.ok(!escaped.includes('<script>'));
 assert.match(escaped, /&lt;script&gt;/);
});

test('empty, loading, error and export states are explicit', async () => {
 assert.match(renderSystemLogs({ filter: emptyLogFilter(), rows: [], pagination: { page: 1, limit: 50, total: 0 }, lastUpdated: NOW, now: NOW }), /No log entries match these filters/);
 assert.match(renderSystemLogs({ filter: emptyLogFilter(), rows: [], loading: true, lastUpdated: NOW, now: NOW }), /Loading matching log entries/);
 assert.match(renderSystemLogs({ filter: emptyLogFilter(), rows: [], error: 'System log request failed.', lastUpdated: NOW, now: NOW }), /Log request failed/);
 assert.match(renderSystemLogs({ filter: emptyLogFilter(), rows: [], statsError: 'Statistics unavailable', lastUpdated: NOW, now: NOW }), /Statistics unavailable/);
 const { panel, downloads } = panelFor();
 panel.setSection('logs', { load: false });
 await panel.exportLogs();
 assert.equal(downloads.length, 1);
 assert.match(downloads[0].csv, /received_at/);
 assert.equal(downloads[0].filename, 'guildsync-system-logs-test.csv');
 assert.match(panel.renderLogs(), /Downloaded 3 entries as CSV/);
});

test('live log batches prepend new rows once and honour revocations', async () => {
 const { panel } = panelFor();
 panel.setActive(true);
 panel.setSection('logs', { load: false });
 await panel.loadLogs();
 await panel.setLiveLogs(true);
 const added = panel.applyLogEvents({
  ok: true,
  logs: [
   { ...logRows()[0], rowId: 9, severity: 'FATAL', message: 'New live failure', receivedAt: stamp(-1000) },
   { ...logRows()[0], rowId: 1, message: 'Gateway reconnect failed' }
  ]
 });
 assert.equal(added, true);
 let html = panel.renderLogs();
 assert.match(html, /New live failure/);
 assert.match(html, /Live mode/);
 assert.equal(panel.state.logs.live, true);
 assert.equal(panel.state.logs.rows.length, 3);
 panel.applyLogEvents({ ok: true, logs: [{ ...logRows()[0], rowId: 9, message: 'New live failure' }] });
 assert.equal(panel.state.logs.rows.length, 3, 'a repeated live row is not duplicated');
 panel.logsRevoked({ reason: 'System administrator access could not be re-verified.' });
 html = panel.renderLogs();
 assert.match(html, /could not be re-verified/);
 assert.equal(panel.state.logs.live, false);
});

test('session changes discard cached diagnostics and non-administrators see the access state', async () => {
 let key = 'first';
 let allowed = true;
 const { panel } = panelFor({ session: () => key, canAccess: () => allowed });
 panel.setActive(true);
 panel.setSection('health', { load: false });
 await panel.loadHealth();
 assert.match(panel.renderHealth(), /Backend Server/);
 key = 'second';
 assert.doesNotMatch(panel.renderHealth(), /Backend Server/);
 assert.match(panel.renderHealth(), /No health snapshot is available/);
 allowed = false;
 assert.match(panel.renderHealth(), /System administrator access required/);
});

test('a refused diagnostics load does not reload on every render', async () => {
 const denied = () => { throw Error('System administrator access is required to view system health.'); };
 const { panel, calls } = panelFor({ overrides: {
  'guildsync:request-system-health-summary': denied,
  'guildsync:request-system-log-series': denied,
  'guildsync:request-system-health-transitions': denied,
  'guildsync:request-system-logs': denied
 } });
 panel.setSection('health', { load: false });
 panel.setActive(true);
 await new Promise(resolve => setTimeout(resolve, 0));
 const attempted = calls.length;
 assert.ok(attempted > 0, 'the first activation asks for health');
 assert.match(panel.renderHealth(), /access required/i);
 panel.setActive(false);
 panel.setActive(true);
 await new Promise(resolve => setTimeout(resolve, 0));
 assert.equal(calls.length, attempted, 'a refused section must not be requested again until the account changes');
});

test('both clients mount the destinations, live events and resets from the same main.js edits', () => {
 for (const path of ['./web/src/main.js', '../../GO/GuildSync-Frontend-Client/frontend/src/main.js']) {
  const source = fs.readFileSync(new URL(path, import.meta.url), 'utf8');
  assert.match(source, /import \{createSystemDiagnosticsPanel,canViewSystemDiagnostics\} from '\.\/system-diagnostics\.js'/);
  assert.match(source, /import '\.\/system-diagnostics\.css'/);
  assert.match(source, /renderAdminDestination\('health', 'System Health'/);
  assert.match(source, /renderAdminDestination\('logs', 'System Logs'/);
  assert.match(source, /canDiagnostics \? renderAdminDestination\('health'/);
  assert.match(source, /canDiagnostics \? renderAdminDestination\('logs'/);
  assert.match(source, /canAccess:\(\)=>canViewSystemDiagnostics\(guildSyncSession\?\.user\)/);
  assert.match(source, /const canDiagnostics = canViewSystemDiagnostics\(guildSyncSession\?\.user\)/);
  assert.match(source, /systemDiagnosticsPanel\.wire\(\{root:document\.querySelector\('\.admin-panel'\)/);
  assert.match(source, /systemDiagnosticsPanel\.setActive\(nextTab === 'admin'\)/);
  assert.match(source, /guildsync:system-health-update/);
  assert.match(source, /guildsync:system-log-events/);
  assert.match(source, /guildsync:system-health-subscription-revoked/);
  assert.match(source, /guildsync:system-logs-subscription-revoked/);
  assert.match(source, /systemDiagnosticsPanel\.reset\(\)/);
  assert.match(source, /systemDiagnosticsPanel\.onSocketDisconnected\(\)/);
 }
});

test('diagnostics visibility needs an admin, an unswitched account and the server capability', () => {
 assert.equal(canViewSystemDiagnostics({ role: 'admin', system_admin: true }), true);
 assert.equal(canViewSystemDiagnostics({ role: 'admin' }), true, 'older backends omit the capability and keep the role-only rule');
 assert.equal(canViewSystemDiagnostics({ role: 'admin', system_admin: false }), false, 'an unlisted administrator');
 assert.equal(canViewSystemDiagnostics({ role: 'admin', system_admin: true, user_switch: { active: true } }), false, 'acting as another account');
 assert.equal(canViewSystemDiagnostics({ role: 'viewer', system_admin: true }), false);
 assert.equal(canViewSystemDiagnostics(undefined), false);
});

test('the session and account profiles report whether system diagnostics are available', () => {
 const source = fs.readFileSync(new URL('./guildsync-backend-server.js', import.meta.url), 'utf8');
 assert.match(source, /const systemAdminCapability = claims => systemAdminAccess\.capability\(claims, roleViewSessionKey\(claims \|\| \{\}\)\)/);
 assert.equal((source.match(/system_admin: ?await systemAdminCapability\(claims\)/g) || []).length, 2, 'the session and the account profile both report it');
});

test('desktop and web keep one diagnostics component and one stylesheet', () => {
 for (const file of ['system-diagnostics.js', 'system-diagnostics.css']) {
  assert.equal(
   fs.readFileSync(new URL(`./web/src/${file}`, import.meta.url), 'utf8'),
   fs.readFileSync(new URL(`../../GO/GuildSync-Frontend-Client/frontend/src/${file}`, import.meta.url), 'utf8'),
   `${file} drifted between the clients`
  );
 }
});

test('live mode respects filters, pauses without moving, and recovers missed rows by cursor', async () => {
 const { panel, calls } = panelFor({
  overrides: {
   'guildsync:request-system-logs': payload => payload.afterRowId
    ? { ok: true, logs: [{ ...logRows()[0], rowId: 5, message: 'Missed while reconnecting' }], pagination: { page: 1, limit: 200, total: 1, hasMore: false } }
    : { ok: true, logs: logRows(), pagination: { page: 1, limit: payload.limit || 50, total: 1, hasMore: false } }
  }
 });
 panel.setActive(true);
 panel.setSection('logs', { load: false });
 panel.openLogs({ search: 'gateway', period: '7d' });
 await panel.loadLogs();
 await panel.setMode('live');
 const subscription = calls.filter(call => call.event === 'guildsync:subscribe-system-logs').at(-1);
 assert.equal(subscription.payload.search, 'gateway');
 assert.equal(subscription.payload.period, undefined, 'live subscriptions use a rolling window');
 assert.equal(subscription.payload.from, undefined);
 assert.equal(panel.state.logs.mode, 'live');

 await panel.togglePause();
 assert.equal(panel.state.logs.paused, true);
 assert.equal(panel.applyLogEvents({ ok: true, logs: [{ ...logRows()[0], rowId: 7, message: 'Ignored while paused' }] }), false);
 assert.doesNotMatch(panel.renderLogs(), /Ignored while paused/);
 assert.match(panel.renderLogs(), /new entr/);

 await panel.togglePause();
 assert.equal(panel.state.logs.paused, false);
 const catchUp = calls.filter(call => call.event === 'guildsync:request-system-logs' && call.payload.afterRowId === 1);
 assert.ok(catchUp.length, 'resuming asks for rows after the last received id');
 assert.match(panel.renderLogs(), /Missed while reconnecting/);

 panel.setAutoScroll(false);
 panel.applyLogEvents({ ok: true, logs: [{ ...logRows()[0], rowId: 8, message: 'Arrived while reading older rows' }] });
 assert.equal(panel.state.logs.following, false);
 assert.match(panel.renderLogs(), /new entr/);
 await panel.followLive();
 assert.equal(panel.state.logs.following, true);
 assert.equal(panel.state.logs.liveCount, 0);
});

test('log views, monospace and preferences persist through the existing storage convention', async () => {
 const values = new Map();
 const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
 const { panel } = panelFor({ storage });
 panel.setSection('logs', { load: false });
 await panel.setMode('live', { load: false });
 panel.setView('console');
 panel.setAutoScroll(false);
 panel.setMonospace(true);
 assert.deepEqual(readLogPreferences(storage), { mode: 'live', view: 'console', sort: 'desc', limit: 50, autoScroll: false, monospace: true });
 const stored = JSON.parse(values.get(LOG_PREFERENCES_KEY));
 assert.equal(stored.view, 'console');
 const second = panelFor({ storage }).panel;
 assert.equal(second.state.logs.mode, 'live');
 assert.equal(second.state.logs.viewStyle, 'console');
 assert.equal(second.state.logs.autoScroll, false);
 assert.equal(second.state.logs.monospace, true);
});

test('copy and download actions use the filtered results and report retention limits', async () => {
 const { panel, copies, downloads } = panelFor({
  overrides: {
   'guildsync:request-system-log-export': payload => ({
    ok: true, format: payload.format, rows: 2, maxRows: 2000, truncated: payload.format === 'text',
    content: payload.format === 'json' ? '[{"message":"Gateway reconnect failed"}]' : 'filtered log text',
    filename: `guildsync-system-logs.${payload.format === 'json' ? 'json' : payload.format === 'text' ? 'txt' : 'csv'}`
   })
  }
 });
 panel.setSection('logs', { load: false });
 await panel.loadLogs();
 assert.equal(await panel.copyLog(1), true);
 assert.match(copies.at(-1), /Gateway reconnect failed/);
 panel.toggleSelected(1);
 panel.toggleSelected(2);
 await panel.copySelected();
 assert.match(copies.at(-1), /Gateway reconnect failed/);
 assert.match(panel.renderLogs(), /Copied 2 selected entries/);
 await panel.copyResults();
 assert.equal(copies.at(-1), 'filtered log text');
 assert.match(panel.renderLogs(), /Copied 2 filtered entries/);
 assert.match(panel.renderLogs(), /row limit/);
 await panel.downloadLogs('json');
 assert.match(downloads.at(-1).csv, /Gateway reconnect failed/);
 assert.equal(downloads.at(-1).filename, 'guildsync-system-logs.json');
 assert.match(panel.renderLogs(), /Downloaded 2 entries as JSON/);
});

test('highlighting escapes untrusted log text and preserves phrase matches', () => {
 assert.equal(highlightLogText('Gateway TIMEOUT <b>', { search: 'timeout' }), 'Gateway <mark class="diag-highlight">TIMEOUT</mark> &lt;b&gt;');
 assert.equal(highlightLogText('Gateway Reconnect failed', { phrase: 'reconnect failed' }), 'Gateway <mark class="diag-highlight">Reconnect failed</mark>');
 assert.equal(highlightLogText('<img src=x onerror=alert(1)>', { search: 'img' }), '&lt;<mark class="diag-highlight">img</mark> src=x onerror=alert(1)&gt;');
 const html = renderSystemLogs({
  filter: { ...emptyLogFilter(), search: 'line' }, rows: [{ ...logRows()[0], message: `line one${String.fromCharCode(10)}line two <script>alert(1)</script>` }],
  pagination: { page: 1, limit: 50, total: 1 }, stats: { total: 1, bySeverity: [{ severity: 'ERROR', count: 1 }] },
  viewStyle: 'console', monospace: true, selected: new Set([1]), expanded: new Set([1])
 });
 assert.match(html, /diag-console/);
 assert.match(html, /<mark class="diag-highlight">line<\/mark> one/);
 assert.doesNotMatch(html, /<script>/);
 assert.match(html, /&lt;script&gt;/);
 assert.match(html, /<\/mark> two &lt;script&gt;/);
});

test('diagnostics settings render effective values, sources, live-apply state, statistics and confirmed actions',()=>{
 const html=renderSystemDiagnosticsSettings({
  settings:[
   {key:'SYSTEM_LOG_ENABLED',label:'Collect centralized logs',type:'boolean',value:true,defaultValue:true,source:'Built-in default',sourceKind:'default',section:'Logging',group:'System diagnostics',help:'Stores log entries.',applyNote:'Applies live.',restartRequired:false},
   {key:'SYSTEM_LOG_LEVEL',label:'Minimum stored severity',type:'select',options:['TRACE','INFO','WARN'],value:'WARN',defaultValue:'INFO',source:'GuildSync override',sourceKind:'override',section:'Logging',group:'System diagnostics',help:'Filters stored entries.',applyNote:'Applies live.',restartRequired:false},
   {key:'SYSTEM_HEALTH_HEARTBEAT_INTERVAL_SECONDS',label:'Heartbeat interval',type:'number',min:5,max:300,value:20,defaultValue:15,source:'.env',sourceKind:'environment',section:'Health monitoring',group:'System diagnostics',help:'Heartbeat frequency.',applyNote:'Applies live.',restartRequired:false}
  ],
  stats:{storedEntries:12,oldestEntry:stamp(-1000),newestEntry:stamp(-100),databaseBytes:4096,pendingQueue:2,droppedEntries:1,failedWrites:3,lastSuccessfulFlush:stamp(-50),lastRetentionCleanup:stamp(-500),lastRetentionDeleted:4,fallback:{enabled:true,available:true,files:2,bytes:2048}},
  audit:[{action:'diagnostics.settings.update',actorId:'admin-1',createdAt:stamp(-10),details:{key:'SYSTEM_LOG_LEVEL'}}],
  confirm:{action:'cleanup',label:'Run retention cleanup'},deleteDate:'2026-01-01'
 });
 assert.match(html,/Built-in default/);assert.match(html,/GuildSync override/);assert.match(html,/\.env/);
 assert.match(html,/Applies live/);assert.match(html,/12/);assert.match(html,/Last successful flush/);assert.match(html,/2 files/);
 assert.match(html,/Confirm Run retention cleanup\?/);assert.match(html,/data-diag-action="confirm-destructive"/);assert.match(html,/2026-01-01/);
 assert.match(html,/diagnostics.settings.update/);assert.match(html,/SYSTEM_LOG_LEVEL/);
 assert.doesNotMatch(html,/<script>/);
});

test('large historical results display the page limit rather than offering a failing next page',()=>{
 const html=renderSystemLogs({pagination:{page:250,limit:50,total:500000,maxPage:250,hasMore:false}});
 assert.match(html,/Page 250 of 250/);
 assert.match(html,/data-diag-action="page-next" disabled/);
 assert.match(html,/Narrow the time range or filters/);
});

test('live delivery shows a historical recovery note even while following newest entries',async()=>{
 const {panel}=panelFor();
 panel.setActive(true);
 panel.setSection('logs',{load:false});
 await panel.loadLogs();
 await panel.setLiveLogs(true);
 panel.applyLogEvents({ok:true,logs:[{...logRows()[0],rowId:9,severity:'INFO'}],dropped:3});
 assert.match(panel.renderLogs(),/Some entries were skipped in the live feed/);
});

 test('one instance shows one aggregate status rather than a badge for every component',()=>{
 const current=summary(),backend=current.services[0];backend.components=[...backend.components,{...backend.components[0],component:'banking-sync',state:'Degraded'}];
 const html=renderSystemHealth({summary:current,expanded:new Set(['backend'])});
 const instanceTable=html.split('Instances reporting Backend Server')[1].split('</table>')[0];
 assert.equal((instanceTable.match(/class="diag-status /g)||[]).length,1);
 assert.match(instanceTable,/2 components/);
 assert.match(html,/data-instance-id="backend-1"/);
 });
 test('normal startup transitions are not labeled outages and recovery links include INFO and the instance',()=>{
 const html=renderSystemHealth({summary:summary(),transitions:[{service:'backend',component:'starting-only',from_state:'Unknown',to_state:'Starting',observed_at:stamp(-1)}]});
 assert.doesNotMatch(html,/<strong>Backend Server · starting-only/);
 const target=transitionLogFilter({service:'backend',instance_id:'backend-1',to_state:'Operational',observed_at:stamp(-1)});
 assert.ok(target.severities.includes('INFO'));assert.equal(target.instanceId,'backend-1');
 });
 test('health status cards filter current components instead of guessing log severity',()=>{
 const html=renderSystemHealth({summary:summary()});
 assert.match(html,/data-diag-action="filter-health" data-state="warning"/);
 const filtered=renderSystemHealth({summary:summary(),stateFilter:'degraded',expanded:new Set(['discord-bot'])});
 assert.doesNotMatch(filtered,/diag-service-name">Backend Server/);assert.match(filtered,/Showing degraded components/);
 });
 test('unknown latency is not converted to zero in live summaries',()=>{
 const grouped=groupServiceHealth([{service:'backend',component:'event',instanceId:'one',state:'Unknown',responseLatencyMs:null,pendingWorkCount:null}]);
 assert.equal(grouped[0].responseLatencyMs,null);assert.equal(grouped[0].pendingWorkCount,null);
 });
 test('repeated rows inside a single live batch are deduplicated without hiding distinct events',async()=>{
 const {panel}=panelFor();panel.setActive(true);panel.setSection('logs',{load:false});await panel.loadLogs();await panel.setLiveLogs(true);
 const row={...logRows()[0],rowId:99};panel.applyLogEvents({ok:true,logs:[row,row,{...row,rowId:100}]});
 assert.equal(panel.state.logs.rows.filter(r=>r.rowId===99).length,1);assert.equal(panel.state.logs.rows.filter(r=>r.rowId===100).length,1);
 });

 test('live health refresh updates expanded details instead of leaving stale errors underneath a recovered header',async()=>{
 const {panel}=panelFor();panel.setActive(true);panel.setSection('health',{load:false});await panel.loadHealth();await panel.loadService('discord-bot');panel.state.health.expanded.add('discord-bot');
 panel.state.health.details.get('discord-bot').detail.details=[{component:'gateway',service:'discord-bot',instanceId:'bot-1',state:'Degraded',lastError:'stale-error-only'}];
 panel.applyHealthUpdate({ok:true,health:{components:[{component:'gateway',service:'discord-bot',instanceId:'bot-1',state:'Operational',lastError:null,reason:'Gateway recovered',lastHeartbeat:stamp(0)}]}});
 assert.doesNotMatch(panel.renderHealth(),/stale-error-only/);assert.match(panel.renderHealth(),/Gateway recovered/);
 });
 test('returning to service health clears a previous component-state filter',()=>{
 const {panel}=panelFor();panel.state.health.stateFilter='degraded';panel.openHealth('backend');assert.equal(panel.state.health.stateFilter,'');
 });

 test('wired status and log actions preserve state/instance context and selected history period',async()=>{
 const {panel,calls}=panelFor();panel.setSection('health',{load:false});await panel.loadHealth();
 const events={},container={addEventListener:(name,handler)=>events[name]=handler,contains:()=>true,closest:()=>null};
 panel.wire({root:{querySelector:()=>container}});
 const click=dataset=>events.click({target:{closest:()=>({dataset})},preventDefault(){}});
 click({diagAction:'filter-health',state:'degraded'});await new Promise(resolve=>setImmediate(resolve));
 assert.equal(panel.state.health.stateFilter,'degraded');assert.ok(panel.state.health.expanded.has('discord-bot'));
 click({diagAction:'open-logs',service:'discord-bot',instanceId:'bot-1',severities:'INFO,WARN,ERROR,FATAL',period:'custom',from:stamp(-60000),to:stamp(0)});
 assert.equal(panel.state.logs.filter.instanceId,'bot-1');assert.ok(panel.state.logs.filter.severities.includes('INFO'));
 await panel.setPeriod('7d');
 assert.equal(calls.filter(c=>c.event==='guildsync:request-system-health-transitions').at(-1).payload.since,new Date(NOW-7*86400000).toISOString());
 });

 test('a valid live snapshot clears a transient detail error',async()=>{
 const {panel}=panelFor({overrides:{'guildsync:request-system-health-service':()=>{throw Error('temporary-detail-failure');}}});
 panel.setActive(true);panel.setSection('health',{load:false});await panel.loadHealth();await panel.loadService('discord-bot');panel.state.health.expanded.add('discord-bot');
 panel.applyHealthUpdate({ok:true,health:{components:[{service:'discord-bot',component:'gateway',instanceId:'bot-1',state:'Operational',reason:'fresh-live-data'}]}});
 assert.doesNotMatch(panel.renderHealth(),/temporary-detail-failure/);assert.match(panel.renderHealth(),/fresh-live-data/);
 });
 test('a delayed detail response cannot overwrite a newer live snapshot',async()=>{
 let release;const pending=new Promise(resolve=>release=resolve);
 const {panel}=panelFor({overrides:{'guildsync:request-system-health-service':()=>pending}});
 panel.setActive(true);panel.setSection('health',{load:false});await panel.loadHealth();panel.state.health.expanded.add('discord-bot');
 const loading=panel.loadService('discord-bot');
 panel.applyHealthUpdate({ok:true,health:{components:[{service:'discord-bot',component:'gateway',instanceId:'bot-1',state:'Operational',reason:'fresh-live-data'}]}});
 release({ok:true,...summary().services[1],details:[{service:'discord-bot',component:'gateway',instanceId:'bot-1',state:'Degraded',lastError:'late-stale-failure'}]});await loading;
 assert.doesNotMatch(panel.renderHealth(),/late-stale-failure/);assert.match(panel.renderHealth(),/fresh-live-data/);
 });
