import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {configurationCatalog, createConfigurationService} from './admin-configuration.js';

test('Guild Chat and Other deposits are separate live rank gates', async () => {
  const keys = ['GUILDSYNC_GUILD_CHAT_MIN_RANK', 'GUILDSYNC_BANKING_OTHER_MIN_RANK'];
  for (const key of keys) {
    const item = configurationCatalog.find(setting => setting.key === key);
    assert.ok(item, key);
    assert.equal(item.owner, 'backend');
    assert.equal(item.group, 'Access and visibility');
    assert.equal(item.type, 'select');
    assert.equal(item.defaultValue, 'everyone');
    assert.deepEqual(
      item.options,
      ['everyone', 'gangster', 'associate', 'soldier', 'capo', 'caporegime', 'consigliere', 'kingpin']
    );
    assert.ok(item.help.length > 80);
  }

  const env = {};
  const service = createConfigurationService(memoryDB(), { env });
  await service.initialize();
  await service.save({
    revision: 0,
    changes: { GUILDSYNC_GUILD_CHAT_MIN_RANK: 'soldier', GUILDSYNC_BANKING_OTHER_MIN_RANK: 'capo' }
  });
  assert.equal(env.GUILDSYNC_GUILD_CHAT_MIN_RANK, 'soldier');
  assert.equal(env.GUILDSYNC_BANKING_OTHER_MIN_RANK, 'capo');
  await assert.rejects(service.save({ revision: 1, changes: { GUILDSYNC_GUILD_CHAT_MIN_RANK: 'officer' } }), /Invalid/);
});

test('the session and desktop login carry the gate before the first render', () => {
  const server = fs.readFileSync(new URL('./guildsync-backend-server.js', import.meta.url), 'utf8');
  assert.match(server, /guild_visibility: await resolveGuildVisibility\(claims\.sub\)/);
  assert.match(server, /guild_visibility: await resolveGuildVisibility\(guildSyncUser\.discord_user_id\)/);
  assert.match(server, /guildVisibilityFor\(applicationDB, discordUserId, process\.env, \{log: message => Log\.warn\(message\)\}\)/);
});

function memoryDB() {
  let value = null;
  return {
    async getConnection() { return this; },
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql, args) {
      if (sql.startsWith('SELECT')) return [value ? [{ value }] : []];
      if (sql.startsWith('INSERT')) { if (args.length === 2) value = args[1]; else value ||= '{"revision":0,"overrides":{},"botDefaults":{}}'; }
      return [{}];
    }
  };
}
