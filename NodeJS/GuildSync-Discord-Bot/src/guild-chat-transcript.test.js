import assert from 'node:assert/strict';
import test from 'node:test';
import {ChannelType, PermissionFlagsBits} from 'discord.js';
import {
  DISCORD_MESSAGE_LIMIT,
  listPostableChannels,
  postGuildChatTranscript,
  registerGuildChatTranscriptSocket,
  splitDiscordText
} from './guild-chat-transcript.js';

function channel({id = '1', name = 'guild-chat', type = ChannelType.GuildText, botCanPost = true, memberCanSee = true, sent = []} = {}) {
  return {
    id,
    name,
    type,
    sent,
    permissionsFor(who) {
      const allowed = who === 'bot' ? botCanPost : memberCanSee;
      return {has: flag => allowed && (flag === PermissionFlagsBits.SendMessages || flag === PermissionFlagsBits.ViewChannel)};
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
});

test('a single line longer than the limit is cut rather than dropped', () => {
  const chunks = splitDiscordText('x'.repeat(DISCORD_MESSAGE_LIMIT * 2 + 5));
  assert.equal(chunks.length, 3);
  assert.equal(chunks.join(''), 'x'.repeat(DISCORD_MESSAGE_LIMIT * 2 + 5));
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
  assert.deepEqual(list, [{id: '1', name: 'guild-chat'}, {id: '5', name: 'news'}]);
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
  assert.deepEqual(response.channels, [{id: '1', name: 'guild-chat'}]);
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
