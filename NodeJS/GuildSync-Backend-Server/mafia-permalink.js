// Per-message permalinks for the mafia guild chat archive. Discord (and other
// unfurlers) fetch the URL without the browser fragment, so a #msg-<id> link can
// never show the message. /m/<id> is a path the server sees, and this module
// renders the archive page with that message's Open Graph tags in its head.
import {mapMafiaChatRow} from './mafia-chat-api.js';

export const MAFIA_PERMALINK_PATH = /^\/m\/(\d{1,15})\/?$/;
export const MAFIA_SITE_NAME = 'Alphabet Mafia — Guild Chat';
export const MAFIA_DEFAULT_ORIGIN = 'https://mafia.perdues.me';
// The markers in mafia/index.html bracket the tags a permalink replaces, so a
// normal visit keeps the generic site preview and a permalink never emits two
// competing og:title tags.
export const MAFIA_META_START = '<!-- mafia-meta-start -->';
export const MAFIA_META_END = '<!-- mafia-meta-end -->';
// Discord trims descriptions at about 350 bytes; staying under that keeps the
// whole message visible instead of a platform-side cut.
const PREVIEW_BYTES = 300;
const TITLE_BYTES = 68;
const ID_PATTERN = /^\d{1,15}$/;
const PERMALINK_SQL = `SELECT id, channel, sender, message_text, message_timestamp, data_source, uploaded_by, received_at
  FROM guildsync_guild_chat_messages
  WHERE id = ?`;

export function parseMafiaPermalinkId(pathname = '') {
  const match = MAFIA_PERMALINK_PATH.exec(String(pathname));
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

// One line, cut on a character boundary, with room reserved for the ellipsis so
// the result never exceeds the byte budget.
export function truncateUtf8(value, limit = PREVIEW_BYTES) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (Buffer.byteLength(text, 'utf8') <= limit) return text;

  let kept = '';
  let bytes = 0;
  for (const character of text) {
    const size = Buffer.byteLength(character, 'utf8');
    if (bytes + size > limit - 3) break;
    kept += character;
    bytes += size;
  }

  return `${kept.trimEnd()}…`;
}

function channelOf(message = {}) {
  return String(message.channel || '').toLowerCase() === 'officer' ? 'officer' : 'guild';
}

export function mafiaPermalinkTitle(message = {}) {
  const sender = String(message.sender || 'unknown').trim() || 'unknown';
  // Officer chat is shared like guild chat, but the card says which conversation
  // the line came from.
  return truncateUtf8(channelOf(message) === 'officer' ? `${sender} · Officer chat` : sender, TITLE_BYTES);
}

export function mafiaPermalinkMeta(message = {}, {origin = MAFIA_DEFAULT_ORIGIN} = {}) {
  const base = String(origin || MAFIA_DEFAULT_ORIGIN).replace(/\/+$/, '');
  const timestamp = Number(message.message_timestamp) || 0;
  const channel = channelOf(message);

  return {
    id: String(message.id ?? ''),
    channel,
    url: `${base}/m/${String(message.id ?? '')}`,
    siteName: MAFIA_SITE_NAME,
    title: mafiaPermalinkTitle(message),
    description: truncateUtf8(message.message_text || '') || '(no message text)',
    publishedAt: timestamp > 0 ? new Date(timestamp * 1000).toISOString() : '',
    accent: channel === 'officer' ? '#f59e0b' : '#3b82f6'
  };
}

// Plain og:type "article" on purpose: a rich embed renders its description as
// Discord markdown, so message text could become formatting or a masked link.
export function mafiaPermalinkTags(meta) {
  const tags = [
    `<meta property="og:site_name" content="${escapeHtml(meta.siteName)}">`,
    `<meta property="og:title" content="${escapeHtml(meta.title)}">`,
    `<meta property="og:description" content="${escapeHtml(meta.description)}">`,
    `<meta property="og:url" content="${escapeHtml(meta.url)}">`,
    `<meta property="og:type" content="article">`,
    `<meta name="description" content="${escapeHtml(meta.description)}">`,
    `<meta name="theme-color" content="${escapeHtml(meta.accent)}">`,
    meta.publishedAt ? `<meta property="og:pubdate" content="${escapeHtml(meta.publishedAt)}">` : '',
    `<link rel="canonical" href="${escapeHtml(meta.url)}">`
  ].filter(Boolean);

  return tags.map(tag => `  ${tag}`).join('\n');
}

export function applyMafiaPermalinkTags(template, tagsHtml, title) {
  const source = String(template ?? '');
  const start = source.indexOf(MAFIA_META_START);
  const end = source.indexOf(MAFIA_META_END);

  if (start < 0 || end < start) {
    throw new Error('mafia/index.html is missing the permalink meta markers');
  }

  const before = source.slice(0, start + MAFIA_META_START.length);
  const after = source.slice(end);
  let page = `${before}\n${tagsHtml}\n  ${after}`;

  if (title) {
    page = page.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>`);
  }

  return page;
}

export function renderMafiaPermalinkPage(template, message, options = {}) {
  const meta = mafiaPermalinkMeta(message, options);
  return applyMafiaPermalinkTags(template, mafiaPermalinkTags(meta), `${meta.title} · Alphabet Mafia`);
}

// The route itself. A bad or unknown id answers with the ordinary archive page:
// an old link still opens the site, and Discord simply keeps the generic card.
export function createMafiaPermalinkHandler({getDb, loadTemplate, origin = MAFIA_DEFAULT_ORIGIN, log = () => {}} = {}) {
  if (typeof getDb !== 'function' || typeof loadTemplate !== 'function') {
    throw new TypeError('createMafiaPermalinkHandler needs getDb and loadTemplate');
  }

  return async function mafiaPermalink(req, res, next) {
    const rawId = String(req.params?.id ?? '');
    if (!ID_PATTERN.test(rawId) || Number(rawId) <= 0) return next();
    const id = Number(rawId);

    try {
      const db = await getDb();
      const [rows] = await db.execute(PERMALINK_SQL, [id]);
      const row = Array.isArray(rows) ? rows[0] : null;
      const template = await loadTemplate();

      if (!row) {
        res.set('Cache-Control', 'no-cache');
        return res.type('html').send(template);
      }

      res.set('Cache-Control', 'public, max-age=300');
      return res.type('html').send(renderMafiaPermalinkPage(template, mapMafiaChatRow(row), {origin}));
    } catch (error) {
      log('Mafia message permalink failed:', error);
      try {
        res.set('Cache-Control', 'no-store');
        return res.type('html').send(await loadTemplate());
      } catch (fallbackError) {
        log('Mafia archive template could not be read:', fallbackError);
        return next(fallbackError);
      }
    }
  };
}
