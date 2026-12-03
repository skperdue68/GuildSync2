// Authenticated HTTP and Socket.IO administration surface for central logs.
// Every route and event re-runs the deployment's system-administrator check.
const SAFE_MESSAGE = 'System log request failed.';

const failure = error => {
 const status = [400, 404].includes(error?.status) ? error.status : /unavailable/i.test(String(error?.message)) ? 503 : 500;
 return { status, message: status === 500 ? SAFE_MESSAGE : error.message };
};

export function registerSystemLogRoutes(app, { query, requireAdmin, exportRowLimit = 10000 } = {}) {
 const route = (path, handler) => {
  app.get(path, requireAdmin, (req, res) => {
   res.set('Cache-Control', 'no-store');
   Promise.resolve()
    .then(() => handler(req))
    .then(body => res.json({ ok: true, ...body }))
    .catch(error => { const detail = failure(error); res.status(detail.status).json({ ok: false, message: detail.message }); });
  });
 };
 route('/api/guildsync/system-logs', req => query.list(req.query || {}));
 route('/api/guildsync/system-logs/statistics', req => query.statistics(req.query || {}));
 route('/api/guildsync/system-logs/series', req => query.series(req.query || {}));
 route('/api/guildsync/system-log-filters', () => query.filterValues());
 // Exports download as a file so a large result is not doubled by JSON encoding.
 app.get('/api/guildsync/system-logs/export', requireAdmin, async (req, res) => {
  try {
   const format = String(req.query?.format || 'csv').toLowerCase();
   const result = query.exportFormatted
    ? await query.exportFormatted(req.query || {}, { maxRows: exportRowLimit, format })
    : await query.exportCsv(req.query || {}, { maxRows: exportRowLimit });
   const type = format === 'json' ? 'application/json; charset=utf-8' : format === 'text' ? 'text/plain; charset=utf-8' : 'text/csv; charset=utf-8';
   res.set({ 'Cache-Control': 'no-store', 'Content-Type': type,
    'Content-Disposition': `attachment; filename="${result.filename}"`,
    'X-GuildSync-Export-Rows': String(result.rows), 'X-GuildSync-Export-Truncated': String(result.truncated) });
   res.send(result.content ?? result.csv);
  } catch (error) {
   const detail = failure(error);
   res.status(detail.status).json({ ok: false, message: detail.message });
  }
 });
 route('/api/guildsync/system-logs/:rowId', req => query.get(req.params.rowId));
}

export function registerSystemLogAdminSocket(socket, { query, authorize, live = null, exportRowLimit = 2000 } = {}) {
 const handle = (event, work) => socket.on(event, async (payload = {}, callback) => {
  if (typeof callback !== 'function') return;
  try { await authorize(); callback({ ok: true, ...await work(payload || {}) }); }
  catch (error) { callback({ ok: false, message: safeSocketMessage(error) }); }
 });
 handle('guildsync:request-system-logs', payload => query.list(payload));
 handle('guildsync:request-system-log', payload => query.get(payload.rowId ?? payload.id));
 handle('guildsync:request-system-log-statistics', payload => query.statistics(payload));
 handle('guildsync:request-system-log-series', payload => query.series(payload));
 handle('guildsync:request-system-log-filters', () => query.filterValues());
 handle('guildsync:request-system-log-export', async payload => {
  const format = String(payload?.format || 'csv').toLowerCase();
  if (!query.exportFormatted) return query.exportCsv(payload, { maxRows: exportRowLimit });
  const result = await query.exportFormatted(payload, { maxRows: exportRowLimit, format });
  return format === 'csv' ? { ...result, csv: result.content } : result;
 });

 const subscribe = async (payload, callback) => {
  if (typeof callback !== 'function') return;
  try {
   if (!live) throw Error('Live log streaming is unavailable.');
   await authorize();
   callback({ ok: true, subscription: live.subscribe(socket, payload || {}, authorize) });
  } catch (error) { callback({ ok: false, message: safeSocketMessage(error) }); }
 };
 socket.on('guildsync:subscribe-system-logs', subscribe);
 socket.on('guildsync:unsubscribe-system-logs', (_payload = {}, callback) => {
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
