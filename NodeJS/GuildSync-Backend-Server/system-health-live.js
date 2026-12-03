// Live health snapshots for subscribed system administrators. Publishes are throttled
// so a burst of transitions cannot flood the sockets that are watching them.
export const SYSTEM_HEALTH_UPDATE_NAME = 'guildsync:system-health-update';
export const SYSTEM_HEALTH_REVOKED_NAME = 'guildsync:system-health-subscription-revoked';

export function createSystemHealthLive({ now = Date.now, minIntervalMs = 2000, recheckMs = 30000, maxSubscribers = 200 } = {}) {
 const subscribers = new Map(), watched = new WeakSet();
 let latest = null, timer = null, lastSent = 0;
 const reply = (socket, event, payload) => { try { socket.emit(event, payload); } catch {} };
 const drop = (socket, reason) => {
  if (!subscribers.delete(socket)) return false;
  reply(socket, SYSTEM_HEALTH_REVOKED_NAME, { ok: false, reason });
  return true;
 };
 const flush = async () => {
  timer = null;
  if (!latest || !subscribers.size) return;
  lastSent = now();
  for (const [socket, entry] of [...subscribers]) {
   if (now() - entry.lastCheck >= recheckMs) {
    entry.lastCheck = now();
    try { await entry.authorize(); }
    catch { drop(socket, 'System administrator access could not be re-verified.'); continue; }
   }
   const components = entry.services.length ? latest.components.filter(row => entry.services.includes(row.service)) : latest.components;
   reply(socket, SYSTEM_HEALTH_UPDATE_NAME, { ok: true, health: { ...latest, components } });
  }
 };
 return {
  subscribe(socket, input = {}, authorize = async () => {}) {
   if (typeof authorize !== 'function') throw Error('Live health authorization is unavailable.');
   if (!subscribers.has(socket) && subscribers.size >= maxSubscribers) throw Error('Too many live health subscriptions are open.');
   const services = (Array.isArray(input.services) ? input.services : String(input.services ?? '').split(','))
    .map(value => String(value).trim()).filter(Boolean).slice(0, 16);
   if (services.some(service => !/^[\w.-]{1,32}$/.test(service))) throw Error('Invalid service filter.');
   subscribers.set(socket, { services, authorize, lastCheck: now() });
   // One cleanup per socket: replacing a subscription must not stack listeners.
   if (typeof socket.once === 'function' && !watched.has(socket)) {
    watched.add(socket);
    const remove = () => subscribers.delete(socket);
    socket.once('disconnect', remove);
    socket.once('guildsync:account-removed', remove);
   }
   return { services };
  },
  unsubscribe(socket) { return subscribers.delete(socket); },
  revoke(socket, reason = 'Your system administrator access changed.') { return drop(socket, reason); },
  revokeAll(reason) { for (const socket of [...subscribers.keys()]) drop(socket, reason); },
  size() { return subscribers.size; },
  publish(snapshot) {
   if (!snapshot) return;
   latest = snapshot;
   if (!subscribers.size) return;
   const wait = minIntervalMs - (now() - lastSent);
   if (wait > 0) {
    if (!timer) { timer = setTimeout(() => { void flush(); }, wait); timer.unref?.(); }
    return;
   }
   void flush();
  },
  stop() { if (timer) clearTimeout(timer); timer = null; subscribers.clear(); }
 };
}
