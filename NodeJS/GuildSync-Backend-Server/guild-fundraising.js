import {withHealth,reportHealth,healthFailure,healthSuccess} from './system-health-hooks.js';
import {biweeklySalesEndAtOrAfter, easternParts, shiftRaffleSalesEnd} from './raffle-schedule.js';
import {boundEsoGuildId} from './community-statistics.js';
import {cleanItemName} from './trader-item-name.js';

// Two public Google Sheets record the guild's fundraising: the auction workbook
// (one tab per auction, plus a Totals tab with the raised gold for each date)
// and the FFTG workbook (one tab per Fishing For The Guild event, plus an
// Event Date/Gold totals tab and a retired leaderboard tab both skipped).
// Reading them needs no service account: both files are shared by link, so the
// plain CSV export works. The parsed result is cached in MariaDB, which keeps
// the Reports page working when Google is slow or a workbook is briefly private.

export const DEFAULT_AUCTION_SHEET_ID = '1DCmcT5d6CyBjYZIhO16xV-q4IDESWQBqxzCkAgClwVE';
export const DEFAULT_FFTG_SHEET_ID = '1_YvIgkIaUurFoQweYEBQ-O9RR84EhHljQ2UIMCsJl1w';
export const SOURCE_AUCTION = 'auction';
export const SOURCE_FFTG = 'fftg';
export const SOURCES = [SOURCE_AUCTION, SOURCE_FFTG];
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
// A tick that starts within this many minutes of its scheduled time still counts
// as that occurrence, so a backend restarted shortly after midnight catches up.
export const SCHEDULE_CATCH_UP_MINUTES = 360;
const MAX_EVENTS = 500;
const MAX_ROWS_PER_EVENT = 400;
const SHEETS_ORIGIN = 'https://docs.google.com/spreadsheets/d';

export function fundraisingSettings(env = process.env) {
  return {
    // This report only reads two guild-owned worksheets, so it ships enabled;
    // the switch exists so an installation can turn the network calls off.
    enabled: !/^(false|0|off|no)$/i.test(String(env.GUILDSYNC_FUNDRAISING_ENABLED ?? 'true').trim()),
    auctionSheetId: String(env.GUILDSYNC_FUNDRAISING_AUCTION_SHEET_ID || '').trim() || DEFAULT_AUCTION_SHEET_ID,
    fftgSheetId: String(env.GUILDSYNC_FUNDRAISING_FFTG_SHEET_ID || '').trim() || DEFAULT_FFTG_SHEET_ID
  };
}

const scheduleKey = source => `GUILDSYNC_FUNDRAISING_${source === SOURCE_FFTG ? 'FFTG' : 'AUCTION'}`;

// Each workbook refreshes on its own weekly slot. FFTG runs Sunday night, so its
// default refresh is Monday at midnight Eastern; the auction schedule is still
// being settled, so it starts on the same slot and both can be changed in
// Administrator Configuration.
export function fundraisingSchedule(source, env = process.env) {
  const prefix = scheduleKey(source);
  const day = String(env[`${prefix}_REFRESH_DAY`] ?? 'Monday').trim();
  const time = String(env[`${prefix}_REFRESH_TIME`] ?? '00:00').trim();
  const weekday = WEEKDAYS.findIndex(name => name.toLowerCase() === day.toLowerCase());
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(time);
  const hour = match ? Number(match[1]) : 0;
  const minute = match ? Number(match[2]) : 0;
  const pad = value => String(value).padStart(2, '0');
  return {
    source,
    enabled: weekday >= 0,
    weekday,
    hour,
    minute,
    label: weekday >= 0 ? `${WEEKDAYS[weekday]} at ${pad(hour)}:${pad(minute)} Eastern` : 'Off'
  };
}

const easternClockFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short'
});
const EASTERN_SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Scheduled refreshes follow the guild's Eastern calendar, like every other
// GuildSync schedule, including daylight saving changes.
export function easternClock(now = Date.now()) {
  const parts = Object.fromEntries(easternClockFormatter.formatToParts(new Date(now))
    .filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  const hour = Number(parts.hour) % 24;
  const minute = Number(parts.minute);
  return {
    weekday: Math.max(0, EASTERN_SHORT_DAYS.indexOf(parts.weekday)),
    dateKey: `${parts.year}-${parts.month}-${parts.day}`,
    hour,
    minute,
    minutes: hour * 60 + minute
  };
}

// Returns the occurrence key for a due schedule, or null. The key includes the
// date and slot so a second tick in the same minute is ignored and a stored key
// survives a restart.
export function dueOccurrence(schedule, clock, { catchUpMinutes = SCHEDULE_CATCH_UP_MINUTES } = {}) {
  if (!schedule.enabled || clock.weekday !== ((schedule.weekday + 1) % 7)) return null;
  const delta = clock.minutes - (schedule.hour * 60 + schedule.minute);
  if (delta < 0 || delta > catchUpMinutes) return null;
  const pad = value => String(value).padStart(2, '0');
  return `${clock.dateKey}T${pad(schedule.hour)}:${pad(schedule.minute)}`;
}

// The htmlview page lists its tabs in workbook order as
// items.push({name: "...", pageUrl: "...", gid: "..."}). Tab names are what the
// officers actually see, so they are kept for the report.
export function parseSheetTabs(html) {
  const tabs = [];
  const seen = new Set();
  const pattern = /items\.push\(\{name:\s*"((?:[^"\\]|\\.)*)"[^\n]*?gid:\s*"(-?\d+)"/g;
  let match;
  while ((match = pattern.exec(String(html ?? '')))) {
    const name = unescapeHtmlViewString(match[1]).trim();
    const gid = match[2];
    if (!name || seen.has(gid)) continue;
    seen.add(gid);
    tabs.push({ name, gid });
  }
  return tabs;
}

function unescapeHtmlViewString(value) {
  return String(value).replace(/\\x3d/gi, '=').replace(/\\x26/gi, '&').replace(/\\(.)/g, '$1');
}

// A real CSV reader, because auction lots put blank lines and commas inside the
// quoted Lot items cell. Quotes double to escape themselves, and a quoted field
// may span lines.
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const source = String(text ?? '');
  for (let index = 0; index < source.length; index++) {
    const character = source[index];
    if (quoted) {
      if (character === '"') {
        if (source[index + 1] === '"') { field += '"'; index++; }
        else quoted = false;
      } else field += character;
    } else if (character === '"') quoted = true;
    else if (character === ',') { row.push(field); field = ''; }
    else if (character === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (character !== '\r') field += character;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const normaliseHeader = value => String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const cell = (row, index) => String(row?.[index] ?? '').trim();

export function money(value) {
  const text = String(value ?? '').replace(/[,\s]/g, '').replace(/g$/i, '');
  if (!text) return null;
  const amount = Number(text);
  return Number.isFinite(amount) ? Math.round(amount) : null;
}

// Sheet dates arrive in three shapes: the auction tabs' m.d.yy, the FFTG totals
// tab's ISO date, and the FFTG event title's spelled-out date. A bare year is
// always in this century for these workbooks, so 26 means 2026.
export function isoDate(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) return isoFromParts(match[1], match[2], match[3]);
  // FFTG event tabs are named like 220731 Event FINAL; the leading stamp is YYMMDD.
  match = text.match(/^(\d{2})(\d{2})(\d{2})\b/);
  if (match) return isoFromParts(match[1], match[2], match[3]);
  match = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if (match) return isoFromParts(match[3], match[1], match[2]);
  const spelled = text.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  if (spelled) {
    const months = ['january','february','march','april','may','june','july','august','september','october','november','december'];
    const month = months.indexOf(spelled[1].toLowerCase()) + 1;
    if (month) return isoFromParts(spelled[3], month, spelled[2]);
  }
  return null;
}

function isoFromParts(year, month, day) {
  const y = Number(year) < 100 ? 2000 + Number(year) : Number(year);
  const m = Number(month);
  const d = Number(day);
  if (!Number.isInteger(y) || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

// The Totals tab can sit below a title block, so headers are found rather than
// assumed to be row 0.
function headerIndex(rows, required) {
  return rows.findIndex(row => {
    const headers = row.map(normaliseHeader);
    return required.every(header => headers.includes(header));
  });
}

export function auctionTotalsFrom(rows) {
  const index = headerIndex(rows, ['date', 'amount']);
  if (index < 0) return [];
  const headers = rows[index].map(normaliseHeader);
  const dateAt = headers.indexOf('date');
  const amountAt = headers.indexOf('amount');
  return rows.slice(index + 1).map(row => ({
    date: isoDate(cell(row, dateAt)),
    totalGold: money(cell(row, amountAt))
  })).filter(entry => entry.date || entry.totalGold !== null);
}

const LOT_HEADERS = {
  'lot #': 'lot', 'lot#': 'lot', 'lot': 'lot',
  'lot title': 'title',
  'lot items': 'items',
  'donated by': 'donatedBy',
  'winner': 'winner',
  'winning bid': 'bid',
  'paid': 'paid',
  'delivered': 'delivered',
  'delivered/ transaction complete': 'delivered',
  'deposited in guild bank': 'deposited',
  'paid & deposited in guild bank': 'deposited',
  'notes': 'notes'
};

// Every auction tab ends with a footer row that repeats the tab's own total. It is
// not a lot: storing it would list a second "lot" and inflate the count.
const AUCTION_TOTAL_ROW = /^auction\s+totals?$/i;

export function auctionLotsFrom(rows) {
  const index = headerIndex(rows, ['lot title']);
  if (index < 0) return [];
  const columnFor = {};
  rows[index].map(normaliseHeader).forEach((header, column) => {
    const key = LOT_HEADERS[header];
    if (key && columnFor[key] === undefined) columnFor[key] = column;
  });
  return rows.slice(index + 1).map(row => {
    const lot = {
      lot: cell(row, columnFor.lot),
      title: cell(row, columnFor.title),
      items: String(row?.[columnFor.items] ?? '').trim(),
      donatedBy: cell(row, columnFor.donatedBy),
      winner: cell(row, columnFor.winner),
      bid: money(cell(row, columnFor.bid)),
      paid: cell(row, columnFor.paid),
      delivered: cell(row, columnFor.delivered),
      deposited: cell(row, columnFor.deposited),
      notes: cell(row, columnFor.notes)
    };
    return lot.title || lot.winner || lot.bid !== null ? lot : null;
  }).filter(lot => lot && !AUCTION_TOTAL_ROW.test(String(lot.title).trim()));
}

export function fftgTotalsFrom(rows) {
  const index = headerIndex(rows, ['event date']);
  if (index < 0) return [];
  const headers = rows[index].map(normaliseHeader);
  const dateAt = headers.indexOf('event date');
  const goldAt = headers.findIndex(header => header.startsWith('gold'));
  const priceAt = headers.findIndex(header => header.startsWith('price of fish'));
  return rows.slice(index + 1).map(row => ({
    date: isoDate(cell(row, dateAt)),
    totalGold: goldAt < 0 ? null : money(cell(row, goldAt)),
    pricePerFish: priceAt < 0 ? '' : cell(row, priceAt)
  })).filter(entry => entry.date);
}

// Each FFTG tab repeats the event name in its first row and then has one row per
// angler. Only the totals per angler are kept; the per-species columns would
// make the report unreadable and are still in the sheet.
//
// The four notes pasted under every tab's anglers would otherwise be stored as
// people: "Pink Names in Donations…" with no figures.
const FFTG_NOTE_ROWS = [
  /pink names in donations are from/i,
  /pyandonean bottles, waterlogged psijic satchels/i,
  /starter pack of bait is available/i,
  /see tabs at bottom of page/i
];

export function fftgEntriesFrom(rows) {
  const title = String(rows?.[0]?.[0] ?? '').trim();
  const titleDate = isoDate((title.match(/Event\s*-\s*([^-]+?)\s*-\s*Week/i) || [])[1] || '');
  const index = rows.findIndex(row => row.some(value => normaliseHeader(value) === 'player name'));
  if (index < 0) return { title, date: titleDate, players: [] };
  const headers = rows[index].map(normaliseHeader);
  const columnFor = {};
  const wanted = {
    'total fish': 'totalFish',
    'median value': 'medianValue',
    'total fish donation': 'donation',
    'total donation': 'donation',
    'less house cut': 'houseCut',
    'fish sales total': 'salesTotal',
    // V-Z on current tabs: the non-competition items an angler donated, priced
    // and sold like the fish. Older tabs carried the same idea in O-Q.
    'py bot, wps a-dfv & a-lsp': 'bottleCount',
    'pyandonean bottles': 'bottleCount',
    'bottle price': 'bottlePrice',
    'bottle value': 'bottleValue',
    'bottle sales total': 'bottleSales'
  };
  headers.forEach((header, column) => {
    const key = wanted[header];
    if (!key) return;
    // Two columns are headed "Less House Cut": the fish one comes first, and a
    // second occurrence is the bottle column after it.
    const target = key === 'houseCut' && columnFor.houseCut !== undefined ? 'bottleHouseCut' : key;
    if (columnFor[target] === undefined) columnFor[target] = column;
  });
  const players = rows.slice(index + 1).map(row => {
    const name = cell(row, 0).replace(/\s+/g, ' ');
    if (!name || /^(total|totals|grand total)$/i.test(name)) return null;
    // The FFTG tabs repeat four footer notes under the anglers. They are read
    // here and dropped, so they are never stored as anglers: skipping them in
    // the reader rather than hiding them from the report.
    if (FFTG_NOTE_ROWS.some(pattern => pattern.test(name))) return null;
    const figures = {
      totalFish: columnFor.totalFish === undefined ? null : money(cell(row, columnFor.totalFish)),
      medianValue: columnFor.medianValue === undefined ? null : money(cell(row, columnFor.medianValue)),
      donation: columnFor.donation === undefined ? null : money(cell(row, columnFor.donation)),
      houseCut: columnFor.houseCut === undefined ? null : money(cell(row, columnFor.houseCut)),
      salesTotal: columnFor.salesTotal === undefined ? null : money(cell(row, columnFor.salesTotal))
    };
    const bottles = {
      count: columnFor.bottleCount === undefined ? null : money(cell(row, columnFor.bottleCount)),
      price: columnFor.bottlePrice === undefined ? null : money(cell(row, columnFor.bottlePrice)),
      value: columnFor.bottleValue === undefined ? null : money(cell(row, columnFor.bottleValue)),
      houseCut: columnFor.bottleHouseCut === undefined ? null : money(cell(row, columnFor.bottleHouseCut)),
      sales: columnFor.bottleSales === undefined ? null : money(cell(row, columnFor.bottleSales))
    };
    // Sheet rows fill the bottle price for everyone, so a price alone is not a
    // donated item; only a count, a value or a sale makes the columns meaningful.
    const hasBottles = [bottles.count, bottles.value, bottles.sales].some(value => value !== null && value > 0);
    // A row with no fish figures and no donated items is one of the sheet's
    // stray labels, not an angler.
    if (!hasBottles && Object.values(figures).every(value => value === null)) return null;
    return { name, ...figures, bottles: hasBottles ? bottles : null };
  }).filter(Boolean);
  return { title, date: titleDate, players };
}

const eventKeyFor = (date, tabName) => date || `tab:${String(tabName || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30)}`;

// The public CSV export follows the workbook's own tab order; gid selects the
// tab so no tab name has to be quoted into a URL.
async function fetchText(url, fetchImpl, timeoutMs) {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`Google Sheets returned ${response.status} for ${url.split('?')[0].split('/').pop()}.`);
  return response.text();
}

export async function readWorkbookTabs(spreadsheetId, { fetchImpl = fetch, timeoutMs = 30000 } = {}) {
  if (!/^[A-Za-z0-9_-]{20,}$/.test(String(spreadsheetId || ''))) throw new Error('Invalid fundraising spreadsheet ID.');
  const html = await fetchText(`${SHEETS_ORIGIN}/${spreadsheetId}/htmlview`, fetchImpl, timeoutMs);
  const tabs = parseSheetTabs(html);
  if (!tabs.length) throw new Error('No tabs were found in the fundraising spreadsheet.');
  return tabs;
}

export async function readTabRows(spreadsheetId, gid, { fetchImpl = fetch, timeoutMs = 30000 } = {}) {
  const csv = await fetchText(`${SHEETS_ORIGIN}/${spreadsheetId}/export?format=csv&gid=${encodeURIComponent(gid)}`, fetchImpl, timeoutMs);
  return parseCsv(csv);
}

// The FFTG workbook's second tab is a retired wins leaderboard. Skipping by
// position keeps the rule the officers described: everything after it is an
// event.
export function detailTabsFor(source, tabs) {
  if (!tabs.length) return [];
  return source === SOURCE_FFTG ? tabs.slice(2) : tabs.slice(1);
}

// A Totals row and its auction tab can disagree by a day or two (the live
// workbook pairs 1.22.26 with a 1.24.26 tab). The totals-row date wins, so the
// report keeps one row per auction instead of a total without lots next to lots
// without a total; only totals rows within a week are considered.
function auctionKeyFor(date, knownKeys, totalsEvents) {
  if (!date || knownKeys.has(date)) return date;
  const at = Date.parse(`${date}T00:00:00Z`);
  const days = candidate => Math.abs(Date.parse(`${candidate.date}T00:00:00Z`) - at);
  const nearest = totalsEvents.filter(candidate => days(candidate) <= 7 * 86400000)
    .sort((a, b) => days(a) - days(b))[0];
  return nearest ? nearest.eventKey : date;
}

// The FFTG workbook has one tab per weekly event, so a full read is hundreds of
// requests. Six at a time keeps a refresh near ten seconds instead of minutes
// without hammering Google.
async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }));
  return results;
}

export async function syncWorkbook(db, { source, spreadsheetId, fetchImpl = fetch, timeoutMs = 20000, concurrency = 10, log = async () => {}, incremental = false, onlyTabs = null }) {
  const tabs = await readWorkbookTabs(spreadsheetId, { fetchImpl, timeoutMs });
  const totalsRows = await readTabRows(spreadsheetId, tabs[0].gid, { fetchImpl, timeoutMs });
  const totals = source === SOURCE_FFTG ? fftgTotalsFrom(totalsRows) : auctionTotalsFrom(totalsRows);
  const events = totals.filter(entry => entry.date).map(entry => ({
    source,
    eventKey: entry.date,
    tabName: tabs[0].name,
    date: entry.date,
    totalGold: entry.totalGold ?? null,
    pricePerFish: entry.pricePerFish ?? '',
    rows: []
  }));
  const eventsByKey = new Map(events.map(event => [event.eventKey, event]));
  let tabCount = 0;
  const detailTabs = detailTabsFor(source, tabs);
  // The first detail tab is the newest one. After the initial load the officers'
  // other tabs are the workbook's history and are not read again, unless a tab's
  // date has no stored detail — an event filed below the newest tab. Comparing
  // them is local; only such a tab costs a request, and it is logged.
  // A Google Sheets change notification names the worksheets that were edited,
  // so only those are read (plus the Totals tab, which is one small request).
  const wanted = Array.isArray(onlyTabs) && onlyTabs.length
    ? new Set(onlyTabs.map(name => String(name).trim().toLowerCase())) : null;
  const readTabs = wanted
    ? detailTabs.filter(tab => wanted.has(String(tab.name).trim().toLowerCase()))
    : incremental ? detailTabs.slice(0, 1) : detailTabs;
  if (wanted && !readTabs.length) {
    await log(`Guild fundraising ${source}: none of the changed worksheets (${onlyTabs.join(', ')}) is a detail tab; only the Totals tab was read.`);
  }
  if (!wanted && incremental && detailTabs.length > 1) {
    const [storedRows] = await db.execute(
      'SELECT event_key FROM guildsync_fundraising_events WHERE source = ? AND detail_rows > 0', [source]);
    const storedDetail = new Set((storedRows || []).map(row => String(row.event_key)));
    for (const tab of detailTabs.slice(1)) {
      const name = isoDate(tab.name) || eventKeyFor(null, tab.name);
      const key = source === SOURCE_FFTG ? name : auctionKeyFor(name, storedDetail, events);
      if (storedDetail.has(key)) continue;
      readTabs.push(tab);
      await log(`Guild fundraising ${source}: detail tab "${tab.name}" has no stored detail; reading it.`);
    }
  }
  const visited = new Set();
  const fetched = await mapWithConcurrency(readTabs, concurrency, async tab => {
    try {
      return { tab, rows: await readTabRows(spreadsheetId, tab.gid, { fetchImpl, timeoutMs }) };
    } catch (error) {
      // One unreadable tab should not discard the other auctions or events.
      await log(`Guild fundraising ${source}: tab "${tab.name}" could not be read (${error.message}).`);
      return { tab, rows: null };
    }
  });
  for (const { tab, rows } of fetched) {
    if (!rows) continue;
    tabCount++;
    if (source === SOURCE_FFTG) {
      const parsed = fftgEntriesFrom(rows);
      // The tab name is the workbook's filing system and matches the totals tab;
      // one live event title says January 7, 2023 on the 240107 tab, so the title
      // date is only the fallback.
      const date = isoDate(tab.name) || parsed.date;
      const key = date || eventKeyFor(null, tab.name);
      const event = eventsByKey.get(key) || { source, eventKey: key, tabName: tab.name, date, totalGold: null, pricePerFish: '', rows: [] };
      event.tabName = tab.name;
      event.rows = parsed.players.slice(0, MAX_ROWS_PER_EVENT);
      eventsByKey.set(key, event);
      visited.add(key);
    } else {
      const lots = auctionLotsFrom(rows);
      const date = isoDate(tab.name);
      const key = auctionKeyFor(date, eventsByKey, events) || eventKeyFor(null, tab.name);
      const event = eventsByKey.get(key) || { source, eventKey: key, tabName: tab.name, date, totalGold: null, pricePerFish: '', rows: [] };
      // A dated tab's own total is the Totals tab's figure; the lots are the detail.
      event.tabName = tab.name;
      event.rows = lots.slice(0, MAX_ROWS_PER_EVENT);
      eventsByKey.set(key, event);
      visited.add(key);
    }
  }
  const stored = [...eventsByKey.values()].slice(0, MAX_EVENTS);
  // A refresh reads one tab, so it keeps the detail and the tab-only events it
  // did not read instead of pruning the workbook's history away.
  // A refresh and a sheet-edit read both take a subset of the tabs, so they keep
  // the stored detail of every tab they did not read. Only a full read prunes.
  // The exception is a worksheet that is gone from the workbook: its event and
  // rows are dropped, so a deleted auction stops counting. Every read checks this,
  // because deleting a worksheet sends no notification and the next edit may name
  // any tab, usually Totals.
  const dropKeys = incremental || wanted
    ? await staleEventKeys(db, source, tabs.map(tab => String(tab.name)), new Set(stored.map(event => event.eventKey)))
    : [];
  if (dropKeys.length) {
    await log(`Guild fundraising ${source}: dropped ${dropKeys.length} stored event${dropKeys.length === 1 ? '' : 's'} whose worksheet is no longer in the workbook.`);
  }
  await writeSourceEvents(db, source, stored, incremental || wanted ? { replaceRows: visited, prune: false, dropKeys } : { dropKeys });
  await log(`Guild fundraising ${source}: ${stored.length} event(s) from ${tabCount} detail tab(s).`);
  return { source, events: stored.length, detailTabs: tabCount };
}

export async function initializeFundraisingSchema(db) {
  await db.query(`CREATE TABLE IF NOT EXISTS guildsync_fundraising_events (
    source VARCHAR(16) NOT NULL,
    event_key VARCHAR(40) NOT NULL,
    tab_name VARCHAR(160) NOT NULL,
    event_date DATE NULL,
    total_gold BIGINT NULL,
    price_per_fish VARCHAR(40) NOT NULL DEFAULT '',
    detail_rows INT NOT NULL DEFAULT 0,
    synced_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (source, event_key)
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await db.query(`CREATE TABLE IF NOT EXISTS guildsync_fundraising_rows (
    source VARCHAR(16) NOT NULL,
    event_key VARCHAR(40) NOT NULL,
    row_order INT NOT NULL,
    row_json JSON NOT NULL,
    PRIMARY KEY (source, event_key, row_order)
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await db.query(`CREATE TABLE IF NOT EXISTS guildsync_fundraising_metadata (
    metadata_key VARCHAR(64) PRIMARY KEY,
    metadata_value VARCHAR(255) NOT NULL
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
}

// A stored event remembers the worksheet it came from, while the workbook lists
// the worksheets that exist now. Anything in the first list but not the second is
// a deleted or renamed worksheet. Only keys this pass did not rebuild are dropped,
// so an event the Totals tab still carries — a rename that keeps its date — lives.
async function staleEventKeys(db, source, tabNames, kept) {
  if (!tabNames.length) return [];
  const current = new Set(tabNames.map(name => String(name).trim().toLowerCase()));
  const [rows] = await db.execute('SELECT event_key, tab_name FROM guildsync_fundraising_events WHERE source = ?', [source]);
  return (rows || [])
    .filter(row => !current.has(String(row.tab_name || '').trim().toLowerCase()) && !kept.has(String(row.event_key)))
    .map(row => String(row.event_key));
}

export async function writeSourceEvents(db, source, events, { replaceRows = null, prune = true, dropKeys = [] } = {}) {
  const keys = events.map(event => event.eventKey);
  // Events whose worksheet was deleted: the rows go first so no orphan detail is
  // left behind if the second statement never runs.
  if (dropKeys.length) {
    const marks = dropKeys.map(() => '?').join(',');
    await db.execute(`DELETE FROM guildsync_fundraising_rows WHERE source = ? AND event_key IN (${marks})`, [source, ...dropKeys]);
    await db.execute(`DELETE FROM guildsync_fundraising_events WHERE source = ? AND event_key IN (${marks})`, [source, ...dropKeys]);
  }
  if (prune && keys.length) {
    await db.execute(`DELETE FROM guildsync_fundraising_events WHERE source = ? AND event_key NOT IN (${keys.map(() => '?').join(',')})`, [source, ...keys]);
    await db.execute(`DELETE FROM guildsync_fundraising_rows WHERE source = ? AND event_key NOT IN (${keys.map(() => '?').join(',')})`, [source, ...keys]);
  } else if (prune) {
    await db.execute('DELETE FROM guildsync_fundraising_events WHERE source = ?', [source]);
    await db.execute('DELETE FROM guildsync_fundraising_rows WHERE source = ?', [source]);
  }
  for (const event of events) {
    // Totals still update for every row; only the events read in this pass have
    // their detail replaced.
    const keepDetail = replaceRows !== null && !replaceRows.has(event.eventKey);
    await db.execute(`INSERT INTO guildsync_fundraising_events
      (source, event_key, tab_name, event_date, total_gold, price_per_fish, detail_rows, synced_at)
      VALUES (?,?,?,?,?,?,?,UTC_TIMESTAMP())
      ON DUPLICATE KEY UPDATE tab_name = VALUES(tab_name), event_date = VALUES(event_date),
        total_gold = VALUES(total_gold), price_per_fish = VALUES(price_per_fish),
        detail_rows = ${keepDetail ? 'detail_rows' : 'VALUES(detail_rows)'}, synced_at = UTC_TIMESTAMP()`,
    [source, event.eventKey, String(event.tabName || '').slice(0, 160), event.date || null,
      event.totalGold === null || event.totalGold === undefined ? null : Math.round(Number(event.totalGold)),
      String(event.pricePerFish || '').slice(0, 40), event.rows.length]);
    if (keepDetail) continue;
    await db.execute('DELETE FROM guildsync_fundraising_rows WHERE source = ? AND event_key = ?', [source, event.eventKey]);
    for (let order = 0; order < event.rows.length; order++) {
      await db.execute('INSERT INTO guildsync_fundraising_rows (source, event_key, row_order, row_json) VALUES (?,?,?,?)',
        [source, event.eventKey, order, JSON.stringify(event.rows[order])]);
    }
  }
}

export async function recordFundraisingSync(db, { at = new Date(), error = '' } = {}) {
  const value = error ? String(error).slice(0, 255) : at.toISOString();
  await db.execute(`INSERT INTO guildsync_fundraising_metadata (metadata_key, metadata_value) VALUES (?,?)
    ON DUPLICATE KEY UPDATE metadata_value = VALUES(metadata_value)`, ['last_sync_at', value]);
}

const lastRunKey = source => `schedule_last_${source === SOURCE_FFTG ? SOURCE_FFTG : SOURCE_AUCTION}`;

export async function lastScheduledRun(db, source) {
  const [rows] = await db.execute('SELECT metadata_value FROM guildsync_fundraising_metadata WHERE metadata_key = ?', [lastRunKey(source)]);
  return rows?.[0]?.metadata_value || '';
}

async function recordScheduledRun(db, source, occurrence) {
  await db.execute(`INSERT INTO guildsync_fundraising_metadata (metadata_key, metadata_value) VALUES (?,?)
    ON DUPLICATE KEY UPDATE metadata_value = VALUES(metadata_value)`, [lastRunKey(source), occurrence]);
}

// A source with nothing stored yet is read in full; every later refresh reads
// the newest detail tab, because the older tabs do not change.
async function storedEventCount(db, source) {
  const [rows] = await db.execute('SELECT COUNT(*) AS total FROM guildsync_fundraising_events WHERE source = ?', [source]);
  return Number(rows?.[0]?.total ?? rows?.[0]?.TOTAL ?? 0);
}

export async function syncSource(db, { source, settings = fundraisingSettings(), fetchImpl = fetch, log = async () => {}, timeoutMs = 20000, full } = {}) {
  const incremental = full === undefined ? (await storedEventCount(db, source)) > 0 : !full;
  return syncWorkbook(db, {
    source,
    spreadsheetId: source === SOURCE_FFTG ? settings.fftgSheetId : settings.auctionSheetId,
    fetchImpl, timeoutMs, log, incremental
  });
}

export async function syncFundraising(db, { fetchImpl = fetch, settings = fundraisingSettings(), log = async () => {}, timeoutMs = 20000, full } = {}) {
  if (!settings.enabled) return { skipped: true, sources: [] };
  const results = [];
  for (const source of SOURCES) {
    try {
      results.push(await syncSource(db, { source, settings, fetchImpl, log, timeoutMs, full }));
    } catch (error) {
      // One workbook failing keeps the other's cached figures visible.
      await log(`Guild fundraising ${source} sync failed: ${error.message}`);
      results.push({ source, error: error.message });
    }
  }
  const failure = results.find(result => result.error);
  await recordFundraisingSync(db, failure ? { error: `${failure.source}: ${failure.error}` } : {});
  return { sources: results };
}

// A sheet-edit notification names the worksheets that changed, so the debounced
// read takes the Totals tab plus exactly those tabs. Everything else stays as
// stored, which keeps old auctions and events untouched.
export async function syncChangedTabs(db, { source, tabNames = [], settings = fundraisingSettings(), fetchImpl = fetch, log = async () => {}, timeoutMs = 20000 } = {}) {
  if (!settings.enabled) return { skipped: true, source };
  const spreadsheetId = source === SOURCE_FFTG ? settings.fftgSheetId : settings.auctionSheetId;
  const result = await syncWorkbook(db, { source, spreadsheetId, fetchImpl, timeoutMs, log, onlyTabs: tabNames });
  await recordFundraisingSync(db);
  return result;
}

export async function loadFundraisingReport(db) {
  const [events] = await db.execute(`SELECT source, event_key, tab_name, DATE_FORMAT(event_date, '%Y-%m-%d') AS event_date,
    total_gold, price_per_fish, detail_rows, DATE_FORMAT(synced_at, '%Y-%m-%dT%H:%i:%sZ') AS synced_at
    FROM guildsync_fundraising_events ORDER BY event_date DESC, event_key DESC`);
  const [rows] = await db.execute('SELECT source, event_key, row_order, row_json FROM guildsync_fundraising_rows ORDER BY source, event_key, row_order');
  const [meta] = await db.execute(`SELECT metadata_key, metadata_value FROM guildsync_fundraising_metadata WHERE metadata_key = 'last_sync_at'`);
  const rowsByKey = new Map();
  for (const row of rows) {
    const key = `${row.source}:${row.event_key}`;
    const list = rowsByKey.get(key) || [];
    try { list.push(typeof row.row_json === 'string' ? JSON.parse(row.row_json) : row.row_json); } catch { /* keep the readable rows */ }
    rowsByKey.set(key, list);
  }
  const bySource = { [SOURCE_AUCTION]: [], [SOURCE_FFTG]: [] };
  for (const event of events) {
    const entry = {
      source: event.source,
      eventKey: event.event_key,
      tabName: event.tab_name,
      date: event.event_date ? String(event.event_date) : null,
      totalGold: event.total_gold === null ? null : Number(event.total_gold),
      pricePerFish: event.price_per_fish || '',
      syncedAt: event.synced_at || null,
      rows: rowsByKey.get(`${event.source}:${event.event_key}`) || []
    };
    (bySource[event.source] || (bySource[event.source] = [])).push(entry);
  }
  const totals = source => bySource[source].reduce((sum, event) => sum + (Number(event.totalGold) || 0), 0);
  const lastSync = meta[0]?.metadata_value || null;
  return {
    generatedAt: new Date().toISOString(),
    lastSyncAt: lastSync && /^\d{4}-\d{2}-\d{2}T/.test(lastSync) ? lastSync : '',
    lastSyncError: lastSync && !/^\d{4}-\d{2}-\d{2}T/.test(lastSync) ? lastSync : '',
    sources: {
      [SOURCE_AUCTION]: { events: bySource[SOURCE_AUCTION], totalGold: totals(SOURCE_AUCTION) },
      [SOURCE_FFTG]: { events: bySource[SOURCE_FFTG], totalGold: totals(SOURCE_FFTG) }
    }
  };
}

const WEEK_MS = 7 * 86400000;
export const DEFAULT_TRADER_WEEKS = 52;
export const DEFAULT_RAFFLE_PERIODS = 26;

const wallIsoDate = ms => new Date(ms).toISOString().slice(0, 10);
const easternIsoDate = seconds => {
  const { year, month, day } = easternParts(seconds);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

// A trader week opens Tuesday at 15:00 Eastern and closes the following Tuesday
// at 14:59:59. Bucketing in Eastern wall-clock time keeps that boundary at 3 PM
// through daylight saving changes, so a week is 167 or 169 real hours twice a year.
export function traderWeekStart(seconds) {
  const { year, month, day, hour } = easternParts(seconds);
  const wall = Date.UTC(year, month - 1, day, hour);
  const weekday = new Date(wall).getUTCDay();
  let daysBack = (weekday - 2 + 7) % 7;
  // Before Tuesday 15:00 the sale still belongs to last week's trader.
  if (weekday === 2 && hour < 15) daysBack = 7;
  return wall - daysBack * 86400000 - (hour - 15) * 3600000;
}

// Trader weeks and raffles are Eastern events, so their detail rows carry the
// Eastern calendar date and clock time the officers saw. easternParts in
// raffle-schedule only reads the hour, so minutes come from a local formatter.
const easternDetailFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false
});
const easternDateTime = seconds => {
  const parts = Object.fromEntries(easternDetailFormatter.formatToParts(new Date(seconds * 1000))
    .filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  const hour = String(Number(parts.hour) % 24).padStart(2, '0');
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${hour}:${parts.minute}` };
};
// A long-running week can hold hundreds of sales; the newest are the ones an
// officer checks, so the detail stops there and the summary still counts them all.
const TRADER_WEEK_DETAIL_LIMIT = 100;
const RAFFLE_DETAIL_LIMIT = 100;

// The guild keeps the trader's tax on each sale, so a week's revenue is the sum
// of the stored tax rather than a share of the sale price.
export async function loadTraderTax(db, { now = Math.floor(Date.now() / 1000), weeks = DEFAULT_TRADER_WEEKS } = {}) {
  const since = Number(now) - (Number(weeks) + 1) * 7 * 86400;
  let guildId = null;
  try { guildId = await boundEsoGuildId(db); } catch {
    // Fail closed: an unbound install must not sum another guild's taxes.
    return { weeks: [], totalGold: 0, error: 'This installation is not bound to one ESO guild, so trader taxes are not listed.' };
  }
  const [rows] = await db.execute(`SELECT event_timestamp, tax, seller, buyer, item_name, quantity, price FROM guildsync_trader_entries
    WHERE guild_id = ? AND event_datetime >= FROM_UNIXTIME(?) AND tax > 0
    ORDER BY event_datetime DESC`, [guildId, since]);
  const buckets = new Map();
  let latestAt = 0;
  for (const row of rows) {
    const at = Number(row.event_timestamp);
    const tax = Number(row.tax) || 0;
    if (!at || !tax) continue;
    if (at > latestAt) latestAt = at;
    const start = traderWeekStart(at);
    const bucket = buckets.get(start) || { start, gold: 0, sales: 0, rows: [] };
    bucket.gold += tax;
    bucket.sales += 1;
    // The query is newest first, so a capped week keeps its latest sales.
    if (bucket.rows.length < TRADER_WEEK_DETAIL_LIMIT) {
      bucket.rows.push({
        ...easternDateTime(at),
        seller: String(row.seller || ''),
        buyer: String(row.buyer || ''),
        item: cleanItemName(row.item_name),
        quantity: Number(row.quantity) || 0,
        price: Number(row.price) || 0,
        tax
      });
    }
    buckets.set(start, bucket);
  }
  const listed = [...buckets.values()].sort((a, b) => b.start - a.start).map(bucket => ({
    key: wallIsoDate(bucket.start),
    startDate: wallIsoDate(bucket.start),
    endDate: wallIsoDate(bucket.start + WEEK_MS),
    gold: bucket.gold,
    sales: bucket.sales,
    rows: bucket.rows
  }));
  return {
    weeks: listed,
    totalGold: listed.reduce((sum, week) => sum + week.gold, 0),
    // The newest sale the stream was built from, so the panel can name its source
    // and when that source last changed instead of claiming a Google Sheets read.
    latestAt: latestAt ? new Date(latestAt * 1000).toISOString() : '',
    error: ''
  };
}

// Raffles close every fourteen days at 19:00 Eastern and draw an hour later; the
// report lists the most recent periods, newest first. A period owns the span
// from one sales close to the next, so a deposit made after the close — even in
// the hour before the draw — counts toward the next raffle, not the one about to
// draw. Both draws' ticket deposits land in that span: the bi-weekly raffle and,
// on the fortnights a 50/50 is selling, its monthly deposits too. A period's
// total is final once its sales close rather than while the next raffle is
// already selling.
const RAFFLE_TRANSACTION_TYPES = ['biweekly', 'bi-weekly', 'bi weekly', 'monthly', '50/50', '5050'];
export function raffleWindows(now, periods = DEFAULT_RAFFLE_PERIODS) {
  const windows = [];
  let salesEnd = biweeklySalesEndAtOrAfter(now);
  for (let index = 0; index < periods; index++) {
    const previousSalesEnd = shiftRaffleSalesEnd(salesEnd, -1);
    windows.push({ salesStart: previousSalesEnd + 1, salesEnd, drawAt: salesEnd + 3600, inProgress: salesEnd > now });
    salesEnd = previousSalesEnd;
  }
  return windows;
}

// Raffle deposits carry a +1 or +3 marker so the bank entry can be told apart
// from an ordinary deposit; the marker is not part of the raffle's gold.
function raffleGold(amount) {
  const value = Number(amount) || 0;
  const marker = Math.abs(Math.trunc(value)) % 10;
  return marker === 1 || marker === 3 ? (value > marker ? value - marker : value) : value;
}

export async function loadRaffleRevenue(db, { now = Math.floor(Date.now() / 1000), periods = DEFAULT_RAFFLE_PERIODS } = {}) {
  const windows = raffleWindows(now, periods);
  if (!windows.length) return { raffles: [], totalGold: 0 };
  const oldest = windows[windows.length - 1].salesStart;
  const [rows] = await db.execute(`SELECT event_timestamp, deposit_amount, account_name, ticket_quantity FROM guildsync_banking_entries
    WHERE LOWER(transaction_type) IN (${RAFFLE_TRANSACTION_TYPES.map(() => '?').join(',')}) AND event_datetime >= FROM_UNIXTIME(?)`,
  [...RAFFLE_TRANSACTION_TYPES, oldest]);
  const entries = rows.map(row => ({
    time: Number(row.event_timestamp),
    amount: Number(row.deposit_amount) || 0,
    account: String(row.account_name || ''),
    tickets: Number(row.ticket_quantity) || 0
  }))
    .filter(entry => entry.time > 0)
    .sort((a, b) => b.time - a.time);
  const raffles = windows.map(window => {
    const deposits = entries.filter(entry => entry.time >= window.salesStart && entry.time <= window.salesEnd);
    return {
      key: easternIsoDate(window.drawAt),
      date: easternIsoDate(window.drawAt),
      salesEnd: easternIsoDate(window.salesEnd),
      gold: deposits.reduce((sum, entry) => sum + raffleGold(entry.amount), 0),
      deposits: deposits.length,
      rows: deposits.slice(0, RAFFLE_DETAIL_LIMIT).map(entry => ({
        ...easternDateTime(entry.time),
        account: entry.account,
        gold: raffleGold(entry.amount),
        tickets: entry.tickets
      })),
      inProgress: window.inProgress
    };
  });
  return {
    raffles,
    totalGold: raffles.filter(raffle => !raffle.inProgress).reduce((sum, raffle) => sum + raffle.gold, 0),
    latestAt: entries[0] ? new Date(entries[0].time * 1000).toISOString() : ''
  };
}

// One call for the whole screen: the two workbooks plus the two database-fed
// revenue streams. A stream that cannot be read reports why instead of hiding.
export async function buildFundraisingReport(db, { now = Math.floor(Date.now() / 1000) } = {}) {
  const report = await loadFundraisingReport(db);
  const [traderTax, raffle] = await Promise.all([
    loadTraderTax(db, { now }).catch(error => ({ weeks: [], totalGold: 0, error: error.message })),
    loadRaffleRevenue(db, { now }).catch(error => ({ raffles: [], totalGold: 0, error: error.message }))
  ]);
  return { ...report, traderTax, raffle };
}

// A socket that stays open keeps the role it authenticated with, so the stored
// role is checked again on every request, exactly like community highlights.
export function registerFundraisingSocket(socket, { db, sync = syncFundraising, authorizeViewer, log = async () => {} }) {
  const reply = (callback, event, response) => typeof callback === 'function'
    ? callback(response) : socket.emit(event, response);

  socket.on('guildsync:request-fundraising', async (payload, callback) => {
    if (typeof payload === 'function') { callback = payload; payload = {}; }
    const request = payload && typeof payload === 'object' ? payload : {};
    const approved = socket.guildSyncAuthenticated && ['viewer','user','admin'].includes(socket.guildSyncUser?.role);
    if (!approved) return reply(callback, 'guildsync:fundraising-report', { ok: false, message: 'Approved GuildSync access is required.' });
    try {
      let role = socket.guildSyncUser?.role || null;
      if (authorizeViewer) {
        const approval = await authorizeViewer(socket);
        if (!approval) return reply(callback, 'guildsync:fundraising-report', { ok: false, message: 'Approved GuildSync access is required.' });
        role = typeof approval === 'string' ? approval : approval?.role || role;
      }
      let warning = '';
      if (request.refresh) {
        if (role === 'admin') {
          // An admin can force a full read of every detail tab, so a stale or
          // missed tab is rebuilt without editing the database.
          try { await sync(db, request.full ? { full: true } : {}); } catch (error) {
            warning = `Google Sheets could not be read (${error.message}); showing the saved figures.`;
            await log(`Guild fundraising refresh failed: ${error.message}`);
          }
        } else warning = 'Only admins can refresh from Google Sheets; showing the saved figures.';
      }
      reply(callback, 'guildsync:fundraising-report', { ok: true, report: await buildFundraisingReport(db), warning });
    } catch (error) {
      await log(`Guild fundraising report failed: ${error.message}`);
      reply(callback, 'guildsync:fundraising-report', { ok: false, message: 'Guild fundraising could not be loaded.' });
    }
  });
}

// One read at startup fills the report, then each workbook refreshes on its own
// Administrator Configuration slot. The occurrence is stored in MariaDB so a
// restart in the same window does not refresh twice, and a failed read retries on
// the next tick instead of marking the slot done.
export function startFundraisingScheduler(db, {
  env = process.env, fetchImpl = fetch, log = async () => {}, schedule = true,
  initialDelayMs = 15000, tickMs = 30000, now = () => Date.now(), clock = easternClock,
  sync = syncSource,
  // Called after a read lands, so connected clients can refetch in place.
  onSynced = async () => {}
} = {}) {
  let stopped = false;
  let busy = false;
  let timer, initial;
  const tickOperation = async () => {
    if (stopped) return [];
    const settings = fundraisingSettings(env);
    if (!settings.enabled) return [];
    const current = clock(now());
    const refreshed = [];
    for (const source of SOURCES) {
      const occurrence = dueOccurrence(fundraisingSchedule(source, env), current);
      if (!occurrence || busy) continue;
      try {
        if (await lastScheduledRun(db, source) === occurrence) continue;
        busy = true;
        await sync(db, { source, settings, fetchImpl, log });
        await recordScheduledRun(db, source, occurrence);
        await recordFundraisingSync(db);
        refreshed.push(source);
        await onSynced({ source });
      } catch (error) {
        healthFailure('fundraising',error);await log(`Guild fundraising ${source} scheduled refresh failed: ${error.message}`);
      } finally {
        busy = false;
      }
    }
    return refreshed;
  };
  const tick = () => withHealth('fundraising',tickOperation,{check:true,workCount:result=>result?.length||0});
  const startup = () => withHealth('fundraising',()=>syncFundraising(db, { fetchImpl, settings: fundraisingSettings(env), log }))
    .then(async result => {
      await onSynced({ source: 'startup' });
      return result;
    })
    .catch(error => {healthFailure('fundraising',error);return log(`Guild fundraising startup read failed: ${error.message}`);});

  if (schedule) {
    timer = setInterval(() => { void tick(); }, tickMs);
    timer.unref?.();
    initial = setTimeout(() => { void startup(); }, initialDelayMs);
    initial.unref?.();
  }
  return { tick, startup, stop() { stopped = true; clearInterval(timer); clearTimeout(initial); } };
}
