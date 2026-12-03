// Administrator-facing health reads built on the live registry and durable history.
import { HEALTH_STATES } from './system-health-core.js';
import { SYSTEM_LOG_PERIODS } from './system-log-query.js';

const bad = message => { const error = new Error(message); error.status = 400; return error; };
const text = (value, max) => String(value ?? '').slice(0, max).trim();
// Unknown means "no evidence yet", so a working system outranks it; only a set with
// nothing better known reports Unknown.
const OVERALL_PRIORITY = ['Offline', 'Unreachable', 'Stopping', 'Degraded', 'Warning', 'Starting', 'Operational', 'Unknown', 'Disabled'];
// Client connections say who is using GuildSync, not whether the GuildSync services
// are healthy, and a closed client must never turn the whole system Offline.
const CLIENT_SERVICES = new Set(['desktop']);

export function overallHealth(states = []) {
 return OVERALL_PRIORITY.find(state => states.includes(state)) || 'Operational';
}

export function createSystemHealthQuery({ snapshot = () => ({ components: [] }), history = null, logQuery = null, now = Date.now } = {}) {
 const components = () => (snapshot()?.components || []);
 const logRange = input => {
  const period = text(input.period, 8) || '24h';
  if (!Object.hasOwn(SYSTEM_LOG_PERIODS, period)) throw bad('Period must be 1h, 24h, 7d, or 30d.');
  return { period };
 };
 const serviceSummary = (name, rows) => {
  const instances = new Set(rows.map(row => row.instanceId).filter(Boolean));
  const versions = [...new Set(rows.map(row => row.version).filter(Boolean))];
  const lastSeen = rows.map(row => row.lastHeartbeat).filter(Boolean).sort().at(-1) || null;
  const latest = values => values.filter(Boolean).sort().at(-1) || null;
  const latencies = rows.map(row => row.responseLatencyMs).filter(value => Number.isFinite(value));
  const pending = rows.map(row => row.pendingWorkCount).filter(value => Number.isFinite(value));
  return {
   service: name,
   state: overallHealth(rows.map(row => row.state)),
   instances: instances.size,
   versions,
   components: rows.map(row => ({
    component: row.component, state: row.state, instanceId: row.instanceId, version: row.version || '',
    connected: row.connected, alive: row.alive ?? null, clientType: row.metrics?.clientType || '', uptimeSeconds: row.uptimeSeconds ?? null, lastHeartbeat: row.lastHeartbeat || null,
    lastSuccessfulOperation: row.lastSuccessfulOperation || null, lastFailedOperation: row.lastFailedOperation || null,
    responseLatencyMs: Number.isFinite(row.responseLatencyMs) ? row.responseLatencyMs : null,
    pendingWorkCount: Number.isFinite(row.pendingWorkCount) ? row.pendingWorkCount : null,
    failedWorkCount: Number(row.failedWorkCount) || 0,
    hostname: row.hostname || '', lastError: row.lastError || null, reason: row.reason || ''
   })),
   lastSeen,
   // Row-level aggregates give the administration page its service summary without
   // one detail request per service.
   startedAt: rows.map(row => row.startedAt).filter(Boolean).sort().at(0) || null,
   lastSuccessfulOperation: latest(rows.map(row => row.lastSuccessfulOperation)),
   lastFailedOperation: latest(rows.map(row => row.lastFailedOperation)),
   responseLatencyMs: latencies.length ? Math.max(...latencies) : null,
   pendingWorkCount: pending.length ? pending.reduce((sum, value) => sum + value, 0) : null,
   failedWorkCount: rows.reduce((sum, row) => sum + (Number(row.failedWorkCount) || 0), 0),
   uptimeSeconds: Math.max(0, ...rows.map(row => Number(row.uptimeSeconds) || 0)),
   connected: rows.some(row => row.connected === true),
   hostnames: [...new Set(rows.map(row => row.hostname).filter(Boolean))]
  };
 };

 return {
  async summary(input = {}) {
   const current = snapshot() || {};
   const rows = current.components || [];
   const byService = new Map();
   for (const row of rows) {
    if (!byService.has(row.service)) byService.set(row.service, []);
    byService.get(row.service).push(row);
   }
   const services = [...byService].map(([name, list]) => serviceSummary(name, list)).sort((a, b) => a.service.localeCompare(b.service));
   // Desktop connections are reported in their own section, so the component counts
   // describe services only and a departed client is not an offline component.
   const serviceRows = rows.filter(row => !CLIENT_SERVICES.has(row.service));
   const counts = {};
   for (const row of serviceRows) counts[row.state] = (counts[row.state] || 0) + 1;
   const range = logRange(input);
   let logs = null;
   try { logs = logQuery ? await logQuery.statistics(range) : null; }
   catch { logs = { unavailable: true, total: null, bySeverity: [], byService: [] }; }
   return {
    generatedAt: current.generatedAt || new Date(now()).toISOString(),
    overall: overallHealth(rows.filter(row => !CLIENT_SERVICES.has(row.service)).map(row => row.state)),
    components: serviceRows.length,
    states: counts,
    services,
    logs,
    dropped: current.dropped ?? 0
   };
  },

  async service(name, input = {}) {
   const service = text(name, 32);
   if (!/^[\w.-]{1,32}$/.test(service)) throw bad('Invalid service name.');
   const rows = components().filter(row => row.service === service);
   if (!rows.length) { const error = Error('Service health was not found.'); error.status = 404; throw error; }
   const range = logRange(input);
   let logs = null;
   try { logs = logQuery ? await logQuery.statistics({ ...range, services: [service] }) : null; }
   catch { logs = { unavailable: true, total: null, bySeverity: [], byService: [] }; }
   return { ...serviceSummary(service, rows), details: rows, logs };
  },

  async instances() {
   const groups = new Map();
   for (const row of components()) {
    const key = `${row.service}\u0000${row.instanceId}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
   }
   return {
    instances: [...groups].map(([, rows]) => {
     const first = rows[0];
     return {
      service: first.service,
      instanceId: first.instanceId,
      hostname: first.hostname || '',
      version: first.version || '',
      state: overallHealth(rows.map(row => row.state)),
      startedAt: rows.map(row => row.startedAt).filter(Boolean).sort().at(0) || null,
      uptimeSeconds: Math.max(0, ...rows.map(row => Number(row.uptimeSeconds) || 0)),
      connected: rows.some(row => row.connected === true),
      lastHeartbeat: rows.map(row => row.lastHeartbeat).filter(Boolean).sort().at(-1) || null,
      components: rows.map(row => ({ component: row.component, state: row.state }))
     };
    }).sort((a, b) => a.service.localeCompare(b.service) || a.instanceId.localeCompare(b.instanceId))
   };
  },

  async history(input = {}) {
   if (!history?.history) throw Error('Health history is unavailable.');
   const service = text(input.service, 32), component = text(input.component, 80), instanceId = text(input.instanceId ?? input.instance_id, 128);
   const limit = Number(input.limit ?? 100);
   if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw bad('History limit must be between 1 and 100.');
   const cursor = input.cursor === undefined || input.cursor === null || input.cursor === '' ? 0 : Number(input.cursor);
   if (!Number.isSafeInteger(cursor) || cursor < 0) throw bad('Invalid history cursor.');
   return { ...await history.history({ service, component, instanceId, cursor, limit }) };
  },

  async transitions(input = {}) {
   if (!history?.history) throw Error('Health history is unavailable.');
   const fromState = text(input.fromState, 16), toState = text(input.toState, 16);
   for (const [label, value] of [['fromState', fromState], ['toState', toState]]) if (value && !HEALTH_STATES.has(value)) throw bad(`Unknown health state in ${label}.`);
   const since = input.since ? new Date(String(input.since)) : null;
   if (since && !Number.isFinite(since.getTime())) throw bad('The since value is not a valid date and time.');
   const limit = Number(input.limit ?? 50);
   if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw bad('Transition limit must be between 1 and 100.');
   const result = await history.history({
    service: text(input.service, 32), component: text(input.component, 80), instanceId: text(input.instanceId ?? input.instance_id, 128),
    fromState, toState, since: since ? since.toISOString() : '', cursor: 0, limit
   });
   return { transitions: result.rows, nextCursor: result.nextCursor ?? null };
  },

  async events(input = {}) {
   const rows = components();
   let service = text(input.service, 32);
   const component = text(input.component, 80);
   if (!service && component) service = rows.find(row => row.component === component)?.service || '';
   if (!service) throw bad('A service or known component is required.');
   const range = logRange(input);
   const result = await (logQuery || { list: async () => ({ logs: [] }) }).list({
    ...range, services: [service], severities: ['WARN', 'ERROR', 'FATAL'], limit: 50, sort: 'desc'
   });
   let transitions = [];
   if (component && history?.history) {
    try {
     const found = await history.history({ service, component, cursor: 0, limit: 50 });
     transitions = (found.rows || []).filter(row => !['Operational', 'Disabled'].includes(row.to_state));
    } catch {}
   }
   return { service, component: component || null, period: range.period, logs: result.logs || [], transitions };
  }
 };
}
