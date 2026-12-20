import {mapMafiaChatRow} from './mafia-chat-api.js';

// A selected range is read in one query. The cap keeps a very large selection
// from filling memory; the desktop shows a warning when the range is cut.
export const MAX_TRANSCRIPT_MESSAGES = 5000;
export const MAX_TRANSCRIPT_CHARS = 100000;
export const MAX_INTRO_CHARS = 1500;
const MAX_RANGE_SECONDS = 366 * 24 * 60 * 60;

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

export function parseGuildChatRange(payload = {}) {
  const start = Number(payload.start);
  const end = Number(payload.end);

  if (!Number.isInteger(start) || start <= 0 || !Number.isInteger(end) || end <= 0) {
    throw badRequest('The selected range is not valid.');
  }

  if (start > end) {
    throw badRequest('The start of the range must be before the end.');
  }

  if (end - start > MAX_RANGE_SECONDS) {
    throw badRequest('Select a range of one year or less.');
  }

  return {start, end};
}

export async function queryGuildChatRange(db, {start, end, limit = MAX_TRANSCRIPT_MESSAGES} = {}) {
  const [countRows] = await db.execute(
    `SELECT COUNT(*) AS total
     FROM guildsync_guild_chat_messages
     WHERE message_timestamp >= ? AND message_timestamp <= ?`,
    [start, end]
  );
  const total = Number(countRows?.[0]?.total ?? 0);

  const [rows] = await db.execute(
    `SELECT id, channel, sender, message_text, message_timestamp, data_source, uploaded_by, received_at
     FROM guildsync_guild_chat_messages
     WHERE message_timestamp >= ? AND message_timestamp <= ?
     ORDER BY message_timestamp ASC, id ASC
     LIMIT ?`,
    [start, end, limit]
  );

  return {
    total,
    messages: (Array.isArray(rows) ? rows : []).map(mapMafiaChatRow),
    truncated: total > limit
  };
}

function requestBot(bot, event, payload, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    if (!bot?.connected) {
      reject(new Error('The GuildSync Discord bot is not connected.'));
      return;
    }

    const timer = setTimeout(() => {
      reject(new Error('The GuildSync Discord bot did not answer in time.'));
    }, timeoutMs);

    bot.emit(event, payload, response => {
      clearTimeout(timer);
      resolve(response);
    });
  });
}

// The desktop asks for a range, a channel list, or a post. Every request is
// re-authorized here, so a stale tab cannot keep using a removed account.
export function registerGuildChatTranscriptSocket(socket, {
  getDb,
  getBot,
  authorize,
  log = () => {}
} = {}) {
  const guard = async () => {
    if (typeof authorize !== 'function') throw new Error('Guild Chat access is not configured.');
    const user = await authorize(socket);
    if (!user) throw new Error('Guild Chat access is required.');
    return user;
  };

  socket.on('guildsync:request-guild-chat-range', async (payload = {}, callback) => {
    const respond = typeof callback === 'function' ? callback : () => {};

    try {
      await guard();
      const {start, end} = parseGuildChatRange(payload);
      const db = await getDb();
      const result = await queryGuildChatRange(db, {start, end});
      respond({ok: true, ...result});
    } catch (error) {
      log(`Guild chat range request failed: ${error.message}`);
      respond({ok: false, message: error.message || 'Could not load the selected guild chat range.'});
    }
  });

  socket.on('guildsync:request-guild-chat-channels', async (_payload = {}, callback) => {
    const respond = typeof callback === 'function' ? callback : () => {};

    try {
      const user = await guard();
      const bot = getBot();
      const response = await requestBot(bot, 'guildsync:request-discord-channels', {
        userId: user.discord_user_id
      });

      if (!response?.ok) {
        throw new Error(response?.message || 'Could not load Discord channels.');
      }

      respond({ok: true, channels: Array.isArray(response.channels) ? response.channels : []});
    } catch (error) {
      log(`Guild chat channel list failed: ${error.message}`);
      respond({ok: false, message: error.message || 'Could not load Discord channels.'});
    }
  });

  socket.on('guildsync:send-guild-chat-transcript', async (payload = {}, callback) => {
    const respond = typeof callback === 'function' ? callback : () => {};

    try {
      const user = await guard();
      const channelId = String(payload.channelId || '').trim();
      const intro = String(payload.intro || '').trim().slice(0, MAX_INTRO_CHARS);
      const transcript = String(payload.transcript || '').trim();

      if (!/^\d{1,32}$/.test(channelId)) {
        throw badRequest('Choose a Discord channel.');
      }

      if (!transcript) {
        throw badRequest('The selected range is empty.');
      }

      if (transcript.length > MAX_TRANSCRIPT_CHARS) {
        throw badRequest('The selected range is too large to send. Select fewer messages.');
      }

      const bot = getBot();
      const response = await requestBot(bot, 'guildsync:post-guild-chat-transcript', {
        channelId,
        intro,
        transcript,
        userId: user.discord_user_id,
        requestedBy: user.display_name || user.username || ''
      }, 60000);

      if (!response?.ok) {
        const error = new Error(response?.message || 'Discord did not accept the transcript.');
        error.posted = Number(response?.posted) || 0;
        throw error;
      }

      respond({
        ok: true,
        message: response.message || `Posted ${Number(response.posted) || 1} message(s) to Discord.`,
        posted: Number(response.posted) || 0,
        channel: response.channel || ''
      });
    } catch (error) {
      log(`Guild chat transcript send failed: ${error.message}`);
      respond({
        ok: false,
        message: error.message || 'Could not send the transcript to Discord.',
        posted: Number(error.posted) || 0
      });
    }
  });
}
