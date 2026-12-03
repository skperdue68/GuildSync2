// Authenticated HTTP and Socket.IO administration surface for system health.
const SAFE_MESSAGE = 'System health request failed.';

const failure = error => {
 const status = [400, 404].includes(error?.status) ? error.status : /unavailable/i.test(String(error?.message)) ? 503 : 500;
 return { status, message: status === 500 ? SAFE_MESSAGE : error.message };
};

export function registerSystemHealthRoutes(app, { health, requireAdmin } = {}) {
 const route = (path, handler) => {
  app.get(path, requireAdmin, (req, res) => {
   res.set('Cache-Control', 'no-store');
   Promise.resolve()
    .then(() => handler(req))
    .then(body => res.json({ ok: true, ...body }))
    .catch(error => { const detail = failure(error); res.status(detail.status).json({ ok: false, message: detail.message }); });
  });
 };
 route('/api/guildsync/system-health', req => health.summary(req.query || {}));
 route('/api/guildsync/system-health/instances', () => health.instances());
 route('/api/guildsync/system-health/history', req => health.history(req.query || {}));
 route('/api/guildsync/system-health/transitions', req => health.transitions(req.query || {}));
 route('/api/guildsync/system-health/events', req => health.events(req.query || {}));
 route('/api/guildsync/system-health/services/:service', req => health.service(req.params.service, req.query || {}));
}

export function registerSystemHealthAdminSocket(socket, { health, authorize, live = null } = {}) {
 const handle = (event, work) => socket.on(event, async (payload = {}, callback) => {
  if (typeof callback !== 'function') return;
  try { await authorize(); callback({ ok: true, ...await work(payload || {}) }); }
  catch (error) { callback({ ok: false, message: safeSocketMessage(error) }); }
 });
 handle('guildsync:request-system-health-summary', payload => health.summary(payload));
 handle('guildsync:request-system-health-service', payload => health.service(payload.service, payload));
 handle('guildsync:request-system-health-instances', () => health.instances());
 handle('guildsync:request-system-health-transitions', payload => health.transitions(payload));
 handle('guildsync:request-system-health-events', payload => health.events(payload));

 socket.on('guildsync:subscribe-system-health', async (payload = {}, callback) => {
  if (typeof callback !== 'function') return;
  try {
   if (!live) throw Error('Live health updates are unavailable.');
   await authorize();
   callback({ ok: true, subscription: live.subscribe(socket, payload || {}, authorize) });
  } catch (error) { callback({ ok: false, message: safeSocketMessage(error) }); }
 });
 socket.on('guildsync:unsubscribe-system-health', (_payload = {}, callback) => {
  const removed = live ? live.unsubscribe(socket) : false;
  if (typeof callback === 'function') callback({ ok: true, removed });
 });
}

function safeSocketMessage(error) {
 if ([400, 404].includes(error?.status)) return error.message;
 if (/unavailable/i.test(String(error?.message))) return error.message;
 if (/administrator|account is required|switching|switched/i.test(String(error?.message))) return error.message;
 return SAFE_MESSAGE;
}
