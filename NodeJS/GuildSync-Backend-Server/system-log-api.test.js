import test from 'node:test';
import assert from 'node:assert/strict';
import {registerSystemLogRoutes, registerSystemLogAdminSocket} from './system-log-api.js';
import {createSystemLogLive} from './system-log-live.js';

const fakeApp = () => {
 const routes = [];
 return { routes, get(path, ...handlers) { routes.push({ path, handlers }); } };
};
const fakeResponse = () => {
 const res = { statusCode: 200, headers: {}, body: undefined, sent: false };
 res.set = (name, value) => { if (typeof name === 'object') Object.assign(res.headers, name); else res.headers[name] = value; return res; };
 res.status = code => { res.statusCode = code; return res; };
 res.json = value => { res.body = value; return res; };
 res.send = value => { res.body = value; res.sent = true; return res; };
 return res;
};
const runRoute = async (route, req = { query: {}, params: {} }) => {
 const res = fakeResponse();
 let index = 0;
 const next = async () => { const handler = route.handlers[index++]; if (handler) await handler(req, res, next); };
 await next();
 await new Promise(resolve => setImmediate(resolve));
 return res;
};
const allow = (_req, _res, next) => next();
const deny = (_req, res) => res.status(403).json({ ok: false, message: 'denied' });
const fakeQuery = (overrides = {}) => {
 const calls = [];
 const result = (name, value) => async payload => { calls.push([name, payload]); return value; };
 return { calls,
  list: result('list', { logs: [], pagination: { page: 1, limit: 50, offset: 0, total: 0, hasMore: false } }),
  get: result('get', { log: { rowId: 7 } }),
  statistics: result('statistics', { total: 0, bySeverity: [], byService: [] }),
  series: result('series', { bucket: 'day', points: [] }),
  filterValues: async () => { calls.push(['filters']); return { services: ['backend'], severities: ['INFO'], hostnames: [], versions: [], instances: [] }; },
  exportCsv: result('exportCsv', { csv: 'a,b\r\n', rows: 1, truncated: false, maxRows: 2, filename: 'logs.csv' }),
  ...overrides };
};
const fakeSocket = () => {
 const handlers = {}, emitted = [];
 return { handlers, emitted, on(name, fn) { handlers[name] = fn; }, once() {}, emit(name, payload) { emitted.push([name, payload]); } };
};
const reply = (handlers, name, payload = {}) => new Promise(resolve => handlers[name](payload, resolve));

test('every log route is registered behind the administrator guard', () => {
 const app = fakeApp();
 registerSystemLogRoutes(app, { query: fakeQuery(), requireAdmin: allow });
 assert.equal(app.routes.length, 6);
 assert.ok(app.routes.every(route => route.handlers.length === 2));
 const denied = fakeApp();
 registerSystemLogRoutes(denied, { query: fakeQuery(), requireAdmin: deny });
 assert.equal(denied.routes.length, 6);
});

test('routes return filtered pages, statistics, filters and individual entries', async () => {
 const app = fakeApp(), query = fakeQuery();
 registerSystemLogRoutes(app, { query, requireAdmin: allow, exportRowLimit: 2 });
 const route = path => app.routes.find(item => item.path === path);

 let res = await runRoute(route('/api/guildsync/system-logs'), { query: { services: 'backend', page: '2' } });
 assert.equal(res.body.ok, true);
 assert.deepEqual(query.calls[0], ['list', { services: 'backend', page: '2' }]);

 res = await runRoute(route('/api/guildsync/system-logs/statistics'), { query: { period: '7d' } });
 assert.equal(res.body.ok, true);
 assert.equal(res.headers['Cache-Control'], 'no-store');

 res = await runRoute(route('/api/guildsync/system-logs/:rowId'), { query: {}, params: { rowId: '10' } });
 assert.equal(res.body.log.rowId, 7);

 res = await runRoute(route('/api/guildsync/system-log-filters'));
 assert.deepEqual(res.body.hostnames, []);
});

test('invalid filters return 400 and unknown entries return 404 without leaking internals', async () => {
 const bad = Error('Unknown service: nope.'); bad.status = 400;
 const missing = Error('System log entry was not found.'); missing.status = 404;
 const app = fakeApp();
 registerSystemLogRoutes(app, { query: { ...fakeQuery(), list: async () => { throw bad; }, get: async () => { throw missing; }, exportCsv: async () => { throw Error('SQL syntax near ...'); } }, requireAdmin: allow });
 const route = path => app.routes.find(item => item.path === path);
 assert.equal((await runRoute(route('/api/guildsync/system-logs'))).body.message, 'Unknown service: nope.');
 assert.equal((await runRoute(route('/api/guildsync/system-logs/:rowId'), { query: {}, params: { rowId: '99' } })).statusCode, 404);
 const failed = await runRoute(route('/api/guildsync/system-logs/export'));
 assert.equal(failed.statusCode, 500);
 assert.equal(failed.body.message, 'System log request failed.');
});

test('exports download as redacted CSV attachments with row metadata', async () => {
 const app = fakeApp();
 registerSystemLogRoutes(app, { query: fakeQuery(), requireAdmin: allow, exportRowLimit: 2 });
 const exportRoute = app.routes.find(item => item.path === '/api/guildsync/system-logs/export');
 const res = await runRoute(exportRoute, { query: { services: 'backend' } });
 assert.equal(res.statusCode, 200);
 assert.equal(res.headers['Content-Type'], 'text/csv; charset=utf-8');
 assert.match(res.headers['Content-Disposition'], /attachment; filename="logs.csv"/);
 assert.equal(res.headers['X-GuildSync-Export-Rows'], '1');
 assert.equal(res.headers['X-GuildSync-Export-Truncated'], 'false');
 assert.equal(res.body, 'a,b\r\n');
});

test('socket requests require authorization on every event', async () => {
 const socket = fakeSocket(), query = fakeQuery();
 let checks = 0;
 registerSystemLogAdminSocket(socket, { query, authorize: async () => { checks++; } });
 assert.deepEqual(Object.keys(socket.handlers).sort(), ['guildsync:request-system-log', 'guildsync:request-system-log-export', 'guildsync:request-system-log-filters',
  'guildsync:request-system-log-series', 'guildsync:request-system-log-statistics', 'guildsync:request-system-logs', 'guildsync:subscribe-system-logs', 'guildsync:unsubscribe-system-logs'].sort());
 for (const name of ['guildsync:request-system-logs', 'guildsync:request-system-log', 'guildsync:request-system-log-statistics', 'guildsync:request-system-log-series', 'guildsync:request-system-log-filters', 'guildsync:request-system-log-export']) {
  const result = await reply(socket.handlers, name, { rowId: 7 });
  assert.equal(result.ok, true);
 }
 assert.equal(checks, 6);

 const denied = fakeSocket();
 registerSystemLogAdminSocket(denied, { query: fakeQuery(), authorize: async () => { throw Error('System administrator access is required to view system diagnostics.'); } });
 const result = await reply(denied.handlers, 'guildsync:request-system-logs', {});
 assert.deepEqual(result, { ok: false, message: 'System administrator access is required to view system diagnostics.' });
});

test('replacing a live log subscription adds one socket cleanup listener', () => {
 const live = createSystemLogLive();
 const names = [];
 const socket = { emit() {}, once(name) { names.push(name); } };
 for (let i = 0; i < 12; i++) live.subscribe(socket, { services: ['backend'] }, async () => {});
 assert.deepEqual(names, ['disconnect', 'guildsync:account-removed']);
});

test('live subscriptions require authorization and deliver only matching entries', async () => {
 let clock = 1000;
 const socket = fakeSocket(), live = createSystemLogLive({ now: () => clock, recheckMs: 60000 });
 const query = fakeQuery();
 registerSystemLogAdminSocket(socket, { query, authorize: async () => {}, live });
 const subscribed = await reply(socket.handlers, 'guildsync:subscribe-system-logs', { services: ['backend'], severities: ['ERROR'] });
 assert.equal(subscribed.ok, true);
 assert.deepEqual(subscribed.subscription, { services: ['backend'], severities: ['ERROR'], instanceId: null, hostname: null });
 const event = timestamp => ({ service: 'backend', severity: 'ERROR', instanceId: 'backend-one', hostname: 'host', version: '', correlationId: 'req', message: 'failed', stack: '', timestamp });
 await live.publish([event('2026-12-03T11:00:00Z'), { ...event('2026-12-03T11:00:00Z'), severity: 'INFO' }]);
 assert.equal(socket.emitted.length, 1);
 assert.equal(socket.emitted[0][0], 'guildsync:system-log-events');
 assert.equal(socket.emitted[0][1].logs.length, 1);
 assert.equal((await reply(socket.handlers, 'guildsync:unsubscribe-system-logs')).removed, true);
 await live.publish([event('2026-12-03T11:00:00Z')]);
 assert.equal(socket.emitted.length, 1);

 const unauthorized = fakeSocket();
 registerSystemLogAdminSocket(unauthorized, { query, authorize: async () => { throw Error('System administrator access is required to view system diagnostics.'); }, live });
 assert.equal((await reply(unauthorized.handlers, 'guildsync:subscribe-system-logs', {})).ok, false);
 assert.equal(live.size(), 0);

 let allowStream = true;
 const revocable = fakeSocket();
 live.subscribe(revocable, {}, async () => { if (!allowStream) throw Error('demoted'); });
 await live.publish([event('2026-12-03T11:00:00Z')]);
 assert.equal(revocable.emitted.length, 1);
 allowStream = false;
 clock += 60000;
 await live.publish([event('2026-12-03T11:00:00Z')]);
 assert.equal(revocable.emitted.at(-1)[0], 'guildsync:system-logs-subscription-revoked');
});

test('export format selects JSON and text content types', async () => {
 const query = fakeQuery({
  exportFormatted: async (payload, options) => ({
   content: options.format === 'json' ? '[{"message":"safe"}]' : 'safe log' + String.fromCharCode(10),
   format: options.format, rows: 0, truncated: false, maxRows: 2, filename: `logs.${options.format}`
  })
 });
 const app = fakeApp();
 registerSystemLogRoutes(app, { query, requireAdmin: allow, exportRowLimit: 2 });
 const exportRoute = app.routes.find(item => item.path === '/api/guildsync/system-logs/export');
 const json = await runRoute(exportRoute, { query: { format: 'json' } });
 assert.equal(json.statusCode, 200);
 assert.equal(json.headers['Content-Type'], 'application/json; charset=utf-8');
 assert.match(json.headers['Content-Disposition'], /filename="logs.json"/);
 assert.equal(json.body, '[{"message":"safe"}]');
 const text = await runRoute(exportRoute, { query: { format: 'text' } });
 assert.equal(text.headers['Content-Type'], 'text/plain; charset=utf-8');
 assert.equal(text.body, 'safe log' + String.fromCharCode(10));
});
