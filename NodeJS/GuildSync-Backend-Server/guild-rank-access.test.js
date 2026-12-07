import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GUILD_RANK_KEYS,
  guildRankAllows,
  guildRankForDiscordUser,
  guildRankOrder,
  guildVisibilityFor,
  guildVisibilitySettings,
  highestGuildRank,
  normalizeGuildRank,
  normalizeMinimumGuildRank
} from './guild-rank-access.js';

test('guild ranks accept singular, plural and known spelling aliases in order', () => {
  assert.deepEqual(GUILD_RANK_KEYS, ['gangster', 'associate', 'soldier', 'capo', 'caporegime', 'consigliere', 'kingpin']);
  for (const [value, key] of [
    ['Gangsters', 'gangster'], ['associates', 'associate'], ['Soldier', 'soldier'], ['Capos', 'capo'],
    ['Caporegiemes', 'caporegime'], ['Capo Regimes', 'caporegime'], ['consiglieri', 'consigliere'],
    ['Kingpins', 'kingpin']
  ]) assert.equal(normalizeGuildRank(value), key, value);
  assert.equal(normalizeGuildRank('Decorative'), '');
  assert.equal(normalizeMinimumGuildRank('Off'), 'everyone');
  assert.equal(normalizeMinimumGuildRank(''), 'everyone');
  assert.equal(normalizeMinimumGuildRank('Soldiers'), 'soldier');
});

test('a member meets a minimum only at that rank or higher', () => {
  assert.equal(guildRankAllows('', 'everyone'), true);
  assert.equal(guildRankAllows('', 'soldier'), false, 'no rank fails a configured minimum');
  assert.equal(guildRankAllows('soldier', 'soldier'), true);
  assert.equal(guildRankAllows('capo', 'soldier'), true);
  assert.equal(guildRankAllows('associate', 'soldier'), false);
  assert.equal(guildRankAllows('kingpin', 'consigliere'), true);
  assert.equal(guildRankAllows('soldier', 'nonsense'), false, 'an unknown minimum fails closed');
  assert.equal(highestGuildRank(['Associate', 'Capo', 'Unknown']), 'capo');
});

test('the highest linked roster rank or Discord rank role wins', async () => {
  const calls = [];
  const db = {
    async execute(sql, args) {
      calls.push([sql, args]);
      if (sql.includes('guildsync_roster_members')) return [[{ rank_name: 'Soldier' }, { rank_name: 'Capo' }]];
      if (sql.includes('discord_member_roles')) return [[{ role_name: 'Consigliere' }, { role_name: 'Decorative' }]];
      return [[]];
    }
  };
  assert.equal(await guildRankForDiscordUser(db, '42'), 'consigliere');
  assert.deepEqual(calls.map(call => call[1]), [['42'], ['42']]);
});

test('a missing source does not hide the other, and a missing link resolves to no rank', async () => {
  const rosterOnly = { execute: async sql => sql.includes('guildsync_roster_members') ? [[{ rank_name: 'Associate' }]] : Promise.reject(Error('no roles')) };
  assert.equal(await guildRankForDiscordUser(rosterOnly, '7'), 'associate');
  const none = { execute: async () => [[]] };
  assert.equal(await guildRankForDiscordUser(none, '7'), '');
  assert.equal(await guildRankForDiscordUser(none, ''), '');
});

test('rank lookup failures are logged instead of looking like an unranked member', async () => {
  const messages = [];
  const rosterOnly = { execute: async sql => sql.includes('guildsync_roster_members') ? [[{ rank_name: 'Associate' }]] : Promise.reject(Error('no role table')) };
  assert.equal(await guildRankForDiscordUser(rosterOnly, '7', { log: message => messages.push(message) }), 'associate');
  assert.deepEqual(messages, ['Discord rank role lookup failed: no role table']);

  const down = { execute: async () => { throw Error('database unavailable'); } };
  assert.equal(await guildRankForDiscordUser(down, '7', { log: message => messages.push(message) }), '');
  assert.equal(messages.length, 3);
  assert.match(messages[1], /Guild roster rank lookup failed: database unavailable/);
  assert.match(messages[2], /Discord rank role lookup failed: database unavailable/);
});

test('the two visibility gates are independent live settings', async () => {
  const db = { execute: async sql => sql.includes('guildsync_roster_members') ? [[{ rank_name: 'Soldier' }]] : [[]] };
  const settings = guildVisibilitySettings({
    GUILDSYNC_GUILD_CHAT_MIN_RANK: 'Soldiers',
    GUILDSYNC_BANKING_OTHER_MIN_RANK: 'everyone'
  });
  assert.equal(settings.guildChatMinimum, 'soldier');
  assert.equal(settings.bankingOtherMinimum, 'everyone');

  const soldier = await guildVisibilityFor(db, '1', {
    GUILDSYNC_GUILD_CHAT_MIN_RANK: 'soldier',
    GUILDSYNC_BANKING_OTHER_MIN_RANK: 'capo'
  });
  assert.equal(soldier.guild_chat, true);
  assert.equal(soldier.banking_other, false);

  const officer = await guildVisibilityFor({ execute: async () => [[{ rank_name: 'Capo' }]] }, '2', {
    GUILDSYNC_GUILD_CHAT_MIN_RANK: 'soldier',
    GUILDSYNC_BANKING_OTHER_MIN_RANK: 'capo'
  });
  assert.equal(officer.guild_chat, true);
  assert.equal(officer.banking_other, true);

  const unranked = await guildVisibilityFor({ execute: async () => [[]] }, '3', {
    GUILDSYNC_GUILD_CHAT_MIN_RANK: 'soldier',
    GUILDSYNC_BANKING_OTHER_MIN_RANK: 'capo'
  });
  assert.equal(unranked.guild_chat, false);
  assert.equal(unranked.banking_other, false);

  const open = await guildVisibilityFor({ execute: async () => [[]] }, '3', {});
  assert.equal(open.guild_chat, true);
  assert.equal(open.banking_other, true);
});
