import { createHash, randomUUID } from 'node:crypto';
import { redact } from './system-log-core.js';

const CLIENT_ID = /^[A-Za-z0-9_-]{16,64}$/;
const EVENT_NAME = /^[A-Za-z0-9_.-]{1,64}$/;
const LEVELS = new Set(['DEBUG', 'INFO', 'WARN', 'ERROR']);
const OSES = new Set(['windows', 'darwin', 'linux']);
const ARCHES = new Set(['amd64', 'arm64', '386']);
const MAX_EVENTS = 100;
const MAX_BYTES = 256 * 1024;
const MAX_MESSAGE = 2000;
const MAX_STATE_TEXT = 1000;
const MAX_CLIENT_ROWS = 1200;
const REPORT_ID = /^[A-Za-z0-9_-]{16,64}$/;

const text = (value, max = MAX_STATE_TEXT) => String(value ?? '').slice(0, max);
const cleanDate = value => {
 const parsed = Date.parse(String(value ?? ''));
 return Number.isFinite(parsed) ? new Date(parsed).toISOString() : '';
};
const safeText = value => {
 let result = text(value, MAX_MESSAGE);
 result = result.replace(/[A-Za-z]:\[^\s"']{3,}/g, '[path]');
 result = result.replace(/\/(?:home|Users)\/[^\s"']+/g, '[path]');
 result = String(redact(result) ?? '');
 return result.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
};
const safeList = (value, max = 20) => Array.isArray(value) ? value.slice(0, max).map(item => safeText(item).slice(0, 80)).filter(Boolean) : [];
const safeFile = file => ({
 key: safeText(file?.key).slice(0, 40), label: safeText(file?.label).slice(0, 80), present: Boolean(file?.present),
 bytes: Math.max(0, Math.min(Number(file?.bytes) || 0, 1024 * 1024 * 1024)),
 modifiedAt: cleanDate(file?.modifiedAt)
});
const safeState = state => ({
 backendConnected: Boolean(state?.backendConnected),
 backendMessage: safeText(state?.backendMessage),
 authStatus: safeText(state?.authStatus).slice(0, 80),
 authRole: safeText(state?.authRole).slice(0, 40),
 esoRunning: Boolean(state?.esoRunning),
 esoMessage: safeText(state?.esoMessage),
 addOns: {
  directoryFound: Boolean(state?.addOns?.directoryFound),
  found: safeList(state?.addOns?.found),
  missing: safeList(state?.addOns?.missing),
  message: safeText(state?.addOns?.message)
 },
 savedVariables: {
  directoryAvailable: Boolean(state?.savedVariables?.directoryAvailable),
  files: Array.isArray(state?.savedVariables?.files) ? state.savedVariables.files.slice(0, 20).map(safeFile) : [],
  message: safeText(state?.savedVariables?.message)
 },
 fileWatcher: {
  watching: Boolean(state?.fileWatcher?.watching),
  enabledFiles: Math.max(0, Math.min(Number(state?.fileWatcher?.enabledFiles) || 0, 100)),
  totalFiles: Math.max(0, Math.min(Number(state?.fileWatcher?.totalFiles) || 0, 100)),
  message: safeText(state?.fileWatcher?.message)
 },
 lastSyncAt: cleanDate(state?.lastSyncAt),
 lastSuccessfulSyncAt: cleanDate(state?.lastSuccessfulSyncAt),
 lastSyncKind: safeText(state?.lastSyncKind).slice(0, 64),
 lastSyncOk: Boolean(state?.lastSyncOk),
 lastSyncMessage: safeText(state?.lastSyncMessage),
 queuePending: Math.max(0, Math.min(Number(state?.queuePending) || 0, 20)),
 lastUploadAt: cleanDate(state?.lastUploadAt),
 lastUploadOk: Boolean(state?.lastUploadOk),
 lastUploadMessage: safeText(state?.lastUploadMessage)
});

const stableEventId = (reportId, index) => {
 const hex = createHash('sha256').update(`${reportId}:${index}`).digest('hex').slice(0, 32);
 return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

export function validateDesktopDiagnosticReport(payload, { now = Date.now() } = {}) {
 if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw Error('Invalid desktop diagnostic report.');
 const clientId = String(payload.clientId || '').trim();
 if (!CLIENT_ID.test(clientId)) throw Error('Invalid desktop diagnostic client.');
 const os = String(payload.os || '').toLowerCase();
 const arch = String(payload.arch || '').toLowerCase();
 if (!OSES.has(os) || !ARCHES.has(arch)) throw Error('Unsupported desktop platform.');
 const events = Array.isArray(payload.events) ? payload.events : [];
 if (events.length > MAX_EVENTS) throw Error(`Send at most ${MAX_EVENTS} diagnostic events.`);
 const cleanEvents = [];
 for (const event of events) {
  const at = Date.parse(String(event?.at || ''));
  if (!Number.isFinite(at) || at < now - 7 * 86400000 || at > now + 5 * 60000) throw Error('A diagnostic event has an invalid time.');
  const level = String(event?.level || '').toUpperCase();
  if (!LEVELS.has(level)) throw Error('A diagnostic event has an invalid severity.');
  const name = String(event?.event || '').trim();
  if (!EVENT_NAME.test(name)) throw Error('A diagnostic event has an invalid name.');
  cleanEvents.push({ at: new Date(at).toISOString(), level, event: name, message: safeText(event?.message) });
 }
 const report = {
  reportId: REPORT_ID.test(String(payload.reportId || '')) ? String(payload.reportId) : '',
  clientId, version: safeText(payload.version).slice(0, 64) || 'unknown', os, arch,
  manual: payload.manual === true, temporary: payload.temporary === true,
  events: cleanEvents, state: safeState(payload.state)
 };
 if (Buffer.byteLength(JSON.stringify(report)) > MAX_BYTES) throw Error('Desktop diagnostic report is too large.');
 return report;
}

export function createDesktopDiagnosticsIngest({ store, database, now = Date.now, maxClientRows = MAX_CLIENT_ROWS } = {}) {
 if (!store || typeof store.appendBatch !== 'function') throw Error('System log store is required.');
 const limits = new Map();
 const rate = (key, manual, at) => {
  const cutoff = at - 3600000, entries = (limits.get(key) || []).filter(entry => entry.at > cutoff);
  if (!limits.has(key) && limits.size >= 5000) {
   for (const [candidate, history] of limits) if (!history.some(entry => entry.at > cutoff)) limits.delete(candidate);
   if (limits.size >= 5000) limits.delete(limits.keys().next().value);
  }
  const sameKind = entries.filter(entry => entry.manual === manual);
  const max = manual ? 4 : 6;
  if (sameKind.length >= max) throw Error('Too many desktop diagnostic reports. Try again later.');
  const gap = manual ? 60000 : 4 * 60000;
  if (sameKind.length && at - sameKind[sameKind.length - 1].at < gap) throw Error(manual ? 'Wait a minute before sending another report.' : 'Automatic diagnostic reports are limited to one every few minutes.');
  entries.push({ at, manual });
  limits.set(key, entries);
 };
 const pruneClient = async (instanceId) => {
  if (!database || typeof database.execute !== 'function') return;
  await database.execute(`DELETE FROM guildsync_system_logs WHERE service = 'desktop' AND instance_id = ? AND row_id <= (
   SELECT row_id FROM (SELECT row_id FROM guildsync_system_logs WHERE service = 'desktop' AND instance_id = ? ORDER BY row_id DESC LIMIT ?, 1) AS old_desktop_logs
  )`, [instanceId, instanceId, Math.max(1, Math.min(10000, Number(maxClientRows) || MAX_CLIENT_ROWS))]);
 };
 return async function ingest({ userId, report: payload } = {}) {
  const actor = String(userId || '').trim();
  if (!actor) throw Error('Sign in to submit desktop diagnostics.');
  const at = now();
  const report = validateDesktopDiagnosticReport(payload, { now: at });
  rate(actor + ':' + report.clientId, report.manual, at);
  const instanceId = 'desktop-' + report.clientId;
  const receivedAt = new Date(at).toISOString();
  const reportId = report.reportId || randomUUID();
  const events = report.events.map((event, index) => ({
   id: stableEventId(reportId, index), instanceId, timestamp: event.at, severity: event.level,
   hostname: 'desktop', message: `${event.event}: ${event.message}`, version: report.version,
   metadata: { source: 'desktop', os: report.os, arch: report.arch, checklist: event.event }
  }));
  events.push({
   id: stableEventId(reportId, 'summary'), instanceId, timestamp: receivedAt, severity: 'INFO', hostname: 'desktop',
   message: `Desktop diagnostic report (${report.manual ? 'manual' : 'automatic'}) from ${report.os}/${report.arch}.`,
   version: report.version, metadata: { source: 'desktop', manual: report.manual, temporary: report.temporary, state: report.state }
  });
  const accepted = await store.appendBatch('desktop', events);
  await pruneClient(instanceId);
  return { accepted: accepted.length, receivedAt, clientId: report.clientId };
 };
}

export function registerDesktopDiagnosticsSocket(socket, { ingest } = {}) {
 if (!socket || typeof ingest !== 'function') return;
 socket.on('guildsync:desktop-diagnostic-report', async (payload, callback) => {
  const reply = value => { if (typeof callback === 'function') callback(value); };
  try {
   if (!socket.guildSyncAuthenticated || socket.guildSyncAuthType !== 'GuildSync user') throw Error('Sign in to submit desktop diagnostics.');
   if (socket.guildSyncClientType === 'web') throw Error('Desktop diagnostic reports require the desktop client.');
   const userId = socket.guildSyncUser?.discord_user_id;
   if (!userId) throw Error('Sign in to submit desktop diagnostics.');
   reply({ ok: true, ...await ingest({ userId, report: payload }) });
  } catch (error) {
   reply({ ok: false, message: String(error?.message || error || 'Desktop diagnostic report failed.').slice(0, 300) });
  }
 });
}