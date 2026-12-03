import {withHealth,reportHealth,healthFailure,healthSuccess} from './system-health-hooks.js';
import crypto from 'node:crypto';
import {SOURCE_AUCTION, SOURCE_FFTG, fundraisingSettings} from './guild-fundraising.js';

// The auction and FFTG workbooks each run a small Apps Script that posts the
// edited worksheet here. A notification does not read Google: it starts (or
// restarts) a per-workbook wait, remembering every worksheet that changed. When
// the wait expires the changed worksheets are read together, so an officer
// editing for ten minutes costs one read instead of dozens.
export const DEBOUNCE_SETTING_KEY = 'GUILDSYNC_SHEETS_NOTIFY_DEBOUNCE_MINUTES';
export const DEFAULT_DEBOUNCE_MINUTES = 15;

// The wait is an administrator setting; an unusable stored value falls back to
// the 15-minute default rather than blocking notifications.
export function debounceMinutesFrom(settings) {
  const setting = Array.isArray(settings) ? settings.find(item => item.key === DEBOUNCE_SETTING_KEY) : null;
  const value = Number(setting?.value);
  return Number.isFinite(value) && value >= 1 ? Math.min(1440, Math.round(value)) : DEFAULT_DEBOUNCE_MINUTES;
}

// Which fundraising workbook a notification belongs to. Anything else is
// rejected: these tabs are only read for the two configured files.
export function sourceForWorkbook(spreadsheetId, settings = fundraisingSettings()) {
  const id = String(spreadsheetId || '').trim();
  if (!id) return null;
  if (id === String(settings.auctionSheetId || '').trim()) return SOURCE_AUCTION;
  if (id === String(settings.fftgSheetId || '').trim()) return SOURCE_FFTG;
  return null;
}

export function createSheetChangeSync({
  sync, log = async () => {}, now = () => Date.now(),
  setTimer = setTimeout, clearTimer = clearTimeout,
  debounceMs = () => DEFAULT_DEBOUNCE_MINUTES * 60000
} = {}) {
  if (typeof sync !== 'function') throw new Error('createSheetChangeSync needs a sync function.');
  const pending = new Map();

  const arm = source => {
    const state = pending.get(source);
    if (!state) return;
    if (state.timer) clearTimer(state.timer);
    const wait = Math.max(0, Number(debounceMs()) || 0);
    state.dueAt = now() + wait;
    state.timer = setTimer(() => { void flush(source); }, wait);
    state.timer?.unref?.();
  };

  const flush = async source => {
    const state = pending.get(source);
    if (!state) return {source, sheets: [], skipped: true};
    pending.delete(source);reportHealth('sheet-change-sync',{pendingWorkCount:pending.size,nextRunAt:null});
    if (state.timer) clearTimer(state.timer);
    const sheets = [...state.sheets];
    try {
      await log(`Guild fundraising ${source}: reading ${sheets.length} changed worksheet${sheets.length === 1 ? '' : 's'}: ${sheets.join(', ')}.`);
      await withHealth('sheet-change-sync',()=>sync({source, tabNames: sheets}));
      return {source, sheets};
    } catch (error) {
      await log(`Guild fundraising ${source}: change-triggered read failed: ${error.message}`);
      return {source, sheets, error: error.message};
    }
  };

  const notify = ({source, sheet}) => {
    if (!source) throw new Error('A workbook source is required.');
    const name = String(sheet || '').trim();
    if (!name) throw new Error('A worksheet name is required.');
    const state = pending.get(source) || {sheets: new Set(), dueAt: 0, timer: null};
    // Same worksheet again or a different worksheet of the same workbook: both
    // restart the wait, and the second one is remembered for the same read.
    state.sheets.add(name);
    pending.set(source, state);reportHealth('sheet-change-sync',{pendingWorkCount:pending.size,nextRunAt:new Date(now()+Math.max(0,Number(debounceMs())||0)).toISOString(),metrics:{phase:'debouncing'}});
    arm(source);
    return {source, dueAt: state.dueAt, sheets: [...state.sheets]};
  };

  const pendingState = () => [...pending].map(([source, state]) => ({source, dueAt: state.dueAt, sheets: [...state.sheets]}));

  return {notify, flush, pending: pendingState};
}

// Express handler. The Apps Script sends the workbook id and worksheet name and
// proves itself with the shared secret, so no GuildSync login is involved.
export function createSheetChangeHandler({notify, secret = '', sourceFor = id => sourceForWorkbook(id), log = async () => {}} = {}) {
  if (typeof notify !== 'function') throw new Error('createSheetChangeHandler needs a notify function.');
  const expected = Buffer.from(String(secret || ''));
  return async (req, res) => {
    if (!expected.length) {
      return res.status(503).json({ok: false, message: 'Sheet change notifications are not configured. Set GUILDSYNC_SHEETS_NOTIFY_SECRET in the backend environment.'});
    }
    const provided = Buffer.from(String(req?.get?.('x-guildsync-secret') || req?.body?.secret || ''));
    if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
      return res.status(401).json({ok: false, message: 'Invalid sheet notification secret.'});
    }
    const spreadsheetId = String(req?.body?.spreadsheetId || '').trim();
    const sheet = String(req?.body?.sheet || '').trim();
    if (!spreadsheetId || !sheet) {
      return res.status(400).json({ok: false, message: 'spreadsheetId and sheet are required.'});
    }
    const source = sourceFor(spreadsheetId);
    if (!source) {
      await log(`Sheet change notification ignored: workbook ${spreadsheetId.slice(0, 16)} is not a configured fundraising workbook.`);
      return res.status(404).json({ok: false, message: 'That spreadsheet is not a configured GuildSync fundraising workbook.'});
    }
    try {
      const result = notify({source, sheet});
      // Logged on arrival, not only when the wait ends, so an Apps Script POST is
      // visible in the journal straight away.
      await log(`Sheet change notification: ${source} worksheet "${sheet}" received; ${result.sheets.length} worksheet${result.sheets.length === 1 ? '' : 's'} waiting, read due ${new Date(result.dueAt).toLocaleString()} (${result.sheets.join(', ')}).`);
      return res.json({ok: true, source, dueAt: new Date(result.dueAt).toISOString(), sheets: result.sheets});
    } catch (error) {
      await log(`Sheet change notification failed: ${error.message}`);
      return res.status(500).json({ok: false, message: 'The sheet change could not be scheduled.'});
    }
  };
}

export function registerSheetChangeRoute(app, {notify, secret = process.env.GUILDSYNC_SHEETS_NOTIFY_SECRET || '', settings = fundraisingSettings, log = async () => {}} = {}) {
  app.post('/api/google-sheets/changed', createSheetChangeHandler({notify, secret, sourceFor: id => sourceForWorkbook(id, settings()), log}));
}
