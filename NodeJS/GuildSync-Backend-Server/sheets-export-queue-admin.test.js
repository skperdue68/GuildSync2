import test from 'node:test';
import assert from 'node:assert/strict';
import {listSheetsExportQueue,stopSheetsExportRetry,retrySheetsExportNow,registerSheetsExportQueueSocket} from './sheets-export-queue.js';

const storedRow = {
  spreadsheet_id: 'sheet-1', event_id: '705259099', uploaded_by: 'GuildSync automatic recovery',
  status: 'pending', attempts: 3, next_attempt_at: 1790000000, last_error: '', completed_at: null,
  account_name: '@Tobin', deposit_amount: 200000, ticket_quantity: 200, event_timestamp: '1794061800'
};

function fixture({admin = true} = {}) {
  const calls = [];
  const handlers = new Map();
  const logs = [];
  const db = {
    async execute(sql, args) {
      calls.push({sql, args});
      return /^SELECT/.test(sql.trim()) ? [[storedRow]] : [{affectedRows: 1}];
    }
  };
  const socket = {
    guildSyncAuthenticated: true, guildSyncAuthType: 'discord',
    guildSyncUser: {discord_user_id: '42', username: 'Officer'},
    on: (event, handler) => handlers.set(event, handler)
  };
  registerSheetsExportQueueSocket(socket, db, {authorizeAdmin: async () => admin, log: async message => logs.push(message),config:()=>({spreadsheetId:'sheet-1'})});
  return {calls, handlers, logs, socket};
}

const ask = (handlers, event, payload) => new Promise(resolve => handlers.get(event)(payload, resolve));

test('the queue lists pending purchases with their banking details', async () => {
  const calls = [];
  const db = {async execute(sql, args) { calls.push({sql, args}); return [[storedRow]]; }};
  const rows = await listSheetsExportQueue(db,{spreadsheetId:'sheet-1'});
  assert.deepEqual(rows, [{
    spreadsheetId: 'sheet-1', eventId: '705259099', status: 'pending', uploadedBy: 'GuildSync automatic recovery',
    attempts: 3, nextAttemptAt: 1790000000, lastError: '', completedAt: '',
    accountName: '@Tobin', amount: 200000, tickets: 200, purchasedAt: 1794061800
  }]);
  assert.match(calls[0].sql, /FROM guildsync_sheets_export_queue q/);
  assert.match(calls[0].sql, /LEFT JOIN guildsync_banking_entries b ON b\.event_id = q\.event_id/);
  assert.match(calls[0].sql, /WHERE q\.status='pending'/);
  assert.match(calls[0].sql, /LIMIT 200/);
  assert.match(calls[0].sql,/q\.spreadsheet_id=\?/);
  assert.deepEqual(calls[0].args,['sheet-1']);
  assert.doesNotMatch(calls[0].sql,/ORDER BY q\.next_attempt_at/);
});

test('an unconfigured sheet has no active export queue',async()=>{
  const db={execute:async()=>assert.fail('must not list every historic spreadsheet')};
  assert.deepEqual(await listSheetsExportQueue(db,{spreadsheetId:''}),[]);
});

test('stopping a retry retires only that pending export marker', async () => {
  const calls = [];
  const db = {async execute(sql, args) { calls.push({sql, args}); return [{affectedRows: 1}]; }};
  assert.deepEqual(await stopSheetsExportRetry(db, {spreadsheetId: 'sheet-1', eventId: '705259099'}), {updated: 1});
  assert.match(calls[0].sql, /SET status='synced',completed_at=NOW\(\),last_error=NULL/);
  assert.match(calls[0].sql, /AND status='pending'/);
  assert.deepEqual(calls[0].args, ['sheet-1', '705259099']);
  await assert.rejects(() => stopSheetsExportRetry(db, {spreadsheetId: 'sheet-1', eventId: ' '}), /spreadsheet and transaction/);
});

test('retrying now clears the backoff for the next scan', async () => {
  const calls = [];
  const db = {async execute(sql, args) { calls.push({sql, args}); return [{affectedRows: 1}]; }};
  assert.deepEqual(await retrySheetsExportNow(db, {spreadsheetId: 'sheet-1', eventId: '705259099'}), {updated: 1});
  assert.match(calls[0].sql, /SET attempts=0,next_attempt_at=0,last_error=NULL/);
  assert.deepEqual(calls[0].args, ['sheet-1', '705259099']);
});

test('the socket answers administrators and refuses everyone else', async () => {
  const allowed = fixture();
  const listed = await ask(allowed.handlers, 'guildsync:request-sheets-export-queue', {});
  assert.equal(listed.ok, true);
  assert.equal(listed.exports.length, 1);
  assert.equal(listed.exports[0].eventId, '705259099');

  const stopped = await ask(allowed.handlers, 'guildsync:sheets-export-queue-action', {action: 'stop', spreadsheetId: 'sheet-1', eventId: '705259099'});
  assert.equal(stopped.ok, true);
  assert.ok(allowed.calls.some(call => call.sql.trim().startsWith('UPDATE guildsync_sheets_export_queue')));
  assert.match(allowed.logs[0], /Spreadsheet export stop for transaction 705259099 requested by Officer/);

  const refused = await ask(fixture({admin: false}).handlers, 'guildsync:request-sheets-export-queue', {});
  assert.deepEqual(refused, {ok: false, message: 'Admin access is required to manage the spreadsheet export queue.'});

  const missing = fixture();
  missing.socket.guildSyncAuthenticated = false;
  assert.equal((await ask(missing.handlers, 'guildsync:sheets-export-queue-action', {action: 'retry'})).ok, false);
});

test('the socket rejects unknown actions without touching the queue', async () => {
  const {handlers, calls} = fixture();
  const result = await ask(handlers, 'guildsync:sheets-export-queue-action', {action: 'drop', spreadsheetId: 'sheet-1', eventId: '705259099'});
  assert.deepEqual(result, {ok: false, message: 'Unknown spreadsheet export action.'});
  assert.ok(!calls.some(call => call.sql.trim().startsWith('UPDATE')));
});
