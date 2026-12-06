import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// The app modules are plain .js without a package "type", so load the two files
// together as one module the way the other frontend tests do.
const manualBrowser = await readFile(new URL('./manual-browser.js', import.meta.url), 'utf8');
const helpSource = (await readFile(new URL('./help-source.js', import.meta.url), 'utf8'))
  .replace("import {manualBrowserURL} from './manual-browser.js';", '');
const {loadOnlineManualURL} = await import(
  `data:text/javascript;base64,${Buffer.from(`${manualBrowser}\n${helpSource}`).toString('base64')}`
);

const json = (body, ok = true) => ({ok, json: async () => body});

test('the online setting returns the configured server manual', async () => {
  const calls = [];
  const url = await loadOnlineManualURL('https://guild.example/socket', {
    fetchImpl: async (endpoint, options) => {
      calls.push([endpoint, options]);
      return json({ok: true, source: 'online'});
    }
  });
  assert.equal(url, 'https://guild.example/manual/index.html');
  assert.equal(calls[0][0], 'https://guild.example/api/desktop-help');
  assert.equal(calls[0][1].cache, 'no-store');
});

test('every other answer keeps the bundled manual', async () => {
  const call = (serverURL, response, extra = {}) =>
    loadOnlineManualURL(serverURL, {fetchImpl: async () => response, ...extra});
  assert.equal(await call('https://guild.example', json({ok: true, source: 'bundled'})), null);
  assert.equal(await call('https://guild.example', json({ok: true, source: 'elsewhere'})), null);
  assert.equal(await call('https://guild.example', json({ok: true, source: 'online'}, false)), null);
  assert.equal(await call('https://guild.example', null), null);
});

test('an unusable server address never reaches the network', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return json({ok: true, source: 'online'}); };
  for (const serverURL of ['', 'not a url', 'javascript:alert(1)', 'file:///tmp/help.html', 'https://name:password@guild.example']) {
    assert.equal(await loadOnlineManualURL(serverURL, {fetchImpl}), null, serverURL);
  }
  assert.equal(calls, 0);
});

test('a slow server falls back to the bundled manual', async () => {
  const never = () => new Promise(() => {});
  assert.equal(await loadOnlineManualURL('https://guild.example', {fetchImpl: never, timeoutMs: 20}), null);
});
