import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {
  createSheetChangeHandler, createSheetChangeSync, DEBOUNCE_SETTING_KEY, DEFAULT_DEBOUNCE_MINUTES,
  debounceMinutesFrom, registerSheetChangeRoute, sourceForWorkbook
} from './sheet-change-notify.js';

const settings = {auctionSheetId: 'A'.repeat(30), fftgSheetId: 'B'.repeat(30)};

// Timers are captured instead of waited on, so the debounce can be driven in a
// test without real time passing.
function harness({debounceMs = () => 600000, sync, log} = {}) {
  let time = 1000000;
  const timers = new Map();
  const reads = [];
  let nextId = 1;
  const scheduler = createSheetChangeSync({
    sync: sync || (async change => { reads.push(change); }),
    now: () => time,
    debounceMs,
    setTimer: (fn, delay) => { const id = nextId++; timers.set(id, {fn, delay}); return id; },
    clearTimer: id => timers.delete(id),
    ...(log ? {log} : {})
  });
  const advance = ms => { time += ms; };
  const fire = async () => {
    const [id] = [...timers.keys()];
    const timer = timers.get(id);
    timers.delete(id);
    timer.fn();
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
  };
  return {scheduler, timers, reads, advance, fire};
}

function response() {
  const res = {
    code: 200, body: null,
    status(code) { res.code = code; return res; },
    json(body) { res.body = body; return res; }
  };
  return res;
}

function request({secret, body = {}} = {}) {
  return {body, get: name => (name.toLowerCase() === 'x-guildsync-secret' ? secret : undefined)};
}

test('a workbook id resolves to its fundraising source', () => {
  assert.equal(sourceForWorkbook(settings.auctionSheetId, settings), 'auction');
  assert.equal(sourceForWorkbook(settings.fftgSheetId, settings), 'fftg');
  assert.equal(sourceForWorkbook('C'.repeat(30), settings), null);
  assert.equal(sourceForWorkbook('', settings), null);
});

test('the debounce setting falls back to 15 minutes when unusable', () => {
  assert.equal(debounceMinutesFrom([{key: DEBOUNCE_SETTING_KEY, value: '15'}]), 15);
  assert.equal(debounceMinutesFrom([{key: DEBOUNCE_SETTING_KEY, value: '60'}]), 60);
  assert.equal(debounceMinutesFrom([{key: DEBOUNCE_SETTING_KEY, value: '0'}]), DEFAULT_DEBOUNCE_MINUTES);
  assert.equal(debounceMinutesFrom([{key: DEBOUNCE_SETTING_KEY, value: '99999'}]), 1440);
  assert.equal(debounceMinutesFrom([]), 15);
});

test('edits restart the wait and every worksheet joins one read', async () => {
  const {scheduler, timers, reads, advance, fire} = harness();
  const first = scheduler.notify({source: 'auction', sheet: '10.30.26'});
  assert.equal(first.dueAt, 1000000 + 600000);
  assert.equal(timers.size, 1);

  advance(120000);
  const second = scheduler.notify({source: 'auction', sheet: 'Totals'});
  assert.deepEqual(second.sheets, ['10.30.26', 'Totals']);
  assert.equal(timers.size, 1, 'the earlier timer is replaced, not added to');
  assert.equal([...timers.values()][0].delay, 600000, 'the wait restarts from the new edit');

  await fire();
  assert.deepEqual(reads, [{source: 'auction', tabNames: ['10.30.26', 'Totals']}]);
  assert.equal(scheduler.pending().length, 0, 'the pending read is cleared after it runs');
});

test('the two workbooks keep separate waits', async () => {
  const {scheduler, timers, reads, fire} = harness();
  scheduler.notify({source: 'auction', sheet: 'Totals'});
  scheduler.notify({source: 'fftg', sheet: '11.22.26'});
  assert.equal(timers.size, 2);
  assert.deepEqual(scheduler.pending().map(item => item.source).sort(), ['auction', 'fftg']);

  await fire();
  assert.deepEqual(reads, [{source: 'auction', tabNames: ['Totals']}]);
  const remaining = scheduler.pending();
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].source, 'fftg');
});

test('a failed read is logged and leaves nothing pending', async () => {
  const logs = [];
  let attempt = 0;
  const {scheduler, fire} = harness({
    sync: async () => { attempt++; throw new Error('Google returned 500'); },
    log: async message => logs.push(message)
  });
  scheduler.notify({source: 'fftg', sheet: '11.22.26'});
  await fire();
  assert.equal(attempt, 1);
  assert.equal(scheduler.pending().length, 0, 'a failed read still clears the pending change');
  assert.ok(logs.some(message => /change-triggered read failed: Google returned 500/.test(message)));
});

test('the registered Express route accepts a real POST', async t => {
  const app = express();
  app.use(express.json());
  let scheduled = null;
  const logs = [];
  registerSheetChangeRoute(app, {
    notify: change => { scheduled = change; return {source: change.source, dueAt: 1750000000000, sheets: [change.sheet]}; },
    secret: 'shared-secret',
    settings: () => settings,
    log: async message => logs.push(message)
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise(resolve => server.once('listening', resolve));
  const {port} = server.address();
  const response = await fetch(`http://127.0.0.1:${port}/api/google-sheets/changed`, {
    method: 'POST',
    headers: {'content-type': 'application/json', 'x-guildsync-secret': 'shared-secret'},
    body: JSON.stringify({spreadsheetId: settings.auctionSheetId, sheet: 'Totals'})
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.source, 'auction');
  assert.deepEqual(body.sheets, ['Totals']);
  assert.deepEqual(scheduled, {source: 'auction', sheet: 'Totals'});
  // The POST is logged as it arrives, before the wait ends.
  assert.ok(logs.some(message => /Sheet change notification: auction worksheet "Totals" received; 1 worksheet waiting, read due /.test(message)),
    'the arrival names the workbook source and worksheet');
});

test('the endpoint rejects unconfigured, wrong-secret, incomplete and unknown requests', async () => {
  const logs = [];
  const scheduled = [];
  const handler = createSheetChangeHandler({
    notify: change => { scheduled.push(change); return {source: change.source, dueAt: 60000, sheets: [change.sheet]}; },
    secret: 'shared-secret',
    sourceFor: id => sourceForWorkbook(id, settings),
    log: async message => logs.push(message)
  });

  const unset = createSheetChangeHandler({notify: () => {}, secret: ''});
  const unavailable = response();
  await unset(request({secret: 'anything'}), unavailable);
  assert.equal(unavailable.code, 503);

  const unauthorized = response();
  await handler(request({secret: 'wrong', body: {spreadsheetId: settings.auctionSheetId, sheet: 'Totals'}}), unauthorized);
  assert.equal(unauthorized.code, 401);

  const incomplete = response();
  await handler(request({secret: 'shared-secret', body: {spreadsheetId: settings.auctionSheetId}}), incomplete);
  assert.equal(incomplete.code, 400);

  const unknown = response();
  await handler(request({secret: 'shared-secret', body: {spreadsheetId: 'C'.repeat(30), sheet: 'Totals'}}), unknown);
  assert.equal(unknown.code, 404);
  assert.ok(logs.some(message => /not a configured fundraising workbook/.test(message)));

  const accepted = response();
  await handler(request({secret: 'shared-secret', body: {spreadsheetId: settings.fftgSheetId, sheet: '11.22.26'}}), accepted);
  assert.equal(accepted.code, 200);
  assert.equal(accepted.body.ok, true);
  assert.equal(accepted.body.source, 'fftg');
  assert.deepEqual(accepted.body.sheets, ['11.22.26']);
  assert.match(accepted.body.dueAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(scheduled, [{source: 'fftg', sheet: '11.22.26'}]);
});
