import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import express from 'express';
import jwt from 'jsonwebtoken';
import {DatabaseSync} from 'node:sqlite';
import {createRoleViews,roleViewSessionKey} from './role-view.js';
import {createUserSwitches} from './user-switch.js';
import {createSystemAdminAccess,SYSTEM_ADMIN_IDS_SETTING} from './system-admin-access.js';

// Runs the production session route, bearer reader, verifier and capability helper
// against a real signed JWT and real account rows, without opening MariaDB.
test('/api/auth/session reports system_admin for a real allowlisted admin session', async t => {
 const source=readFileSync(new URL('./guildsync-backend-server.js',import.meta.url),'utf8');
 const slice=(start,end)=>{const from=source.indexOf(start),to=source.indexOf(end,from);if(from<0||to<0)throw Error(`Could not slice ${start}`);return source.slice(from,to);};
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE guildsync_login_sessions (session_id TEXT, discord_user_id TEXT);
  CREATE TABLE guildsync_users (discord_user_id TEXT, allowed INTEGER, role TEXT, requested_at TEXT, username TEXT, global_name TEXT, guild_member_name TEXT, avatar TEXT, email TEXT, revoked_at TEXT);
  INSERT INTO guildsync_login_sessions VALUES ('admin-session','500'),('unlisted-session','600'),('viewer-session','700');
  INSERT INTO guildsync_users (discord_user_id,allowed,role,requested_at) VALUES
   ('500',1,'admin','2020-01-01T00:00:00.000Z'),
   ('600',1,'admin','2020-01-01T00:00:00.000Z'),
   ('700',1,'viewer','2020-01-01T00:00:00.000Z');`);
 const loginDB={async execute(sql,params=[]){return [db.prepare(sql).all(...params)];}};
 const roleViews=createRoleViews(loginDB),secret='test-session-secret';
 const visibility={guild_chat:true,banking_other:true};
 const systemAdminAccess=createSystemAdminAccess({loginDB,env:{[SYSTEM_ADMIN_IDS_SETTING]:'500'},roleViews});
 const app=express();
 const context=vm.createContext({
  app,jwt,GUILDSYNC_JWT_SECRET:secret,loginDB,roleViews,roleViewSessionKey,
  userSwitches:createUserSwitches(loginDB),io:{sockets:{sockets:new Map()}},systemAdminAccess,
  resolveGuildVisibility:async()=>visibility,
  SYSTEM_ADMIN_REQUIRED:'System administrator access is required to view system diagnostics.'
 });
 vm.runInContext([
  slice('function getBearerToken(','\nconst SYSTEM_ADMIN_REQUIRED'),
  slice('const systemAdminCapability =','\nasync function authorizeSystemAdminSocket'),
  slice('async function verifyGuildSyncSession(','\nfunction getBearerToken('),
  slice("app.get('/api/auth/session'","app.post('/api/auth/logout'")
 ].join('\n'),context);
 const server=app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 t.after(()=>{server.closeAllConnections();server.close();db.close();});
 const base=`http://127.0.0.1:${server.address().port}`;
 const session=async(sessionId,userId,role)=>{
  const token=jwt.sign({sub:userId,jti:sessionId,role},secret,{issuer:'guildsync-auth-server',audience:'guildsync-desktop'});
  const response=await fetch(base+'/api/auth/session',{headers:{Authorization:`Bearer ${token}`}});
  return {status:response.status,body:await response.json()};
 };
 const allowed=await session('admin-session','500','admin');
 assert.equal(allowed.status,200);
 assert.deepEqual(allowed.body.guild_visibility,visibility,'the session must carry the visibility gate');
 assert.equal(allowed.body.user.system_admin,true,'an allowlisted admin must report system_admin');
 assert.equal(allowed.body.user.role,'admin');
 const unlisted=await session('unlisted-session','600','admin');
 assert.equal(unlisted.status,200);
 assert.equal(unlisted.body.user.system_admin,false,'an unlisted admin must not report system access');
 const viewer=await session('viewer-session','700','viewer');
 assert.equal(viewer.status,200);
 assert.equal(viewer.body.user.system_admin,false);
});
