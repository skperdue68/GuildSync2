import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadImage } from '@napi-rs/canvas';
import {
  requestCommunityHighlights, buildHighlightCards, highlightChoices, highlightMessages,
  selectHighlightCards, chunkHighlightCards, highlightMessagePayloads
} from './community-highlights.js';
import { highlightsDigestDue, startCommunityHighlightsAnnouncements } from './community-highlights-announcements.js';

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
    { id: 'trader-member-buyers', title: 'Guild Regulars — this 50/50 raffle (Top 5)', unit: 'gold', hideValue: true, rows: [{ name: 'Bob' }] },
    { id: 'trader-visitor-buyers', title: 'Window Shoppers — this 50/50 raffle (Top 5)', unit: 'gold', hideValue: true, rows: [{ name: 'Carol' }] },
    { id: 'discord-posts-empty', title: 'Not a real card', unit: 'posts', rows: [{ name: 'Nobody', value: 1 }] }
  ]
};

const titles = cards => cards.map(card => card.title);
const cardFor = (cards, shortName) => cards.find(card => card.shortName === shortName);
const rowsOf = (cards, shortName) => cardFor(cards, shortName)?.rows;
const isJpeg = buffer => Buffer.isBuffer(buffer) && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;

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
});

test('trader cards explain what they rank under the banner', () => {
  const cards = buildHighlightCards(report);
  assert.equal(cardFor(cards, 'moguls').subtitle, 'Most gold earned selling items on the guild trader.');
  assert.equal(cardFor(cards, 'mules').subtitle, 'Most items sold through the guild trader.');
  assert.equal(cardFor(cards, 'regulars').subtitle, 'Guild members who spent the most on items listed by other guild members.');
  assert.equal(cardFor(cards, 'shoppers').subtitle, 'Buyers from outside the guild who spent the most at the guild trader.');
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

  const justPosts = await highlightMessages(report, 'posts');
  assert.equal(justPosts.length, 1);
  assert.equal(justPosts[0].embeds.length, 1);
  assert.deepEqual(justPosts[0].files.map(file => file.name), ['highlights-posts.jpg']);
  assert.equal(selectHighlightCards(cards, 'overview').length, 1);
  assert.equal(selectHighlightCards(cards, '').length, cards.length, 'no selection means the whole digest');
  assert.equal(selectHighlightCards(cards, 'nope').length, 0);
});

test('a card is posted as one painted image with its group colour and short name', async () => {
  const [message] = await highlightMessages(report, 'posts');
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
    const [message] = await highlightMessages(report, shortName);
    assert.equal(message.embeds[0].color, want.color, shortName);
    assert.equal(message.embeds[0].image.url, `attachment://${want.file}`, shortName);
    assert.deepEqual(message.files.map(file => file.name), [want.file], shortName);
  }
  // Different groups paint different cards, not the same artwork recoloured.
  const [overview, posts] = await Promise.all([highlightMessages(report, 'overview'), highlightMessages(report, 'posts')]);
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

test('the digest is split into messages Discord accepts', () => {
  const cards = Array.from({ length: 25 }, (_, index) => ({ shortName: 'card-' + index }));
  const messages = chunkHighlightCards(cards);
  assert.deepEqual(messages.map(message => message.length), [10, 10, 5]);
  assert.equal(messages.flat().length, 25);
});

test('each message carries exactly the card images its embeds reference', async () => {
  const messages = await highlightMessages(report);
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
  assert.equal((await requestCommunityHighlights(ok)).highlights.length, 14);
});

test('the digest becomes due once the configured interval has passed', () => {
  const now = 1_800_000_000_000;
  assert.equal(highlightsDigestDue({ now, lastPostedAt: 0 }), true);
  assert.equal(highlightsDigestDue({ now, lastPostedAt: now - 3600_000 }), false);
  assert.equal(highlightsDigestDue({ now, lastPostedAt: now - 7 * 24 * 3600_000 }), true);
  assert.equal(highlightsDigestDue({ now, lastPostedAt: now - 2 * 3600_000, intervalHours: 1 }), true);
  assert.equal(highlightsDigestDue({ now, lastPostedAt: now, intervalHours: 0 }), false);
});

test('a due digest posts its cards once and remembers when it went out', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'highlights-'));
  const statePath = path.join(dir, 'state.json');
  const sent = [];
  const channel = {
    isTextBased: () => true,
    guildId: 'guild',
    permissionsFor: () => ({ has: () => true }),
    send: async payload => sent.push(payload)
  };
  let listener;
  const socket = {
    connected: true,
    on: (event, handler) => { if (event === 'connect') listener = handler; },
    off: () => {},
    timeout: () => ({ emit: (event, payload, callback) => callback(null, { ok: true, report }) })
  };
  const client = { isReady: () => true, user: { id: 'bot' }, channels: { fetch: async () => channel } };
  const stop = startCommunityHighlightsAnnouncements(client, socket, () => {}, {
    GUILDSYNC_HIGHLIGHTS_CHANNEL_ID: 'channel', DISCORD_GUILD_ID: 'guild', GUILDSYNC_HIGHLIGHTS_STATE_FILE: statePath
  });
  await new Promise(resolve => setTimeout(resolve, 1500));
  assert.equal(sent.length, 1, 'the first digest posts');
  assert.ok(sent[0].embeds.length > 0, 'the digest posts embeds');
  assert.ok(sent[0].files.length > 0, 'the digest carries its card images');
  await listener();
  assert.equal(sent.length, 1, 'a reconnect inside the interval does not repeat it');
  const saved = JSON.parse(await fs.readFile(statePath, 'utf8'));
  assert.ok(saved.lastPostedAt > 0);
  await stop();
  await fs.rm(dir, { recursive: true, force: true });
});

test('no digest is attempted without a configured channel', async () => {
  const sent = [];
  const socket = { connected: true, on: () => {}, off: () => {} };
  const client = { isReady: () => true, channels: { fetch: async () => { sent.push('fetched'); } } };
  const stop = startCommunityHighlightsAnnouncements(client, socket, () => {}, {});
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(sent, []);
  await stop();
});
