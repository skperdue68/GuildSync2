import test from 'node:test';
import assert from 'node:assert/strict';
import {createDatabaseHealthCheck} from './system-health-db.js';
import {createHealthRegistry} from './system-health-core.js';
import {registerSystemHealthSocket} from './system-health-socket.js';
import {createBackendSystemHealth} from './system-health-runtime.js';
const identity={service:'backend',instanceId:'backend',hostname:'host'};

test('web and desktop sessions report client rows while bot sockets do not',()=>{
 const logger={identity:()=>({service:'backend',instanceId:'backend-test',hostname:'host',version:'2.2.7'}),settings:{enabled:false,level:'TRACE',fileFallback:false},info(){},warn(){},error(){},recordFailure(){},stats:()=>({queued:0,queuedBytes:0,dropped:0,failed:0,persisted:0})};
 const runtime=createBackendSystemHealth({logger,getPool:()=>null,env:{},schedule:false,now:()=>1000});
 const connect=(authType,clientType)=>runtime.registerSocket({guildSyncAuthenticated:true,guildSyncAuthType:authType,guildSyncUser:{discord_user_id:'7'},guildSyncClientType:clientType,guildSyncClientVersion:'2.2.7',on(){}},async()=>true);
 connect('GuildSync user','web');connect('GuildSync user','desktop');connect('discord-bot','desktop');
 const clients=runtime.registry.snapshot().components.filter(row=>row.service==='desktop');
 assert.deepEqual(clients.map(row=>row.metrics.clientType).sort(),['desktop','web'],'both browser and desktop sessions are listed with their type');
 assert.equal(clients.filter(row=>row.connected===true).length,2);
});

test('database probe is non-overlapping, times out, reports outage and recovers',async()=>{
 const registry=createHealthRegistry({identity});let fail=false,queries=0,released=0,destroyed=0;
 const connection={query:async()=>{queries++;if(fail)throw Error('password=private-db');return [[{ok:1}]];},release(){released++;},destroy(){destroyed++;}};
 const check=createDatabaseHealthCheck({getPool:()=>({getConnection:async()=>connection}),registry,timeoutMs:30});
 await Promise.all([check.tick(),check.tick()]);assert.equal(queries,1);assert.equal(registry.snapshot().components[0].state,'Operational');
 fail=true;await check.tick();assert.equal(registry.snapshot().components[0].state,'Unreachable');assert.equal(destroyed,1);
 fail=false;await check.tick();assert.equal(registry.snapshot().components[0].state,'Operational');assert.equal(released,2);
});

test('an indefinitely pending acquisition cannot grow the application pool wait queue',async()=>{
 let acquire=0,release,lateReleases=0;const pending=new Promise(resolve=>release=resolve),registry=createHealthRegistry({identity});
 const check=createDatabaseHealthCheck({getPool:()=>({getConnection:()=>{acquire++;return pending;}}),registry,timeoutMs:15});
 await check.tick();await check.tick();assert.equal(acquire,1);assert.equal(registry.snapshot().components[0].state,'Unreachable');
 release({release(){lateReleases++;}});await new Promise(resolve=>setImmediate(resolve));assert.equal(lateReleases,1);
});

test('health snapshot remains in memory on database outage but protected reads fail closed',async()=>{
 const registry=createHealthRegistry({identity});registry.register('database');registry.report('database',{state:'Unreachable',connected:false});
 for(const type of ['anonymous','voice-mute','discord-bot','GuildSync user']){
  const handlers={},socket={id:type,guildSyncAuthenticated:true,guildSyncAuthType:type,guildSyncUser:{role:'admin',discord_user_id:'admin'},on:(n,f)=>handlers[n]=f};
  registerSystemHealthSocket(socket,{registry,authorizeAdmin:async()=>{throw Error('db unavailable');},history:{appendEvents:async()=>[]}});
  let response;await handlers['guildsync:request-system-health']({},result=>response=result);assert.equal(response.ok,false);
 }
 assert.equal(registry.snapshot().components[0].state,'Unreachable');
});

test('only current human admins can read and switched sessions are rejected',async()=>{
 const registry=createHealthRegistry({identity}),handlers={};const socket={id:'one',guildSyncAuthenticated:true,guildSyncAuthType:'GuildSync user',guildSyncUser:{role:'admin'},on:(n,f)=>handlers[n]=f};
 registerSystemHealthSocket(socket,{registry,authorizeAdmin:async()=>true,history:{appendEvents:async()=>[]}});
 let response;await handlers['guildsync:request-system-health']({},r=>response=r);assert.equal(response.ok,true);
 socket.guildSyncUser.user_switch={active:true};await handlers['guildsync:request-system-health']({},r=>response=r);assert.equal(response.ok,false);
});

test('replacement bot connection survives the old socket disconnect and source identity cannot change',async()=>{
 let time=0;const bindings=new Map(),registry=createHealthRegistry({identity,now:()=>time});
 const connect=id=>{const handlers={},socket={id,guildSyncAuthenticated:true,guildSyncAuthType:'discord-bot',on:(name,fn)=>handlers[name]=fn};registerSystemHealthSocket(socket,{registry,bindings,now:()=>time,history:{},authorizeAdmin:async()=>false});return handlers;};
 const old=connect('old'),replacement=connect('replacement');
 const producer={instanceId:'11111111-1111-4111-8111-111111111111'};
 let result;const report=async(handlers,sequence,source=producer)=>handlers['guildsync:report-system-health']({identity:source,sequence,components:[{component:'bot',state:'Operational'}]},r=>result=r);
 await report(old,1);assert.equal(result.ok,true);await report(replacement,2);assert.equal(result.ok,true);
 old.disconnect();assert.equal(registry.snapshot().components[0].state,'Operational');
 time+=5000;await report(replacement,3,{instanceId:'22222222-2222-4222-8222-222222222222'});assert.equal(result.ok,false);
 replacement.disconnect();assert.equal(registry.snapshot().components[0].state,'Unreachable');
});
