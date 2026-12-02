import assert from 'node:assert/strict';
import test from 'node:test';
import {
  auctionLotsFrom, auctionTotalsFrom, detailTabsFor, dueOccurrence, easternClock, fftgEntriesFrom,
  fftgTotalsFrom, fundraisingSchedule, fundraisingSettings, initializeFundraisingSchema, isoDate,
  lastScheduledRun, loadFundraisingReport, loadRaffleRevenue, loadTraderTax, money, parseCsv,
  parseSheetTabs, raffleWindows, registerFundraisingSocket, startFundraisingScheduler,
  syncFundraising, syncSource, syncWorkbook, traderWeekStart
} from './guild-fundraising.js';

const AUCTION_TOTALS = `Date,Amount
1.22.26,"3,645,890"
10.30.26,"2,335,000"
`;

const AUCTION_LOTS = `Lot #,Lot Title,Lot items,Donated by,Winner,Winning Bid,Paid,Delivered ,Deposited in Guild Bank,Notes
1,Lot 1: Crafting Motifs - Shoulders,"* Crafting Motif 23: Malacath Shoulders
* Crafting Motif 80: Shield of Senchal Shoulders

Please bid, in 1000 gold increments.",,skyeishigh,"110,000",11/1/2026,11/1/2026,11/1/2026,
2,Lot 2: Motif - Axes,"* Crafting Motif 25: Aldmeri Dominion Axes",Guild bank,ThePurpleBox,"300,000",10/16/2026,10/16/2026,10/17/2026,
`;

const AUCTION_LEGACY_LOTS = `Lot #,Lot Title,Lot items,Donated by,Winner,Winning Bid,Paid & Deposited in Guild Bank,Delivered/ transaction complete,Notes
1,Glove motifs,"* Crafting Motif 15: Dwemer Gloves",Guild bank and Apollonia,TheLamb_Sauce,"255,000",2/7/26,2/7/26,
`;

const FFTG_TOTALS = `Event Date,Gold (V47),Price of Fish
2022-07-31,"1,056,508",750G
2026-11-22,"2,404,900",900G
`;

const FFTG_EVENT = `"Alphabet Mafia's Fishing For The Guild Event - November 22, 2026 - Week 207",,,,,,,,,,,,,,,,,,,,,,,,,
"Player
Name",Longfin,River Betty,Salmon,"Total
Fish","Median
Value","Total Fish
Donation","Less House
Cut","Fish Sales
 Total","Value for
Anglers","Py Bot, WPS
A-DFV & A-LSP","Bottle
Price","Bottle
Value","Less House
Cut","Bottle Sales
Total",,,,
Apollonia666,3,2,1,6,"1,000","6,000","1,000","5,000","2,500",7,"2,000","14,000",980,"13,020",,,,
evainefaye,1,0,0,1,750,"750",125,"625",312,0,2000,0,0,0,,,,
Pink Names in Donations are from Apollonia's Surprize Fishing Events,,,,,,,,,,,,,
"* Pyandonean Bottles, Waterlogged Psijic Satchels, Abyss-Drenched Folio Volumes & Algae-Laden Sunport Packs",,,,,,,,,,,,,,
A Starter Pack of Bait is available for New Players Only or under special circumstances,,,,,,,,,,,,,
See TABS at bottom of Page for Event Date FINAL Results or Donated Out of Event,,,,,,,,,,,,,
,,,,
`;

const htmlView = tabs => `function init() { var items = [];${tabs
  .map(tab => `items.push({name: "${tab.name}", pageUrl: "https:\\/\\/docs.google.com\\/spreadsheets\\/d\\/ID\\/htmlview\\/sheet?headers\\x3dtrue&gid=${tab.gid}", gid: "${tab.gid}",initialSheet: false});`)
  .join('')}}`;

function fakeFetch(pages) {
  const calls = [];
  const fetchImpl = async url => {
    calls.push(url);
    const key = Object.keys(pages).find(match => url.includes(match));
    if (key === undefined) return { ok: false, status: 404, text: async () => '' };
    return { ok: true, status: 200, text: async () => pages[key] };
  };
  return { fetchImpl, calls };
}

// Metadata-aware fake: scheduled occurrences are stored and read back, so a
// second tick in the same slot can be checked.
function scheduleDB() {
  const meta = new Map();
  const calls = [];
  return {
    meta,
    calls,
    query: async sql => { calls.push({ sql }); return [[], []]; },
    execute: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.startsWith('SELECT metadata_value')) {
        return [meta.has(params[0]) ? [{ metadata_value: meta.get(params[0]) }] : [], []];
      }
      if (sql.includes('INSERT INTO guildsync_fundraising_metadata')) { meta.set(params[0], params[1]); return [[], []]; }
      return [[], []];
    }
  };
}

function recordingDB(overrides = {}) {
  const calls = [];
  return {
    calls,
    query: async (sql, params) => { calls.push({ sql, params }); return [[], []]; },
    execute: async (sql, params) => {
      calls.push({ sql, params });
      for (const [pattern, value] of Object.entries(overrides)) if (sql.includes(pattern)) return typeof value === 'function' ? value(params) : value;
      return [[], []];
    }
  };
}

test('CSV reader keeps commas and blank lines inside quoted cells', () => {
  const rows = parseCsv(AUCTION_LOTS);
  assert.equal(rows[0][1], 'Lot Title');
  assert.equal(rows.length, 3);
  assert.match(rows[1][2], /Please bid, in 1000 gold increments\./);
  assert.match(rows[1][2], /\n\n/);
  assert.deepEqual(parseCsv('a,"b""c",d\r\ne,,f'), [['a', 'b"c', 'd'], ['e', '', 'f']]);
});

test('htmlview tab list is read in workbook order', () => {
  const tabs = parseSheetTabs(htmlView([{ name: 'Totals', gid: '1' }, { name: '10.30.26', gid: '2' }, { name: '10.16.26', gid: '3' }]));
  assert.deepEqual(tabs, [{ name: 'Totals', gid: '1' }, { name: '10.30.26', gid: '2' }, { name: '10.16.26', gid: '3' }]);
  assert.deepEqual(parseSheetTabs('nothing here'), []);
});

test('dates and gold amounts survive every shape the sheets use', () => {
  assert.equal(isoDate('10.30.26'), '2026-10-30');
  assert.equal(isoDate('1.22.26'), '2026-01-22');
  assert.equal(isoDate('2022-07-31'), '2022-07-31');
  assert.equal(isoDate('November 22, 2026'), '2026-11-22');
  assert.equal(isoDate('2/7/26'), '2026-02-07');
  assert.equal(isoDate('220731 Event FINAL'), '2022-07-31');
  assert.equal(isoDate('not a date'), null);
  assert.equal(money('3,645,890'), 3645890);
  assert.equal(money('750G'), 750);
  assert.equal(money(''), null);
});

test('auction totals and lots parse the current and legacy header shapes', () => {
  assert.deepEqual(auctionTotalsFrom(parseCsv(AUCTION_TOTALS)), [
    { date: '2026-01-22', totalGold: 3645890 },
    { date: '2026-10-30', totalGold: 2335000 }
  ]);
  const lots = auctionLotsFrom(parseCsv(AUCTION_LOTS));
  assert.equal(lots.length, 2);
  assert.equal(lots[0].title, 'Lot 1: Crafting Motifs - Shoulders');
  assert.equal(lots[0].winner, 'skyeishigh');
  assert.equal(lots[0].bid, 110000);
  assert.equal(lots[0].deposited, '11/1/2026');
  assert.match(lots[0].items, /Malacath Shoulders/);
  const legacy = auctionLotsFrom(parseCsv(AUCTION_LEGACY_LOTS));
  assert.equal(legacy[0].deposited, '2/7/26');
  assert.equal(legacy[0].delivered, '2/7/26');
});

test('the auction tab footer total is read but never stored as a lot', () => {
  // Every auction tab ends with this row; it repeats the tab's total and must not
  // become a lot in the report or the stored detail.
  const rows = parseCsv(`Lot #,Lot Title,Donated by,Winner,Winning Bid,Paid
1,Lot 1: Crafting Motifs - Hoods,,Guild bank,"125,000",11/29/2026
,Auction total,,No winner,"1,732,000",
`);
  const lots = auctionLotsFrom(rows);
  assert.equal(lots.length, 1);
  assert.equal(lots[0].title, 'Lot 1: Crafting Motifs - Hoods');
  assert.ok(!lots.some(lot => /auction total/i.test(lot.title)), 'the footer is not a lot');
});

test('FFTG totals and event tabs parse', () => {
  assert.deepEqual(fftgTotalsFrom(parseCsv(FFTG_TOTALS)), [
    { date: '2022-07-31', totalGold: 1056508, pricePerFish: '750G' },
    { date: '2026-11-22', totalGold: 2404900, pricePerFish: '900G' }
  ]);
  const event = fftgEntriesFrom(parseCsv(FFTG_EVENT));
  assert.equal(event.date, '2026-11-22');
  assert.equal(event.players.length, 2, 'footer notes are not anglers');
  assert.deepEqual(event.players.map(player => player.name), ['Apollonia666', 'evainefaye']);
  assert.deepEqual(event.players[0], {
    name: 'Apollonia666', totalFish: 6, medianValue: 1000, donation: 6000, houseCut: 1000, salesTotal: 5000,
    // Columns V-Z: the non-competition items donated, priced and sold.
    bottles: {count: 7, price: 2000, value: 14000, houseCut: 980, sales: 13020}
  });
  assert.equal(event.players[1].bottles, null, 'an angler with no item column stays null');
});

test('the FFTG second tab is skipped and every later tab is an event', () => {
  const tabs = [{ name: 'Event Date', gid: '1' }, { name: 'Wins', gid: '2' }, { name: '11.22.26', gid: '3' }];
  assert.deepEqual(detailTabsFor('fftg', tabs).map(tab => tab.name), ['11.22.26']);
  assert.deepEqual(detailTabsFor('auction', tabs).map(tab => tab.name), ['Wins', '11.22.26']);
});

test('a workbook sync stores each event total with its detail rows', async () => {
  const db = recordingDB();
  const { fetchImpl } = fakeFetch({
    htmlview: htmlView([{ name: 'Totals', gid: '1' }, { name: '10.30.26', gid: '2' }]),
    'gid=1': AUCTION_TOTALS,
    'gid=2': AUCTION_LOTS
  });
  const result = await syncWorkbook(db, { source: 'auction', spreadsheetId: '1DCmcT5d6CyBjYZIhO16xV-q4IDESWQBqxzCkAgClwVE', fetchImpl });
  assert.equal(result.events, 2);
  const insert = db.calls.find(call => call.sql.includes('INSERT INTO guildsync_fundraising_events') && call.params[1] === '2026-10-30');
  assert.ok(insert, 'the dated event is written');
  assert.equal(insert.params[2], '10.30.26');
  assert.equal(insert.params[3], '2026-10-30');
  assert.equal(insert.params[4], 2335000);
  assert.equal(insert.params[6], 2, 'both lots are counted as detail rows');
  assert.ok(db.calls.some(call => call.sql.startsWith('INSERT INTO guildsync_fundraising_rows')));
});

test('a totals date a day or two away still owns its auction tab', async () => {
  const db = recordingDB();
  const { fetchImpl } = fakeFetch({
    htmlview: htmlView([{ name: 'Totals', gid: '1' }, { name: '1.24.26', gid: '2' }]),
    'gid=1': 'Date,Amount\n1.22.26,"3,645,890"\n',
    'gid=2': AUCTION_LOTS
  });
  const result = await syncWorkbook(db, { source: 'auction', spreadsheetId: '1DCmcT5d6CyBjYZIhO16xV-q4IDESQBqxzCkAgClwVE', fetchImpl });
  assert.equal(result.events, 1, 'the mismatched pair becomes one auction');
  const insert = db.calls.find(call => call.sql.includes('INSERT INTO guildsync_fundraising_events'));
  assert.equal(insert.params[1], '2026-01-22', 'the Totals date is kept');
  assert.equal(insert.params[2], '1.24.26', 'the auction tab names the detail');
  assert.equal(insert.params[4], 3645890);
  assert.equal(insert.params[6], 2);
});

const AUCTION_SHEET = '1DCmcT5d6CyBjYZIhO16xV-q4IDESWQBqxzCkAgClwVE';

test('a refresh reads only the newest detail tab and keeps the stored history', async () => {
  const pages = {
    htmlview: htmlView([{ name: 'Totals', gid: '1' }, { name: '10.30.26', gid: '2' }, { name: '1.24.26', gid: '3' }]),
    'gid=1': AUCTION_TOTALS,
    'gid=2': AUCTION_LOTS,
    'gid=3': AUCTION_LOTS
  };
  const full = await syncWorkbook(recordingDB(), { source: 'auction', spreadsheetId: AUCTION_SHEET, fetchImpl: fakeFetch(pages).fetchImpl });
  assert.equal(full.detailTabs, 2, 'the first read takes every detail tab');

  const refresh = fakeFetch(pages);
  // Both stored events still own a worksheet in this workbook, so nothing is dropped.
  const db = recordingDB({
    'SELECT event_key FROM guildsync_fundraising_events': [[{ event_key: '2026-01-22' }], []],
    'SELECT event_key, tab_name FROM guildsync_fundraising_events': [[
      { event_key: '2026-01-22', tab_name: '1.24.26' },
      { event_key: '2026-10-30', tab_name: '10.30.26' }
    ], []]
  });
  const result = await syncWorkbook(db, { source: 'auction', spreadsheetId: AUCTION_SHEET, fetchImpl: refresh.fetchImpl, incremental: true });
  assert.equal(result.detailTabs, 1);
  assert.deepEqual(refresh.calls.filter(url => url.includes('format=csv')).map(url => url.match(/gid=(\d+)/)[1]), ['1', '2'], 'only the Totals tab and the newest tab are read');
  assert.ok(!db.calls.some(call => call.sql.includes('event_key IN')), 'history is not pruned');
  assert.ok(!db.calls.some(call => call.sql === 'DELETE FROM guildsync_fundraising_rows WHERE source = ? AND event_key = ?' && call.params[1] === '2026-01-22'), 'the unread auction keeps its lots');
  const kept = db.calls.find(call => call.sql.includes('INSERT INTO guildsync_fundraising_events') && call.params[1] === '2026-01-22');
  assert.match(kept.sql, /detail_rows = detail_rows/);
  assert.equal(kept.params[4], 3645890, 'its totals row still refreshes');
  const read = db.calls.find(call => call.sql.includes('INSERT INTO guildsync_fundraising_events') && call.params[1] === '2026-10-30');
  assert.match(read.sql, /detail_rows = VALUES\(detail_rows\)/);
  assert.equal(read.params[6], 2, 'the tab that was read stores its lots again');
});

test('a sheet-edit read takes only the named detail tab', async () => {
  const pages = {
    htmlview: htmlView([{ name: 'Totals', gid: '1' }, { name: '10.30.26', gid: '2' }, { name: '1.24.26', gid: '3' }]),
    'gid=1': AUCTION_TOTALS,
    'gid=2': AUCTION_LOTS,
    'gid=3': AUCTION_LOTS
  };
  const edited = fakeFetch(pages);
  const db = recordingDB();
  const result = await syncWorkbook(db, {
    source: 'auction', spreadsheetId: AUCTION_SHEET, fetchImpl: edited.fetchImpl, onlyTabs: ['1.24.26']
  });
  assert.deepEqual(edited.calls.filter(url => url.includes('format=csv')).map(url => url.match(/gid=(\d+)/)[1]), ['1', '3'],
    'only the Totals tab and the edited tab are read');
  assert.equal(result.detailTabs, 1);
  const read = db.calls.find(call => call.sql.includes('INSERT INTO guildsync_fundraising_events') && call.params[1] === '2026-01-22');
  assert.equal(read.params[6], 2, 'the edited tab stores its detail again');
  assert.ok(!db.calls.some(call => call.sql === 'DELETE FROM guildsync_fundraising_rows WHERE source = ? AND event_key = ?' && call.params[1] === '2026-10-30'),
    'the untouched tab keeps its stored rows');
});

test('a Totals notification drops an auction whose worksheet was deleted', async () => {
  const pages = {
    htmlview: htmlView([{ name: 'Totals', gid: '1' }, { name: '10.30.26', gid: '2' }]),
    // The deleted auction's totals row is gone too, so nothing rebuilds it.
    'gid=1': 'Date,Amount\n10.30.26,"2,335,000"\n',
    'gid=2': AUCTION_LOTS
  };
  const db = recordingDB({
    'SELECT event_key, tab_name FROM guildsync_fundraising_events': [[
      { event_key: '2026-01-22', tab_name: '1.24.26' },
      { event_key: '2026-10-30', tab_name: '10.30.26' }
    ], []]
  });
  const logs = [];
  // A deleted worksheet never notifies; the edit that follows is usually on Totals.
  const result = await syncWorkbook(db, {
    source: 'auction', spreadsheetId: AUCTION_SHEET, fetchImpl: fakeFetch(pages).fetchImpl,
    onlyTabs: ['Totals'], log: async message => logs.push(message)
  });
  assert.equal(result.detailTabs, 0, 'no detail worksheet is read');
  const rowsDelete = db.calls.find(call => call.sql === 'DELETE FROM guildsync_fundraising_rows WHERE source = ? AND event_key IN (?)');
  const eventsDelete = db.calls.find(call => call.sql === 'DELETE FROM guildsync_fundraising_events WHERE source = ? AND event_key IN (?)');
  assert.deepEqual(rowsDelete?.params, ['auction', '2026-01-22'], 'the deleted auction\'s lots are removed');
  assert.deepEqual(eventsDelete?.params, ['auction', '2026-01-22'], 'the deleted auction no longer counts towards the total');
  assert.ok(!db.calls.some(call => call.sql.includes('event_key IN (?)') && call.params.includes('2026-10-30')),
    'the worksheet that still exists keeps its event');
  assert.ok(logs.some(message => /dropped 1 stored event whose worksheet is no longer in the workbook/.test(message)));
  // The surviving auction was not read, so its stored lots are kept as they are.
  const kept = db.calls.find(call => call.sql.includes('INSERT INTO guildsync_fundraising_events') && call.params[1] === '2026-10-30');
  assert.match(kept.sql, /detail_rows = detail_rows/);
});

test('a Totals notification drops a deleted FFTG event tab', async () => {
  const pages = {
    htmlview: htmlView([{ name: 'Totals', gid: '1' }, { name: 'Wins', gid: '2' }, { name: '11.22.26', gid: '3' }]),
    'gid=1': 'Event Date,Gold (V47),Price of Fish\n2026-11-22,"2,404,900",900G\n',
    'gid=3': FFTG_EVENT
  };
  const db = recordingDB({
    'SELECT event_key, tab_name FROM guildsync_fundraising_events': [[
      { event_key: '2026-07-31', tab_name: '220731 Event FINAL' },
      { event_key: '2026-11-22', tab_name: '11.22.26' }
    ], []]
  });
  await syncWorkbook(db, {
    source: 'fftg', spreadsheetId: '1_YvIgkIaUurFoQweYEBQ-O9RR84EhHljQ2UIMCsJl1w',
    fetchImpl: fakeFetch(pages).fetchImpl, onlyTabs: ['Totals']
  });
  const rowsDelete = db.calls.find(call => call.sql === 'DELETE FROM guildsync_fundraising_rows WHERE source = ? AND event_key IN (?)');
  const eventsDelete = db.calls.find(call => call.sql === 'DELETE FROM guildsync_fundraising_events WHERE source = ? AND event_key IN (?)');
  assert.deepEqual(rowsDelete?.params, ['fftg', '2026-07-31'], 'the deleted event\'s anglers are removed');
  assert.deepEqual(eventsDelete?.params, ['fftg', '2026-07-31']);
  assert.ok(!db.calls.some(call => call.sql.includes('event_key IN (?)') && call.params.includes('2026-11-22')));
});

test('a scheduled refresh drops an event whose worksheet was deleted', async () => {
  // No notification is involved: the weekly slot or the report's Refresh button
  // compares the workbook's worksheets with the stored events.
  const pages = {
    htmlview: htmlView([{ name: 'Totals', gid: '1' }, { name: '10.30.26', gid: '2' }]),
    'gid=1': 'Date,Amount\n10.30.26,"2,335,000"\n',
    'gid=2': AUCTION_LOTS
  };
  const db = recordingDB({
    'SELECT event_key, tab_name FROM guildsync_fundraising_events': [[
      { event_key: '2026-01-22', tab_name: '1.24.26' },
      { event_key: '2026-10-30', tab_name: '10.30.26' }
    ], []]
  });
  await syncWorkbook(db, { source: 'auction', spreadsheetId: AUCTION_SHEET, fetchImpl: fakeFetch(pages).fetchImpl, incremental: true });
  const rowsDelete = db.calls.find(call => call.sql === 'DELETE FROM guildsync_fundraising_rows WHERE source = ? AND event_key IN (?)');
  const eventsDelete = db.calls.find(call => call.sql === 'DELETE FROM guildsync_fundraising_events WHERE source = ? AND event_key IN (?)');
  assert.deepEqual(rowsDelete?.params, ['auction', '2026-01-22'], 'the deleted auction\'s lots are removed');
  assert.deepEqual(eventsDelete?.params, ['auction', '2026-01-22'], 'the deleted auction stops counting');
  assert.ok(!db.calls.some(call => call.sql.includes('event_key IN (?)') && call.params.includes('2026-10-30')),
    'the worksheet that still exists keeps its event');
});

test('a lot deleted from an auction worksheet leaves the stored detail', async () => {
  // The sheet now holds only the first lot; the second was deleted by an officer.
  const edited = `Lot #,Lot Title,Lot items,Donated by,Winner,Winning Bid,Paid,Delivered ,Deposited in Guild Bank,Notes
1,Lot 1: Crafting Motifs - Shoulders,"* Crafting Motif 23: Malacath Shoulders",,skyeishigh,"110,000",11/1/2026,11/1/2026,11/1/2026,
`;
  const pages = {
    htmlview: htmlView([{ name: 'Totals', gid: '1' }, { name: '10.30.26', gid: '2' }]),
    'gid=1': AUCTION_TOTALS,
    'gid=2': edited
  };
  const db = recordingDB();
  await syncWorkbook(db, {
    source: 'auction', spreadsheetId: AUCTION_SHEET, fetchImpl: fakeFetch(pages).fetchImpl, onlyTabs: ['10.30.26']
  });
  assert.equal(db.calls.filter(call => call.sql === 'DELETE FROM guildsync_fundraising_rows WHERE source = ? AND event_key = ?' && call.params[1] === '2026-10-30').length, 1,
    'the auction\'s lots are replaced rather than appended to');
  const inserts = db.calls.filter(call => call.sql.startsWith('INSERT INTO guildsync_fundraising_rows'));
  assert.equal(inserts.length, 1, 'the deleted lot is not written back');
  assert.match(JSON.parse(inserts[0].params[3]).title, /Lot 1/);
  const event = db.calls.find(call => call.sql.includes('INSERT INTO guildsync_fundraising_events') && call.params[1] === '2026-10-30');
  assert.equal(event.params[6], 1, 'the stored detail count follows the worksheet');
});

test('an angler deleted from an FFTG worksheet leaves the stored detail', async () => {
  // evainefaye's row is gone; Apollonia666's stays.
  const edited = FFTG_EVENT.replace('evainefaye,1,0,0,1,750,"750",125,"625",312,0,2000,0,0,0,,,,\n', '');
  assert.notEqual(edited, FFTG_EVENT, 'the fixture row was removed');
  const pages = {
    htmlview: htmlView([{ name: 'Totals', gid: '1' }, { name: 'Wins', gid: '2' }, { name: '11.22.26', gid: '3' }]),
    'gid=1': FFTG_TOTALS,
    'gid=3': edited
  };
  const db = recordingDB();
  await syncWorkbook(db, {
    source: 'fftg', spreadsheetId: '1_YvIgkIaUurFoQweYEBQ-O9RR84EhHljQ2UIMCsJl1w',
    fetchImpl: fakeFetch(pages).fetchImpl, onlyTabs: ['11.22.26']
  });
  assert.equal(db.calls.filter(call => call.sql === 'DELETE FROM guildsync_fundraising_rows WHERE source = ? AND event_key = ?' && call.params[1] === '2026-11-22').length, 1,
    'the event\'s anglers are replaced');
  const inserts = db.calls.filter(call => call.sql.startsWith('INSERT INTO guildsync_fundraising_rows'));
  assert.equal(inserts.length, 1, 'only the angler still on the sheet is stored');
  assert.equal(JSON.parse(inserts[0].params[3]).name, 'Apollonia666');
  const event = db.calls.find(call => call.sql.includes('INSERT INTO guildsync_fundraising_events') && call.params[1] === '2026-11-22');
  assert.equal(event.params[6], 1, 'the stored angler count follows the worksheet');
});

test('a sheet-edit read of an unknown worksheet still refreshes the totals', async () => {
  const pages = {
    htmlview: htmlView([{ name: 'Totals', gid: '1' }, { name: '10.30.26', gid: '2' }]),
    'gid=1': AUCTION_TOTALS,
    'gid=2': AUCTION_LOTS
  };
  const edited = fakeFetch(pages);
  const logs = [];
  const result = await syncWorkbook(recordingDB(), {
    source: 'auction', spreadsheetId: AUCTION_SHEET, fetchImpl: edited.fetchImpl, onlyTabs: ['Renamed tab'],
    log: async message => logs.push(message)
  });
  assert.deepEqual(edited.calls.filter(url => url.includes('format=csv')).map(url => url.match(/gid=(\d+)/)[1]), ['1'],
    'no detail tab is read');
  assert.equal(result.detailTabs, 0);
  assert.ok(logs.some(message => /Renamed tab/.test(message) && /only the Totals tab was read/.test(message)));
});

test('a source refreshes incrementally only after it has stored events', async () => {
  const pages = {
    htmlview: htmlView([{ name: 'Totals', gid: '1' }, { name: '10.30.26', gid: '2' }, { name: '1.24.26', gid: '3' }]),
    'gid=1': AUCTION_TOTALS,
    'gid=2': AUCTION_LOTS,
    'gid=3': AUCTION_LOTS
  };
  const settings = { enabled: true, auctionSheetId: AUCTION_SHEET, fftgSheetId: '1_YvIgkIaUurFoQweYEBQ-O9RR84EhHljQ2UIMCsJl1w' };
  const stored = await syncSource(recordingDB({
    'SELECT COUNT(*) AS total': [[{ total: 18 }], []],
    'SELECT event_key FROM guildsync_fundraising_events': [[{ event_key: '2026-01-22' }], []]
  }), { source: 'auction', settings, fetchImpl: fakeFetch(pages).fetchImpl });
  assert.equal(stored.detailTabs, 1);
  const fresh = await syncSource(recordingDB({ 'SELECT COUNT(*) AS total': [[{ total: 0 }], []] }), {
    source: 'auction', settings, fetchImpl: fakeFetch(pages).fetchImpl
  });
  assert.equal(fresh.detailTabs, 2, 'an empty source is read in full');
});

test('a refresh reads a detail tab without stored detail, logs it, and skips the rest', async () => {
  const pages = {
    htmlview: htmlView([
      { name: 'Totals', gid: '1' }, { name: '10.30.26', gid: '2' }, { name: '11.13.26', gid: '3' }, { name: '1.24.26', gid: '4' }
    ]),
    'gid=1': AUCTION_TOTALS,
    'gid=2': AUCTION_LOTS,
    'gid=3': AUCTION_LOTS,
    'gid=4': AUCTION_LOTS
  };
  const refresh = fakeFetch(pages);
  const logs = [];
  // The newest tab and the mismatched January tab are already stored; the
  // November tab was filed out of order and has never been read.
  const db = recordingDB({
    'SELECT event_key FROM guildsync_fundraising_events': [[{ event_key: '2026-10-30' }, { event_key: '2026-01-22' }], []]
  });
  const result = await syncWorkbook(db, {
    source: 'auction', spreadsheetId: AUCTION_SHEET, fetchImpl: refresh.fetchImpl, incremental: true,
    log: async message => logs.push(message)
  });
  assert.deepEqual(refresh.calls.filter(url => url.includes('format=csv')).map(url => url.match(/gid=(\d+)/)[1]), ['1', '2', '3'],
    'the tab with no stored detail is read and the stored tabs are not');
  assert.equal(result.detailTabs, 2);
  assert.ok(logs.some(message => /11\.13\.26/.test(message) && /no stored detail/.test(message)));
  const insert = db.calls.find(call => call.sql.includes('INSERT INTO guildsync_fundraising_events') && call.params[1] === '2026-11-13');
  assert.ok(insert, 'the missed tab is stored');
  assert.equal(insert.params[6], 2);
});

test('a forced full read takes every detail tab of both workbooks', async () => {
  const settings = { enabled: true, auctionSheetId: AUCTION_SHEET, fftgSheetId: '1_YvIgkIaUurFoQweYEBQ-O9RR84EhHljQ2UIMCsJl1w' };
  const fetched = [];
  const fetchImpl = async url => {
    const auction = url.includes(AUCTION_SHEET);
    const tabs = auction
      ? [{ name: 'Totals', gid: '1' }, { name: '10.30.26', gid: '2' }, { name: '1.24.26', gid: '3' }]
      : [{ name: 'Event Date', gid: '1' }, { name: 'Wins', gid: '2' }, { name: '11.22.26', gid: '3' }, { name: '11.15.26', gid: '4' }];
    if (url.includes('htmlview')) return { ok: true, status: 200, text: async () => htmlView(tabs) };
    const gid = url.match(/gid=(\d+)/)[1];
    fetched.push(`${auction ? 'auction' : 'fftg'}:${gid}`);
    const csv = gid === '1' ? (auction ? AUCTION_TOTALS : FFTG_TOTALS) : (auction ? AUCTION_LOTS : FFTG_EVENT);
    return { ok: true, status: 200, text: async () => csv };
  };
  const result = await syncFundraising(recordingDB(), { fetchImpl, settings, full: true });
  assert.deepEqual([...fetched].sort(), ['auction:1', 'auction:2', 'auction:3', 'fftg:1', 'fftg:3', 'fftg:4'].sort());
  assert.deepEqual(Object.fromEntries(result.sources.map(source => [source.source, source.detailTabs])), { auction: 2, fftg: 2 });
});

test('an FFTG tab date beats a stale title date', async () => {
  const db = recordingDB();
  const title = `"Alphabet Mafia's Fishing For The Guild Event - January 7, 2023 - Week 73",,\n"Player\nName","Total\nFish","Total Fish\nDonation","Fish Sales\n Total"\nAngler,3,300,275,`;
  const { fetchImpl } = fakeFetch({
    htmlview: htmlView([{ name: 'Event Date', gid: '1' }, { name: 'Wins', gid: '2' }, { name: '240107 Event FINAL', gid: '3' }]),
    'gid=1': 'Event Date,Gold (V47),Price of Fish\n2024-01-07,"900,000",750G\n',
    'gid=3': title
  });
  const result = await syncWorkbook(db, { source: 'fftg', spreadsheetId: '1_YvIgkIaUurFoQweYEBQ-O9RR84EhHljQ2UIMCsJl1w', fetchImpl });
  assert.equal(result.events, 1);
  const insert = db.calls.find(call => call.sql.includes('INSERT INTO guildsync_fundraising_events'));
  assert.equal(insert.params[1], '2024-01-07');
  assert.equal(insert.params[6], 1, 'the angler row is kept');
});

test('one unreadable tab keeps the rest of the workbook', async () => {
  const db = recordingDB();
  const pages = {
    htmlview: htmlView([{ name: 'Totals', gid: '1' }, { name: '10.30.26', gid: '2' }]),
    'gid=1': AUCTION_TOTALS
  };
  const logs = [];
  const result = await syncWorkbook(db, {
    source: 'auction', spreadsheetId: '1DCmcT5d6CyBjYZIhO16xV-q4IDESWQBqxzCkAgClwVE',
    fetchImpl: fakeFetch(pages).fetchImpl, log: async message => logs.push(message)
  });
  assert.equal(result.events, 2);
  assert.match(logs[0], /could not be read/);
});

test('a failing workbook does not block the other one and records the error', async () => {
  const db = recordingDB();
  const { fetchImpl } = fakeFetch({ htmlview: htmlView([{ name: 'Totals', gid: '1' }]), 'gid=1': FFTG_TOTALS });
  const logs = [];
  const result = await syncFundraising(db, {
    fetchImpl, settings: { enabled: true, auctionSheetId: 'aaaaaaaaaaaaaaaaaaaaaaaa', fftgSheetId: 'bbbbbbbbbbbbbbbbbbbbbbbb' },
    log: async message => logs.push(message)
  });
  assert.ok(result.sources.some(source => source.source === 'fftg'));
  const meta = db.calls.filter(call => call.sql.includes('guildsync_fundraising_metadata')).at(-1);
  assert.ok(meta);
});

test('the report joins events to their detail rows', async () => {
  const db = recordingDB({
    'FROM guildsync_fundraising_events': [[{
      source: 'auction', event_key: '2026-10-30', tab_name: '10.30.26', event_date: '2026-10-30',
      total_gold: 2335000, price_per_fish: '', detail_rows: 1, synced_at: '2026-12-01T12:00:00Z'
    }], []],
    'FROM guildsync_fundraising_rows': [[{ source: 'auction', event_key: '2026-10-30', row_order: 0, row_json: '{"title":"Lot 1"}' }], []],
    'FROM guildsync_fundraising_metadata': [[{ metadata_key: 'last_sync_at', metadata_value: '2026-12-01T12:00:00.000Z' }], []]
  });
  const report = await loadFundraisingReport(db);
  assert.equal(report.lastSyncAt, '2026-12-01T12:00:00.000Z');
  assert.equal(report.lastSyncError, '');
  assert.equal(report.sources.auction.totalGold, 2335000);
  assert.equal(report.sources.auction.events[0].rows[0].title, 'Lot 1');
});

test('schema creation is idempotent SQL', async () => {
  const sql = [];
  await initializeFundraisingSchema({ query: async statement => sql.push(statement) });
  assert.equal(sql.length, 3);
  assert.ok(sql.every(statement => statement.startsWith('CREATE TABLE IF NOT EXISTS')));
});

test('only approved viewers get the report, and only admins refresh', async () => {
  const handlers = new Map();
  const socket = {
    guildSyncAuthenticated: false,
    on: (event, handler) => handlers.set(event, handler)
  };
  const db = recordingDB({
    'FROM guildsync_fundraising_events': [[], []],
    'FROM guildsync_fundraising_rows': [[], []],
    'FROM guildsync_fundraising_metadata': [[], []]
  });
  let syncs = 0, syncOptions = null;
  registerFundraisingSocket(socket, {
    db, sync: async (_, options) => { syncs++; syncOptions = options; },
    authorizeViewer: async current => current.guildSyncUser?.role || false
  });
  const ask = payload => new Promise(resolve => handlers.get('guildsync:request-fundraising')(payload, resolve));
  assert.equal((await ask({})).ok, false);
  socket.guildSyncAuthenticated = true;
  socket.guildSyncUser = { role: 'viewer' };
  const viewer = await ask({ refresh: true });
  assert.equal(viewer.ok, true);
  assert.match(viewer.warning, /Only admins can refresh/);
  assert.equal(syncs, 0);
  socket.guildSyncUser = { role: 'admin' };
  await ask({ refresh: true });
  assert.equal(syncs, 1);
  assert.deepEqual(syncOptions, {}, 'a normal refresh stays incremental');
  await ask({ refresh: true, full: true });
  assert.equal(syncs, 2);
  assert.deepEqual(syncOptions, { full: true }, 'the admin full re-read reads every tab of both workbooks');
});

// traderWeekStart takes unix seconds, like the stored event timestamps.
const wall = milliseconds => new Date(traderWeekStart(Math.floor(milliseconds / 1000))).toISOString();

test('a trader week opens Tuesday 15:00 Eastern and closes the next Tuesday', () => {
  // Tuesday 14:59 and 15:00 Eastern, in both EST and EDT.
  assert.equal(wall(Date.parse('2026-12-08T19:59:00Z')), '2026-12-01T15:00:00.000Z');
  assert.equal(wall(Date.parse('2026-12-08T20:00:00Z')), '2026-12-08T15:00:00.000Z');
  assert.equal(wall(Date.parse('2026-07-07T18:59:00Z')), '2026-06-30T15:00:00.000Z');
  assert.equal(wall(Date.parse('2026-07-07T19:00:00Z')), '2026-07-07T15:00:00.000Z');
  // Saturday night and Monday morning belong to the week that opened Tuesday.
  assert.equal(wall(Date.parse('2026-12-06T03:00:00Z')), '2026-12-01T15:00:00.000Z');
  assert.equal(wall(Date.parse('2026-12-07T14:00:00Z')), '2026-12-01T15:00:00.000Z');
});

test('trader taxes are summed per trader week, newest first', async () => {
  const tuesday = Date.parse('2026-12-08T20:00:00Z') / 1000; // opens the 2026-12-08 week
  const db = {
    execute: async (sql) => {
      if (sql.includes('guildsync_settings')) return [[{ value: '761817' }], []];
      return [[
        { event_timestamp: String(tuesday + 3600), tax: 1400, seller: '@Alice', buyer: '@Bob', item_name: 'Motif - Bows', quantity: 1, price: 30000 },
        { event_timestamp: String(tuesday + 60), tax: 7000, seller: '@Carol', buyer: '@Dave', item_name: 'Style - Motif', quantity: 2, price: 60000 },
        { event_timestamp: String(tuesday - 60), tax: 500, seller: '@Eve', buyer: '@Finn', item_name: 'Crafting mat', quantity: 3, price: 1000 },
        { event_timestamp: String(tuesday + 120), tax: 0, seller: '@Gus', buyer: '@Hal', item_name: 'Free', quantity: 1, price: 0 }
      ], []];
    }
  };
  const report = await loadTraderTax(db, { now: tuesday + 7200 });
  assert.equal(report.weeks.length, 2);
  assert.deepEqual([report.weeks[0].startDate, report.weeks[0].gold, report.weeks[0].sales], ['2026-12-08', 8400, 2]);
  assert.deepEqual([report.weeks[1].startDate, report.weeks[1].gold], ['2026-12-01', 500]);
  // Each week carries the sales that made up its tax, newest first, at the
  // Eastern date and time the officers saw; untaxed sales stay out.
  assert.deepEqual(report.weeks[0].rows.map(row => [row.date, row.time, row.seller, row.item, row.tax]),
    [['2026-12-08', '16:00', '@Alice', 'Motif - Bows', 1400], ['2026-12-08', '15:01', '@Carol', 'Style - Motif', 7000]]);
  assert.deepEqual(report.weeks[1].rows.map(row => [row.seller, row.buyer, row.quantity]), [['@Eve', '@Finn', 3]]);
  assert.equal(report.totalGold, 8900);
  // The newest taxed sale, so the panel can name its own source and time.
  assert.equal(report.latestAt, new Date((tuesday + 3600) * 1000).toISOString());
});

test('an unbound installation lists no trader taxes rather than another guild\'s', async () => {
  const db = { execute: async sql => sql.includes('guildsync_settings') ? [[], []] : [[{ event_timestamp: '1', tax: 900 }], []] };
  const report = await loadTraderTax(db, { now: 1000000 });
  assert.deepEqual(report.weeks, []);
  assert.equal(report.totalGold, 0);
  assert.match(report.error, /not bound/);
});

test('raffle windows move back fourteen days at a time', () => {
  const now = Date.parse('2026-12-02T12:00:00Z') / 1000;
  const windows = raffleWindows(now, 3);
  assert.equal(windows.length, 3);
  assert.equal(windows[0].inProgress, true, 'the raffle closing next is still open');
  assert.equal(windows[1].inProgress, false);
  for (let index = 1; index < windows.length; index++) {
    assert.equal(windows[index - 1].salesStart, windows[index].salesEnd + 1, 'the next period starts when this one closes');
  }
  assert.equal(windows[0].drawAt, windows[0].salesEnd + 3600);
  const end = new Date(windows[0].salesEnd * 1000).toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: false });
  assert.equal(end, '19:00');
});

test('raffle revenue subtracts the +1 and +3 deposit markers and closes at sales end', async () => {
  const now = Date.parse('2026-12-02T12:00:00Z') / 1000;
  const windows = raffleWindows(now, 2);
  const finished = windows[1];
  const entries = [
    { event_timestamp: String(finished.salesEnd - 60), deposit_amount: 1001, account_name: '@Ana', ticket_quantity: 1 },
    { event_timestamp: String(finished.salesEnd - 120), deposit_amount: 1003, account_name: '@Ben', ticket_quantity: 3 },
    { event_timestamp: String(finished.salesEnd - 180), deposit_amount: 500, account_name: '@Cleo', ticket_quantity: 1 },
    { event_timestamp: String(finished.salesEnd + 600), deposit_amount: 700, account_name: '@Draw', ticket_quantity: 1 },
    { event_timestamp: String(finished.salesStart - 1), deposit_amount: 9000 },
    { event_timestamp: String(windows[0].salesEnd - 10), deposit_amount: 2500 }
  ];
  const db = { execute: async sql => sql.includes('guildsync_banking_entries') ? [entries, []] : [[], []] };
  const report = await loadRaffleRevenue(db, { now, periods: 2 });
  assert.equal(report.raffles[1].gold, 2500, 'markers are removed, the earlier raffle is excluded and the deposit after the close is not the closing raffle\'s');
  assert.equal(report.raffles[1].deposits, 3, 'only deposits made before the close belong to the closing raffle');
  // The raffle opens into its ticket deposits, newest first, with the marker
  // stripped and the stored ticket count alongside.
  assert.deepEqual(report.raffles[1].rows.map(row => [row.account, row.gold, row.tickets]),
    [['@Ana', 1000, 1], ['@Ben', 1000, 3], ['@Cleo', 500, 1]]);
  assert.equal(report.raffles[0].rows.length, 2, 'the open raffle lists its deposits, including the one made after the close');
  assert.equal(report.raffles[1].inProgress, false, 'a raffle past sales close is final');
  assert.equal(report.raffles[0].gold, 3200, 'a deposit made in the hour before the draw is for the next raffle');
  assert.equal(report.totalGold, 2500, 'the open raffle is not counted in the completed total');
  assert.equal(report.latestAt, new Date((windows[0].salesEnd - 10) * 1000).toISOString());
});

test('raffle revenue counts 50/50 deposits in the same fourteen-day period', async () => {
  const now = Date.parse('2026-12-02T12:00:00Z') / 1000;
  const finished = raffleWindows(now, 2)[1];
  const entries = [
    { event_timestamp: String(finished.salesEnd - 60), deposit_amount: 1001, account_name: '@Bi', ticket_quantity: 1, transaction_type: 'biweekly' },
    { event_timestamp: String(finished.salesEnd - 120), deposit_amount: 3003, account_name: '@Monthly', ticket_quantity: 3, transaction_type: 'monthly' },
    { event_timestamp: String(finished.salesEnd - 180), deposit_amount: 2003, account_name: '@Fifty', ticket_quantity: 2, transaction_type: '50/50' }
  ];
  const queries = [];
  const db = { execute: async (sql, params) => { queries.push({sql, params}); return sql.includes('guildsync_banking_entries') ? [entries, []] : [[], []]; } };
  const report = await loadRaffleRevenue(db, {now, periods: 2});
  assert.equal(report.raffles[1].gold, 6000, 'bi-weekly and 50/50 deposits are summed, markers removed');
  assert.equal(report.raffles[1].deposits, 3);
  assert.equal(report.totalGold, 6000, 'the completed period total includes both raffles');
  const query = queries.find(item => item.sql.includes('guildsync_banking_entries'));
  assert.deepEqual(query.params.slice(0, -1), ['biweekly', 'bi-weekly', 'bi weekly', 'monthly', '50/50', '5050'],
    'both raffles are part of the read');
});

test('settings default to the guild workbooks and stay switchable', () => {
  const settings = fundraisingSettings({});
  assert.equal(settings.enabled, true);
  assert.equal(settings.auctionSheetId, '1DCmcT5d6CyBjYZIhO16xV-q4IDESWQBqxzCkAgClwVE');
  assert.equal(settings.fftgSheetId, '1_YvIgkIaUurFoQweYEBQ-O9RR84EhHljQ2UIMCsJl1w');
  assert.equal(fundraisingSettings({ GUILDSYNC_FUNDRAISING_ENABLED: 'false' }).enabled, false);
});

test('both workbooks default to Monday midnight Eastern and switch independently', () => {
  const auction = fundraisingSchedule('auction', {});
  assert.deepEqual([auction.enabled, auction.hour, auction.minute], [true, 0, 0]);
  assert.equal(auction.label, 'Monday at 00:00 Eastern');
  assert.equal(fundraisingSchedule('fftg', {}).label, 'Monday at 00:00 Eastern');
  const moved = fundraisingSchedule('fftg', {
    GUILDSYNC_FUNDRAISING_FFTG_REFRESH_DAY: 'Sunday', GUILDSYNC_FUNDRAISING_FFTG_REFRESH_TIME: '21:30'
  });
  assert.deepEqual([moved.weekday, moved.hour, moved.minute], [6, 21, 30]);
  assert.equal(fundraisingSchedule('auction', { GUILDSYNC_FUNDRAISING_AUCTION_REFRESH_DAY: 'Off' }).enabled, false);
});

test('a slot is due only on its weekday and inside the catch-up window', () => {
  const monday = fundraisingSchedule('auction', {});
  const at = (weekday, hour, minute, dateKey = '2026-12-07') => ({ weekday, dateKey, hour, minute, minutes: hour * 60 + minute });
  assert.equal(dueOccurrence(monday, at(1, 0, 3)), '2026-12-07T00:00');
  assert.equal(dueOccurrence(monday, at(1, 5, 59)), '2026-12-07T00:00', 'a restart later the same morning still refreshes');
  assert.equal(dueOccurrence(monday, at(1, 6, 1)), null);
  assert.equal(dueOccurrence(monday, at(0, 0, 3)), null, 'Sunday is not Monday');
  assert.equal(dueOccurrence(fundraisingSchedule('auction', { GUILDSYNC_FUNDRAISING_AUCTION_REFRESH_DAY: 'Off' }), at(1, 0, 3)), null);
});

test('the Eastern clock keeps Monday at midnight across daylight saving', () => {
  const summer = easternClock(Date.parse('2026-07-06T04:00:00Z'));
  assert.deepEqual([summer.weekday, summer.dateKey, summer.hour, summer.minute], [1, '2026-07-06', 0, 0]);
  const winter = easternClock(Date.parse('2026-12-07T05:00:00Z'));
  assert.deepEqual([winter.weekday, winter.dateKey, winter.hour], [1, '2026-12-07', 0]);
});

test('the scheduler refreshes each workbook once per weekly slot', async () => {
  const db = scheduleDB();
  const runs = [];
  let clock = { weekday: 1, dateKey: '2026-12-07', hour: 0, minute: 0, minutes: 0 };
  const worker = startFundraisingScheduler(db, {
    schedule: false, env: {}, clock: () => clock,
    sync: async (_db, { source }) => { runs.push(source); }
  });
  assert.deepEqual(await worker.tick(), ['auction', 'fftg']);
  assert.deepEqual(await worker.tick(), [], 'a second tick in the same slot does nothing');
  clock = { ...clock, dateKey: '2026-12-14' };
  assert.deepEqual(await worker.tick(), ['auction', 'fftg'], 'the next week refreshes again');
  clock = { weekday: 2, dateKey: '2026-12-15', hour: 0, minute: 0, minutes: 0 };
  assert.deepEqual(await worker.tick(), []);
});

test('a failed scheduled read retries instead of marking the slot done', async () => {
  const db = scheduleDB();
  const logs = [];
  const worker = startFundraisingScheduler(db, {
    schedule: false, env: {}, clock: () => ({ weekday: 1, dateKey: '2026-12-07', hour: 0, minute: 0, minutes: 0 }),
    sync: async () => { throw Error('sheets down'); }, log: async message => logs.push(message)
  });
  assert.deepEqual(await worker.tick(), []);
  assert.equal(await lastScheduledRun(db, 'auction'), '');
  assert.match(logs[0], /sheets down/);
});

test('a scheduled read tells connected clients it landed', async () => {
  const db = scheduleDB();
  const synced = [];
  const worker = startFundraisingScheduler(db, {
    schedule: false, env: {}, clock: () => ({ weekday: 1, dateKey: '2026-12-07', hour: 0, minute: 0, minutes: 0 }),
    sync: async () => {},
    onSynced: async event => { synced.push(event.source); }
  });
  await worker.tick();
  assert.deepEqual(synced, ['auction', 'fftg'], 'one notice per workbook that was read');
});

test('the master switch stops scheduled refreshes', async () => {
  const db = scheduleDB();
  const worker = startFundraisingScheduler(db, {
    schedule: false, env: { GUILDSYNC_FUNDRAISING_ENABLED: 'false' },
    clock: () => ({ weekday: 1, dateKey: '2026-12-07', hour: 0, minute: 0, minutes: 0 }),
    sync: async () => { throw Error('should not run'); }
  });
  assert.deepEqual(await worker.tick(), []);
});
