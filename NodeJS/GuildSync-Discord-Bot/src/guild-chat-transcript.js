import {ChannelFlags, ChannelType, PermissionFlagsBits} from 'discord.js';

// Discord rejects a message over 2,000 characters. The margin leaves room for
// the code fences and the header the caller may add around a chunk.
export const DISCORD_MESSAGE_LIMIT = 1900;

const POSTABLE_TYPES = new Set([ChannelType.GuildText, ChannelType.GuildAnnouncement]);
const THREAD_TYPES = new Set([
  ChannelType.GuildNewsThread,
  ChannelType.GuildPublicThread,
  ChannelType.GuildPrivateThread
]);
const OBFUSCATED_FLAG = ChannelFlags.ChannelObfuscated;

// Discord hides channels the bot cannot view by setting this flag and replacing
// the name with a placeholder. Trust the flag, not the name.
function isObfuscated(channel) {
  const flags = channel?.flags;
  if (!flags) return false;
  if (typeof flags.has === 'function') return flags.has(OBFUSCATED_FLAG);
  const bits = Number(flags.bitfield ?? flags);
  return Number.isFinite(bits) && (bits & OBFUSCATED_FLAG) === OBFUSCATED_FLAG;
}

function permissionsFor(channel, who) {
  try { return channel?.permissionsFor?.(who) || null; }
  catch { return null; }
}

function canBotPost(channel, botMember) {
  if (!channel || isObfuscated(channel)) return false;
  const permissions = permissionsFor(channel, botMember);
  if (!permissions?.has?.(PermissionFlagsBits.ViewChannel)) return false;
  if (THREAD_TYPES.has(channel.type)) {
    return !channel.archived && !channel.locked && permissions.has(PermissionFlagsBits.SendMessagesInThreads);
  }
  return POSTABLE_TYPES.has(channel.type) && permissions.has(PermissionFlagsBits.SendMessages);
}

function memberCanView(channel, member) {
  if (!member) return true;
  return Boolean(permissionsFor(channel, member)?.has?.(PermissionFlagsBits.ViewChannel));
}

// Packs complete chat messages into each Discord message. A message that does
// not fit moves whole to the next Discord message. Only a single chat message
// longer than the limit is split, and its pieces stay on their own so the next
// chat message starts a fresh Discord message.
export function splitDiscordText(text, limit = DISCORD_MESSAGE_LIMIT) {
  const source = String(text ?? '').replace(/\r\n/g, '\n').trim();
  if (!source) return [];

  const size = Math.max(1, Number(limit) || DISCORD_MESSAGE_LIMIT);
  const chunks = [];
  let current = '';

  const flush = () => {
    const value = current.trimEnd();
    if (value.trim()) chunks.push(value);
    current = '';
  };

  for (const line of source.split('\n')) {
    if (line.length > size) {
      flush();
      for (let start = 0; start < line.length; start += size) {
        const part = line.slice(start, start + size);
        if (part.trim()) chunks.push(part);
      }
      continue;
    }

    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length <= size) current = candidate;
    else {
      flush();
      current = line;
    }
  }

  flush();
  return chunks;
}

// Only channels the bot can post in and the requesting member can read: a
// transcript must never be offered for a channel the member cannot see.
// Active threads are grouped under their parent channel.
export function listPostableChannels(guild, member) {
  if (!guild?.channels?.cache) return [];

  const botMember = guild.members?.me;
  const channels = [...guild.channels.cache.values()];
  const threadsByParent = new Map();

  for (const channel of channels) {
    if (!THREAD_TYPES.has(channel.type) || !channel.parentId) continue;
    if (!canBotPost(channel, botMember) || !memberCanView(channel, member)) continue;
    const parentId = String(channel.parentId);
    const threads = threadsByParent.get(parentId) || [];
    threads.push({id: String(channel.id), name: String(channel.name || '')});
    threadsByParent.set(parentId, threads);
  }

  return channels
    .filter(channel => POSTABLE_TYPES.has(channel.type))
    .filter(channel => canBotPost(channel, botMember))
    .filter(channel => memberCanView(channel, member))
    .map(channel => ({
      id: String(channel.id),
      name: String(channel.name || ''),
      threads: (threadsByParent.get(String(channel.id)) || []).sort((a, b) => a.name.localeCompare(b.name))
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// The intro is the member's own message and is posted first, so the transcript
// reads as a reply to it. Every post suppresses mentions: a transcript is a
// copy of chat, not a way to ping the guild.
export async function postGuildChatTranscript({channel, intro = '', transcript = ''}) {
  const chunks = splitDiscordText(transcript);
  if (chunks.length === 0) throw new Error('The selected range is empty.');

  let posted = 0;
  const cleanIntro = String(intro ?? '').trim();

  if (cleanIntro) {
    await channel.send({content: cleanIntro, allowedMentions: {parse: []}});
    posted += 1;
  }

  for (const chunk of chunks) {
    await channel.send({content: chunk, allowedMentions: {parse: []}});
    posted += 1;
  }

  return {posted, channel: String(channel.name || '')};
}

export function registerGuildChatTranscriptSocket(socket, {getGuild, log = () => {}} = {}) {
  socket.on('guildsync:request-discord-channels', async (payload = {}, callback) => {
    const respond = typeof callback === 'function' ? callback : () => {};

    try {
      const guild = await getGuild();
      if (!guild) throw new Error('The Discord server is not available yet.');

      const userId = String(payload.userId || '').trim();
      const member = userId
        ? guild.members?.cache?.get(userId) || await guild.members?.fetch(userId).catch(() => null)
        : null;

      respond({ok: true, channels: listPostableChannels(guild, member)});
    } catch (error) {
      log(`Guild chat channel list failed: ${error.message}`);
      respond({ok: false, message: error.message || 'Could not load Discord channels.'});
    }
  });

  socket.on('guildsync:post-guild-chat-transcript', async (payload = {}, callback) => {
    const respond = typeof callback === 'function' ? callback : () => {};

    try {
      const guild = await getGuild();
      if (!guild) throw new Error('The Discord server is not available yet.');

      const channelId = String(payload.channelId || '').trim();
      const channel = guild.channels?.cache?.get(channelId)
        || await guild.channels?.fetch(channelId).catch(() => null);

      if (!channel) throw new Error('That Discord channel or thread was not found.');
      if (isObfuscated(channel)) throw new Error('That Discord channel is not available to the bot.');

      if (!canBotPost(channel, guild.members?.me)) {
        throw new Error(`The bot cannot post in #${channel.name}.`);
      }

      const userId = String(payload.userId || '').trim();
      const member = userId
        ? guild.members?.cache?.get(userId) || await guild.members?.fetch(userId).catch(() => null)
        : null;

      if (!member || !permissionsFor(channel, member)?.has?.(PermissionFlagsBits.ViewChannel)) {
        throw new Error(`You cannot see #${channel.name}, so the transcript was not posted.`);
      }

      const result = await postGuildChatTranscript({
        channel,
        intro: payload.intro,
        transcript: payload.transcript
      });

      log(`Guild chat transcript posted to #${result.channel} by ${payload.requestedBy || userId || 'unknown'}: ${result.posted} message(s).`);
      respond({
        ok: true,
        posted: result.posted,
        channel: result.channel,
        message: `Posted ${result.posted} message${result.posted === 1 ? '' : 's'} to #${result.channel}.`
      });
    } catch (error) {
      log(`Guild chat transcript post failed: ${error.message}`);
      respond({ok: false, message: error.message || 'Could not post the transcript.'});
    }
  });
}
