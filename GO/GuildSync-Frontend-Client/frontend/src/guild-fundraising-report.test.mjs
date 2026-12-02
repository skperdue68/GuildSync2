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
        rows: [{ title: 'Lot 1: Motif - Bows', donatedBy: 'Guild bank', winner: 'ThePurpleBox', bid: 300000, paid: '10/16/2026' }]
      }]
    },
    fftg: {
      totalGold: 2404900,
      events: [{
        source: 'fftg', eventKey: '2026-11-22', date: '2026-11-22', totalGold: 2404900, pricePerFish: '900G',
        rows: [{ name: 'Apollonia666', totalFish: 6, donation: 6000, salesTotal: 5000 }]
      }]
    }
  },
  traderTax: {
    totalGold: 8900, error: '',
    weeks: [{ key: '2026-12-01', startDate: '2026-12-01', endDate: '2026-12-08', gold: 8900, sales: 3 }]
  },
  raffle: {
    totalGold: 2500,
    raffles: [
      { date: '2026-12-02', gold: 2500, inProgress: false },
      { date: '2026-12-16', gold: 800, inProgress: true }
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
  assert.match(html, /No biweekly raffles are recorded yet/);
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
  await admin.load(undefined, { refresh: true, full: true });
  assert.deepEqual(calls, [{ event: 'guildsync:request-fundraising', payload: { refresh: true, full: true } }]);
  assert.doesNotMatch(createGuildFundraisingPanel({ request: async () => ({ ok: true, report }) }).render(),
    /data-fundraising-full-refresh/);
});
