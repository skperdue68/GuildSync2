import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import express from 'express';
import {
  applyMafiaPermalinkTags,
  createMafiaPermalinkHandler,
  escapeHtml,
  MAFIA_META_END,
  MAFIA_META_START,
  mafiaPermalinkMeta,
  mafiaPermalinkTitle,
  parseMafiaPermalinkId,
  renderMafiaPermalinkPage,
  truncateUtf8
} from './mafia-permalink.js';

const directory = path.dirname(fileURLToPath(import.meta.url));
const template = fs.readFileSync(path.join(directory, 'mafia', 'index.html'), 'utf8');
const ORIGIN = 'https://mafia.perdues.me';
const TIMESTAMP = 1796687643;
const guildRow = {
  id: '1356',
  channel: 'guild',
  sender: 'EvaineFaye',
  message_text: 'yeah the trial reset is at midnight, bring your own potions',
  message_timestamp: TIMESTAMP,
  data_source: 'GuildSyncChatSession',
  uploaded_by: 'skperdue',
  received_at: '2026-12-07T21:14:06.000Z'
};
const officerRow = {
  ...guildRow,
  id: '1400',
  channel: 'officer',
  message_text: "the bid is 400k, don't go under it"
};

function fakeDb({rows = [], error = null} = {}) {
  const calls = [];
  return {
    calls,
    execute: async (sql, params) => {
      calls.push({sql, params});
      if (error) throw error;
      return [rows, []];
    }
  };
}

async function serve(db, overrides = {}) {
  const logs = [];
  const app = express();
  // Stand in for the real server: static assets come from the mafia directory
  // and socket.io serves its client, so an asset URL can be fetched for real.
  app.get('/socket.io/socket.io.js', (req, res) => res.type('application/javascript').send('/* socket.io client stub */'));
  app.use(express.static(path.join(directory, 'mafia'), {index: 'index.html'}));
  app.get('/m/:id', createMafiaPermalinkHandler({
    getDb: async () => db,
    loadTemplate: async () => template,
    origin: ORIGIN,
    log: (...args) => logs.push(args.join(' ')),
    ...overrides
  }));
  app.get('/{*splat}', (req, res) => res.type('html').send(template));

  const server = app.listen(0, '127.0.0.1');
  await new Promise(done => server.once('listening', done));

  return {
    base: `http://127.0.0.1:${server.address().port}`,
    logs,
    close: () => new Promise(done => server.close(done))
  };
}

test('only a numeric /m/<id> path is a permalink', () => {
  assert.equal(parseMafiaPermalinkId('/m/1356'), 1356);
  assert.equal(parseMafiaPermalinkId('/m/1356/'), 1356);
  assert.equal(parseMafiaPermalinkId('/m/1'), 1);
  assert.equal(parseMafiaPermalinkId('/m/0'), null);
  assert.equal(parseMafiaPermalinkId('/m/abc'), null);
  assert.equal(parseMafiaPermalinkId('/m/1356/edit'), null);
  assert.equal(parseMafiaPermalinkId('/m/1234567890123456'), null);
  assert.equal(parseMafiaPermalinkId('/'), null);
  assert.equal(parseMafiaPermalinkId(''), null);
});

test('metadata escapes HTML and stays inside the byte budget', () => {
  assert.equal(escapeHtml('<b title="x">&\'</b>'), '&lt;b title=&quot;x&quot;&gt;&amp;&#39;&lt;/b&gt;');
  assert.equal(truncateUtf8('  one\n two  '), 'one two');
  assert.equal(truncateUtf8('short'), 'short');

  const long = truncateUtf8('a'.repeat(1000));
  assert.ok(long.endsWith('…'));
  assert.ok(Buffer.byteLength(long, 'utf8') <= 300);

  // Multi-byte characters are never split in half.
  const emoji = truncateUtf8('😀'.repeat(400));
  assert.ok(emoji.endsWith('…'));
  assert.ok(Buffer.byteLength(emoji, 'utf8') <= 300);
  assert.doesNotMatch(emoji, /\uFFFD/);
});

test('a guild message names the sender and links to its own path', () => {
  const meta = mafiaPermalinkMeta(guildRow, {origin: ORIGIN});

  assert.equal(meta.title, 'EvaineFaye');
  assert.equal(meta.description, guildRow.message_text);
  assert.equal(meta.url, `${ORIGIN}/m/1356`);
  assert.equal(meta.channel, 'guild');
  assert.equal(meta.accent, '#3b82f6');
  assert.equal(meta.publishedAt, new Date(TIMESTAMP * 1000).toISOString());
});

test('officer chat is shareable and says which conversation it came from', () => {
  const meta = mafiaPermalinkMeta(officerRow, {origin: `${ORIGIN}/`});

  assert.equal(mafiaPermalinkTitle(officerRow), 'EvaineFaye · Officer chat');
  assert.equal(meta.channel, 'officer');
  assert.equal(meta.url, `${ORIGIN}/m/1400`);
  assert.equal(meta.accent, '#f59e0b');
});

test('the permalink page carries one set of tags and the archive markup', () => {
  const page = renderMafiaPermalinkPage(template, guildRow, {origin: ORIGIN});

  assert.match(page, new RegExp(MAFIA_META_START));
  assert.match(page, new RegExp(MAFIA_META_END));
  assert.match(page, /<title>EvaineFaye · Alphabet Mafia<\/title>/);
  assert.equal((page.match(/property="og:title"/g) || []).length, 1);
  assert.match(page, /property="og:title" content="EvaineFaye"/);
  assert.match(page, /property="og:site_name" content="Alphabet Mafia — Guild Chat"/);
  assert.match(page, /property="og:url" content="https:\/\/mafia\.perdues\.me\/m\/1356"/);
  assert.match(page, /property="og:type" content="article"/);
  assert.match(page, /property="og:pubdate" content="\d{4}-\d{2}-\d{2}T/);
  assert.match(page, /rel="canonical" href="https:\/\/mafia\.perdues\.me\/m\/1356"/);
  assert.match(page, /name="theme-color" content="#3b82f6"/);
  assert.match(page, /property="og:description" content="yeah the trial reset is at midnight, bring your own potions"/);
  assert.match(page, /id="chat-body"/);
  // Permalinks must retain the current archive asset and cache key, even when
  // a feature release advances that key.
  const appScript = template.match(/<script src="\/app\.js\?v=[^"?]+"><\/script>/)?.[0];
  assert.ok(appScript, 'the archive template must load its versioned application script');
  assert.ok(page.includes(appScript), 'the permalink must preserve the current application script');
  assert.equal((page.match(/<script src="\/app\.js\?v=/g) || []).length, 1);
});

test('the permalink page loads its assets from the site root, not from /m/', async t => {
  const db = fakeDb({rows: [guildRow]});
  const site = await serve(db);
  t.after(site.close);

  const pageURL = `${site.base}/m/1356`;
  const response = await fetch(pageURL);
  const body = await response.text();
  const assets = [...body.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map(match => match[1])
    .filter(url => !/^[a-z]+:/i.test(url) && !url.startsWith('//'));

  assert.ok(assets.length >= 4, `expected the stylesheet, embedded.js, socket.io and app.js; got ${assets.join(', ')}`);

  for (const asset of assets) {
    const resolved = new URL(asset, pageURL);
    assert.ok(
      !resolved.pathname.startsWith('/m/'),
      `${asset} resolves under /m/ and would return the HTML page instead of the asset`
    );

    const assetResponse = await fetch(resolved);
    assert.equal(assetResponse.status, 200, `${asset} should load`);
    const type = assetResponse.headers.get('content-type') || '';
    if (resolved.pathname.endsWith('.css')) assert.match(type, /text\/css/, `${asset} should be CSS`);
    if (resolved.pathname.endsWith('.js')) assert.match(type, /javascript/, `${asset} should be JavaScript`);
  }
});

test('the generic site tags are replaced rather than duplicated', () => {
  const page = renderMafiaPermalinkPage(template, guildRow, {origin: ORIGIN});

  assert.doesNotMatch(page, /property="og:title" content="Alphabet Mafia — Guild Chat"/);
  assert.doesNotMatch(page, /property="og:description" content="Read the Alphabet Mafia ESO guild chat archive\./);
  assert.match(page, /property="og:description" content="yeah the trial reset is at midnight/);
});

test('a template without the meta markers is refused', () => {
  assert.throws(
    () => applyMafiaPermalinkTags('<html><head><title>x</title></head></html>', '<meta>', 'x'),
    /permalink meta markers/
  );
});

test('/m/<id> answers with that message\'s Open Graph tags', async t => {
  const db = fakeDb({rows: [guildRow]});
  const site = await serve(db);
  t.after(site.close);

  const response = await fetch(`${site.base}/m/1356`);
  const body = await response.text();

  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') || '', /text\/html/);
  assert.match(response.headers.get('cache-control') || '', /max-age=300/);
  assert.deepEqual(db.calls[0].params, [1356]);
  assert.match(db.calls[0].sql, /FROM guildsync_guild_chat_messages/);
  assert.match(body, /property="og:title" content="EvaineFaye"/);
  assert.match(body, /property="og:description" content="yeah the trial reset is at midnight, bring your own potions"/);
  assert.match(body, /rel="canonical" href="https:\/\/mafia\.perdues\.me\/m\/1356"/);
  assert.match(body, /id="chat-body"/);
});

test('/m/<id> renders officer messages too', async t => {
  const db = fakeDb({rows: [officerRow]});
  const site = await serve(db);
  t.after(site.close);

  const response = await fetch(`${site.base}/m/1400`);
  const body = await response.text();

  assert.equal(response.status, 200);
  assert.match(body, /property="og:title" content="EvaineFaye · Officer chat"/);
  assert.match(body, /name="theme-color" content="#f59e0b"/);
});

test('an unknown id still opens the archive with the generic card', async t => {
  const db = fakeDb({rows: []});
  const site = await serve(db);
  t.after(site.close);

  const response = await fetch(`${site.base}/m/999999`);
  const body = await response.text();

  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control') || '', /no-cache/);
  assert.match(body, /property="og:title" content="Alphabet Mafia — Guild Chat"/);
  assert.doesNotMatch(body, /rel="canonical"/);
  assert.match(body, /id="chat-body"/);
});

test('a non-numeric path is left to the catch-all, without touching the database', async t => {
  const db = fakeDb({rows: [guildRow]});
  const site = await serve(db);
  t.after(site.close);

  const response = await fetch(`${site.base}/m/not-a-message`);
  const body = await response.text();

  assert.equal(response.status, 200);
  assert.equal(db.calls.length, 0);
  assert.match(body, /property="og:title" content="Alphabet Mafia — Guild Chat"/);
});

test('a database failure still serves the archive and is logged', async t => {
  const db = fakeDb({error: new Error('database down')});
  const site = await serve(db);
  t.after(site.close);

  const response = await fetch(`${site.base}/m/1356`);
  const body = await response.text();

  assert.equal(response.status, 200);
  assert.match(body, /property="og:title" content="Alphabet Mafia — Guild Chat"/);
  assert.ok(site.logs.some(line => line.includes('permalink failed')));
});

test('message text is escaped rather than injected into the head', async t => {
  const hostile = {...guildRow, message_text: '<script>alert("x")</script> & more'};
  const db = fakeDb({rows: [hostile]});
  const site = await serve(db);
  t.after(site.close);

  const response = await fetch(`${site.base}/m/1356`);
  const body = await response.text();

  assert.doesNotMatch(body, /<script>alert/);
  assert.match(body, /property="og:description" content="&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt; &amp; more"/);
});
