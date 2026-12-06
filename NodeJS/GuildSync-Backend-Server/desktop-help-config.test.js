import test from 'node:test';
import assert from 'node:assert/strict';
import { configurationCatalog } from './admin-configuration.js';
import {
  DEFAULT_DESKTOP_HELP_SOURCE,
  desktopHelpSource,
  normalizeDesktopHelpSource,
  registerDesktopHelpRoute
} from './desktop-help-config.js';

test('the desktop help source is a backend administrator setting defaulting to bundled', () => {
  const setting = configurationCatalog.find((item) => item.key === 'GUILDSYNC_DESKTOP_HELP_SOURCE');
  assert.ok(setting, 'the desktop help source is missing from Administrator Configuration');
  assert.equal(setting.owner, 'backend');
  assert.equal(setting.group, 'Desktop client');
  assert.equal(setting.type, 'select');
  assert.equal(setting.defaultValue, 'bundled');
  assert.deepEqual(setting.options, ['bundled', 'online']);
  assert.ok(setting.help.length > 40, 'the setting needs help text that explains both sources');
  assert.equal(normalizeDesktopHelpSource(' Online '), 'online');
  assert.equal(normalizeDesktopHelpSource('elsewhere'), DEFAULT_DESKTOP_HELP_SOURCE);
  assert.equal(normalizeDesktopHelpSource(undefined), 'bundled');
  assert.equal(desktopHelpSource({ settings: [{ key: 'GUILDSYNC_DESKTOP_HELP_SOURCE', value: 'online' }] }), 'online');
  assert.equal(desktopHelpSource({ settings: [] }), 'bundled');
});

test('the help endpoint reports the configured source, is uncached and falls back when configuration is unavailable', () => {
  const routes = new Map();
  registerDesktopHelpRoute({ get: (path, handler) => routes.set(path, handler) }, {
    getConfiguration: () => ({ settings: [{ key: 'GUILDSYNC_DESKTOP_HELP_SOURCE', value: 'online' }] })
  });
  const response = { headers: {}, set(name, value) { this.headers[name] = value; }, json(body) { this.body = body; } };
  routes.get('/api/desktop-help')({}, response);
  assert.deepEqual(response.body, { ok: true, source: 'online' });
  assert.equal(response.headers['Cache-Control'], 'no-store');

  const broken = { headers: {}, set() {}, json(body) { this.body = body; } };
  registerDesktopHelpRoute({ get: (path, handler) => handler({}, broken) }, {
    getConfiguration: () => { throw Error('configuration is not ready'); }
  });
  assert.deepEqual(broken.body, { ok: true, source: 'bundled' });
});
