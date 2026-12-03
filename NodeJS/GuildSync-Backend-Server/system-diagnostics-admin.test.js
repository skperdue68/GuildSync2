import test from 'node:test';
import assert from 'node:assert/strict';
import {configurationCatalog,createConfigurationService} from './admin-configuration.js';
import {createSystemDiagnosticsAdmin} from './system-diagnostics-admin.js';
import {systemLogSettings} from './system-log-core.js';

const memoryDB=()=>{let value=null;return {async getConnection(){return this;},async beginTransaction(){},async commit(){},async rollback(){},release(){},async execute(sql,args){if(sql.startsWith('SELECT'))return [value?[{value}]:[]];if(sql.startsWith('INSERT')){if(args.length===2)value=args[1];else value ||= '{"revision":0,"overrides":{},"botDefaults":{}}';}return [{}];}};};

test('diagnostic catalog exposes logging, health and safety metadata with all three sources',async()=>{
 const keys=configurationCatalog.filter(setting=>setting.surface==='diagnostics').map(setting=>setting.key);
 for(const key of ['SYSTEM_LOG_ENABLED','SYSTEM_LOG_LEVEL','SYSTEM_LOG_BACKEND_LEVEL','SYSTEM_LOG_BOT_LEVEL','SYSTEM_LOG_RETENTION_DAYS','SYSTEM_LOG_MAX_ROWS','SYSTEM_LOG_LIVE_ENABLED','SYSTEM_LOG_CONSOLE_ENABLED','SYSTEM_LOG_BATCH_SIZE','SYSTEM_LOG_FLUSH_INTERVAL_MS','SYSTEM_LOG_QUEUE_LIMIT','SYSTEM_LOG_FILE_FALLBACK','SYSTEM_LOG_FALLBACK_MAX_BYTES','SYSTEM_LOG_FALLBACK_RETENTION_DAYS','SYSTEM_HEALTH_HEARTBEAT_INTERVAL_SECONDS','SYSTEM_HEALTH_STALE_SECONDS','SYSTEM_HEALTH_UNREACHABLE_SECONDS','SYSTEM_HEALTH_DB_CHECK_INTERVAL_SECONDS','SYSTEM_HEALTH_HISTORY_RETENTION_DAYS','SYSTEM_HEALTH_OPTIONAL_COMPONENTS_ENABLED'])assert.ok(keys.includes(key),key);
 for(const setting of configurationCatalog.filter(setting=>setting.surface==='diagnostics')){
  assert.ok(setting.help.length>20,setting.key); assert.equal(setting.restartRequired,false,setting.key); assert.ok(setting.applyNote,setting.key); assert.ok(['Logging','Health monitoring'].includes(setting.section),setting.key);
 }
 const env={SYSTEM_LOG_LEVEL:'DEBUG',SYSTEM_HEALTH_HEARTBEAT_INTERVAL_SECONDS:'20',SYSTEM_HEALTH_STALE_SECONDS:'40',SYSTEM_HEALTH_UNREACHABLE_SECONDS:'70'};
 const service=createConfigurationService(memoryDB(),{env});await service.initialize();
 let view=service.view();
 assert.equal(view.settings.find(setting=>setting.key==='SYSTEM_LOG_LEVEL').source,'.env');
 assert.equal(view.settings.find(setting=>setting.key==='SYSTEM_LOG_LEVEL').sourceKind,'environment');
 assert.equal(view.settings.find(setting=>setting.key==='SYSTEM_LOG_RETENTION_DAYS').source,'Built-in default');
 view=await service.save({revision:0,changes:{SYSTEM_LOG_RETENTION_DAYS:14}},{diagnostics:true});
 const changed=view.settings.find(setting=>setting.key==='SYSTEM_LOG_RETENTION_DAYS');
 assert.equal(changed.value,14);assert.equal(changed.source,'GuildSync override');assert.equal(changed.sourceKind,'override');assert.equal(env.SYSTEM_LOG_RETENTION_DAYS,'14');
 await assert.rejects(service.save({revision:1,changes:{SYSTEM_LOG_LEVEL:'VERBOSE'}},{diagnostics:true}),/Invalid/);
 await assert.rejects(service.save({revision:1,changes:{SYSTEM_HEALTH_STALE_SECONDS:30}},{diagnostics:true}),/twice/);
 await assert.rejects(service.save({revision:1,changes:{SYSTEM_HEALTH_UNREACHABLE_SECONDS:50}},{diagnostics:true}),/longer/);
});

test('logging settings parse per-service levels, fallback budgets and bounded ranges',()=>{
 const settings=systemLogSettings({SYSTEM_LOG_LEVEL:'INFO',SYSTEM_LOG_BACKEND_LEVEL:'WARN',SYSTEM_LOG_BOT_LEVEL:'DEBUG',SYSTEM_LOG_FALLBACK_MAX_BYTES:'1048576',SYSTEM_LOG_FALLBACK_RETENTION_DAYS:'7'},'/tmp/guildsync');
 assert.equal(settings.level,'INFO');assert.deepEqual(settings.serviceLevels,{backend:'WARN','discord-bot':'DEBUG'});
 assert.equal(settings.fallbackMaxBytes,1048576);assert.equal(settings.fallbackRetentionDays,7);
 assert.equal(systemLogSettings({SYSTEM_LOG_FALLBACK_FILE_BYTES:'32768',SYSTEM_LOG_FALLBACK_MAX_BYTES:'1'},'/tmp/guildsync').fallbackMaxBytes,32768);
});

test('administrator actions require confirmation, audit changes, and clean up without removing audit rows',async()=>{
 const events=[],auditRows=[];let revision=0;const values=Object.fromEntries(configurationCatalog.filter(s=>s.surface==='diagnostics').map(s=>[s.key,s.defaultValue]));
 const config={view:()=>({revision,settings:configurationCatalog.filter(s=>s.surface==='diagnostics').map(s=>({...s,value:values[s.key],source:'Built-in default',sourceKind:'default'}))}),async save(input){revision+=1;Object.assign(values,input.changes);return this.view();}};
 const logger={settings:{fileFallback:true},stats:()=>({queued:2,queuedBytes:10,dropped:1,failed:2,persisted:7}),fallbackStatus:async()=>({enabled:true,available:true,files:1,bytes:20}),async updateSettings(next){events.push(['log',next.level]);},resetStats(){events.push(['reset']);}};
 const store={stats:async()=>({available:true,total:12,oldest:'2026-01-01T00:00:00.000Z',newest:'2026-02-01T00:00:00.000Z',storageBytes:4096,failedWrites:1,lastSuccessfulWrite:'2026-02-01T00:00:00.000Z',lastRetentionCleanup:'2026-02-01T00:00:00.000Z',lastRetentionDeleted:3}),prune:async()=>({deleted:3,skipped:false}),deleteBefore:async date=>{events.push(['delete',date.toISOString()]);return 4;},resetStats(){events.push(['store-reset']);}};
 const health={async updateSettings(next){events.push(['health',next.heartbeatMs]);}};
 const auditDb={async query(){},async execute(sql,args){if(sql.startsWith('INSERT'))auditRows.unshift({id:auditRows.length+1,actor_id:args[0],action:args[1],details_json:args[2],created_at:new Date().toISOString()});if(sql.startsWith('SELECT'))return [auditRows];return [{}];}};
 const admin=createSystemDiagnosticsAdmin({configurationService:config,logger,store,healthRuntime:health,db:auditDb,env:{},root:'/tmp/guildsync',now:()=>Date.parse('2026-02-02T00:00:00.000Z')});
 await admin.initialize();
 const saved=await admin.save({revision:0,changes:{SYSTEM_LOG_LEVEL:'WARN'}},'admin-1');
 assert.equal(saved.settings.find(s=>s.key==='SYSTEM_LOG_LEVEL').value,'WARN');
 assert.ok(auditRows.some(row=>row.action==='diagnostics.settings.update'&&row.actor_id==='admin-1'));
 assert.ok(events.some(event=>event[0]==='log'));
 await assert.rejects(admin.cleanup({actorId:'admin-1'}),/Confirm/);
 await admin.cleanup({actorId:'admin-1',confirm:true});
 assert.ok(auditRows.some(row=>row.action==='diagnostics.cleanup.completed'));
 await assert.rejects(admin.deleteBefore('2026-02-03',{actorId:'admin-1',confirm:true}),/future/);
 await admin.deleteBefore('2026-01-15',{actorId:'admin-1',confirm:true});
 await admin.resetStats({actorId:'admin-1',confirm:true});
 assert.ok(events.some(event=>event[0]==='reset'));assert.ok(events.some(event=>event[0]==='store-reset'));
 assert.ok(auditRows.some(row=>row.action==='diagnostics.logs.delete.completed'));assert.ok(auditRows.some(row=>row.action==='diagnostics.stats.reset'));
});

test('the diagnostics socket denies non-administrators and returns bot environment only to the bot',async()=>{
 const {registerSystemDiagnosticsSocket}=await import('./system-diagnostics-socket.js');
 const handlers=new Map(),socket={on:(event,handler)=>handlers.set(event,handler),guildSyncAuthenticated:true,guildSyncAuthType:'GuildSync user',guildSyncUser:{discord_user_id:'42'}};
 let allowed=false;const service={view:async()=>({settings:[]}),save:async()=>({}),cleanup:async()=>({}),deleteBefore:async()=>({}),resetStats:async()=>({}),environment:()=>({logging:{SYSTEM_LOG_ENABLED:'true'},health:{}})};
 registerSystemDiagnosticsSocket(socket,{service,authorizeAdmin:async()=>{if(!allowed)throw Error('System administrator access is required.');}});
 let response;await handlers.get('guildsync:request-system-diagnostics-settings')({},result=>response=result);assert.equal(response.ok,false);
 socket.guildSyncAuthType='discord-bot';response=undefined;handlers.get('guildsync:request-system-diagnostics-environment')({},result=>response=result);
 assert.equal(response.ok,true);assert.equal(response.logging.SYSTEM_LOG_ENABLED,'true');
 socket.guildSyncAuthType='GuildSync user';allowed=true;response=undefined;await handlers.get('guildsync:request-system-diagnostics-settings')({},result=>response=result);
 assert.equal(response.ok,true);assert.deepEqual(response.settings,[]);
});
test('an optional diagnostics audit failure leaves the service unavailable and never escapes startup',async()=>{
 const mod=await import('./system-diagnostics-admin.js');
 const failures=[];
 const admin=createSystemDiagnosticsAdmin({
  configurationService:{view:()=>({settings:[]})},logger:{},
  db:{async query(){throw new Error('audit schema cannot be created');}}
 });
 const activated=await mod.initializeOptionalDiagnosticsAdmin({create:()=>admin,onUnavailable:()=>failures.push('unavailable')});
 assert.equal(activated,null);
 assert.deepEqual(failures,['unavailable']);
});

test('already connected sockets get an unavailable acknowledgement until optional diagnostics is ready',async()=>{
 const {registerSystemDiagnosticsSocket}=await import('./system-diagnostics-socket.js');
 const handlers=new Map();
 const socket={on:(event,handler)=>handlers.set(event,handler),guildSyncAuthenticated:true,guildSyncAuthType:'GuildSync user'};
 let service=null,allowed=false;
 const getEnvironment=()=>({logging:{SYSTEM_LOG_LEVEL:'INFO'},health:{}});
 registerSystemDiagnosticsSocket(socket,{getService:()=>service,getEnvironment,authorizeAdmin:async()=>{
  if(!allowed)throw Error('System administrator access is required.');
 }});
 const call=async event=>{let reply;await handlers.get(event)({},result=>reply=result);return reply;};
 const load='guildsync:request-system-diagnostics-settings';
 assert.match((await call(load)).message,/administrator/i);
 allowed=true;
 assert.match((await call(load)).message,/unavailable/i);
 socket.guildSyncAuthType='discord-bot';
 assert.equal((await call('guildsync:request-system-diagnostics-environment')).logging.SYSTEM_LOG_LEVEL,'INFO');
 socket.guildSyncAuthType='GuildSync user';
 service={view:async()=>({settings:[]})};
 assert.deepEqual(await call(load),{ok:true,settings:[]});
});

test('ordinary admin settings cannot change or expose the dedicated diagnostics settings',async()=>{
 const {registerConfigurationSocket}=await import('./admin-configuration-socket.js');
 const handlers=new Map(),env={};
 const service=createConfigurationService(memoryDB(),{env});
 await service.initialize();
 registerConfigurationSocket({on:(event,handler)=>handlers.set(event,handler),guildSyncAuthenticated:true,guildSyncAuthType:'GuildSync user',guildSyncUser:{discord_user_id:'42'}},service,{authorizeAdmin:async()=>true});
 const call=async(event,payload={})=>{let reply;await handlers.get(event)(payload,result=>reply=result);return reply;};
 assert.ok(!(await call('guildsync:request-admin-configuration')).configuration.settings.some(item=>item.surface==='diagnostics'));
 const rejected=await call('guildsync:save-admin-configuration',{revision:0,changes:{SYSTEM_LOG_LEVEL:'WARN'}});
 assert.equal(rejected.ok,false);
 assert.equal(service.view().revision,0);
 assert.equal(env.SYSTEM_LOG_LEVEL,undefined);
});
