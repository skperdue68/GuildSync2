import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_TRANSCRIPT_CHARS,
  parseGuildChatRange,
  queryGuildChatRange,
  registerGuildChatTranscriptSocket
} from './guild-chat-transcript.js';

function fakeDb(rows, total = rows.length) {
  const calls = [];
  return {
    calls,
    async execute(sql, params) {
      calls.push({sql, params});
      if (/COUNT\(\*\)/.test(sql)) return [[{total}], []];
      return [rows, []];
    }
  };
}

function fakeSocket() {
  const handlers = new Map();
  return {
    handlers,
    on(event, handler) { handlers.set(event, handler); }
  };
}

function call(socket, event, payload) {
  return new Promise(resolve => socket.handlers.get(event)(payload, resolve));
}

test('a range needs two positive timestamps in order', () => {
  assert.deepEqual(parseGuildChatRange({start: 10, end: 20}), {start: 10, end: 20});
  assert.throws(() => parseGuildChatRange({start: 20, end: 10}), /start of the range/);
  assert.throws(() => parseGuildChatRange({start: 0, end: 10}), /not valid/);
  assert.throws(() => parseGuildChatRange({start: 1.5, end: 10}), /not valid/);
  assert.throws(() => parseGuildChatRange({start: 1, end: 1 + 400 * 24 * 60 * 60}), /one year/);
});

test('a range is read oldest first and reports when it was cut', async () => {
  const db = fakeDb([{id: 2, channel: 'guild', sender: 'A', message_text: 'hi', message_timestamp: 20}], 3);
  const result = await queryGuildChatRange(db, {start: 10, end: 30, limit: 1});

  assert.equal(result.total, 3);
  assert.equal(result.truncated, true);
  assert.equal(result.messages[0].id, '2');
  assert.match(db.calls[1].sql, /ORDER BY message_timestamp ASC/);
  assert.deepEqual(db.calls[1].params, [10, 30, 1]);
});

test('a signed-in member with guild chat access receives the selected lines', async () => {
  const socket = fakeSocket();
  const db = fakeDb([{id: 1, sender: 'A', message_text: 'hi', message_timestamp: 20}]);
  registerGuildChatTranscriptSocket(socket, {
    getDb: async () => db,
    getBot: () => null,
    authorize: async () => ({discord_user_id: '1'})
  });

  const response = await call(socket, 'guildsync:request-guild-chat-range', {start: 10, end: 30});
  assert.equal(response.ok, true);
  assert.equal(response.messages.length, 1);
});

test('a member without guild chat access is refused before the database is read', async () => {
  const socket = fakeSocket();
  let reads = 0;
  registerGuildChatTranscriptSocket(socket, {
    getDb: async () => { reads += 1; return fakeDb([]); },
    getBot: () => null,
    authorize: async () => null
  });

  const response = await call(socket, 'guildsync:request-guild-chat-range', {start: 10, end: 30});
  assert.equal(response.ok, false);
  assert.match(response.message, /access is required/);
  assert.equal(reads, 0);
});

test('the channel list comes from the bot and is passed through', async () => {
  const socket = fakeSocket();
  const sent = [];
  const bot = {
    connected: true,
    emit(event, payload, callback) {
      sent.push({event, payload});
      callback({ok: true, channels: [{id: '5', name: 'guild-chat'}]});
    }
  };
  registerGuildChatTranscriptSocket(socket, {
    getDb: async () => fakeDb([]),
    getBot: () => bot,
    authorize: async () => ({discord_user_id: '9'})
  });

  const response = await call(socket, 'guildsync:request-guild-chat-channels', {});
  assert.deepEqual(response.channels, [{id: '5', name: 'guild-chat'}]);
  assert.equal(sent[0].event, 'guildsync:request-discord-channels');
  assert.equal(sent[0].payload.userId, '9');
});

test('a transcript post is validated before it reaches the bot', async () => {
  const socket = fakeSocket();
  let posts = 0;
  const bot = {connected: true, emit(_event, _payload, callback) { posts += 1; callback({ok: true, posted: 2}); }};
  registerGuildChatTranscriptSocket(socket, {
    getDb: async () => fakeDb([]),
    getBot: () => bot,
    authorize: async () => ({discord_user_id: '9'})
  });

  const missingChannel = await call(socket, 'guildsync:send-guild-chat-transcript', {transcript: 'x'});
  assert.equal(missingChannel.ok, false);
  assert.match(missingChannel.message, /Choose a Discord channel/);

  const empty = await call(socket, 'guildsync:send-guild-chat-transcript', {channelId: '5', transcript: '   '});
  assert.equal(empty.ok, false);
  assert.match(empty.message, /empty/);

  const huge = await call(socket, 'guildsync:send-guild-chat-transcript', {
    channelId: '5',
    transcript: 'x'.repeat(MAX_TRANSCRIPT_CHARS + 1)
  });
  assert.equal(huge.ok, false);
  assert.match(huge.message, /too large/);

  assert.equal(posts, 0);
});

test('a valid transcript post reports how many messages the bot sent', async () => {
  const socket = fakeSocket();
  registerGuildChatTranscriptSocket(socket, {
    getDb: async () => fakeDb([]),
    getBot: () => ({
      connected: true,
      emit(_event, _payload, callback) { callback({ok: true, posted: 3, channel: 'guild-chat'}); }
    }),
    authorize: async () => ({discord_user_id: '9', display_name: 'Tester'})
  });

  const response = await call(socket, 'guildsync:send-guild-chat-transcript', {
    channelId: '5',
    intro: 'Here is the tour plan',
    transcript: '[12/14/2026 12:01:05] A: hi'
  });

  assert.equal(response.ok, true);
  assert.equal(response.posted, 3);
  assert.equal(response.channel, 'guild-chat');
});

test('a disconnected bot is reported instead of hanging', async () => {
  const socket = fakeSocket();
  registerGuildChatTranscriptSocket(socket, {
    getDb: async () => fakeDb([]),
    getBot: () => null,
    authorize: async () => ({discord_user_id: '9'})
  });

  const response = await call(socket, 'guildsync:request-guild-chat-channels', {});
  assert.equal(response.ok, false);
  assert.match(response.message, /not connected/);
});
