import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {createFundraisingUpdates, FUNDRAISING_CLIENT_ROOM, FUNDRAISING_UPDATED_EVENT} from './fundraising-updates.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('the emitter sends one event to the GuildSync client room', () => {
  const sent = [];
  const io = {to(room) { return {emit(event, payload) { sent.push({room, event, payload}); }}; }};
  const updates = createFundraisingUpdates(io);
  assert.equal(updates.broadcast('banking'), true);
  assert.equal(sent.length, 1, 'one event per write, not one per client');
  assert.deepEqual([sent[0].room, sent[0].event], [FUNDRAISING_CLIENT_ROOM, FUNDRAISING_UPDATED_EVENT]);
  assert.equal(sent[0].event, 'guildsync:fundraising-updated');
  assert.equal(sent[0].payload.ok, true);
  assert.equal(sent[0].payload.reason, 'banking');
  assert.match(sent[0].payload.at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  // A shutting-down process must not turn a database write into a crash.
  assert.equal(createFundraisingUpdates(null).broadcast('banking'), false);
});

test('the backend emits it after banking, trader and workbook writes', () => {
  const source = read('./guildsync-backend-server.js');
  const slice = (start, end, extra = 400) => {
    const at = source.indexOf(start);
    assert.ok(at >= 0, `missing anchor: ${start}`);
    if (!end) return source.slice(at, at + extra);
    const stop = source.indexOf(end, at);
    assert.ok(stop > at, `missing end anchor: ${end}`);
    return source.slice(at, stop);
  };

  // Banking: the broadcast every banking writer already called now says so too,
  // which is what makes raffle revenue update without a click.
  assert.match(slice('async function broadcastBankingDataUpdate()', '\nfunction emitDiscordRefreshStatus('),
    /broadcastFundraisingUpdate\('banking'\)/);

  // Trader: both ingest paths — the SavedVariables upload route and the bot socket.
  const traderCalls = source.match(/broadcastFundraisingUpdate\('trader'\)/g) || [];
  assert.equal(traderCalls.length, 2, 'both trader ingest paths announce inserted sales');
  assert.match(source, /if \(insertedEntries\.length\) broadcastFundraisingUpdate\('trader'\);/);

  // Sheet changes: the notification-driven read and the weekly scheduler.
  assert.match(slice('const result=await syncChangedTabs(applicationDB', null, 200),
    /broadcastFundraisingUpdate\('workbooks'\)/);
  const scheduler = slice('fundraisingSync = startFundraisingScheduler(applicationDB', null, 400);
  assert.match(scheduler, /onSynced/);
  assert.match(scheduler, /broadcastFundraisingUpdate\('workbooks'\)/);

  // A manual admin Refresh reads the sheets from one client; the rest are told.
  assert.match(slice('sync:async(db,options)=>{', null, 300),
    /broadcastFundraisingUpdate\('refresh'\)/);
});

test('both clients listen for the event the backend emits', () => {
  for (const path of [
    '../../GO/GuildSync-Frontend-Client/frontend/src/main.js',
    './web/src/main.js'
  ]) {
    const source = read(path);
    assert.ok(source.includes(`onCurrentSocket('${FUNDRAISING_UPDATED_EVENT}'`), `${path} listens for ${FUNDRAISING_UPDATED_EVENT}`);
    assert.match(source, /guildFundraisingPanel\.scheduleRefresh\(\)/, `${path} asks the panel to refetch in place`);
  }
});
