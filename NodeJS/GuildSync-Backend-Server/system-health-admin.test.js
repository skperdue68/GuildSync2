import test from 'node:test';
import assert from 'node:assert/strict';
import {createSystemHealthQuery, overallHealth} from './system-health-query.js';
import {createSystemHealthLive} from './system-health-live.js';
import {createSystemHealthStore} from './system-health-store.js';
import {registerSystemHealthRoutes, registerSystemHealthAdminSocket} from './system-health-api.js';

const components = () => [
 { service: 'backend', component: 'backend', instanceId: 'backend-1', hostname: 'host-a', version: '2.2.5', state: 'Operational', connected: true, uptimeSeconds: 900, lastHeartbeat: '2026-12-03T11:59:00.000Z', startedAt: '2026-12-03T11:44:00.000Z' },
 { service: 'backend', component: 'database', instanceId: 'backend-1', hostname: 'host-a', version: '2.2.5', state: 'Operational', connected: true, uptimeSeconds: 900, lastHeartbeat: '2026-12-03T11:59:00.000Z', startedAt: '2026-12-03T11:44:00.000Z' },
 { service: 'discord-bot', component: 'bot', instanceId: 'bot-1', hostname: 'host-b', version: '2.2.4', state: 'Unreachable', connected: false, uptimeSeconds: 120, lastHeartbeat: '2026-12-03T11:50:00.000Z', startedAt: '2026-12-03T11:40:00.000Z' },
 { service: 'discord-bot', component: 'raffle-announcements', instanceId: 'bot-1', hostname: 'host-b', version: '2.2.4', state: 'Warning', connected: false, uptimeSeconds: 120, lastHeartbeat: '2026-12-03T11:50:00.000Z', startedAt: '2026-12-03T11:40:00.000Z' }
];
const snapshot = () => ({ generatedAt: '2026-12-03T12:00:00.000Z', collectorId: 'backend-1', dropped: 0, components: components() });
const logStats = calls => async input => { calls.push(input); return { total: 4, bySeverity: [{ severity: 'ERROR', count: 1 }], byService: [{ service: 'backend', count: 3 }] }; };
const historyCalls = rows => {
 const calls = [];
 return { calls, history: async input => { calls.push(input); return { rows: rows || [], nextCursor: 12 }; } };
};

test('overall health prefers the most severe state', () => {
 assert.equal(overallHealth(['Operational', 'Disabled']), 'Operational');
 assert.equal(overallHealth(['Operational', 'Warning']), 'Warning');
 assert.equal(overallHealth(['Degraded', 'Unreachable']), 'Unreachable');
 assert.equal(overallHealth(['Offline', 'Unreachable']), 'Offline');
 assert.equal(overallHealth(['Operational', 'Unknown']), 'Operational', 'no evidence yet does not outrank a working system');
 assert.equal(overallHealth(['Operational', 'Unknown', 'Disabled']), 'Operational');
 assert.equal(overallHealth(['Starting', 'Unknown']), 'Starting');
 assert.equal(overallHealth(['Unknown']), 'Unknown');
 assert.equal(overallHealth(['Unknown', 'Disabled']), 'Unknown');
 assert.equal(overallHealth([]), 'Operational');
});

test('desktop client rows do not decide overall service health', async () => {
 const rows = [
  { service: 'backend', component: 'backend', instanceId: 'backend-1', state: 'Operational', connected: true },
  { service: 'discord-bot', component: 'bot', instanceId: 'bot-1', state: 'Operational', connected: true },
  { service: 'desktop', component: 'desktop', instanceId: 'client-1', state: 'Offline', connected: false, metrics: { clientType: 'web' } }
 ];
 const health = createSystemHealthQuery({ snapshot: () => ({ generatedAt: '2026-12-03T12:00:00.000Z', components: rows }) });
 const summary = await health.summary({});
 assert.equal(summary.overall, 'Operational');
 const clientService = summary.services.find(service => service.service === 'desktop');
 assert.equal(clientService.state, 'Offline', 'the client row is still listed');
 assert.equal(clientService.components[0].clientType, 'web', 'the connection keeps its client type');
 assert.equal(summary.components, 2, 'client connections are not service components');
 assert.deepEqual(summary.states, { Operational: 2 }, 'a departed client is not an offline component');
});

test('summary groups services, states, instances, versions and log counts', async () => {
 const calls = [], history = historyCalls();
 const health = createSystemHealthQuery({ snapshot, history, logQuery: { statistics: logStats(calls) }, now: () => Date.parse('2026-12-03T12:00:00Z') });
 const summary = await health.summary({ period: '7d' });
 assert.equal(summary.overall, 'Unreachable');
 assert.equal(summary.components, 4);
 assert.deepEqual(summary.states, { Operational: 2, Unreachable: 1, Warning: 1 });
 assert.equal(summary.services.length, 2);
 const bot = summary.services.find(service => service.service === 'discord-bot');
 assert.equal(bot.state, 'Unreachable');
 assert.equal(bot.instances, 1);
 assert.deepEqual(bot.versions, ['2.2.4']);
 assert.equal(summary.logs.total, 4);
 assert.equal(calls[0].period, '7d');
 await assert.rejects(health.summary({ period: '90d' }), /Period must be/);
});

test('service detail includes components and rejects unknown names', async () => {
 const calls = [], health = createSystemHealthQuery({ snapshot, logQuery: { statistics: logStats(calls) } });
 const detail = await health.service('discord-bot', { period: '1h' });
 assert.equal(detail.state, 'Unreachable');
 assert.equal(detail.details.length, 2);
 assert.equal(calls[0].services[0], 'discord-bot');
 await assert.rejects(health.service('missing'), /not found/);
 await assert.rejects(health.service('bad/name'), /Invalid service/);
});

test('instances expose versions, uptime and per-instance component states', async () => {
 const health = createSystemHealthQuery({ snapshot });
 const { instances } = await health.instances();
 assert.equal(instances.length, 2);
 const bot = instances.find(instance => instance.service === 'discord-bot');
 assert.equal(bot.instanceId, 'bot-1');
 assert.equal(bot.uptimeSeconds, 120);
 assert.equal(bot.version, '2.2.4');
 assert.equal(bot.state, 'Unreachable');
 assert.deepEqual(bot.components.map(item => item.component).sort(), ['bot', 'raffle-announcements']);
});

test('history and transitions validate input and pass filters through', async () => {
 const history = historyCalls([{ row_id: 7, service: 'backend', component: 'database', from_state: 'Operational', to_state: 'Degraded' }]);
 const health = createSystemHealthQuery({ snapshot, history });
 const page = await health.history({ service: 'backend', component: 'database', instanceId: 'backend-1', limit: 20 });
 assert.equal(page.nextCursor, 12);
 assert.deepEqual(history.calls[0], { service: 'backend', component: 'database', instanceId: 'backend-1', cursor: 0, limit: 20 });
 await assert.rejects(health.history({ limit: 500 }), /between 1 and 100/);
 await assert.rejects(health.history({ cursor: -1 }), /cursor/);

 const transitions = await health.transitions({ service: 'backend', toState: 'Degraded', since: '2026-12-01T00:00:00Z', limit: 10 });
 assert.equal(transitions.transitions.length, 1);
 assert.equal(history.calls[1].toState, 'Degraded');
 assert.equal(history.calls[1].since, '2026-12-01T00:00:00.000Z');
 await assert.rejects(health.transitions({ toState: 'Broken' }), /Unknown health state/);

 const unavailable = createSystemHealthQuery({ snapshot });
 await assert.rejects(unavailable.history({}), /unavailable/);
});

test('component errors combine recent warnings with failed transitions', async () => {
 const calls = [];
 const history = historyCalls([
  { row_id: 2, component: 'database', to_state: 'Operational' },
  { row_id: 1, component: 'database', to_state: 'Degraded' }
 ]);
 const logQuery = { list: async input => { calls.push(input); return { logs: [{ rowId: 5, severity: 'ERROR' }] }; } };
 const health = createSystemHealthQuery({ snapshot, history, logQuery });
 const events = await health.events({ component: 'database', period: '24h' });
 assert.equal(events.service, 'backend');
 assert.deepEqual(calls[0].severities, ['WARN', 'ERROR', 'FATAL']);
 assert.equal(calls[0].services[0], 'backend');
 assert.equal(events.logs.length, 1);
 assert.deepEqual(events.transitions.map(row => row.to_state), ['Degraded']);
 await assert.rejects(health.events({}), /service or known component/);
});

test('health history filters are parameterized instead of concatenated', async () => {
 const calls = [];
 const pool = { query: async () => [{}], execute: async (sql, args) => { calls.push([sql, args]); return [[]]; } };
 const store = createSystemHealthStore({ pool, settings: { retentionDays: 30, maxHistoryRows: 100 } });
 await store.history({ service: 'backend', component: 'database', instanceId: 'backend-1', fromState: 'Operational', toState: 'Degraded', since: '2026-12-01T00:00:00Z', limit: 20 });
 const [sql, args] = calls.at(-1);
 for (const clause of ['service = ?', 'component = ?', 'instance_id = ?', 'from_state = ?', 'to_state = ?', 'received_at >= ?', 'LIMIT ?']) assert.ok(sql.includes(clause), clause);
 assert.deepEqual(args.slice(0, 6), ['backend', 'database', 'backend-1', 'Operational', 'Degraded', '2026-12-01 00:00:00.000']);
 assert.equal(args.at(-1), 20);
 await assert.rejects(store.history({ since: 'not-a-date' }), /Invalid history start time/);
});

test('health routes and every socket event run the administrator guard', async () => {
 const app = { routes: [], get(path, ...handlers) { this.routes.push({ path, handlers }); } };
 const health = { summary: async () => ({ overall: 'Operational', components: 0 }), service: async () => ({ service: 'backend' }), instances: async () => ({ instances: [] }),
  history: async () => ({ rows: [] }), transitions: async () => ({ transitions: [] }), events: async () => ({ logs: [] }) };
 registerSystemHealthRoutes(app, { health, requireAdmin: (_req, _res, next) => next() });
 assert.equal(app.routes.length, 6);
 assert.ok(app.routes.every(route => route.handlers.length === 2));

 const handlers = {};
 const socket = { on(name, fn) { handlers[name] = fn; } };
 let checks = 0;
 registerSystemHealthAdminSocket(socket, { health, authorize: async () => { checks++; } });
 const names = ['guildsync:request-system-health-summary', 'guildsync:request-system-health-service', 'guildsync:request-system-health-instances', 'guildsync:request-system-health-transitions', 'guildsync:request-system-health-events'];
 for (const name of names) {
  const result = await new Promise(resolve => handlers[name]({ service: 'backend' }, resolve));
  assert.equal(result.ok, true);
 }
 assert.equal(checks, names.length);

 const deniedSocket = {};
 const deniedHandlers = {};
 deniedSocket.on = (name, fn) => { deniedHandlers[name] = fn; };
 registerSystemHealthAdminSocket(deniedSocket, { health, authorize: async () => { throw Error('System administrator access is required to view system diagnostics.'); } });
 assert.equal((await new Promise(resolve => deniedHandlers['guildsync:request-system-health-summary']({}, resolve))).ok, false);
});

test('replacing a live health subscription adds one socket cleanup listener', () => {
 const live = createSystemHealthLive({ now: () => 1000 });
 const names = [];
 const socket = { emit() {}, once(name) { names.push(name); } };
 for (let i = 0; i < 12; i++) live.subscribe(socket, {}, async () => {});
 assert.deepEqual(names, ['disconnect', 'guildsync:account-removed']);
 const replacement = { emit() {}, once(name) { names.push(name); } };
 live.subscribe(replacement, {}, async () => {});
 assert.deepEqual(names, ['disconnect', 'guildsync:account-removed', 'disconnect', 'guildsync:account-removed']);
});

test('live health updates filter services and revoke expired authorization', async () => {
 let clock = 1000;
 const live = createSystemHealthLive({ now: () => clock, minIntervalMs: 0, recheckMs: 1000 });
 const emitted = [];
 const socket = { emit(name, payload) { emitted.push([name, payload]); }, once() {} };
 live.subscribe(socket, { services: ['discord-bot'] }, async () => {});
 live.publish(snapshot());
 await new Promise(resolve => setTimeout(resolve, 0));
 assert.equal(emitted.length, 1);
 assert.equal(emitted[0][0], 'guildsync:system-health-update');
 assert.deepEqual(emitted[0][1].health.components.map(row => row.service), ['discord-bot', 'discord-bot']);

 let allowed = true;
 const checked = [];
 const other = { emit(name, payload) { checked.push([name, payload]); }, once() {} };
 live.subscribe(other, {}, async () => { if (!allowed) throw Error('demoted'); });
 clock += 2000; allowed = false;
 live.publish(snapshot());
 await new Promise(resolve => setTimeout(resolve, 0));
 assert.equal(checked.at(-1)[0], 'guildsync:system-health-subscription-revoked');
 assert.equal(live.size(), 1);
 live.stop();
 assert.equal(live.size(), 0);
});

test('service summaries carry the metrics the administration page shows', async () => {
 const health = createSystemHealthQuery({ snapshot: () => ({ generatedAt: '2026-12-03T12:00:00.000Z', components: [
  { service: 'backend', component: 'database', instanceId: 'backend-1', hostname: 'host-a', version: '2.2.6', state: 'Operational', connected: true, alive: true, uptimeSeconds: 900, lastHeartbeat: '2026-12-03T11:59:00.000Z', startedAt: '2026-12-03T11:44:00.000Z', lastSuccessfulOperation: '2026-12-03T11:58:00.000Z', lastFailedOperation: null, responseLatencyMs: 3, pendingWorkCount: 4, failedWorkCount: 1, reason: 'Query succeeded.' },
  { service: 'backend', component: 'guildsync-api', instanceId: 'backend-1', hostname: 'host-a', version: '2.2.6', state: 'Warning', connected: true, alive: true, uptimeSeconds: 900, lastHeartbeat: '2026-12-03T11:59:30.000Z', lastSuccessfulOperation: '2026-12-03T11:59:00.000Z', lastFailedOperation: '2026-12-03T11:57:00.000Z', responseLatencyMs: 11, pendingWorkCount: null, failedWorkCount: 0, lastError: 'Recent API response failed.' }
 ] }) });
 const { services } = await health.summary({ period: '1h' });
 const backend = services.find(service => service.service === 'backend');
 assert.equal(backend.uptimeSeconds, 900);
 assert.equal(backend.lastSuccessfulOperation, '2026-12-03T11:59:00.000Z');
 assert.equal(backend.lastFailedOperation, '2026-12-03T11:57:00.000Z');
 assert.equal(backend.responseLatencyMs, 11);
 assert.equal(backend.pendingWorkCount, 4, 'a component without a queue size does not invent pending work');
 assert.equal(backend.failedWorkCount, 1);
 assert.equal(backend.connected, true);
 assert.deepEqual(backend.hostnames, ['host-a']);
 assert.equal(backend.components.length, 2);
 assert.equal(backend.components[0].responseLatencyMs, 3);
 assert.equal(backend.components[0].pendingWorkCount, 4);
 assert.equal(backend.components[0].lastError, null);
 assert.equal(backend.components[1].pendingWorkCount, null);
 assert.equal(backend.components[1].lastError, 'Recent API response failed.');
});
