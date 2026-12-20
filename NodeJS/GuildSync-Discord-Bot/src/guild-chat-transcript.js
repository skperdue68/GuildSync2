import {ChannelType, PermissionFlagsBits} from 'discord.js';

// Discord rejects a message over 2,000 characters. The margin leaves room for
// the code fences and the header the caller may add around a chunk.
export const DISCORD_MESSAGE_LIMIT = 1900;

const POSTABLE_TYPES = new Set([ChannelType.GuildText, ChannelType.GuildAnnouncement]);

// Splits on a line break where one is available, so a transcript is never cut
// in the middle of a message when it can be avoided.
export function splitDiscordText(text, limit = DISCORD_MESSAGE_LIMIT) {
  const source = String(text ?? '').replace(/\r\n/g, '\n').trim();
  if (!source) return [];

  const size = Math.max(1, Number(limit) || DISCORD_MESSAGE_LIMIT);
  const chunks = [];
  let rest = source;

  while (rest.length > size) {
    let cut = rest.lastIndexOf('\n', size);
    if (cut <= 0) cut = size;
    chunks.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).replace(/^\n/, '');
  }

  if (rest.trim()) chunks.push(rest.trim());
  return chunks.filter(Boolean);
}

// Only channels the bot can post in and the requesting member can read: a
// transcript must never be offered for a channel the member cannot see.
export function listPostableChannels(guild, member) {
  if (!guild?.channels?.cache) return [];

  return [...guild.channels.cache.values()]
    .filter(channel => POSTABLE_TYPES.has(channel.type))
    .filter(channel => channel.permissionsFor(guild.members?.me)?.has(PermissionFlagsBits.SendMessages))
    .filter(channel => !member || channel.permissionsFor(member)?.has(PermissionFlagsBits.ViewChannel))
    .map(channel => ({id: String(channel.id), name: String(channel.name || '')}))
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

      if (!channel) throw new Error('That Discord channel was not found.');

      if (!channel.permissionsFor(guild.members?.me)?.has(PermissionFlagsBits.SendMessages)) {
        throw new Error(`The bot cannot post in #${channel.name}.`);
      }

      const userId = String(payload.userId || '').trim();
      const member = userId
        ? guild.members?.cache?.get(userId) || await guild.members?.fetch(userId).catch(() => null)
        : null;

      if (!member || !channel.permissionsFor(member)?.has(PermissionFlagsBits.ViewChannel)) {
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
