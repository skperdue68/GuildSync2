import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGuildChatPanel,
  formatTranscript,
  formatTranscriptTime,
  GUILD_CHAT_ORIGIN,
  GUILD_CHAT_URL,
  GUILD_CHAT_EMBED_URL,
  SELECTION_MESSAGE,
  transcriptFilename,
  transcriptHeader
} from './guild-chat-panel.js';

function fakeNode(extra = {}) {
  const listeners = new Map();
  return {
    hidden: false,
    disabled: false,
    value: '',
    textContent: '',
    innerHTML: '',
    dataset: {},
    contentWindow: null,
    addEventListener(type, handler) { listeners.set(type, handler); },
    fire(type) { return listeners.get(type)?.(); },
    ...extra
  };
}

function fakeRoot(nodes = {}) {
  const view = {
    handlers: new Map(),
    addEventListener(type, handler) { this.handlers.set(type, handler); },
    fire(type, event) { return this.handlers.get(type)?.(event); }
  };
  return {
    defaultView: view,
    ownerDocument: null,
    querySelector: selector => nodes[selector] || null
  };
}

function panelNodes() {
  const nodes = {};
  for (const selector of [
    '[data-guild-chat-external]', '[data-guild-chat-select]', '[data-guild-chat-cancel]',
    '[data-guild-chat-clear]', '[data-guild-chat-save]', '[data-guild-chat-send]',
    '[data-guild-chat-dialog-close]', '[data-guild-chat-dialog-send]', '[data-guild-chat-frame]',
    '[data-guild-chat-hint]', '[data-guild-chat-tray]', '[data-guild-chat-tray-count]',
    '[data-guild-chat-tray-range]', '[data-guild-chat-dialog]', '[data-guild-chat-dialog-title]',
    '[data-guild-chat-channel]', '[data-guild-chat-thread-field]', '[data-guild-chat-thread]',
    '[data-guild-chat-intro]', '[data-guild-chat-preview]',
    '[data-guild-chat-dialog-note]'
  ]) nodes[selector] = fakeNode();
  return nodes;
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

test('desktop embeds the explicit layout but opens the original site in the browser once', async () => {
  const calls = [];
  const panel = createGuildChatPanel({openExternal: async url => calls.push(url)});
  const html = panel.render();
  assert.match(html, /title="Alphabet Mafia guild chat archive"/);
  assert.ok(html.includes(`src="${GUILD_CHAT_EMBED_URL}"`));
  assert.match(html, /Open in browser/);
  assert.match(html, /data-guild-chat-select/);
  assert.match(html, /data-guild-chat-tray/);
  assert.match(html, /data-guild-chat-dialog/);
  assert.match(html, /guild-chat-dialog-danger[^>]*data-guild-chat-dialog-close/);

  const nodes = panelNodes();
  const root = fakeRoot(nodes);
  panel.wire(root);
  panel.wire(root);
  await nodes['[data-guild-chat-external]'].fire('click');
  assert.deepEqual(calls, [GUILD_CHAT_URL]);
  assert.equal(new URL(calls[0]).search, '');
});

test('web uses a safe new-tab link and has no selection controls', () => {
  const html = createGuildChatPanel({web: true}).render();
  assert.match(html, /Open in new tab/);
  assert.ok(html.includes(`href="${GUILD_CHAT_URL}"`));
  assert.match(html, /target="_blank"/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.doesNotMatch(html, /data-guild-chat-select/);
  assert.doesNotMatch(html, /data-guild-chat-tray/);
  assert.doesNotMatch(html, /data-guild-chat-dialog/);
});

test('desktop browser launch failure is reported without removing the embedded view', async () => {
  let error;
  const panel = createGuildChatPanel({
    openExternal: async () => { throw Error('Unavailable'); },
    onError: err => { error = err; }
  });
  const nodes = panelNodes();
  panel.wire(fakeRoot(nodes));
  await nodes['[data-guild-chat-external]'].fire('click');
  assert.equal(error.message, 'Unavailable');
  assert.match(panel.render(), /<iframe/);
});

test('a picked range is read and summarised in the tray', async () => {
  const ranges = [];
  const panel = createGuildChatPanel({
    requestRange: async range => {
      ranges.push(range);
      return {
        ok: true,
        total: 2,
        truncated: false,
        messages: [
          {id: '1', sender: 'A', message_text: 'hi', message_timestamp: 100},
          {id: '2', sender: 'B', message_text: 'yo', message_timestamp: 200}
        ]
      };
    }
  });

  const nodes = panelNodes();
  const root = fakeRoot(nodes);
  panel.wire(root);

  nodes['[data-guild-chat-select]'].fire('click');
  assert.equal(panel.isSelecting(), true);
  assert.equal(nodes['[data-guild-chat-hint]'].hidden, false);

  root.defaultView.fire('message', {
    origin: GUILD_CHAT_ORIGIN,
    data: {
      type: SELECTION_MESSAGE,
      start: {id: '1', time: 100, sender: 'A', text: 'hi'},
      end: {id: '2', time: 200, sender: 'B', text: 'yo'}
    }
  });
  await flush();

  assert.deepEqual(ranges, [{start: 100, end: 200}]);
  assert.equal(nodes['[data-guild-chat-tray]'].hidden, false);
  assert.equal(nodes['[data-guild-chat-tray-count]'].textContent, '2 messages selected');
  assert.match(nodes['[data-guild-chat-tray-range]'].textContent, /A to B/);
});

test('a range picked backwards is ordered before it is read', async () => {
  const ranges = [];
  const panel = createGuildChatPanel({
    requestRange: async range => {
      ranges.push(range);
      return {ok: true, messages: [], total: 0, truncated: false};
    }
  });
  const nodes = panelNodes();
  const root = fakeRoot(nodes);
  panel.wire(root);
  nodes['[data-guild-chat-select]'].fire('click');

  root.defaultView.fire('message', {
    origin: GUILD_CHAT_ORIGIN,
    data: {
      type: SELECTION_MESSAGE,
      start: {id: '2', time: 200, sender: 'B', text: 'yo'},
      end: {id: '1', time: 100, sender: 'A', text: 'hi'}
    }
  });
  await flush();

  assert.deepEqual(ranges, [{start: 100, end: 200}]);
});

test('messages from another origin are ignored', async () => {
  let reads = 0;
  const panel = createGuildChatPanel({requestRange: async () => { reads += 1; return {ok: true, messages: []}; }});
  const nodes = panelNodes();
  const root = fakeRoot(nodes);
  panel.wire(root);
  nodes['[data-guild-chat-select]'].fire('click');

  root.defaultView.fire('message', {
    origin: 'https://example.com',
    data: {type: SELECTION_MESSAGE, start: {time: 1}, end: {time: 2}}
  });
  await flush();

  assert.equal(reads, 0);
});

test('sending posts the intro above the transcript to the chosen channel', async () => {
  const sent = [];
  const notices = [];
  const panel = createGuildChatPanel({
    requestRange: async () => ({
      ok: true,
      total: 1,
      truncated: false,
      messages: [{id: '1', sender: 'A', message_text: 'hi', message_timestamp: 100}]
    }),
    requestChannels: async () => ({ok: true, channels: [{id: '5', name: 'guild-chat'}]}),
    sendTranscript: async payload => {
      sent.push(payload);
      return {ok: true, message: 'Posted 2 messages to #guild-chat.'};
    },
    onNotice: message => notices.push(message)
  });

  const nodes = panelNodes();
  const root = fakeRoot(nodes);
  panel.wire(root);
  nodes['[data-guild-chat-select]'].fire('click');

  root.defaultView.fire('message', {
    origin: GUILD_CHAT_ORIGIN,
    data: {
      type: SELECTION_MESSAGE,
      start: {id: '1', time: 100, sender: 'A', text: 'hi'},
      end: {id: '1', time: 100, sender: 'A', text: 'hi'}
    }
  });
  await flush();

  nodes['[data-guild-chat-send]'].fire('click');
  await flush();

  assert.equal(nodes['[data-guild-chat-dialog]'].hidden, false);
  assert.match(nodes['[data-guild-chat-channel]'].innerHTML, /#guild-chat/);
  assert.match(nodes['[data-guild-chat-intro]'].value, /1 guild chat message/);

  nodes['[data-guild-chat-channel]'].value = '5';
  await nodes['[data-guild-chat-dialog-send]'].fire('click');
  await flush();

  assert.equal(sent.length, 1);
  assert.equal(sent[0].channelId, '5');
  assert.match(sent[0].intro, /1 guild chat message/);
  assert.equal(sent[0].transcript, `[${formatTranscriptTime(100)}] A: hi`);
  assert.deepEqual(notices, ['Posted 2 messages to #guild-chat.']);
  assert.equal(panel.isSelecting(), false);
});

test('picking a different range resets the intro to the new range header', async () => {
  const panel = createGuildChatPanel({
    requestRange: async range => ({
      ok: true,
      total: range.end === 100 ? 1 : 2,
      truncated: false,
      messages: range.end === 100
        ? [{id: '1', sender: 'A', message_text: 'hi', message_timestamp: 100}]
        : [
            {id: '1', sender: 'A', message_text: 'hi', message_timestamp: 100},
            {id: '2', sender: 'B', message_text: 'yo', message_timestamp: 200}
          ]
    }),
    requestChannels: async () => ({ok: true, channels: [{id: '5', name: 'guild-chat'}]})
  });

  const nodes = panelNodes();
  const root = fakeRoot(nodes);
  panel.wire(root);
  nodes['[data-guild-chat-select]'].fire('click');

  const pick = (start, end) => root.defaultView.fire('message', {
    origin: GUILD_CHAT_ORIGIN,
    data: {type: SELECTION_MESSAGE, start, end}
  });

  pick({id: '1', time: 100, sender: 'A', text: 'hi'}, {id: '1', time: 100, sender: 'A', text: 'hi'});
  await flush();
  nodes['[data-guild-chat-send]'].fire('click');
  await flush();
  assert.match(nodes['[data-guild-chat-intro]'].value, /^1 guild chat message · /);

  pick({id: '1', time: 100, sender: 'A', text: 'hi'}, {id: '2', time: 200, sender: 'B', text: 'yo'});
  await flush();
  assert.match(nodes['[data-guild-chat-intro]'].value, /^2 guild chat messages · /);
});

test('a typed intro is kept when a different range is picked', async () => {
  const panel = createGuildChatPanel({
    requestRange: async range => ({
      ok: true,
      total: range.end === 100 ? 1 : 2,
      truncated: false,
      messages: range.end === 100
        ? [{id: '1', sender: 'A', message_text: 'hi', message_timestamp: 100}]
        : [
            {id: '1', sender: 'A', message_text: 'hi', message_timestamp: 100},
            {id: '2', sender: 'B', message_text: 'yo', message_timestamp: 200}
          ]
    }),
    requestChannels: async () => ({ok: true, channels: [{id: '5', name: 'guild-chat'}]})
  });

  const nodes = panelNodes();
  const root = fakeRoot(nodes);
  panel.wire(root);
  nodes['[data-guild-chat-select]'].fire('click');

  const pick = (start, end) => root.defaultView.fire('message', {
    origin: GUILD_CHAT_ORIGIN,
    data: {type: SELECTION_MESSAGE, start, end}
  });

  pick({id: '1', time: 100, sender: 'A', text: 'hi'}, {id: '1', time: 100, sender: 'A', text: 'hi'});
  await flush();
  nodes['[data-guild-chat-send]'].fire('click');
  await flush();
  nodes['[data-guild-chat-intro]'].value = 'From the officers meeting';

  pick({id: '1', time: 100, sender: 'A', text: 'hi'}, {id: '2', time: 200, sender: 'B', text: 'yo'});
  await flush();
  assert.equal(nodes['[data-guild-chat-intro]'].value, 'From the officers meeting');
});

test('a channel with threads offers a thread picker and sends to the chosen thread', async () => {
  const sent = [];
  const panel = createGuildChatPanel({
    requestRange: async () => ({
      ok: true,
      total: 1,
      truncated: false,
      messages: [{id: '1', sender: 'A', message_text: 'hi', message_timestamp: 100}]
    }),
    requestChannels: async () => ({
      ok: true,
      channels: [
        {id: '5', name: 'guild-chat', threads: [{id: '55', name: 'tour-plan'}, {id: '56', name: 'crafting'}]},
        {id: '6', name: 'general', threads: []}
      ]
    }),
    sendTranscript: async payload => {
      sent.push(payload);
      return {ok: true, message: 'Posted.'};
    }
  });

  const nodes = panelNodes();
  const root = fakeRoot(nodes);
  panel.wire(root);
  nodes['[data-guild-chat-select]'].fire('click');

  root.defaultView.fire('message', {
    origin: GUILD_CHAT_ORIGIN,
    data: {
      type: SELECTION_MESSAGE,
      start: {id: '1', time: 100, sender: 'A', text: 'hi'},
      end: {id: '1', time: 100, sender: 'A', text: 'hi'}
    }
  });
  await flush();
  nodes['[data-guild-chat-send]'].fire('click');
  await flush();

  assert.equal(nodes['[data-guild-chat-thread-field]'].hidden, false);
  assert.match(nodes['[data-guild-chat-thread]'].innerHTML, /tour-plan/);
  assert.match(nodes['[data-guild-chat-thread]'].innerHTML, /no thread/);

  nodes['[data-guild-chat-channel]'].value = '6';
  nodes['[data-guild-chat-channel]'].fire('change');
  assert.equal(nodes['[data-guild-chat-thread-field]'].hidden, true);
  assert.equal(nodes['[data-guild-chat-thread]'].innerHTML, '');

  nodes['[data-guild-chat-channel]'].value = '5';
  nodes['[data-guild-chat-channel]'].fire('change');
  assert.equal(nodes['[data-guild-chat-thread-field]'].hidden, false);
  nodes['[data-guild-chat-thread]'].value = '55';
  nodes['[data-guild-chat-thread]'].fire('change');
  await nodes['[data-guild-chat-dialog-send]'].fire('click');
  await flush();

  assert.equal(sent.length, 1);
  assert.equal(sent[0].channelId, '55');
});

test('the channel dropdown escapes channel names and keeps the selected channel', async () => {
  const panel = createGuildChatPanel({
    requestRange: async () => ({
      ok: true,
      total: 1,
      truncated: false,
      messages: [{id: '1', sender: 'A', message_text: 'hi', message_timestamp: 100}]
    }),
    requestChannels: async () => ({
      ok: true,
      channels: [
        {id: '5', name: 'guild-chat', threads: []},
        {id: '6', name: 'news<&>', threads: []}
      ]
    })
  });

  const nodes = panelNodes();
  const root = fakeRoot(nodes);
  panel.wire(root);
  nodes['[data-guild-chat-select]'].fire('click');
  root.defaultView.fire('message', {
    origin: GUILD_CHAT_ORIGIN,
    data: {
      type: SELECTION_MESSAGE,
      start: {id: '1', time: 100, sender: 'A', text: 'hi'},
      end: {id: '1', time: 100, sender: 'A', text: 'hi'}
    }
  });
  await flush();
  nodes['[data-guild-chat-send]'].fire('click');
  await flush();

  assert.match(nodes['[data-guild-chat-channel]'].innerHTML, /news&lt;&amp;&gt;/);
  assert.equal(nodes['[data-guild-chat-channel]'].value, '5');
});

test('the transcript uses the archive timestamp format', () => {
  const text = formatTranscript([
    {sender: 'A', message_text: 'hi', message_timestamp: 100},
    {sender: 'B', message_text: 'yo', message_timestamp: 200}
  ]);
  assert.equal(text.split('\n').length, 2);
  assert.match(text, /^\[\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}\] A: hi$/m);
  assert.match(transcriptHeader({count: 2, start: 100, end: 200}), /^2 guild chat messages · /);
  assert.match(transcriptFilename(100, 200), /^guild-chat-\d{8}-\d{6}-to-\d{8}-\d{6}\.txt$/);
});
