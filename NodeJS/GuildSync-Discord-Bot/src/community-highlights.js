import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AttachmentBuilder } from 'discord.js';

// The bot reads the same report the Community Highlights panel shows. The backend builds
// it for the bot as a viewer, so gold amounts never reach Discord even when the guild
// shows them to its own users.
export function requestCommunityHighlights(socket, { timeZone = 'America/New_York', timeoutMs = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!socket?.connected) return reject(new Error('GuildSync is temporarily unavailable. Please try again.'));
    socket.timeout(timeoutMs).emit('guildsync:request-community-statistics', { timeZone }, (error, response) => {
      if (error) return reject(new Error('GuildSync did not respond. Please try again.'));
      if (!response?.ok || !response.report || !Array.isArray(response.report.highlights)) {
        return reject(new Error(response?.message || 'Community highlights are unavailable.'));
      }
      resolve(response.report);
    });
  });
}

// Discord allows ten embeds per message and 6000 characters across them.
const MAX_EMBEDS = 10;
const MAX_EMBED_CHARS = 6000;
const ASSETS = fileURLToPath(new URL('../assets/highlights/', import.meta.url));
const number = value => Number(value || 0).toLocaleString('en-US');
// Overview values are numbers, except shares such as '50%', which are shown as sent.
const metric = value => (typeof value === 'number' && Number.isFinite(value) ? number(value) : String(value ?? ''));

// Cards of the same kind share a colour and an emblem, so a Discord ranking, a raffle
// ranking and a trader ranking are told apart before the title is read.
const GROUPS = {
  overview: { color: 0x99aab5, art: 'overview.jpg' },
  discord: { color: 0x5865f2, art: 'discord-activity.jpg' },
  raffle: { color: 0xf1c40f, art: 'raffle.jpg' },
  trader: { color: 0x57f287, art: 'trader.jpg' }
};

// Every card the bot can post, keyed by the report's card id. A card missing here stays in
// the GuildSync panel only: join counts and recorded tenure read as bookkeeping next to the
// activity rankings. `short` is what /highlights accepts, `label` is its menu entry, and
// `title` rewords the panel's heading when the bot needs to name Discord apart from ESO.
const CARDS = {
  'discord-busiest': { short: 'busiest', group: 'discord', label: 'Busiest Discord Users' },
  'discord-posts': { short: 'posts', group: 'discord', label: 'Most Discord Posts', title: 'Most Discord Posts' },
  'discord-reactions': { short: 'reactions', group: 'discord', label: 'Most Discord Reactions Given', title: 'Most Discord Reactions Given' },
  'tickets-biweekly': { short: 'biweekly', group: 'raffle', label: 'Bi-Weekly ticket purchasers' },
  'tickets-monthly': { short: 'monthly', group: 'raffle', label: '50/50 ticket purchasers' },
  'raffle-bonus': { short: 'bonus', group: 'raffle', label: 'Bonus tickets awarded' },
  'raffle-spending': { short: 'spending', group: 'raffle', label: 'Raffle spending, last 90 days' },
  'trader-sales': { short: 'moguls', group: 'trader', label: 'Market Moguls: trader gold earned', explanation: 'Most gold earned selling items on the guild trader.' },
  'trader-items': { short: 'mules', group: 'trader', label: 'Pack Mules: items sold', explanation: 'Most items sold through the guild trader.' },
  'trader-member-buyers': { short: 'regulars', group: 'trader', label: 'Guild Regulars: members buying', explanation: 'Guild members who spent the most on items listed by other guild members.' },
  'trader-visitor-buyers': { short: 'shoppers', group: 'trader', label: 'Window Shoppers: visitors buying', explanation: 'Buyers from outside the guild who spent the most at the guild trader.' }
};

// The overview every digest opens with, also reachable on its own.
export const OVERVIEW_CHOICE = { name: 'Overview: member counts', value: 'overview' };

// Bonus tickets earn a card only while a current raffle still awards them. The report
// marks each raffle with the bonus setting in force for it; a report without the marker
// keeps the row so an older backend still lists it.
const cardRows = card => {
  const rows = Array.isArray(card?.rows) ? card.rows : [];
  return card?.id === 'raffle-bonus' ? rows.filter(row => row.enabled !== false) : rows;
};

// Ranked rows: gold and totals stay out when the report withholds them, which it does for
// the bot, so those cards rank names alone.
const rankedRows = (card, rows) => rows.map((row, index) => {
  const rank = `${index + 1}.`;
  if (card.hideValue) return `${rank} **${row.name}**`;
  const unit = card.unit ? ` ${card.unit}` : '';
  return `${rank} **${row.name}** — ${number(row.value)}${unit}`;
}).join('\n');

// The footer names the card's short name so a reader can ask for just that one.
const embedFor = (group, title, description, shortName) => ({
  color: group.color,
  title,
  description,
  thumbnail: { url: `attachment://${group.art}` },
  footer: { text: `/highlights ${shortName}` }
});

// One embed per card, in the report's order, plus the overview. A card with no rows is
// left out rather than posting an empty embed.
export function buildHighlightEmbeds(report, { rowsPerCard = 5 } = {}) {
  if (!report) return [];
  const cards = [];
  const overview = Array.isArray(report.overview) ? report.overview : [];
  if (overview.length) {
    const description = overview.map(item => `**${item.label}**  ${metric(item.value)}`).join('\n');
    cards.push({ shortName: 'overview', embed: embedFor(GROUPS.overview, 'Community Highlights', description, 'overview') });
  }
  for (const card of report.highlights || []) {
    const meta = CARDS[card?.id];
    if (!meta) continue;
    const rows = cardRows(card).slice(0, rowsPerCard);
    if (!rows.length) continue;
    const description = [meta.explanation ? `*${meta.explanation}*` : '', rankedRows(card, rows)].filter(Boolean).join('\n');
    cards.push({ shortName: meta.short, embed: embedFor(GROUPS[meta.group], meta.title || card.title, description, meta.short) });
  }
  return cards;
}

// The /highlights menu: one entry per card the bot can post.
export const highlightChoices = () => [
  OVERVIEW_CHOICE,
  ...Object.values(CARDS).map(meta => ({ name: meta.label, value: meta.short }))
];

// No short name means the whole digest.
export function selectHighlightEmbeds(embeds, shortName) {
  const wanted = String(shortName || '').trim().toLowerCase();
  return wanted ? embeds.filter(card => card.shortName === wanted) : embeds;
}

// Discord rejects a message with more than ten embeds, so a full digest goes out as two.
// Cards stay whole: a split never separates a ranking from its heading.
export function chunkHighlightEmbeds(cards, { maxEmbeds = MAX_EMBEDS, maxChars = MAX_EMBED_CHARS } = {}) {
  const messages = [];
  let current = [];
  let chars = 0;
  for (const card of cards) {
    const size = `${card.embed.title || ''}${card.embed.description || ''}`.length;
    if (current.length && (current.length >= maxEmbeds || chars + size > maxChars)) {
      messages.push(current);
      current = [];
      chars = 0;
    }
    current.push(card);
    chars += size;
  }
  if (current.length) messages.push(current);
  return messages;
}

// Each message carries only the artwork its own embeds reference, so a single card posts
// one small attachment instead of the whole set.
export function highlightMessagePayloads(messages) {
  return messages.map(cards => {
    const artwork = [...new Set(cards.map(card => card.embed.thumbnail.url.replace('attachment://', '')))];
    return {
      embeds: cards.map(card => card.embed),
      files: artwork.map(name => new AttachmentBuilder(path.join(ASSETS, name), { name }))
    };
  });
}

// The complete post for a report, or for one card of it.
export function highlightMessages(report, shortName) {
  const cards = selectHighlightEmbeds(buildHighlightEmbeds(report), shortName);
  return highlightMessagePayloads(chunkHighlightEmbeds(cards));
}
