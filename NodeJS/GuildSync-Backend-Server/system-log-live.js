// Live, per-socket filtered log delivery for system administrators. Rows are already
// persisted and redacted by the store; authorization is rechecked while streaming.
import { parseLogFilter, matchesLogFilter } from './system-log-query.js';

export const SYSTEM_LOG_EVENTS_NAME = 'guildsync:system-log-events';
export const SYSTEM_LOG_REVOKED_NAME = 'guildsync:system-logs-subscription-revoked';

export function createSystemLogLive({ now = Date.now, recheckMs = 15000, maxSubscribers = 200, maxBatch = 100 } = {}) {
 const subscribers = new Map(), watched = new WeakSet();
 const reply = (socket, event, payload) => { try { socket.emit(event, payload); } catch {} };
 const drop = (socket, reason) => {
  if (!subscribers.delete(socket)) return false;
  reply(socket, SYSTEM_LOG_REVOKED_NAME, { ok: false, reason });
  return true;
 };
 return {
  subscribe(socket, input = {}, authorize = async () => {}) {
   if (typeof authorize !== 'function') throw Error('Live log authorization is unavailable.');
   if (!subscribers.has(socket) && subscribers.size >= maxSubscribers) throw Error('Too many live log subscriptions are open.');
   const filter = parseLogFilter(input, { now: now() });
   subscribers.set(socket, { filter, authorize, lastCheck: now(), busy: false });
   // One cleanup per socket: replacing a filter must not stack listeners.
   if (typeof socket.once === 'function' && !watched.has(socket)) {
    watched.add(socket);
    const remove = () => subscribers.delete(socket);
    socket.once('disconnect', remove);
    socket.once('guildsync:account-removed', remove);
   }
   return { services: filter.services, severities: filter.severities, instanceId: filter.instanceId || null, hostname: filter.hostname || null };
  },
  unsubscribe(socket) { return subscribers.delete(socket); },
  revoke(socket, reason = 'Your system administrator access changed.') { return drop(socket, reason); },
  revokeAll(reason) { for (const socket of [...subscribers.keys()]) drop(socket, reason); },
  size() { return subscribers.size; },
  async publish(events) {
   if (!Array.isArray(events) || !events.length || !subscribers.size) return 0;
   let delivered = 0;
   for (const [socket, entry] of [...subscribers]) {
    if (entry.busy) continue;
    const matching = events.filter(event => matchesLogFilter(event, entry.filter));
    if (!matching.length) continue;
    if (now() - entry.lastCheck >= recheckMs) {
     entry.lastCheck = now();
     try { await entry.authorize(); }
     catch { drop(socket, 'System administrator access could not be re-verified.'); continue; }
    }
    const batch = matching.slice(0, maxBatch);
    entry.busy = true;
    try { socket.emit(SYSTEM_LOG_EVENTS_NAME, { ok: true, logs: batch, dropped: matching.length - batch.length, at: new Date(now()).toISOString() }); delivered += batch.length; }
    catch { drop(socket, 'The live log connection closed.'); }
    finally { entry.busy = false; }
   }
   return delivered;
  }
 };
}
