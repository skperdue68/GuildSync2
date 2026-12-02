import assert from 'node:assert/strict';
import test from 'node:test';
import {createGuildFundraisingPanel, renderGuildFundraising} from './guild-fundraising-report.js';

const localDate = (year, month, day) => new Date(Date.UTC(year, month - 1, day))
  .toLocaleDateString(undefined, { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });

const report = {
  generatedAt: '2026-12-02T12:00:00.000Z',
  lastSyncAt: '2026-12-02T11:00:00.000Z',
  lastSyncError: '',
  sources: {
    auction: {
      totalGold: 2335000,
      events: [{
        source: 'auction', eventKey: '2026-10-30', date: '2026-10-30', totalGold: 2335000,
        rows: [
          { title: 'Lot 1: Motif - Bows', donatedBy: 'Guild bank', winner: 'ThePurpleBox', bid: 300000, paid: '10/16/2026' },
          // The tab's footer repeats its total; it is not a lot.
          { title: 'Auction total', winner: 'No winner', bid: 1732000 }
        ]
      }]
    },
    fftg: {
      totalGold: 2404900,
      events: [{
        source: 'fftg', eventKey: '2026-11-22', date: '2026-11-22', totalGold: 2404900, pricePerFish: '900G',
        rows: [{ name: 'Apollonia666', totalFish: 6, donation: 6000, salesTotal: 5000, bottles: {count: 7, price: 2000, value: 14000, houseCut: 980, sales: 13020} }]
      }]
    }
  },
  traderTax: {
    totalGold: 8900, latestAt: '2026-12-02T20:30:00.000Z', error: '',
    weeks: [{
      key: '2026-12-01', startDate: '2026-12-01', endDate: '2026-12-08', gold: 8900, sales: 3,
      rows: [{ date: '2026-12-02', time: '15:30', seller: '@Aldren', buyer: '@Mira', item: 'Motif - Bows', quantity: 1, price: 4000, tax: 8900 }]
    }]
  },
  raffle: {
    totalGold: 2500, latestAt: '2026-12-02T23:12:00.000Z',
    raffles: [
      { date: '2026-12-02', gold: 2500, inProgress: false, deposits: 1, rows: [{ date: '2026-12-02', time: '18:12', account: '@Tobin', gold: 2500, tickets: 5 }] },
      { date: '2026-12-16', gold: 800, inProgress: true, deposits: 0, rows: [] }
    ]
  }
};

test('both workbooks are summarized with their per-event detail', () => {
  const html = renderGuildFundraising(report);
  assert.match(html, /<dt>Auction<\/dt>/);
  assert.match(html, /<dt>FFTG<\/dt>/);
  assert.match(html, /2,335,000/);
  assert.match(html, /2,404,900/);
  assert.match(html, /1 auction/);
  assert.match(html, /1 event/);
  assert.match(html, new RegExp(localDate(2026, 10, 30).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(html, /ThePurpleBox/);
  assert.match(html, /300,000/);
  assert.match(html, /Apollonia666/);
  // The per-angler non-competition items keep their own column.
  assert.match(html, /<th>Other items<\/th>/);
  assert.match(html, /7 × 2,000 = 14,000/);
  assert.match(html, /Fish priced at 900G each\./);
  assert.match(html, /Read from Google Sheets/);
  // The two database-fed streams appear with their period labels.
  assert.match(html, /Trader taxes/);
  assert.match(html, /Tuesday 15:00 Eastern/);
  assert.match(html, /3 sales/);
  assert.match(html, /8,900/);
  assert.match(html, /Raffle/);
  assert.match(html, /in progress/);
  assert.match(html, /1 raffle/);
});

test('a stream that cannot be read says why instead of hiding', () => {
  const html = renderGuildFundraising({
    sources: { auction: { events: [], totalGold: 0 }, fftg: { events: [], totalGold: 0 } },
    traderTax: { weeks: [], totalGold: 0, error: 'This installation is not bound to one ESO guild, so trader taxes are not listed.' },
    raffle: { raffles: [], totalGold: 0 }
  });
  assert.match(html, /not bound to one ESO guild/);
  assert.match(html, /No raffles are recorded yet/);
});

test('empty report explains itself instead of looking broken', () => {
  const html = renderGuildFundraising({ sources: { auction: { events: [], totalGold: 0 }, fftg: { events: [], totalGold: 0 } } });
  assert.match(html, /No auctions are recorded yet\./);
  assert.match(html, /No Fishing For The Guild events are recorded yet\./);
  assert.match(html, /No taxed trader sales are recorded yet\./);
  assert.match(html, /not been read from Google Sheets yet/);
  assert.match(renderGuildFundraising(null), /Open this section to load guild fundraising/);
  const noTotal = renderGuildFundraising({ sources: { auction: { totalGold: 0, events: [{ date: '2026-01-24', totalGold: null, rows: [] }] }, fftg: { events: [], totalGold: 0 } } });
  assert.match(noTotal, /No total recorded/);
});

test('sheet text is escaped and a failed read is reported', () => {
  const html = renderGuildFundraising({
    lastSyncError: 'auction: HTTP 500',
    sources: { auction: { totalGold: 1, events: [{ date: '2026-01-22', totalGold: 1, rows: [{ title: '<script>x</script>', winner: 'a&b' }] }] }, fftg: { events: [], totalGold: 0 } }
  });
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /a&amp;b/);
  assert.match(html, /The last read failed: auction: HTTP 500/);
});

test('the panel renders collapsed and loads when its section opens', async () => {
  const requests = [];
  const panel = createGuildFundraisingPanel({
    request: async (event, payload) => { requests.push({ event, payload }); return { ok: true, report }; }
  });
  const markup = panel.render();
  assert.match(markup, /Guild Fundraising/);
  assert.match(markup, /aria-expanded="false"/);
  // Nothing but the placeholder is rendered until the report is loaded.
  assert.match(markup, /Open this section to load guild fundraising/);
  assert.equal(requests.length, 0);
});

test('only an admin is offered the full workbook re-read', async () => {
  const calls = [];
  const admin = createGuildFundraisingPanel({
    request: async (event, payload) => { calls.push({ event, payload }); return { ok: true, report }; },
    canEdit: () => true
  });
  const markup = admin.render();
  assert.match(markup, /data-fundraising-full-refresh/);
  assert.match(markup, /Re-read everything/);
  // The two buttons say what each really does instead of looking interchangeable.
  assert.match(markup, /Refresh latest/);
  assert.match(markup, /title="Reads the Totals tab and each workbook's newest/);
  assert.match(markup, /title="Re-reads every tab in both workbooks/);
  assert.match(markup, /Refresh latest reads the Totals tab and each workbook's newest auction or FFTG tab/);
  assert.match(markup, /Re-read everything reads every tab instead/);
  await admin.load(undefined, { refresh: true, full: true });
  assert.deepEqual(calls, [{ event: 'guildsync:request-fundraising', payload: { refresh: true, full: true } }]);
  assert.doesNotMatch(createGuildFundraisingPanel({ request: async () => ({ ok: true, report }) }).render(),
    /data-fundraising-full-refresh/);
});

test('trader weeks and raffles open into their records', () => {
  const trader = renderGuildFundraising(report, 'trader');
  assert.match(trader, /<th>Seller<\/th>/);
  assert.match(trader, /@Aldren/);
  assert.match(trader, /Motif - Bows/);
  assert.match(trader, /Showing the 1 most recent sale of 3 sales\./);
  const raffle = renderGuildFundraising(report, 'raffle');
  assert.match(raffle, /<th>Deposited by<\/th>/);
  assert.match(raffle, /@Tobin/);
  assert.match(raffle, /1 deposit/);
  // A raffle with no stored deposits says so instead of showing an empty table.
  const noDeposits = { sources: { auction: { events: [], totalGold: 0 }, fftg: { events: [], totalGold: 0 } }, raffle: { totalGold: 0, raffles: [{ date: '2026-12-02', gold: 0, inProgress: false, deposits: 0, rows: [] }] } };
  assert.match(renderGuildFundraising(noDeposits, 'raffle'), /No ticket deposits are recorded for this raffle\./);
});

test('the totals pick which panel is shown, and Total opens first', () => {
  const html = renderGuildFundraising(report);
  assert.match(html, /role="tablist"/);
  assert.match(html, /data-fundraising-tab="total"[^>]*aria-selected="true"/);
  assert.match(html, /data-fundraising-tab="auction"[^>]*aria-selected="false"/);
  // Total is shown on open; the four streams are rendered but hidden.
  assert.doesNotMatch(html, /data-fundraising-panel="total" hidden/);
  assert.match(html, /data-fundraising-panel="auction" hidden/);
  assert.match(html, /data-fundraising-panel="fftg" hidden/);
  assert.match(html, /data-fundraising-panel="trader" hidden/);
  assert.match(html, /data-fundraising-panel="raffle" hidden/);
  // Hiding a panel never drops its data.
  assert.match(html, /ThePurpleBox/);
  assert.match(html, /Apollonia666/);
  assert.match(html, /3 sales/);
  const raffle = renderGuildFundraising(report, 'raffle');
  assert.doesNotMatch(raffle, /data-fundraising-panel="raffle" hidden/);
  assert.match(raffle, /data-fundraising-panel="total" hidden/);
  assert.match(raffle, /data-fundraising-tab="raffle"[^>]*aria-selected="true"/);
  // An unknown or absent selection falls back to Total.
  assert.doesNotMatch(renderGuildFundraising(report, 'bogus'), /data-fundraising-panel="total" hidden/);
});

test('Total plots all four streams over their dated records', () => {
  const html = renderGuildFundraising(report);
  assert.match(html, /<dt>Total<\/dt><dd>4,751,300<\/dd><small>all four sources<\/small>/);
  assert.match(html, /All four streams by date/);
  for (const key of ['auction', 'fftg', 'trader', 'raffle']) {
    assert.match(html, new RegExp(`data-fundraising-series="${key}"`), `the ${key} line is drawn`);
  }
  // One dot per dated record: an auction, an FFTG event, a trader week and two raffles.
  assert.equal((html.match(/data-fundraising-dot/g) || []).length, 5);
  // Each series names the axis it is measured on.
  assert.match(html, /Auction <small>left<\/small>/);
  assert.match(html, /FFTG <small>left<\/small>/);
  assert.match(html, /Trader taxes <small>right<\/small>/);
  assert.match(html, /Raffle <small>right<\/small>/);
  assert.match(html, /role="img"/);
  assert.match(html, /Guild revenue by date: Auction, FFTG, Trader taxes, Raffle/);
  const empty = renderGuildFundraising({ sources: { auction: { events: [], totalGold: 0 }, fftg: { events: [], totalGold: 0 } } });
  assert.match(empty, /No dated revenue is recorded in this time frame\./);
  assert.doesNotMatch(empty, /data-fundraising-series=/);
});

test('the time frame narrows the chart and the view picks what it plots', () => {
  // Default: twelve weeks back from the newest record, which keeps every fixture point.
  const html = renderGuildFundraising(report);
  assert.match(html, /data-fundraising-range="12w"[^>]*aria-pressed="true"/);
  assert.match(html, /Showing 12 weeks/);
  assert.match(html, /data-fundraising-view="line"[^>]*aria-pressed="true"/);
  // Four weeks back from 2026-12-16 drops the October auction.
  const recent = renderGuildFundraising(report, 'total', { range: '4w' });
  assert.doesNotMatch(recent, /data-fundraising-series="auction"/);
  assert.match(recent, /data-fundraising-series="fftg"/);
  assert.equal((recent.match(/data-fundraising-dot/g) || []).length, 4);
  // A custom range is taken literally, and an empty one explains itself.
  const custom = renderGuildFundraising(report, 'total', { range: 'custom', start: '2026-12-01', end: '2026-12-02' });
  assert.match(custom, /data-fundraising-range="custom"[^>]*aria-pressed="true"/);
  assert.match(custom, /data-fundraising-range-start value="2026-12-01"/);
  assert.match(custom, /data-fundraising-range-end value="2026-12-02"/);
  assert.equal((custom.match(/data-fundraising-dot/g) || []).length, 2);
  assert.match(renderGuildFundraising(report, 'total', { range: 'custom', start: '2027-01-01' }),
    /No dated revenue is recorded in this time frame\./);
});

test('every chart mark names its value on hover', () => {
  // Each dot carries the series, its calendar date and the exact gold.
  const line = renderGuildFundraising(report);
  assert.match(line, /<circle [^>]*><title>Auction · [^<]* — 2,335,000 gold<\/title><\/circle>/);
  assert.match(line, /<circle [^>]*><title>Trader taxes · [^<]* — 8,900 gold<\/title><\/circle>/);
  // The tooltip sits on a wide transparent target, and the visible dot is unchanged.
  assert.match(line, /<circle [^>]*r="11" fill="transparent" data-fundraising-hit>/);
  assert.match(line, /<circle [^>]*r="3" fill="#0B1424"[^>]*data-fundraising-dot pointer-events="none"\/>/);
  assert.equal((line.match(/data-fundraising-hit/g) || []).length, 5, 'one hit area per dot');
  // Each slice carries its source, gold and share of the frame.
  const pie = renderGuildFundraising(report, 'total', { view: 'pie' });
  assert.match(pie, /<title>Auction — 2,335,000 gold \(49\.14%\)<\/title>/);
  assert.match(pie, /<title>Raffle — 3,300 gold \(0\.07%\)<\/title>/);
  // Each bar, in both the stacked and the small-stream strip, plus the monthly total.
  // The month label is the chart's own short form, so it is built the same way.
  const monthLabel = (year, month) => new Date(Date.UTC(year, month - 1, 1))
    .toLocaleDateString(undefined, { timeZone: 'UTC', month: 'short', year: '2-digit' });
  const bars = renderGuildFundraising(report, 'total', { view: 'bars' });
  assert.ok(bars.includes(`<title>${monthLabel(2026, 10)} · Auction — 2,335,000 gold</title>`), 'the auction bar names its month and gold');
  assert.ok(bars.includes(`<title>${monthLabel(2026, 12)} · Raffle — 3,300 gold</title>`), 'the raffle strip bar names its month and gold');
  assert.ok(bars.includes(`<title>${monthLabel(2026, 10)} total (Auction + FFTG) — 2,335,000 gold</title>`), 'the monthly total names its gold');
});

test('the pie and bar views share the same time frame', () => {
  const pie = renderGuildFundraising(report, 'total', { view: 'pie' });
  assert.match(pie, /Share of the selected time frame/);
  assert.match(pie, /data-fundraising-view="pie"[^>]*aria-pressed="true"/);
  assert.equal((pie.match(/<path d="M/g) || []).length, 4, 'one slice per stream with gold');
  assert.match(pie, /class="pct">\d+\.\d\d%/);
  assert.match(pie, /<span>Auction<\/span>/);
  const bars = renderGuildFundraising(report, 'total', { view: 'bars' });
  assert.match(bars, /Revenue by month and source/);
  assert.match(bars, /Trader taxes \+ Raffle/);
  assert.match(bars, /The strip below the bars is measured on its own axis/);
  assert.ok((bars.match(/<rect /g) || []).length >= 4, 'stacked bars are drawn');
  // The chosen time frame still applies in the bars view.
  const empty = renderGuildFundraising(report, 'total', { view: 'bars', range: 'custom', start: '2027-01-01' });
  assert.match(empty, /No dated revenue is recorded in this time frame\./);
});

test('the auction footer total is hidden even when it is already stored', () => {
  const html = renderGuildFundraising(report);
  assert.doesNotMatch(html, /Auction total/);
  assert.doesNotMatch(html, /1,732,000/);
  assert.match(html, /1 lot/);
});

test('every auction and FFTG table fixes its column widths so weeks line up', () => {
  const html = renderGuildFundraising(report);
  assert.match(html, /<colgroup><col style="width:34%"><col style="width:17%"><col style="width:20%"><col style="width:15%"><col style="width:14%"><\/colgroup>/);
  assert.match(html, /<colgroup><col style="width:22%"><col style="width:12%"><col style="width:16%"><col style="width:18%"><col style="width:32%"><\/colgroup>/);
  assert.equal((html.match(/fundraising-table fundraising-table-fixed/g) || []).length, 2, 'only the two workbook tables are fixed');
});

test('each stream names its own source and time, above its detail', () => {
  const html = renderGuildFundraising(report);
  assert.equal((html.match(/Read from Google Sheets/g) || []).length, 2, 'only the two workbooks claim a sheet read');
  assert.match(html, /From GuildSync's own trader records; latest sale /);
  assert.match(html, /From GuildSync's own banking records; latest deposit /);
  // The line sits with the stream's description, not under its events.
  const auctionPanel = html.slice(html.indexOf('data-fundraising-panel="auction"'));
  assert.ok(auctionPanel.indexOf('Read from Google Sheets') < auctionPanel.indexOf('<ul class="fundraising-events">'),
    'the read time is above the auction detail');
  const traderPanel = html.slice(html.indexOf('data-fundraising-panel="trader"'));
  assert.doesNotMatch(traderPanel.slice(0, traderPanel.indexOf('<ul class="fundraising-events">')), /Google Sheets/,
    'trader taxes never claim to be read from a sheet');
});

test('each detail week carries the key an in-place update reopens', () => {
  const html = renderGuildFundraising(report);
  assert.match(html, /<details data-fundraising-event="auction:2026-10-30">/);
  assert.match(html, /<details data-fundraising-event="fftg:2026-11-22">/);
  assert.match(renderGuildFundraising(report, 'trader'), /<details data-fundraising-event="trader:2026-12-01">/);
  assert.match(renderGuildFundraising(report, 'raffle'), /<details data-fundraising-event="raffle:2026-12-02">/);
});

test('an open panel refetches in place, and a closed one does not', async () => {
  const calls = [];
  let open = true;
  const results = { innerHTML: '', querySelectorAll: () => [], setAttribute() {} };
  const status = { textContent: '' };
  const card = {
    closest: () => null,
    querySelector(selector) {
      if (selector === '[data-fundraising-results]') return results;
      if (selector === '[data-fundraising-status]') return status;
      if (selector === '[data-fundraising-refresh]') return { disabled: false };
      if (selector === '[data-fundraising-full-refresh]') return null;
      if (selector === '[data-fundraising-toggle]') return { getAttribute: () => (open ? 'true' : 'false') };
      return null;
    }
  };
  const root = { querySelector: () => card };
  const panel = createGuildFundraisingPanel({ request: async (event, payload) => { calls.push(payload); return { ok: true, report }; } });
  await panel.load(root);
  assert.deepEqual(calls, [{ refresh: false, full: false }]);
  // The panel always says how fresh the figures it is showing are.
  assert.match(status.textContent, /^Updated /);
  await panel.refreshInPlace(root);
  assert.deepEqual(calls.at(-1), { refresh: false, full: false }, 'an automatic update never re-reads the sheets');
  assert.equal(typeof panel.scheduleRefresh, 'function', 'the socket event is debounced by the panel');
  open = false;
  await panel.refreshInPlace(root);
  assert.equal(calls.length, 2, 'a closed section is not refetched in the background');
});

test('a successful automatic refetch clears an earlier refresh error', async () => {
  const results = { innerHTML: '', querySelectorAll: () => [], setAttribute() {} };
  const status = { textContent: '' };
  const card = {
    closest: () => null,
    querySelector(selector) {
      if (selector === '[data-fundraising-results]') return results;
      if (selector === '[data-fundraising-status]') return status;
      if (selector === '[data-fundraising-refresh]') return { disabled: false };
      if (selector === '[data-fundraising-full-refresh]') return null;
      if (selector === '[data-fundraising-toggle]') return { getAttribute: () => 'true' };
      return null;
    }
  };
  const root = { querySelector: () => card };
  const answers = [
    { ok: true, report },
    { ok: false, message: 'Google Sheets could not be read (timeout).' },
    { ok: true, report }
  ];
  const panel = createGuildFundraisingPanel({ request: async () => answers.shift() });
  await panel.load(root);
  await panel.load(root, { refresh: true });
  assert.match(status.textContent, /Google Sheets could not be read/, 'a failed manual refresh says so');
  // The backend then reports new data and the refetch succeeds, so the older
  // failure is no longer what the panel is showing.
  await panel.refreshInPlace(root);
  assert.doesNotMatch(status.textContent, /Google Sheets could not be read/);
  assert.match(status.textContent, /^Updated /);
});
