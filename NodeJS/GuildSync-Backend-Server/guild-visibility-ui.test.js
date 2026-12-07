import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const clients = ['./web/src/main.js', '../../GO/GuildSync-Frontend-Client/frontend/src/main.js'];
const tabs = [
  { id: 'discord-members' }, { id: 'eso-members' }, { id: 'guild-chat' },
  { id: 'more' }, { id: 'settings' }, { id: 'admin' }
];

function extract(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `missing ${name}`);
  const end = source.indexOf('\n}\n', start);
  return source.slice(start, end + 2);
}

for (const path of clients) {
  const source = fs.readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

  test(`${path}: the Guild Chat tab is removed from the visible list when gated`, () => {
    const ctx = vm.createContext({ GUILDSYNC_TABS: tabs, guildVisibility: { guild_chat: true, banking_other: true } });
    vm.runInContext(`${extract(source, 'getVisibleGuildSyncTabs')}\n${extract(source, 'isBankingOtherVisible')}`, ctx);
    assert.equal(vm.runInContext('getVisibleGuildSyncTabs().length', ctx), 6);
    assert.equal(vm.runInContext('isBankingOtherVisible()', ctx), true);
    ctx.guildVisibility = { guild_chat: false, banking_other: false };
    assert.deepEqual(
      vm.runInContext('getVisibleGuildSyncTabs().map(tab => tab.id)', ctx),
      ['discord-members', 'eso-members', 'more', 'settings', 'admin']
    );
    assert.equal(vm.runInContext('isBankingOtherVisible()', ctx), false);
  });

  test(`${path}: tabs, content and navigation all use the gated list`, () => {
    assert.match(source, /function renderGuildSyncTabs\(\) \{\n  return getVisibleGuildSyncTabs\(\)/);
    assert.match(source, /const visibleTabs = getVisibleGuildSyncTabs\(\);/);
    assert.match(source, /const activeTab = visibleTabs\.find/);
    assert.match(source, /if \(!getVisibleGuildSyncTabs\(\)\.some\(tab => tab\.id === nextTab\)/);
  });

  test(`${path}: the Other banking card is conditional and cannot be opened while hidden`, () => {
    assert.match(source, /\$\{isBankingOtherVisible\(\) \? renderBankSectionCard\('other'/);
    assert.match(source, /if \(!isBankingOtherVisible\(\) && bankingActiveSection === 'other'\) bankingActiveSection = 'biweekly';/);
    assert.match(source, /if \(requestedSection === 'other' && !isBankingOtherVisible\(\)\) return;/);
    assert.match(source, /if \(!isBankingOtherVisible\(\)\) \{\n    if \(bankingActiveSection === 'other'\)/);
  });

  test(`${path}: the session gate is applied before the first render`, () => {
    assert.match(source, /if \(guildSyncSession\?\.guild_visibility\) applyGuildVisibility\(guildSyncSession\.guild_visibility\);/);
  });

  test(`${path}: the client applies the server's visibility pushes`, () => {
    assert.match(source, /onCurrentSocket\('guildsync:guild-visibility',payload=>\{if\(socket===connectedSocket\)applyGuildVisibility\(payload\);\}\);/);
    assert.match(source, /guildVisibility = \{ \.\.\.GUILD_VISIBILITY_DEFAULTS \};/);
  });
}

test('web and desktop keep the shared admin panel in step for rank labels and groups', () => {
  const web = fs.readFileSync(new URL('./web/src/admin-configuration.js', import.meta.url), 'utf8');
  const desktop = fs.readFileSync(new URL('../../GO/GuildSync-Frontend-Client/frontend/src/admin-configuration.js', import.meta.url), 'utf8');
  assert.equal(web, desktop);
  assert.match(web, /everyone:'Everyone \(no restriction\)'/);
  for (const label of ['Gangster', 'Associate', 'Soldier', 'Capo', 'Caporegime', 'Consigliere', 'Kingpin']) {
    assert.match(web, new RegExp(`${label.toLowerCase()}:\\s*'${label}'`));
  }
  assert.match(web, /'Access and visibility':'Chooses which guild ranks/);
});
