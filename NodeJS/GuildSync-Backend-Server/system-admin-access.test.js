import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createSystemAdminAccess, parseSystemAdminIds, SYSTEM_ADMIN_IDS_SETTING} from './system-admin-access.js';
import {canPerformGuildSyncEvent} from './role-permissions.js';

const env = ids => ({ [SYSTEM_ADMIN_IDS_SETTING]: ids });
const loginDB = (role = 'admin', allowed = 1) => ({ execute: async () => [[{ role, allowed }]] });

test('allowlist parsing keeps valid Discord ids and reports invalid entries', () => {
 assert.deepEqual(parseSystemAdminIds(env('123, 456\n789')), { ids: ['123', '456', '789'], invalid: [] });
 assert.deepEqual(parseSystemAdminIds(env('abc,123,not-an-id')), { ids: ['123'], invalid: ['abc', 'not-an-id'] });
 assert.deepEqual(parseSystemAdminIds({}), { ids: [], invalid: [] });
});

test('access fails closed when no system administrators are configured', async () => {
 const access = createSystemAdminAccess({ loginDB: loginDB(), env: {} });
 assert.equal(access.configured, false);
 await assert.rejects(access.authorize({ userId: '123' }), /not configured/);
});

test('an allowed admin account is accepted and its current role is re-read', async () => {
 const access = createSystemAdminAccess({ loginDB: loginDB('admin', 1), env: env('123') });
 assert.deepEqual(await access.authorize({ userId: '123', roleViewId: 'session' }), { userId: '123', role: 'admin', actualRole: 'admin' });
});

test('guild administrators who are not listed, or listed non-admins, are rejected', async () => {
 const unlisted = createSystemAdminAccess({ loginDB: loginDB('admin', 1), env: env('999') });
 await assert.rejects(unlisted.authorize({ userId: '123' }), /System administrator access/);
 const listedButViewer = createSystemAdminAccess({ loginDB: loginDB('viewer', 1), env: env('123') });
 await assert.rejects(listedButViewer.authorize({ userId: '123' }), /System administrator access/);
 const listedButPending = createSystemAdminAccess({ loginDB: loginDB('admin', 0), env: env('123') });
 await assert.rejects(listedButPending.authorize({ userId: '123' }), /System administrator access/);
});

test('switched accounts and non-admin role previews never receive system access', async () => {
 const access = createSystemAdminAccess({ loginDB: loginDB('admin', 1), env: env('123'), roleViews: { effective: () => 'user' } });
 await assert.rejects(access.authorize({ userId: '123', switched: true }), /another account/);
 await assert.rejects(access.authorize({ userId: '123', roleViewId: 'viewer-session' }), /System administrator access/);
});

test('the shared role policy keeps every diagnostics event out of viewer and editor reach', () => {
 const events = ['guildsync:request-system-logs', 'guildsync:request-system-log', 'guildsync:request-system-log-statistics', 'guildsync:request-system-log-series',
  'guildsync:request-system-log-filters', 'guildsync:request-system-log-export', 'guildsync:subscribe-system-logs', 'guildsync:unsubscribe-system-logs',
  'guildsync:request-system-health', 'guildsync:request-system-health-history', 'guildsync:request-system-health-summary', 'guildsync:request-system-health-service',
  'guildsync:request-system-health-instances', 'guildsync:request-system-health-transitions', 'guildsync:request-system-health-events',
  'guildsync:subscribe-system-health', 'guildsync:unsubscribe-system-health'];
 for (const event of events) {
  assert.equal(canPerformGuildSyncEvent('viewer', event), false, event);
  assert.equal(canPerformGuildSyncEvent('user', event), false, event);
  assert.equal(canPerformGuildSyncEvent('admin', event), true, event);
 }
});

test('the capability flag is true only for an allowlisted admin in its own account', async () => {
 const db = new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE guildsync_users (discord_user_id TEXT, allowed INTEGER, role TEXT);
  INSERT INTO guildsync_users VALUES ('500',1,'admin'),('600',1,'admin'),('700',1,'viewer'),('800',0,'admin');`);
 const realDB = { execute: async (sql, params = []) => [db.prepare(sql).all(...params)] };
 try {
  const access = createSystemAdminAccess({ loginDB: realDB, env: env('500') });
  assert.equal(await access.capability({ sub: '500', role: 'admin' }), true, 'the allowlisted admin is offered diagnostics');
  assert.equal(await access.capability({ sub: '600', role: 'admin' }), false, 'an unlisted admin is refused');
  assert.equal(await access.capability({ sub: '700', role: 'viewer' }), false, 'a listed viewer is refused');
  assert.equal(await access.capability({ sub: '800', role: 'admin' }), false, 'a pending account is refused');
  assert.equal(await access.capability({ sub: '500', role: 'admin', user_switch: { active: true } }), false, 'acting as another account is refused');
  assert.equal(await access.capability({ sub: '500', role: 'user' }), false, 'a role preview below admin is refused');
  assert.equal(await access.capability(null), false);
  assert.equal(await createSystemAdminAccess({ loginDB: realDB, env: {} }).capability({ sub: '500', role: 'admin' }), false, 'an empty allowlist refuses even an admin');
  assert.equal(await createSystemAdminAccess({ loginDB: { execute: async () => { throw Error('database offline'); } }, env: env('500') }).capability({ sub: '500', role: 'admin' }), false, 'a database failure is not reported as access');
 } finally {
  db.close();
 }
});

test('stale claims cannot widen access and database errors deny it', async () => {
 const access = createSystemAdminAccess({ loginDB: loginDB('admin', 1), env: env('123') });
 await assert.rejects(access.authorize({ userId: '123', claims: { sub: '999', role: 'admin' } }), /System administrator access/);
 await assert.rejects(access.authorize({ userId: '123', claims: { sub: '123', role: 'admin', user_switch: { active: true } } }), /System administrator access/);
 const unavailable = createSystemAdminAccess({ loginDB: { execute: async () => { throw Error('database offline'); } }, env: env('123') });
 await assert.rejects(unavailable.authorize({ userId: '123' }), /could not be verified/);
});
