import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  requestCommunityHighlights, buildHighlightEmbeds, highlightChoices, highlightMessages, selectHighlightEmbeds, chunkHighlightEmbeds
} from './community-highlights.js';
import { highlightsDigestDue, startCommunityHighlightsAnnouncements } from './community-highlights-announcements.js';

const ASSETS = fileURLToPath(new URL('../assets/highlights/', import.meta.url));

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

const titles = embeds => embeds.map(card => card.embed.title);
const cardFor = (embeds, shortName) => embeds.find(card => card.shortName === shortName)?.embed;

test('every card becomes an embed in its group colour with that group emblem', () => {
  const embeds = buildHighlightEmbeds(report);
  const overview = cardFor(embeds, 'overview');
  assert.equal(overview.title, 'Community Highlights');
  assert.equal(overview.color, 0x99aab5);
  assert.equal(overview.thumbnail.url, 'attachment://overview.jpg');
  assert.equal(overview.footer.text, '/highlights overview');
  assert.match(overview.description, /\*\*Current ESO members\*\* {2}120/);

  // One colour and emblem per kind: Discord activity, raffle, trader.
  for (const shortName of ['busiest', 'posts', 'reactions']) {
    assert.equal(cardFor(embeds, shortName).color, 0x5865f2, shortName);
    assert.equal(cardFor(embeds, shortName).thumbnail.url, 'attachment://discord-activity.jpg', shortName);
  }
  for (const shortName of ['biweekly', 'bonus']) {
    assert.equal(cardFor(embeds, shortName).color, 0xf1c40f, shortName);
    assert.equal(cardFor(embeds, shortName).thumbnail.url, 'attachment://raffle.jpg', shortName);
  }
  assert.equal(cardFor(embeds, 'posts').footer.text, '/highlights posts');
  assert.equal(cardFor(embeds, 'moguls').footer.text, '/highlights moguls');
  for (const shortName of ['moguls', 'mules']) {
    assert.equal(cardFor(embeds, shortName).color, 0x57f287, shortName);
    assert.equal(cardFor(embeds, shortName).thumbnail.url, 'attachment://trader.jpg', shortName);
  }
});

test('the overview shows the per-raffle ticket and bonus totals the report supplies', () => {
  const [card] = buildHighlightEmbeds({ overview: [
    { label: 'Current ESO members', value: 418 },
    { label: 'Bi-Weekly tickets sold', value: '240 + 37 bonus = 277' },
    { label: '50/50 tickets sold', value: 1044 },
    { label: 'Guild members on Discord', value: '50%' }
  ] });
  for (const line of ['**Bi-Weekly tickets sold**  240 + 37 bonus = 277', '**50/50 tickets sold**  1,044', '**Guild members on Discord**  50%']) {
    assert.ok(card.embed.description.includes(line), line);
  }
});

test('join and tenure cards stay in the panel, and the Discord cards are named for it', () => {
  const shown = titles(buildHighlightEmbeds(report)).join(' | ');
  assert.doesNotMatch(shown, /recorded joins/);
  assert.doesNotMatch(shown, /Longest membership/);
  assert.doesNotMatch(shown, /Newest recorded/);
  assert.match(shown, /Most Discord Posts/);
  assert.match(shown, /Most Discord Reactions Given/);
  // A card the bot does not know is ignored instead of posted with a raw id.
  assert.doesNotMatch(shown, /Not a real card/);
});

test('ranked rows are numbered, carry their unit, and withhold gold', () => {
  const embeds = buildHighlightEmbeds(report);
  assert.match(cardFor(embeds, 'posts').description, /^1\. \*\*Alice\*\* — 12 posts\n2\. \*\*Bob\*\* — 7 posts$/m);
  const gold = cardFor(embeds, 'moguls').description;
  assert.match(gold, /^1\. \*\*Alice\*\*\n2\. \*\*Bob\*\*$/m);
  assert.doesNotMatch(gold, /Alice — /);
});

test('trader cards explain what they rank, above the names', () => {
  const embeds = buildHighlightEmbeds(report);
  assert.match(cardFor(embeds, 'moguls').description, /^\*Most gold earned selling items on the guild trader\.\*$/m);
  assert.match(cardFor(embeds, 'mules').description, /^\*Most items sold through the guild trader\.\*$/m);
  assert.match(cardFor(embeds, 'regulars').description ?? '', /^\*Guild members who spent the most on items listed by other guild members\.\*$/m);
  assert.match(cardFor(embeds, 'shoppers').description ?? '', /^\*Buyers from outside the guild who spent the most at the guild trader\.\*$/m);
});

test('bonus tickets appear only for a current raffle that awards them', () => {
  const cardWith = rows => ({ highlights: [{ id: 'raffle-bonus', title: 'Bonus Tickets Awarded (current raffles)', unit: 'bonus tickets', rows }] });
  assert.deepEqual(buildHighlightEmbeds(cardWith([{ name: 'Bi-Weekly', value: 0, enabled: false }])), []);
  const mixed = buildHighlightEmbeds(cardWith([{ name: 'Bi-Weekly', value: 0, enabled: false }, { name: '50/50', value: 4, enabled: true }]));
  assert.equal(mixed.length, 1);
  assert.match(mixed[0].embed.description, /\*\*50\/50\*\* — 4 bonus tickets/);
  assert.doesNotMatch(mixed[0].embed.description, /Bi-Weekly/);
});

test('a card shows all five ranked rows when the report carries them', () => {
  const rows = Array.from({ length: 5 }, (_, index) => ({ name: 'Member ' + index, value: 50 - index }));
  const [card] = buildHighlightEmbeds({ highlights: [{ id: 'discord-posts', title: 'Most Posts', unit: 'posts', rows }] });
  assert.match(card.embed.description, /^5\. \*\*Member 4\*\* — 46 posts$/m);
});

test('short names pick one card and the menu offers each of them once', () => {
  const embeds = buildHighlightEmbeds(report);
  const choices = highlightChoices();
  const values = choices.map(choice => choice.value);
  assert.equal(new Set(values).size, values.length, 'no duplicate short names');
  for (const card of embeds) assert.ok(values.includes(card.shortName), `${card.shortName} is selectable`);

  const justPosts = highlightMessages(report, 'posts');
  assert.equal(justPosts.length, 1);
  assert.equal(justPosts[0].embeds.length, 1);
  assert.equal(justPosts[0].embeds[0].title, 'Most Discord Posts');
  assert.deepEqual(justPosts[0].files.map(file => file.name), ['discord-activity.jpg']);
  assert.equal(selectHighlightEmbeds(embeds, 'overview').length, 1);
  assert.equal(selectHighlightEmbeds(embeds, '').length, embeds.length, 'no selection means the whole digest');
  assert.equal(selectHighlightEmbeds(embeds, 'nope').length, 0);
});

test('the digest is split into messages Discord accepts', () => {
  const cards = Array.from({ length: 25 }, (_, index) => ({
    shortName: 'card-' + index,
    embed: { title: 'Card ' + index, description: 'row', thumbnail: { url: 'attachment://trader.jpg' } }
  }));
  const messages = chunkHighlightEmbeds(cards);
  assert.deepEqual(messages.map(message => message.length), [10, 10, 5]);
  assert.equal(messages.flat().length, 25);
});

test('each message carries exactly the artwork its embeds reference', async () => {
  const messages = highlightMessages(report);
  for (const payload of messages) {
    assert.ok(payload.embeds.length <= 10);
    const referenced = new Set(payload.embeds.map(embed => embed.thumbnail.url.replace('attachment://', '')));
    assert.deepEqual(new Set(payload.files.map(file => file.name)), referenced);
    for (const name of referenced) await fs.access(path.join(ASSETS, name));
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

test('a due digest posts its embeds once and remembers when it went out', async () => {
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
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(sent.length, 1, 'the first digest posts');
  assert.ok(sent[0].embeds.length > 0, 'the digest posts embeds');
  assert.ok(sent[0].files.length > 0, 'the digest carries its artwork');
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
