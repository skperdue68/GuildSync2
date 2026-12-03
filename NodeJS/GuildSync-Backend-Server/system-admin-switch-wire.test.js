import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {Server} from 'socket.io';
import jwt from 'jsonwebtoken';
import {createUserSwitches,registerUserSwitchGuard,registerUserSwitchSocket} from './user-switch.js';
import {createRoleViews,roleViewSessionKey} from './role-view.js';
import {createSystemAdminAccess} from './system-admin-access.js';
const requireBot=createRequire(new URL('../GuildSync-Discord-Bot/package.json',import.meta.url));
const {io:connect}=requireBot('socket.io-client');

test('a real switch session loses system diagnostics while acting as another account and regains them on return',async()=>{
 const users=new Map([['1',{discord_user_id:'1',username:'Admin',allowed:1,role:'admin'}],['2',{discord_user_id:'2',username:'Viewer',allowed:1,role:'viewer'}]]);
 const sessions=new Map([['login-1','1']]);
 const db={execute:async(sql,args=[])=>{
  if(sql.startsWith('INSERT INTO guildsync_user_switch_audit'))return [{}];
  if(sql.includes('JOIN guildsync_users AS users')){const user=users.get(args[1]);return [sessions.get(args[0])===args[1]&&user?.allowed===1?[{role:user.role}]:[]];}
  if(sql.includes('WHERE discord_user_id = ?'))return [[users.get(args[0])].filter(Boolean)];
  return [[...users.values()].filter(user=>user.allowed===1)];
 }};
 const http=createServer(),io=new Server(http),secret='test-system-admin-switch-secret';
 const userSwitches=createUserSwitches(db),roleViews=createRoleViews(db);
 const systemAdminAccess=createSystemAdminAccess({loginDB:db,env:{GUILDSYNC_SYSTEM_ADMIN_IDS:'1'},roleViews});
 const source=readFileSync(new URL('./guildsync-backend-server.js',import.meta.url),'utf8');
 const verifierStart=source.indexOf('async function verifyGuildSyncSession('),verifierEnd=source.indexOf('\nfunction getBearerToken',verifierStart);
 const adminStart=source.indexOf('async function authorizeSystemAdminSocket('),adminEnd=source.indexOf('\nasync function requireSystemAdminUser',adminStart);
 const context=vm.createContext({jwt,GUILDSYNC_JWT_SECRET:secret,loginDB:db,io,roleViews,roleViewSessionKey,userSwitches,systemAdminAccess,
  SYSTEM_ADMIN_REQUIRED:'System administrator access is required to view system diagnostics.'});
 vm.runInContext(source.slice(verifierStart,verifierEnd),context);
 vm.runInContext(source.slice(adminStart,adminEnd),context);
 const profile=claims=>({discord_user_id:claims.sub,role:claims.role,actual_role:claims.actual_role,user_switch:claims.user_switch});
 io.use(async(socket,next)=>{try{
  const claims=await context.verifyGuildSyncSession(socket.handshake.auth.token);
  Object.assign(socket,{guildSyncAuthenticated:true,guildSyncAuthType:'GuildSync user',guildSyncToken:socket.handshake.auth.token,
   guildSyncActorId:claims.actor_sub,guildSyncSessionId:claims.jti,guildSyncRoleViewId:roleViewSessionKey(claims),guildSyncUser:profile(claims)});
  next();
 }catch(error){next(error);}});
 io.on('connection',socket=>{
  registerUserSwitchGuard(socket,{verify:()=>context.verifyGuildSyncSession(socket.handshake.auth.token),
   onIdentityChange:async()=>socket.emit('guildsync:user-switch-changed',{user:profile(await context.verifyGuildSyncSession(socket.handshake.auth.token))}),
   recordOperation:event=>userSwitches.recordOperation(socket,event)});
  registerUserSwitchSocket(socket,userSwitches,{clearRoleView:key=>roleViews.clear(key),
   afterChange:async()=>profile(await context.verifyGuildSyncSession(socket.handshake.auth.token))});
  socket.on('guildsync:request-system-health-summary',async(_payload,ack)=>{
   try{await context.authorizeSystemAdminSocket(socket);ack({ok:true});}
   catch(error){ack({ok:false,message:error.message});}
  });
 });
 await new Promise(resolve=>http.listen(0,'127.0.0.1',resolve));
 const token=jwt.sign({sub:'1',jti:'login-1',username:'Admin'},secret,{issuer:'guildsync-auth-server',audience:'guildsync-desktop'});
 const client=connect(`http://127.0.0.1:${http.address().port}`,{auth:{token},autoConnect:false,reconnection:false});
 const ready=()=>new Promise((resolve,reject)=>{client.once('connect',resolve);client.once('connect_error',reject);client.connect();});
 const request=(event,payload={})=>new Promise((resolve,reject)=>client.timeout(3000).emit(event,payload,(error,response)=>error?reject(error):resolve(response)));
 const reconnect=async()=>{client.disconnect();await ready();};
 try{
  await ready();
  assert.equal((await request('guildsync:request-system-health-summary')).ok,true,'the allowlisted admin keeps diagnostics');
  const switched=await request('guildsync:set-user-switch',{discord_user_id:'2'});
  assert.equal(switched.user.discord_user_id,'2');
  await reconnect();
  const whileSwitched=await request('guildsync:request-system-health-summary');
  assert.equal(whileSwitched.ok,false,'acting as another account must lose diagnostics');
  assert.match(whileSwitched.message,/another account/);
  assert.equal((await request('guildsync:set-user-switch',{discord_user_id:null})).ok,true);
  await reconnect();
  assert.equal((await request('guildsync:request-system-health-summary')).ok,true,'returning to the allowlisted account restores diagnostics');
 }finally{
  client.disconnect();
  await io.close();
  if(http.listening)await new Promise(resolve=>http.close(resolve));
 }
});
