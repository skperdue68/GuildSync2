import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadImage } from '@napi-rs/canvas';
import {
  requestCommunityHighlights, buildHighlightCards, highlightChoices,
  selectHighlightCards, chunkHighlightCards, highlightMessagePayloads
} from './community-highlights.js';
import { startCommunityHighlightsAnnouncements } from './community-highlights-announcements.js';
import {
  formatEasternStamp, latestScheduleOccurrence, parseHighlightsSchedules, scheduleFingerprint
} from './community-highlights-schedules.js';
import { configureHighlightsAutomation, prepareHighlightsPost } from './community-highlights-automation.js';
import { createHighlightsState } from './community-highlights-state.js';

const report = {
  overview: [{ label: 'Current ESO members', value: 120 }, { label: 'Discord members', value: 90 }],
  traderLatestAt: 1795305600,
  highlights: [
    { id: 'guild-joins', title: 'ESO guild: most recorded joins', unit: 'joins', rows: [{ name: 'Alice', value: 9 }] },
    { id: 'discord-joins', title: 'Discord server: most recorded joins', unit: 'joins', rows: [{ name: 'Bob', value: 4 }] },
    { id: 'longest-member', title: 'Longest membership with a known join date', unit: 'days', rows: [{ name: 'Alice', value: 900 }] },
    { id: 'newest-member', title: 'Newest recorded current members', unit: 'days', rows: [{ name: 'Bob', value: 2 }] },
    { id: 'discord-busiest', title: 'Busiest Discord Users', unit: 'actions', rows: [{ name: 'Carol', value: 812 }, { name: 'Dave', value: 640 }] },
    { id: 'discord-posts', title: 'Most Posts', unit: 'posts', rows: [{ name: 'Alice', value: 12 }, { name: 'Bob', value: 7 }] },
    { id: 'discord-reactions', title: 'Most Reactions Given', unit: 'reactions', rows: [{ name: 'Bob', value: 30 }] },
    { id: 'tickets-biweekly', title: 'Current Bi-weekly ticket purchasers (Top 5)', unit: 'tickets', rows: [{ name: 'Frank', value: 10 }] },
    { id: 'raffle-bonus', title: 'Bonus Tickets Awarded (current raffles)', unit: 'bonus tickets', rows: [{ name: 'Bi-Weekly', value: 0, enabled: false }, { name: '50/50', value: 4, enabled: true }] },
    { id: 'trader-sales', title: 'Market Moguls — this 50/50 raffle (Top 5)', unit: 'gold', hideValue: true, rows: [{ name: 'Alice' }, { name: 'Bob' }] },
    { id: 'trader-items', title: 'Pack Mules — this 50/50 raffle (Top 5)', unit: 'items', rows: [{ name: 'Bob', value: 40 }, { name: 'Alice', value: 7 }] },
    { id: 'trader-top-items', title: 'Hot Cargo — last 30 days (Top 5)', unit: 'sold', rows: [{ name: 'Rubedite Sword', value: 11 }, { name: 'Gold Coast Trader Crate', value: 10 }] },
    { id: 'trader-member-buyers', title: 'Guild Regulars — this 50/50 raffle (Top 5)', unit: 'gold', hideValue: true, rows: [{ name: 'Bob' }] },
    { id: 'trader-visitor-buyers', title: 'Window Shoppers — this 50/50 raffle (Top 5)', unit: 'gold', hideValue: true, rows: [{ name: 'Carol' }] },
    { id: 'discord-posts-empty', title: 'Not a real card', unit: 'posts', rows: [{ name: 'Nobody', value: 1 }] }
  ]
};

const titles = cards => cards.map(card => card.title);
const cardFor = (cards, shortName) => cards.find(card => card.shortName === shortName);
const rowsOf = (cards, shortName) => cardFor(cards, shortName)?.rows;
const isJpeg = buffer => Buffer.isBuffer(buffer) && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
const messagesFor = async (report, shortName) => highlightMessagePayloads(chunkHighlightCards(selectHighlightCards(buildHighlightCards(report), shortName)));

test('the overview card carries the report numbers, shares included', () => {
  const [card] = buildHighlightCards({ overview: [
    { label: 'Current ESO members', value: 418 },
    { label: 'Bi-Weekly tickets sold (incl. bonus)', value: 277 },
    { label: '50/50 tickets sold', value: 1044 },
    { label: 'Guild members on Discord', value: '50%' }
  ] });
  assert.equal(card.shortName, 'overview');
  assert.equal(card.title, 'Community Highlights');
  assert.equal(card.numbered, false);
  assert.deepEqual(card.rows, [
    { label: 'Current ESO members', value: '418' },
    { label: 'Bi-Weekly tickets sold (incl. bonus)', value: '277' },
    { label: '50/50 tickets sold', value: '1,044' },
    { label: 'Guild members on Discord', value: '50%' }
  ]);
});

test('join and tenure cards stay in the panel, and the Discord cards are named for it', () => {
  const shown = titles(buildHighlightCards(report)).join(' | ');
  assert.doesNotMatch(shown, /recorded joins/);
  assert.doesNotMatch(shown, /Longest membership/);
  assert.doesNotMatch(shown, /Newest recorded/);
  assert.match(shown, /Most Discord Posts/);
  assert.match(shown, /Most Discord Reactions Given/);
  // A card the bot does not know is ignored instead of posted with a raw id.
  assert.doesNotMatch(shown, /Not a real card/);
});

test('ranked cards number their rows, carry the unit, and withhold gold', () => {
  const cards = buildHighlightCards(report);
  assert.equal(cardFor(cards, 'posts').numbered, true);
  assert.deepEqual(rowsOf(cards, 'posts'), [
    { label: 'Alice', value: '12 posts' },
    { label: 'Bob', value: '7 posts' }
  ]);
  // Gold totals never reach Discord, so those cards rank names alone.
  assert.deepEqual(rowsOf(cards, 'moguls'), [
    { label: 'Alice', value: '' },
    { label: 'Bob', value: '' }
  ]);
  // The best-seller card ranks by gold but only publishes quantities.
  assert.deepEqual(rowsOf(cards, 'cargo'), [
    { label: 'Rubedite Sword', value: '11 sold' },
    { label: 'Gold Coast Trader Crate', value: '10 sold' }
  ]);
});

test('trader cards explain what they rank under the banner', () => {
  const cards = buildHighlightCards(report);
  assert.equal(cardFor(cards, 'moguls').subtitle, 'Most gold earned selling items on the guild trader.');
  assert.equal(cardFor(cards, 'mules').subtitle, 'Most items sold through the guild trader.');
  assert.equal(cardFor(cards, 'regulars').subtitle, 'Guild members who spent the most on items listed by other guild members.');
  assert.equal(cardFor(cards, 'shoppers').subtitle, 'Buyers from outside the guild who spent the most at the guild trader.');
  assert.equal(cardFor(cards, 'cargo').subtitle, 'Items with 10+ sales, ranked by gold earned over 30 days.');
  assert.equal(cardFor(cards, 'posts').subtitle, '');
});

test('bonus tickets appear only for a current raffle that awards them', () => {
  const cardWith = rows => ({ highlights: [{ id: 'raffle-bonus', title: 'Bonus Tickets Awarded (current raffles)', unit: 'bonus tickets', rows }] });
  assert.deepEqual(buildHighlightCards(cardWith([{ name: 'Bi-Weekly', value: 0, enabled: false }])), []);
  const mixed = buildHighlightCards(cardWith([{ name: 'Bi-Weekly', value: 0, enabled: false }, { name: '50/50', value: 4, enabled: true }]));
  assert.equal(mixed.length, 1);
  assert.deepEqual(mixed[0].rows, [{ label: '50/50', value: '4 bonus tickets' }]);
});

test('a card shows all five ranked rows when the report carries them', () => {
  const rows = Array.from({ length: 5 }, (_, index) => ({ name: 'Member ' + index, value: 50 - index }));
  const [card] = buildHighlightCards({ highlights: [{ id: 'discord-posts', title: 'Most Posts', unit: 'posts', rows }] });
  assert.equal(card.rows.length, 5);
  assert.deepEqual(card.rows[4], { label: 'Member 4', value: '46 posts' });
});

test('short names pick one card and the menu offers each of them once', async () => {
  const cards = buildHighlightCards(report);
  const choices = highlightChoices();
  const values = choices.map(choice => choice.value);
  assert.equal(new Set(values).size, values.length, 'no duplicate short names');
  for (const card of cards) assert.ok(values.includes(card.shortName), `${card.shortName} is selectable`);

  const justPosts = await messagesFor(report, 'posts');
  assert.equal(justPosts.length, 1);
  assert.equal(justPosts[0].embeds.length, 1);
  assert.deepEqual(justPosts[0].files.map(file => file.name), ['highlights-posts.jpg']);
  assert.equal(selectHighlightCards(cards, 'overview').length, 1);
  assert.equal(selectHighlightCards(cards, '').length, cards.length, 'no selection means the whole digest');
  assert.equal(selectHighlightCards(cards, 'nope').length, 0);
});

test('a card is posted as one painted image with its group colour and short name', async () => {
  const [message] = await messagesFor(report, 'posts');
  const [embed] = message.embeds;
  const [file] = message.files;

  assert.equal(embed.color, 0x5865f2);
  assert.equal(embed.image.url, 'attachment://highlights-posts.jpg');
  assert.equal(embed.footer.text, '/highlights posts');
  // The name and the ranking are painted on the card, so the alt text carries them instead.
  assert.equal(embed.title, undefined);
  assert.match(file.description, /^Most Discord Posts\./);
  assert.match(file.description, /Alice: 12 posts; Bob: 7 posts$/);
  assert.ok(isJpeg(file.attachment), 'the attachment is a JPEG');
  assert.ok(file.attachment.length > 3000, 'the card has real artwork in it');
});

test('the group decides the colour, banner and emblem of each card', async () => {
  const expected = {
    overview: { color: 0x99aab5, file: 'highlights-overview.jpg' },
    posts: { color: 0x5865f2, file: 'highlights-posts.jpg' },
    biweekly: { color: 0xf1c40f, file: 'highlights-biweekly.jpg' },
    moguls: { color: 0x57f287, file: 'highlights-moguls.jpg' }
  };
  for (const [shortName, want] of Object.entries(expected)) {
    const [message] = await messagesFor(report, shortName);
    assert.equal(message.embeds[0].color, want.color, shortName);
    assert.equal(message.embeds[0].image.url, `attachment://${want.file}`, shortName);
    assert.deepEqual(message.files.map(file => file.name), [want.file], shortName);
  }
  // Different groups paint different cards, not the same artwork recoloured.
  const [overview, posts] = await Promise.all([messagesFor(report, 'overview'), messagesFor(report, 'posts')]);
  assert.notDeepEqual(overview[0].files[0].attachment, posts[0].files[0].attachment);
  assert.notEqual(overview[0].files[0].attachment.length, posts[0].files[0].attachment.length);
});

test('card images stay inside the box Discord renders them in', async () => {
  const overview = Array.from({ length: 10 }, (_, index) => ({ label: 'Metric ' + index, value: index * 1000 }));
  const [message] = await highlightMessagePayloads([[buildHighlightCards({ overview })[0]]]);
  const image = await loadImage(message.files[0].attachment);
  assert.equal(image.width, 520);
  assert.ok(image.height <= 400, `card height ${image.height} fits Discord's 400px limit`);
});

test('movement markers and the since line stay inside the card', async () => {
  const rows = Array.from({ length: 5 }, (_, index) => ({
    label: 'Member ' + index,
    value: `${5 - index} posts`,
    movement: index === 0 ? { kind: 'new' } : { kind: index === 1 ? 'up' : 'down', places: 1 }
  }));
  const [message] = await highlightMessagePayloads([[
    { shortName: 'posts', group: 'discord', title: 'Most Discord Posts', subtitle: '', rows, numbered: true, sinceLabel: 'Jan 15, 2026, 3:00 PM EST' }
  ]]);
  const image = await loadImage(message.files[0].attachment);
  assert.equal(image.width, 520);
  assert.ok(image.height <= 400, `card height ${image.height} fits Discord's 400px limit`);
});

test('the digest is split into messages Discord accepts', () => {
  const cards = Array.from({ length: 25 }, (_, index) => ({ shortName: 'card-' + index }));
  const messages = chunkHighlightCards(cards);
  assert.deepEqual(messages.map(message => message.length), [10, 10, 5]);
  assert.equal(messages.flat().length, 25);
});

test('each message carries exactly the card images its embeds reference', async () => {
  const messages = await messagesFor(report);
  for (const payload of messages) {
    assert.ok(payload.embeds.length <= 10);
    assert.ok(payload.files.length <= 10);
    assert.equal(payload.files.length, payload.embeds.length);
    const referenced = payload.embeds.map(embed => embed.image.url.replace('attachment://', ''));
    assert.deepEqual(payload.files.map(file => file.name), referenced);
    for (const file of payload.files) {
      assert.ok(isJpeg(file.attachment), `${file.name} is a JPEG`);
      assert.ok(file.description.length > 0, `${file.name} has alt text`);
    }
  }
});

test('a highlights request needs a connected socket and an accepted report', async () => {
  await assert.rejects(() => requestCommunityHighlights({ connected: false }), /temporarily unavailable/);
  const denied = { connected: true, timeout: () => ({ emit: (event, payload, callback) => callback(null, { ok: false, message: 'Approved GuildSync access is required.' }) }) };
  await assert.rejects(() => requestCommunityHighlights(denied), /Approved GuildSync access is required/);
  const timeout = { connected: true, timeout: () => ({ emit: (event, payload, callback) => callback(new Error('timeout')) }) };
  await assert.rejects(() => requestCommunityHighlights(timeout), /did not respond/);
  const ok = { connected: true, timeout: () => ({ emit: (event, payload, callback) => {
    assert.equal(event, 'guildsync:request-community-statistics');
    assert.equal(payload.timeZone, 'America/New_York');
    callback(null, { ok: true, report });
  } }) };
  assert.equal((await requestCommunityHighlights(ok)).highlights.length, 15);
});

test('Eastern schedule times resolve to the latest daily, weekly and monthly occurrence', () => {
  // 2026-01-15 is a Thursday. 23:00 UTC is 6:00 PM EST.
  const thursdayEvening = Date.UTC(2026, 0, 15, 23, 0);
  const daily = { frequency: 'daily', time: '18:00' };
  assert.equal(latestScheduleOccurrence(daily, thursdayEvening).key, '2026-01-15T18:00');
  // At 5:59 PM the latest daily slot is still yesterday's.
  assert.equal(latestScheduleOccurrence(daily, Date.UTC(2026, 0, 15, 22, 59)).key, '2026-01-14T18:00');
  // Monday-only schedule: the latest Monday before Thursday is January 12.
  const weekly = { frequency: 'weekly', time: '18:00', weekdays: [1] };
  assert.equal(latestScheduleOccurrence(weekly, thursdayEvening).key, '2026-01-12T18:00');
  // Before Monday's time, the latest Monday-only occurrence is the previous Monday.
  assert.equal(latestScheduleOccurrence(weekly, Date.UTC(2026, 0, 12, 22, 59)).key, '2026-01-05T18:00');
  // Day 31 skips months that do not have it.
  const monthly = { frequency: 'monthly', time: '18:00', dayOfMonth: 31 };
  assert.equal(latestScheduleOccurrence(monthly, thursdayEvening).key, '2025-12-31T18:00');
  assert.equal(latestScheduleOccurrence(monthly, Date.UTC(2026, 0, 31, 23, 30)).key, '2026-01-31T18:00');
});

test('schedule labels use Eastern standard and daylight time', () => {
  assert.match(formatEasternStamp(Date.UTC(2026, 0, 15, 20, 0)), /Jan 15, 2026, 3:00\sPM\sEST/);
  assert.match(formatEasternStamp(Date.UTC(2026, 6, 15, 22, 0)), /Jul 15, 2026, 6:00\sPM\sEDT/);
  assert.equal(formatEasternStamp(NaN), '');
});

test('saved schedules are normalized and malformed rows are ignored', () => {
  const parsed = parseHighlightsSchedules(JSON.stringify([
    { id: 'daily-1', enabled: true, channelId: '123456789012345678', card: 'overview', frequency: 'daily', time: '09:15' },
    { id: 'weekly-1', channelId: '123456789012345678', card: 'trader-top-items', frequency: 'weekly', time: '18:00', weekdays: [5, 1, 1] },
    { id: 'monthly-1', channelId: '123456789012345678', card: 'all', frequency: 'monthly', time: '12:00', dayOfMonth: 1 },
    { id: 'bad-time', channelId: '123456789012345678', card: 'all', frequency: 'daily', time: '25:00' },
    { id: 'bad-weekly', channelId: '123456789012345678', card: 'all', frequency: 'weekly', time: '12:00', weekdays: [] },
    { id: 'bad-channel', channelId: 'abc', card: 'all', frequency: 'daily', time: '12:00' }
  ]));
  assert.deepEqual(parsed.map(schedule => schedule.id), ['daily-1', 'weekly-1', 'monthly-1']);
  assert.deepEqual(parsed[1].weekdays, [1, 5]);
  assert.equal(parsed[0].enabled, true);
  const disabled = parseHighlightsSchedules(JSON.stringify([{ ...parsed[0], enabled: 'false' }]));
  assert.equal(disabled[0].enabled, false, 'a string false from .env stays off');
  // Two rows that would fire the same card at the same moment collapse to one.
  const duplicate = parseHighlightsSchedules(JSON.stringify([parsed[0], { ...parsed[0], id: 'daily-2' }]));
  assert.equal(duplicate.length, 1);
  assert.deepEqual(parseHighlightsSchedules('not json'), []);
});

const waitFor = async (predicate, timeout = 4000) => {
  const start = Date.now();
  while (!(await predicate())) {
    if (Date.now() - start > timeout) throw new Error('timed out waiting for the highlight worker');
    await new Promise(resolve => setTimeout(resolve, 25));
  }
};

const schedulerFixture = async ({
  scheduleEnabled = true, master = true, storedFingerprint, card = 'discord-posts', failAt = null,
  checkIntervalMs, failureRetryMs, ambiguousAt = null, statePath: existingStatePath,
  delivery: existingDelivery, blockStateWrites = false, log = () => {}
} = {}) => {
  const dir = existingStatePath ? null : await fs.mkdtemp(path.join(os.tmpdir(), 'highlights-schedule-'));
  const statePath = existingStatePath || path.join(dir, 'state.json');
  const schedule = { id: 'sched-1', enabled: scheduleEnabled, channelId: '123456789012345678', card, frequency: 'daily', time: '00:00' };
  if (!existingStatePath) {
    await fs.writeFile(statePath, JSON.stringify({
      version: 2,
      schedules: { 'sched-1': {
        key: '2000-01-01T00:00', fingerprint: storedFingerprint ?? scheduleFingerprint(schedule), complete: true
      } },
      baselines: {}
    }));
    // A directory where the atomic write expects its temporary file fails every save.
    if (blockStateWrites) await fs.mkdir(`${statePath}.tmp`, { recursive: true });
  }
  const delivery = existingDelivery || { messages: new Map(), sent: [] };
  const sent = delivery.sent;
  let attempts = 0;
  const channel = {
    isTextBased: () => true,
    guildId: 'guild',
    permissionsFor: () => ({ has: () => true }),
    send: async payload => {
      attempts++;
      if (payload.enforceNonce && payload.nonce && delivery.messages.has(payload.nonce)) {
        return delivery.messages.get(payload.nonce);
      }
      if (attempts === failAt) throw new Error('temporary Discord failure');
      const message = { id: `message-${attempts}`, nonce: payload.nonce };
      delivery.messages.set(payload.nonce, message);
      sent.push(payload);
      if (attempts === ambiguousAt) throw new Error('temporary Discord response failure');
      return message;
    }
  };
  const socket = {
    connected: true,
    on: () => {},
    off: () => {},
    timeout: () => ({ emit: (event, payload, callback) => callback(null, { ok: true, report }) })
  };
  const client = { isReady: () => true, user: { id: 'bot' }, channels: { fetch: async () => channel } };
  const stop = startCommunityHighlightsAnnouncements(client, socket, log, {
    GUILDSYNC_HIGHLIGHTS_ENABLED: master ? 'true' : 'false',
    GUILDSYNC_HIGHLIGHTS_SCHEDULES: JSON.stringify([schedule]),
    GUILDSYNC_HIGHLIGHTS_STATE_FILE: statePath,
    GUILDSYNC_HIGHLIGHTS_MOVEMENT_ENABLED: 'false',
    DISCORD_GUILD_ID: 'guild'
  }, { checkIntervalMs, failureRetryMs });
  return { dir, statePath, sent, stop, schedule, attempts: () => attempts, delivery };
};

test('an enabled schedule posts one card to its channel and records the occurrence', async () => {
  // The other suite files render cards at the same time, so the worker's first tick can
  // start late on a shared runner. A real failure waits failureRetryMs (15 minutes by
  // default), which no test can observe, so retry promptly and allow for a slow start.
  const { dir, statePath, sent, stop } = await schedulerFixture({ checkIntervalMs: 100, failureRetryMs: 100 });
  await waitFor(() => sent.length > 0, 20000);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].embeds.length, 1);
  assert.equal(sent[0].files[0].name, 'highlights-posts.jpg');
  assert.equal(sent[0].embeds[0].footer.text, '/highlights posts');
  await waitFor(async () => {
    const saved = JSON.parse(await fs.readFile(statePath, 'utf8'));
    return saved.schedules['sched-1']?.complete
      && saved.baselines['123456789012345678|discord-posts']?.postedAt > 0;
  }, 20000);
  const saved = JSON.parse(await fs.readFile(statePath, 'utf8'));
  assert.equal(saved.schedules['sched-1'].complete, true);
  assert.ok(saved.baselines['123456789012345678|discord-posts'].postedAt > 0);
  await stop();
  await fs.rm(dir, { recursive: true, force: true });
});

test('a transient failure on the first attempt is retried instead of waiting out the failure interval', async () => {
  const { dir, statePath, sent, stop, attempts } = await schedulerFixture({
    failAt: 1, checkIntervalMs: 100, failureRetryMs: 100
  });
  await waitFor(() => sent.length > 0, 20000);
  // Wait for the completion write so stopping here cannot race the worker's own save.
  await waitFor(async () => {
    const saved = JSON.parse(await fs.readFile(statePath, 'utf8'));
    return saved.schedules['sched-1']?.complete;
  }, 20000);
  assert.equal(attempts(), 2, 'the failed first send is retried');
  assert.equal(sent.length, 1, 'the retry posts the card once, not twice');
  await stop();
  await fs.rm(dir, { recursive: true, force: true });
});

test('a retry after a partial digest sends only the unsent messages', async () => {
  const { dir, statePath, sent, stop, attempts } = await schedulerFixture({
    card: 'all', failAt: 2, checkIntervalMs: 15, failureRetryMs: 20
  });
  await waitFor(async () => {
    const saved = JSON.parse(await fs.readFile(statePath, 'utf8')).schedules['sched-1'];
    return saved?.complete && sent.length === 2;
  });
  assert.equal(attempts(), 3, 'the failed second message is retried once');
  assert.equal(sent.length, 2, 'the first message is not sent again');
  assert.equal(sent[0].files.length, 10);
  assert.equal(sent[1].files.length, 1);
  assert.notEqual(sent[0].files[0].name, sent[1].files[0].name);
  await stop();
  await fs.rm(dir, { recursive: true, force: true });
});

test('a restart after an ambiguous send resumes with the same nonce and does not duplicate', async () => {
  const first = await schedulerFixture({
    card: 'all', ambiguousAt: 1, checkIntervalMs: 100000, failureRetryMs: 100000
  });
  await waitFor(async () => {
    const saved = JSON.parse(await fs.readFile(first.statePath, 'utf8')).schedules['sched-1'];
    return saved?.pending === 0 && first.sent.length === 1;
  });
  await first.stop();

  const second = await schedulerFixture({
    card: 'all', statePath: first.statePath, delivery: first.delivery,
    checkIntervalMs: 15, failureRetryMs: 20
  });
  await waitFor(async () => {
    const saved = JSON.parse(await fs.readFile(second.statePath, 'utf8')).schedules['sched-1'];
    return saved?.complete && second.sent.length === 2;
  });
  assert.equal(second.sent.length, 2, 'the ambiguous first message is not duplicated');
  assert.equal(second.delivery.messages.size, 2, 'both messages have distinct delivery nonces');
  assert.equal(second.sent[0], first.sent[0], 'the existing first message is reused');
  assert.notEqual(second.sent[1].nonce, first.sent[0].nonce);
  await second.stop();
  await fs.rm(first.dir, { recursive: true, force: true });
});

test('an unresolved old delivery stops visibly instead of resending blindly', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'highlights-pending-'));
  const statePath = path.join(dir, 'state.json');
  const schedule = { id: 'sched-1', enabled: true, channelId: '123456789012345678', card: 'all', frequency: 'daily', time: '00:00' };
  const occurrence = latestScheduleOccurrence(schedule);
  await fs.writeFile(statePath, JSON.stringify({
    version: 2,
    schedules: { 'sched-1': {
      key: occurrence.key, fingerprint: scheduleFingerprint(schedule), complete: false,
      sent: 0, pending: 0, pendingAt: Date.now() - 6 * 60 * 1000
    } },
    baselines: {}
  }));
  const logs = [];
  const fixture = await schedulerFixture({
    card: 'all', statePath, log: message => logs.push(message), checkIntervalMs: 15
  });
  await waitFor(async () => {
    const saved = JSON.parse(await fs.readFile(statePath, 'utf8')).schedules['sched-1'];
    return saved?.complete && saved?.interrupted;
  });
  assert.deepEqual(fixture.sent, [], 'no message was sent after the safe retry window');
  assert.match(logs.join('\n'), /older than Discord's nonce-deduplication window/);
  await fixture.stop();
  await fs.rm(dir, { recursive: true, force: true });
});

test('a failed state save is logged and rejected instead of being ignored', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'highlights-state-failure-'));
  const blockedParent = path.join(dir, 'blocked');
  await fs.writeFile(blockedParent, 'not a directory');
  const logs = [];
  const state = createHighlightsState(path.join(blockedParent, 'state.json'), { log: message => logs.push(message) });
  state.setSchedule('sched-1', { key: 'now' });
  await assert.rejects(() => state.save());
  assert.match(logs.join('\n'), /could not be saved/);
  await fs.rm(dir, { recursive: true, force: true });
});

test('a failed state save before a send logs and sends nothing', async () => {
  const logs = [];
  const fixture = await schedulerFixture({
    blockStateWrites: true, log: message => logs.push(message),
    checkIntervalMs: 15, failureRetryMs: 100000
  });
  await waitFor(() => logs.some(message => /sched-1 failed/.test(message)));
  await new Promise(resolve => setTimeout(resolve, 120));
  assert.deepEqual(fixture.sent, [], 'no message is sent without a durable delivery record');
  assert.equal(fixture.attempts(), 0);
  assert.match(logs.join('\n'), /Community highlights state could not be saved/);
  // The occurrence stays unhandled on disk, so a working save still posts it later.
  const saved = JSON.parse(await fs.readFile(fixture.statePath, 'utf8')).schedules['sched-1'];
  assert.equal(saved.key, '2000-01-01T00:00');
  assert.notEqual(saved.key, latestScheduleOccurrence(fixture.schedule).key);
  await fixture.stop();
  await fs.rm(fixture.dir, { recursive: true, force: true });
});

test('a transient replace error is retried while a permanent one fails at once', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'highlights-retry-'));
  const statePath = path.join(dir, 'state.json');
  const logs = [];
  const transientError = () => Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });

  let replaceAttempts = 0;
  const flaky = async (from, to) => {
    // Windows antivirus and the search indexer lock a fresh file briefly, then release it.
    if (++replaceAttempts <= 2) throw transientError();
    return fs.rename(from, to);
  };
  const state = createHighlightsState(statePath, { log: message => logs.push(message), rename: flaky });
  state.setSchedule('sched-1', { key: 'now' });
  await state.save();
  assert.equal(replaceAttempts, 3, 'the replace is retried until the lock is gone');
  assert.equal(JSON.parse(await fs.readFile(statePath, 'utf8')).schedules['sched-1'].key, 'now');
  assert.deepEqual(logs, [], 'a recovered replace is not reported as a failure');

  const permanentError = () => Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
  let permanentAttempts = 0;
  const broken = createHighlightsState(path.join(dir, 'other.json'), {
    log: message => logs.push(message),
    rename: async () => { permanentAttempts++; throw permanentError(); }
  });
  broken.setSchedule('sched-2', { key: 'now' });
  await assert.rejects(() => broken.save(), /no space left on device/);
  assert.equal(permanentAttempts, 1, 'a non-transient error is not retried');
  assert.match(logs.join('\n'), /could not be saved: ENOSPC/);
  await fs.rm(dir, { recursive: true, force: true });
});

test('editing a schedule adopts the latest slot instead of posting a catch-up', async () => {
  const { dir, statePath, sent, stop } = await schedulerFixture({ storedFingerprint: 'old-channel-or-time' });
  await waitFor(async () => {
    const saved = JSON.parse(await fs.readFile(statePath, 'utf8')).schedules['sched-1'];
    return saved?.fingerprint !== 'old-channel-or-time' && saved?.key !== '2000-01-01T00:00';
  });
  assert.deepEqual(sent, [], 'the edited schedule waits for its next occurrence');
  await stop();
  await fs.rm(dir, { recursive: true, force: true });
});

test('nothing posts without the master switch or an enabled schedule', async () => {
  for (const options of [{ master: false }, { scheduleEnabled: false, master: true }]) {
    const { dir, statePath, sent, stop } = await schedulerFixture(options);
    await new Promise(resolve => setTimeout(resolve, 250));
    assert.deepEqual(sent, [], JSON.stringify(options));
    // A disabled schedule's occurrence is consumed so enabling it later waits for the next slot.
    const saved = JSON.parse(await fs.readFile(statePath, 'utf8'));
    if (options.master) assert.notEqual(saved.schedules['sched-1']?.key, '2000-01-01T00:00');
    await stop();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('movement compares with the last public post and private replies never move it', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'highlights-movement-'));
  const statePath = path.join(dir, 'state.json');
  await fs.writeFile(statePath, JSON.stringify({
    version: 2,
    schedules: {},
    baselines: {
      'channel|trader-top-items': {
        postedAt: Date.UTC(2026, 0, 15, 20, 0),
        periodKey: '',
        rows: [{ label: 'B', value: '9 sold' }, { label: 'A', value: '10 sold' }]
      }
    }
  }));
  const moverReport = {
    highlights: [{
      id: 'trader-top-items', title: 'Hot Cargo — last 30 days (Top 5)', unit: 'sold',
      rows: [{ name: 'A', value: 10 }, { name: 'B', value: 9 }, { name: 'C', value: 8 }]
    }]
  };
  configureHighlightsAutomation({
    env: { GUILDSYNC_HIGHLIGHTS_STATE_FILE: statePath, GUILDSYNC_HIGHLIGHTS_MOVEMENT_ENABLED: 'true' }
  });
  const prepared = await prepareHighlightsPost(moverReport, 'cargo', { channelId: 'channel', public: true });
  const description = prepared.messages[0].files[0].description;
  assert.match(description, /A \(moved up 1 place\): 10 sold/);
  assert.match(description, /B \(moved down 1 place\): 9 sold/);
  assert.match(description, /C \(new entry\): 8 sold/);
  assert.match(description, /Movement since Jan 15, 2026, 3:00\sPM\sEST/);
  await prepared.record();

  // The next post compares against the just-recorded order and has no markers.
  const next = await prepareHighlightsPost(moverReport, 'cargo', { channelId: 'channel', public: true });
  assert.doesNotMatch(next.messages[0].files[0].description, /moved |new entry/);
  assert.match(next.messages[0].files[0].description, /Movement since /);

  // A private reply shows no movement and must not replace the baseline.
  const before = JSON.parse(await fs.readFile(statePath, 'utf8')).baselines['channel|trader-top-items'];
  const privatePost = await prepareHighlightsPost(moverReport, 'cargo', { channelId: 'channel', public: false });
  assert.doesNotMatch(privatePost.messages[0].files[0].description, /Movement since|moved |new entry/);
  await privatePost.record();
  const after = JSON.parse(await fs.readFile(statePath, 'utf8')).baselines['channel|trader-top-items'];
  assert.equal(after.postedAt, before.postedAt);
  await fs.rm(dir, { recursive: true, force: true });
});

test('movement resets when a card enters a new raffle period', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'highlights-period-'));
  const statePath = path.join(dir, 'state.json');
  await fs.writeFile(statePath, JSON.stringify({
    version: 2,
    schedules: {},
    baselines: {
      'channel|tickets-biweekly': { postedAt: Date.UTC(2026, 0, 15, 20, 0), periodKey: 'raffle:biweekly:100', rows: [{ label: 'Frank', value: '10 tickets' }] }
    }
  }));
  configureHighlightsAutomation({ env: { GUILDSYNC_HIGHLIGHTS_STATE_FILE: statePath, GUILDSYNC_HIGHLIGHTS_MOVEMENT_ENABLED: 'true' } });
  const raffleReport = {
    highlights: [{ id: 'tickets-biweekly', title: 'Current Bi-weekly ticket purchasers (Top 5)', unit: 'tickets', periodKey: 'raffle:biweekly:200', rows: [{ name: 'Frank', value: 10 }, { name: 'Gina', value: 4 }] }]
  };
  const prepared = await prepareHighlightsPost(raffleReport, 'biweekly', { channelId: 'channel', public: true });
  assert.doesNotMatch(prepared.messages[0].files[0].description, /Movement since|moved |new entry/);
  await fs.rm(dir, { recursive: true, force: true });
});
