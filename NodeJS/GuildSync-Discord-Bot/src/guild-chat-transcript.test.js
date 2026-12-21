import assert from 'node:assert/strict';
import test from 'node:test';
import {ChannelFlags, ChannelType, PermissionFlagsBits} from 'discord.js';
import {
  DISCORD_MESSAGE_LIMIT,
  listPostableChannels,
  postGuildChatTranscript,
  registerGuildChatTranscriptSocket,
  splitDiscordText
} from './guild-chat-transcript.js';

function channel({id = '1', name = 'guild-chat', type = ChannelType.GuildText, botCanPost = true, memberCanSee = true, obfuscated = false, archived = false, locked = false, parentId = null, sent = []} = {}) {
  return {
    id,
    name,
    type,
    parentId,
    archived,
    locked,
    sent,
    flags: {has: flag => obfuscated && flag === ChannelFlags.ChannelObfuscated},
    permissionsFor(who) {
      const allowed = who === 'bot' ? botCanPost : memberCanSee;
      return {
        has: flag => allowed && (
          flag === PermissionFlagsBits.ViewChannel ||
          (who === 'bot' && (flag === PermissionFlagsBits.SendMessages || flag === PermissionFlagsBits.SendMessagesInThreads))
        )
      };
    },
    async send(payload) { sent.push(payload); }
  };
}

function guild(channels, member = 'member') {
  return {
    channels: {cache: new Map(channels.map(entry => [entry.id, entry]))},
    members: {me: 'bot', cache: new Map([['9', member]])}
  };
}

function fakeSocket() {
  const handlers = new Map();
  return {handlers, on(event, handler) { handlers.set(event, handler); }};
}

function call(socket, event, payload) {
  return new Promise(resolve => socket.handlers.get(event)(payload, resolve));
}

test('long transcripts split on a line break under the Discord limit', () => {
  const lines = Array.from({length: 200}, (_, index) => `[12/14/2026 12:00:00] A: line ${index}`);
  const chunks = splitDiscordText(lines.join('\n'));

  assert.ok(chunks.length > 1);
  for (const chunk of chunks) assert.ok(chunk.length <= DISCORD_MESSAGE_LIMIT, `chunk of ${chunk.length}`);
  assert.equal(chunks.join('\n'), lines.join('\n'));
  for (const line of lines) {
    assert.ok(chunks.some(chunk => chunk.split('\n').includes(line)), `line was split: ${line}`);
  }
});

test('a message that does not fit moves whole to the next Discord message', () => {
  const chunks = splitDiscordText(['a'.repeat(12), 'b'.repeat(12), 'c'.repeat(5)].join('\n'), 20);
  assert.deepEqual(chunks, ['a'.repeat(12), `${'b'.repeat(12)}\n${'c'.repeat(5)}`]);
});

test('a single line longer than the limit is cut rather than dropped', () => {
  const chunks = splitDiscordText('x'.repeat(DISCORD_MESSAGE_LIMIT * 2 + 5));
  assert.equal(chunks.length, 3);
  assert.equal(chunks.join(''), 'x'.repeat(DISCORD_MESSAGE_LIMIT * 2 + 5));
});

test('the next message starts its own Discord message after an oversized message', () => {
  const chunks = splitDiscordText(`${'x'.repeat(12)}\nnext`, 10);
  assert.deepEqual(chunks, ['xxxxxxxxxx', 'xx', 'next']);
});

test('empty text produces no chunks', () => {
  assert.deepEqual(splitDiscordText('   '), []);
  assert.deepEqual(splitDiscordText(null), []);
});

test('the channel list keeps only channels the bot can post in and the member can see', () => {
  const visible = channel({id: '1', name: 'guild-chat'});
  const hidden = channel({id: '2', name: 'officer-chat', memberCanSee: false});
  const readOnly = channel({id: '3', name: 'announcements', botCanPost: false});
  const voice = channel({id: '4', name: 'voice', type: ChannelType.GuildVoice});
  const news = channel({id: '5', name: 'news', type: ChannelType.GuildAnnouncement});

  const list = listPostableChannels(guild([visible, hidden, readOnly, voice, news]), 'member');
  assert.deepEqual(list, [
    {id: '1', name: 'guild-chat', threads: []},
    {id: '5', name: 'news', threads: []}
  ]);
});

test('obfuscated channels are never offered or accepted', async () => {
  const visible = channel({id: '1', name: 'guild-chat'});
  const masked = channel({id: '2', name: '___hidden___', obfuscated: true});
  assert.deepEqual(listPostableChannels(guild([visible, masked]), 'member'), [
    {id: '1', name: 'guild-chat', threads: []}
  ]);

  const socket = fakeSocket();
  registerGuildChatTranscriptSocket(socket, {getGuild: async () => guild([masked])});
  const response = await call(socket, 'guildsync:post-guild-chat-transcript', {
    channelId: '2',
    userId: '9',
    transcript: 'hello'
  });
  assert.equal(response.ok, false);
  assert.match(response.message, /not available/);
  assert.equal(masked.sent.length, 0);
});

test('active threads are grouped under the channel the member can see', () => {
  const parent = channel({id: '1', name: 'guild-chat'});
  const thread = channel({id: '11', name: 'tour-plan', type: ChannelType.GuildPublicThread, parentId: '1'});
  const hiddenThread = channel({id: '12', name: 'officers', type: ChannelType.GuildPrivateThread, parentId: '1', memberCanSee: false});
  const archivedThread = channel({id: '13', name: 'old', type: ChannelType.GuildPublicThread, parentId: '1', archived: true});
  const lockedThread = channel({id: '14', name: 'locked', type: ChannelType.GuildPublicThread, parentId: '1', locked: true});
  const otherThread = channel({id: '15', name: 'other', type: ChannelType.GuildPublicThread, parentId: '99'});

  const list = listPostableChannels(guild([parent, thread, hiddenThread, archivedThread, lockedThread, otherThread]), 'member');
  assert.deepEqual(list, [
    {id: '1', name: 'guild-chat', threads: [{id: '11', name: 'tour-plan'}]}
  ]);
});

test('a transcript can be posted to a thread', async () => {
  const socket = fakeSocket();
  const thread = channel({id: '11', name: 'tour-plan', type: ChannelType.GuildPublicThread, parentId: '1'});
  registerGuildChatTranscriptSocket(socket, {getGuild: async () => guild([thread])});

  const response = await call(socket, 'guildsync:post-guild-chat-transcript', {
    channelId: '11',
    userId: '9',
    intro: 'Tour plan',
    transcript: '[12/14/2026 12:01:05] A: hi'
  });

  assert.equal(response.ok, true);
  assert.equal(response.posted, 2);
  assert.equal(thread.sent.length, 2);
});

test('the intro posts above the transcript and mentions are suppressed', async () => {
  const target = channel();
  const result = await postGuildChatTranscript({
    channel: target,
    intro: 'Here is the tour plan',
    transcript: '[12/14/2026 12:01:05] A: hi\n[12/14/2026 12:02:05] B: hello'
  });

  assert.equal(result.posted, 2);
  assert.equal(target.sent[0].content, 'Here is the tour plan');
  assert.match(target.sent[1].content, /^\[12\/14\/2026 12:01:05\] A: hi/);
  for (const post of target.sent) assert.deepEqual(post.allowedMentions, {parse: []});
});

test('an empty transcript is refused instead of posting the intro alone', async () => {
  const target = channel();
  await assert.rejects(
    () => postGuildChatTranscript({channel: target, intro: 'hello', transcript: '  '}),
    /empty/
  );
  assert.equal(target.sent.length, 0);
});

test('the socket lists channels for the requesting member', async () => {
  const socket = fakeSocket();
  const target = channel({id: '1', name: 'guild-chat'});
  registerGuildChatTranscriptSocket(socket, {getGuild: async () => guild([target])});

  const response = await call(socket, 'guildsync:request-discord-channels', {userId: '9'});
  assert.equal(response.ok, true);
  assert.deepEqual(response.channels, [{id: '1', name: 'guild-chat', threads: []}]);
});

test('a post is refused when the member cannot see the channel', async () => {
  const socket = fakeSocket();
  const target = channel({id: '2', name: 'officer-chat', memberCanSee: false});
  registerGuildChatTranscriptSocket(socket, {getGuild: async () => guild([target])});

  const response = await call(socket, 'guildsync:post-guild-chat-transcript', {
    channelId: '2',
    userId: '9',
    transcript: 'hello'
  });

  assert.equal(response.ok, false);
  assert.match(response.message, /cannot see/);
  assert.equal(target.sent.length, 0);
});

test('a post is refused when the bot cannot post in the channel', async () => {
  const socket = fakeSocket();
  const target = channel({id: '3', name: 'announcements', botCanPost: false});
  registerGuildChatTranscriptSocket(socket, {getGuild: async () => guild([target])});

  const response = await call(socket, 'guildsync:post-guild-chat-transcript', {
    channelId: '3',
    userId: '9',
    transcript: 'hello'
  });

  assert.equal(response.ok, false);
  assert.match(response.message, /cannot post/);
});

test('a valid post reports the number of messages sent', async () => {
  const socket = fakeSocket();
  const target = channel({id: '1', name: 'guild-chat'});
  registerGuildChatTranscriptSocket(socket, {getGuild: async () => guild([target])});

  const response = await call(socket, 'guildsync:post-guild-chat-transcript', {
    channelId: '1',
    userId: '9',
    intro: 'Tour plan',
    transcript: '[12/14/2026 12:01:05] A: hi'
  });

  assert.equal(response.ok, true);
  assert.equal(response.posted, 2);
  assert.equal(response.channel, 'guild-chat');
  assert.equal(target.sent.length, 2);
});
