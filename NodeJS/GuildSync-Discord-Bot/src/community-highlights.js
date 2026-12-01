import { AttachmentBuilder } from 'discord.js';
import { renderHighlightCard } from './highlight-cards.js';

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

// Discord allows ten embeds per message, and each card now needs its own attachment.
const MAX_EMBEDS = 10;
const number = value => Number(value || 0).toLocaleString('en-US');
// Overview values are numbers, except shares such as '50%', which are shown as sent.
const metric = value => (typeof value === 'number' && Number.isFinite(value) ? number(value) : String(value ?? ''));

// Cards of the same kind share a colour, a banner and an emblem, so a Discord ranking, a
// raffle ranking and a trader ranking are told apart before the title is read.
const GROUPS = {
  overview: { color: 0x99aab5, banner: 'banners/overview.jpg', emblem: 'overview.jpg' },
  discord: { color: 0x5865f2, banner: 'banners/discord-activity.jpg', emblem: 'discord-activity.jpg' },
  raffle: { color: 0xf1c40f, banner: 'banners/raffle.jpg', emblem: 'raffle.jpg' },
  trader: { color: 0x57f287, banner: 'banners/trader.jpg', emblem: 'trader.jpg' }
};

// Every card the bot can post, keyed by the report's card id. A card missing here stays in
// the GuildSync panel only: join counts and recorded tenure read as bookkeeping next to the
// activity rankings. `short` is what /highlights accepts, `label` is its menu entry,
// `title` rewords the panel's heading, and `explanation` is painted under the banner.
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
  'trader-top-items': { short: 'cargo', group: 'trader', label: 'Hot Cargo: best-selling items', explanation: 'Items with 10+ sales, ranked by gold earned over 30 days.' },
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

// The alt text a screen reader gets in place of the painted card, including the
// movement markers and the Eastern baseline the comparison starts from.
const movementWords = movement => {
  if (!movement) return '';
  if (movement.kind === 'new') return 'new entry';
  const places = movement.places === 1 ? '1 place' : `${movement.places} places`;
  return movement.kind === 'up' ? `moved up ${places}` : `moved down ${places}`;
};
export const highlightAltText = (title, subtitle, rows, sinceLabel) => {
  const lines = rows.map(row => {
    const moved = movementWords(row.movement);
    return `${row.label}${moved ? ` (${moved})` : ''}${row.value ? `: ${row.value}` : ''}`;
  });
  return [`${title}.`, subtitle, sinceLabel ? `Movement since ${sinceLabel}.` : '', lines.join('; ')]
    .filter(Boolean).join(' ').slice(0, 900);
};

// One card per ranking, in the report's order, plus the overview. A card with no rows is
// left out rather than posting an empty card.
export function buildHighlightCards(report, { rowsPerCard = 5 } = {}) {
  if (!report) return [];
  const cards = [];
  const overview = Array.isArray(report.overview) ? report.overview : [];
  if (overview.length) {
    const rows = overview.map(item => ({ label: item.label, value: metric(item.value) }));
    cards.push({
      shortName: 'overview', id: 'overview', group: 'overview', title: 'Community Highlights',
      subtitle: '', rows, numbered: false, periodKey: '',
      alt: highlightAltText('Community Highlights', '', rows)
    });
  }
  for (const card of report.highlights || []) {
    const meta = CARDS[card?.id];
    if (!meta) continue;
    const rows = cardRows(card).slice(0, rowsPerCard).map(row => ({
      label: row.name,
      // Gold and totals stay out when the report withholds them, which it does for the bot.
      value: card.hideValue ? '' : `${number(row.value)}${card.unit ? ` ${card.unit}` : ''}`
    }));
    if (!rows.length) continue;
    const title = meta.title || card.title;
    cards.push({
      shortName: meta.short, id: card.id, group: meta.group, title,
      subtitle: meta.explanation || '', rows, numbered: true,
      periodKey: String(card.periodKey || ''),
      // Movement and the since line are added by the automation runtime, after the
      // baseline is read, so the alt text is rebuilt by `withAltText` there.
      alt: highlightAltText(title, meta.explanation, rows)
    });
  }
  return cards;
}

// The /highlights menu: one entry per card the bot can post.
export const highlightChoices = () => [
  OVERVIEW_CHOICE,
  ...Object.values(CARDS).map(meta => ({ name: meta.label, value: meta.short }))
];

// No short name means the whole digest.
export function selectHighlightCards(cards, shortName) {
  const wanted = String(shortName || '').trim().toLowerCase();
  return wanted ? cards.filter(card => card.shortName === wanted) : cards;
}

// Discord rejects a message with more than ten embeds, and a message carries at most ten
// attachments, so a full digest goes out as two. Cards stay whole.
export function chunkHighlightCards(cards, { maxEmbeds = MAX_EMBEDS } = {}) {
  const messages = [];
  for (let index = 0; index < cards.length; index += maxEmbeds) {
    messages.push(cards.slice(index, index + maxEmbeds));
  }
  return messages;
}

// Each message carries only the card images it references, so one card posts one small
// attachment instead of the whole set. The embed supplies the colour bar and the footer;
// the artwork supplies everything else.
export async function highlightMessagePayloads(messages) {
  return Promise.all(messages.map(async cards => {
    const painted = await Promise.all(cards.map(async card => {
      const group = GROUPS[card.group] || GROUPS.overview;
      const file = `highlights-${card.shortName}.jpg`;
      const buffer = await renderHighlightCard({
        title: card.title,
        subtitle: card.subtitle,
        accent: group.color,
        banner: group.banner,
        emblem: group.emblem,
        rows: card.rows,
        numbered: card.numbered,
        sinceLabel: card.sinceLabel || ''
      });
      return { card, file, buffer };
    }));
    return {
      embeds: painted.map(({ card, file }) => ({
        color: (GROUPS[card.group] || GROUPS.overview).color,
        image: { url: `attachment://${file}` },
        footer: { text: `/highlights ${card.shortName}` }
      })),
      files: painted.map(({ card, file, buffer }) => new AttachmentBuilder(buffer, { name: file, description: card.alt }))
    };
  }));
}

