import test from 'node:test';
import assert from 'node:assert/strict';
import {createSmartChatMsgCapability,registerSmartChatMsgCapabilitySocket,registerSmartChatMsgCapabilityRoutes} from './smartchatmsg-capability.js';

const claims={sub:'123',role:'user'};
const enabled={GUILDSYNC_SMARTCHATMSG_ENABLED:'true',GUILDSYNC_SMARTCHATMSG_API_URL:'https://scm.example',GUILDSYNC_SMARTCHATMSG_SERVICE_TOKEN:'test-only-service-token-0123456789'};
function setup(env={...enabled},fetchImpl) {
 let dbCalls=0,requests=[];
 const db={execute:async(_sql,params)=>{dbCalls++;assert.deepEqual(params,['eso_guild_id']);return [[{value:'761817'}]];}};
 const service=createSmartChatMsgCapability({db,env,fetchImpl:fetchImpl||(async(url,options)=>{
   requests.push({url:String(url),options});return new Response(null,{status:options.headers?.Authorization?404:401,headers:options.headers?.Authorization?{'content-type':'application/json'}:{'www-authenticate':'Bearer realm="integration"'}});
 })});
 return {service,env,requests,get dbCalls(){return dbCalls;}};
}
test('disabled capability does no guild lookup or remote request',async()=>{
 const s=setup({});const c=await s.service.get(claims);
 assert.equal(c.enabled,false);assert.equal(c.available,false);assert.equal(s.dbCalls,0);assert.equal(s.requests.length,0);
});
test('capability uses the bound ESO ID and HEAD authentication checks without exposing service secrets',async()=>{
 const s=setup();const c=await s.service.get({...claims,guildId:'wrong'});
 assert.equal(c.available,true);assert.equal(c.guildId,'761817');assert.equal(c.userId,'123');
 assert.equal(s.requests.length,2);assert.ok(s.requests.every(r=>r.options.method==='HEAD'&&r.url.includes('guildId=761817')&&r.options.redirect==='manual'));
 assert.equal(JSON.stringify(c).includes(enabled.GUILDSYNC_SMARTCHATMSG_SERVICE_TOKEN),false);
 await s.service.get(claims);assert.equal(s.requests.length,2,'remote checks are cached briefly');
});
test('unprotected, unauthorized, disabled, redirected and unavailable APIs fail closed',async()=>{
 for(const status of [200,301,403,503]) {
  const s=setup({...enabled},async()=>new Response(null,{status}));assert.equal((await s.service.get(claims)).available,false);
 }
 const denied=setup({...enabled},async(_url,o)=>new Response(null,{status:o.headers?.Authorization?403:401,headers:{'www-authenticate':'Bearer'}}));
 assert.equal((await denied.service.get(claims)).available,false);
 const failed=setup({...enabled},async()=>{throw Error('secret should not escape');});
 assert.equal(JSON.stringify(await failed.service.get(claims)).includes('secret should not escape'),false);
});
test('configuration disable cancels in-flight work and an old reply cannot restore capability',async()=>{
 let resolve;const s=setup({...enabled},()=>new Promise(r=>resolve=r));
 const pending=s.service.get(claims);await new Promise(r=>setImmediate(r));
 s.env.GUILDSYNC_SMARTCHATMSG_ENABLED='false';s.service.invalidate();
 resolve(new Response(null,{status:401,headers:{'www-authenticate':'Bearer'}}));
 assert.equal((await pending).available,false);assert.equal((await s.service.get(claims)).enabled,false);
});
test('unknown guild binding, insecure URL, missing credentials and account preview never grant access',async()=>{
 for(const changes of [{GUILDSYNC_SMARTCHATMSG_API_URL:'http://external.example'},{GUILDSYNC_SMARTCHATMSG_SERVICE_TOKEN:''}]){
  const s=setup({...enabled,...changes});assert.equal((await s.service.get(claims)).available,false);assert.equal(s.requests.length,0);
 }
 const s=setup();assert.equal((await s.service.get({...claims,user_switch:{active:true}})).available,false);assert.equal(s.requests.length,0);
 const unknown=createSmartChatMsgCapability({db:{execute:async()=>[[]]},env:{...enabled},fetchImpl:async()=>{throw Error('must not call');}});
 assert.equal((await unknown.get(claims)).available,false);
});
test('socket identity is authenticated and rechecked after probe; payload guild identity is ignored',async()=>{
 const s=setup(),handlers={};let identity=claims;
 const socket={guildSyncAuthenticated:true,guildSyncAuthType:'GuildSync user',guildSyncToken:'session',on:(e,f)=>handlers[e]=f};
 registerSmartChatMsgCapabilitySocket(socket,s.service,{verify:async token=>{assert.equal(token,'session');return identity;}});
 let response;await handlers['guildsync:request-smartchatmsg-capability']({guildId:'999'},r=>response=r);
 assert.equal(response.capability.guildId,'761817');
 socket.guildSyncAuthenticated=false;await handlers['guildsync:request-smartchatmsg-capability']({},r=>response=r);assert.equal(response.ok,false);
 socket.guildSyncAuthenticated=true;identity={...claims,user_switch:{active:true}};
 await handlers['guildsync:request-smartchatmsg-capability']({},r=>response=r);assert.equal(response.capability.available,false);
});

test('revocation or identity change during final authorization cannot return a stale grant',async()=>{
 for(const revoke of [false,true]){
  const s=setup(),handlers={};let checks=0;
  const socket={guildSyncAuthenticated:true,guildSyncAuthType:'GuildSync user',guildSyncToken:'session',on:(event,fn)=>handlers[event]=fn};
  registerSmartChatMsgCapabilitySocket(socket,s.service,{verify:async()=>{checks++;if(checks===2){if(revoke)s.service.invalidate();else return {...claims,role:'pending'};}return claims;}});
  let result;await handlers['guildsync:request-smartchatmsg-capability']({},r=>result=r);assert.equal(result.ok,false);
 }
});
test('database outage never probes remote API',async()=>{
 let requests=0;const service=createSmartChatMsgCapability({env:enabled,db:{execute:async()=>{throw Error('DB down');}},fetchImpl:async()=>{requests++;}});
 assert.equal((await service.get(claims)).available,false);assert.equal(requests,0);
});

test('native HTTP capability requires current approved authentication and prevents caching',async()=>{
 for(const authorized of [false,true]){
  const s=setup();let handler;registerSmartChatMsgCapabilityRoutes({get:(path,fn)=>{assert.equal(path,'/api/guildsync/smartchatmsg/capability');handler=fn;}},s.service,{getToken:req=>req.token,verify:async()=>claims});
  let result,status=200,cache;const res={set:(_key,value)=>cache=value,status:code=>{status=code;return res;},json:value=>result=value};
  await handler({token:authorized?'session':''},res);assert.equal(cache,'no-store');assert.equal(status,authorized?200:401);assert.equal(result.ok,authorized);if(!authorized)assert.equal(s.requests.length,0);
 }
});

test('capability rejects an underlying role change even when the displayed role stays the same',async()=>{const s=setup(),handlers={};let checks=0;registerSmartChatMsgCapabilitySocket({guildSyncAuthenticated:true,guildSyncAuthType:'GuildSync user',guildSyncToken:'session',on:(event,handler)=>handlers[event]=handler},s.service,{verify:async()=>({...claims,actual_role:++checks===1?'admin':'user'})});let reply;await handlers['guildsync:request-smartchatmsg-capability']({},r=>reply=r);assert.equal(reply.ok,false);});
