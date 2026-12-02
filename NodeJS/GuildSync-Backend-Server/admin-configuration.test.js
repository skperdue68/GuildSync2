import test from 'node:test';
import assert from 'node:assert/strict';
import {createConfigurationService,configurationCatalog} from './admin-configuration.js';

test('purchase announcement switch is grouped, defaults off, and restores configured .env default',async()=>{
 const key='GUILDSYNC_RAFFLE_ANNOUNCE_ON_PURCHASE';
 const catalog=configurationCatalog.find(item=>item.key===key);
 assert.equal(catalog.defaultValue,false);assert.equal(catalog.type,'boolean');
 assert.equal(catalog.section,'Schedule and destination');assert.match(catalog.help,/interval and prize milestone/);
 const service=createConfigurationService(memoryDB(),{env:{}});await service.initialize();
 await service.registerBotDefaults({[key]:'true'});
 assert.equal(service.view().settings.find(item=>item.key===key).value,true);
 await service.save({revision:0,changes:{[key]:false}});
 assert.equal(service.view().settings.find(item=>item.key===key).value,false);
 await service.save({revision:1,changes:{[key]:null}});
 assert.equal(service.view().settings.find(item=>item.key===key).value,true);
});

test('guild fundraising refresh day and time are administrator settings',async()=>{
 for(const key of ['GUILDSYNC_FUNDRAISING_ENABLED','GUILDSYNC_FUNDRAISING_AUCTION_REFRESH_DAY','GUILDSYNC_FUNDRAISING_AUCTION_REFRESH_TIME','GUILDSYNC_FUNDRAISING_FFTG_REFRESH_DAY','GUILDSYNC_FUNDRAISING_FFTG_REFRESH_TIME']){
  const item=configurationCatalog.find(setting=>setting.key===key);
  assert.ok(item,key);assert.equal(item.owner,'backend');assert.equal(item.group,'Guild fundraising');
 }
 const day=configurationCatalog.find(setting=>setting.key==='GUILDSYNC_FUNDRAISING_AUCTION_REFRESH_DAY');
 assert.equal(day.type,'select');assert.equal(day.defaultValue,'Monday');assert.ok(day.options.includes('Off'));assert.ok(day.options.includes('Sunday'));
 const time=configurationCatalog.find(setting=>setting.key==='GUILDSYNC_FUNDRAISING_FFTG_REFRESH_TIME');
 assert.equal(time.type,'time');assert.equal(time.defaultValue,'00:00');
 const env={};const service=createConfigurationService(memoryDB(),{env});await service.initialize();
 await service.save({revision:0,changes:{GUILDSYNC_FUNDRAISING_AUCTION_REFRESH_DAY:'Off',GUILDSYNC_FUNDRAISING_AUCTION_REFRESH_TIME:'21:30'}});
 assert.equal(env.GUILDSYNC_FUNDRAISING_AUCTION_REFRESH_TIME,'21:30','a saved slot reaches the scheduler without a restart');
 await assert.rejects(service.save({revision:1,changes:{GUILDSYNC_FUNDRAISING_FFTG_REFRESH_TIME:'25:00'}}),/24-hour/);
 await assert.rejects(service.save({revision:1,changes:{GUILDSYNC_FUNDRAISING_FFTG_REFRESH_DAY:'Funday'}}),/Invalid/);
});

test('the buyer-card raffle linger is a backend administrator setting defaulting to one hour',async()=>{
 const key='GUILDSYNC_COMMUNITY_BUYER_RAFFLE_LINGER_HOURS';
 const item=configurationCatalog.find(setting=>setting.key===key);
 assert.equal(item.owner,'backend');assert.equal(item.group,'Community highlights');
 assert.equal(item.type,'number');assert.equal(item.defaultValue,1);assert.equal(item.min,0);assert.equal(item.max,168);
 assert.match(item.help,/Guild Regulars and Window Shoppers/);
 const env={};const service=createConfigurationService(memoryDB(),{env});await service.initialize();
 assert.equal(service.view().settings.find(setting=>setting.key===key).value,1);
 await service.save({revision:0,changes:{[key]:6}});
 assert.equal(env[key],'6','the live override reaches the report on its next refresh');
 const report=createConfigurationService(memoryDB(),{env:{}});await report.initialize();
 await assert.rejects(report.save({revision:0,changes:{[key]:-1}}),/range/);
 await assert.rejects(report.save({revision:0,changes:{[key]:169}}),/range/);
});

test('voice role overrides accept names and IDs but reject empty list entries',async()=>{
 const service=createConfigurationService(memoryDB(),{env:{}});await service.initialize();
 const key='GUILDSYNC_VOICE_MUTE_ALLOWED_ROLE_IDS';
 await service.save({revision:0,changes:{[key]:'Kingpin, Consigliere, 123456789'}});
 assert.equal((await service.botConfiguration()).overrides[key],'Kingpin, Consigliere, 123456789');
 await assert.rejects(service.save({revision:1,changes:{[key]:'Kingpin,,Soldiers'}}),/role names or IDs/);
});

test('bot environment defaults refresh clients and remain defaults under overrides',async()=>{
 const {registerConfigurationSocket}=await import('./admin-configuration-socket.js');
 const service=createConfigurationService(memoryDB(),{env:{}});await service.initialize();
 const handlers=new Map(),broadcasts=[];
 registerConfigurationSocket({guildSyncAuthenticated:true,guildSyncAuthType:'discord-bot',on:(event,handler)=>handlers.set(event,handler)},service,{broadcast:(...args)=>broadcasts.push(args)});
 const defaults={GUILDSYNC_VOICE_MUTE_ENABLED:'true',GUILDSYNC_VOICE_MUTE_ALLOWED_ROLE_IDS:'Consigliere'};
 let response;await handlers.get('guildsync:register-configuration-defaults')({defaults},r=>response=r);
 assert.equal(response.ok,true);assert.deepEqual(broadcasts[0][1],{changes:defaults});
 await service.save({revision:0,changes:{GUILDSYNC_VOICE_MUTE_ENABLED:false}});
 const setting=service.view().settings.find(s=>s.key==='GUILDSYNC_VOICE_MUTE_ENABLED');
 assert.equal(setting.defaultValue,true);assert.equal(setting.value,false);
 await service.save({revision:1,changes:{GUILDSYNC_VOICE_MUTE_ENABLED:null}});
 assert.equal(service.view().settings.find(s=>s.key===setting.key).value,true);
});
test('voice mute settings are grouped with help, disabled by default and reset to reported defaults',async()=>{
 const service=createConfigurationService(memoryDB(),{env:{}});await service.initialize();
 const keys=['GUILDSYNC_VOICE_MUTE_ENABLED','GUILDSYNC_VOICE_MUTE_ALLOWED_ROLE_IDS','GUILDSYNC_VOICE_MUTE_RANK_ROLE_IDS'];
 for(const key of keys){const setting=service.view().settings.find(s=>s.key===key);assert.equal(setting.group,'Voice channel mute');assert.ok(setting.help.length>30);}
 assert.equal(service.view().settings.find(s=>s.key===keys[0]).value,false);
 await service.registerBotDefaults({[keys[0]]:'false',[keys[1]]:'123',[keys[2]]:''});
 await service.save({revision:0,changes:{[keys[0]]:true,[keys[1]]:'456'}});
 assert.equal((await service.botConfiguration()).overrides[keys[1]],'456');
 await service.save({revision:1,changes:{[keys[0]]:null,[keys[1]]:null}});
 assert.equal(service.view().settings.find(s=>s.key===keys[0]).value,false);assert.equal(service.view().settings.find(s=>s.key===keys[1]).value,'123');
});
function memoryDB(){let value=null;return {async getConnection(){return this;},async beginTransaction(){},async commit(){},async rollback(){},release(){},async execute(sql,args){if(sql.startsWith('SELECT'))return [value?[{value}]:[]];if(sql.startsWith('INSERT')){if(args.length===2)value=args[1];else value ||= '{"revision":0,"overrides":{},"botDefaults":{}}';}return [{}];}};}
test('configuration saves overrides, preserves env defaults and deletes resets',async()=>{const env={GUILDSYNC_GOOGLE_SHEETS_ENABLED:'true'};const service=createConfigurationService(memoryDB(),{env});await service.initialize();let view=await service.save({revision:0,changes:{GUILDSYNC_GOOGLE_SHEETS_ENABLED:false}});assert.equal(env.GUILDSYNC_GOOGLE_SHEETS_ENABLED,'false');assert.equal(view.settings.find(s=>s.key==='GUILDSYNC_GOOGLE_SHEETS_ENABLED').defaultValue,true);view=await service.save({revision:1,changes:{GUILDSYNC_GOOGLE_SHEETS_ENABLED:null}});assert.equal(env.GUILDSYNC_GOOGLE_SHEETS_ENABLED,'true');assert.equal(view.settings.find(s=>s.key==='GUILDSYNC_GOOGLE_SHEETS_ENABLED').source,'.env');});
test('rejects unknown secrets, invalid dates, IDs and stale revisions without applying',async()=>{const service=createConfigurationService(memoryDB(),{env:{}});await service.initialize();await assert.rejects(service.save({revision:0,changes:{DISCORD_BOT_TOKEN:'secret'}}),/Unknown/);await assert.rejects(service.save({revision:0,changes:{GUILDSYNC_ONBOARDING_CHANNEL_ID:'bad'}}),/Discord ID/);await assert.rejects(service.save({revision:0,changes:{GUILDSYNC_GOOGLE_SHEETS_ROLLOVER_DELAY_HOURS:-1}}),/range/);await service.save({revision:0,changes:{GUILDSYNC_GOOGLE_SHEETS_ENABLED:true}});await assert.rejects(service.save({revision:0,changes:{GUILDSYNC_GOOGLE_SHEETS_ENABLED:false}}),/changed/);});
test('bot defaults report cannot overwrite backend values or stored overrides',async()=>{const service=createConfigurationService(memoryDB(),{env:{}});await service.initialize();await assert.rejects(service.registerBotDefaults({GUILDSYNC_GOOGLE_SHEETS_ENABLED:true}),/bot/);await service.registerBotDefaults({GUILDSYNC_RAFFLE_INTERVAL_HOURS:'72'});let view=await service.save({revision:0,changes:{GUILDSYNC_RAFFLE_INTERVAL_HOURS:24}});assert.equal(view.settings.find(s=>s.key==='GUILDSYNC_RAFFLE_INTERVAL_HOURS').defaultValue,72);assert.equal((await service.botConfiguration()).overrides.GUILDSYNC_RAFFLE_INTERVAL_HOURS,24);await service.registerBotDefaults({GUILDSYNC_RAFFLE_INTERVAL_HOURS:'48'});assert.equal((await service.botConfiguration()).overrides.GUILDSYNC_RAFFLE_INTERVAL_HOURS,24);assert.ok(configurationCatalog.every(s=>!s.key.includes('TOKEN')));});
test('enabled onboarding notifications require a channel and templates reject unknown placeholders',async()=>{const service=createConfigurationService(memoryDB(),{env:{}});await service.initialize();await assert.rejects(service.save({revision:0,changes:{GUILDSYNC_ONBOARDING_ENABLED:true}}),/channel/);await assert.rejects(service.save({revision:0,changes:{GUILDSYNC_ONBOARDING_PROMOTION_MESSAGE:'{secret}'}}),/placeholder/);});

test('socket authorization rejects callers without viewer approval and invalid bot defaults',async()=>{const {registerConfigurationSocket}=await import('./admin-configuration-socket.js');const handlers=new Map();const socket={on:(k,v)=>handlers.set(k,v),guildSyncAuthenticated:true,guildSyncAuthType:'desktop',guildSyncUser:{discord_user_id:'123'}};let calls=0;registerConfigurationSocket(socket,{view(){calls++;return{};}},{authorizeAdmin:async()=>false});let response;await handlers.get('guildsync:request-admin-configuration')({},r=>response=r);assert.equal(response.ok,false);assert.equal(calls,0);socket.guildSyncAuthType='discord-bot';await handlers.get('guildsync:register-configuration-defaults')({},r=>response=r);assert.equal(response.ok,false);});

test('false bot defaults stay false and blank reminder/template overrides fail before save',async()=>{const service=createConfigurationService(memoryDB(),{env:{}});await service.initialize();await service.registerBotDefaults({GUILDSYNC_ONBOARDING_REMINDER_ENABLED:'false'});assert.equal(service.view().settings.find(s=>s.key==='GUILDSYNC_ONBOARDING_REMINDER_ENABLED').value,false);await assert.rejects(service.save({revision:0,changes:{GUILDSYNC_RAFFLE_BONUS_REMINDER_HOURS:''}}),/positive hours/);await assert.rejects(service.save({revision:0,changes:{GUILDSYNC_DEPOSIT_MAIL_BODY_TEMPLATE:''}}),/cannot be blank/);});

test('approved users can view configuration but only admins can save it',async()=>{
 const {registerConfigurationSocket}=await import('./admin-configuration-socket.js');const handlers=new Map();
 const socket={on:(event,handler)=>handlers.set(event,handler),guildSyncAuthenticated:true,guildSyncAuthType:'desktop',guildSyncUser:{discord_user_id:'123',role:'admin'}};
 let approved=true,isAdmin=false,reads=0,saves=0;const service={view(){reads++;return {settings:[]}},async save(){saves++;return{}},async botConfiguration(){return{}}};
 registerConfigurationSocket(socket,service,{authorizeViewer:async()=>approved,authorizeAdmin:async()=>isAdmin});
 const call=async event=>{let result;await handlers.get(event)({},response=>result=response);return result};
 assert.equal((await call('guildsync:request-admin-configuration')).ok,true);assert.equal(reads,1);
 assert.equal((await call('guildsync:save-admin-configuration')).ok,false);assert.equal(saves,0);
 isAdmin=true;assert.equal((await call('guildsync:save-admin-configuration')).ok,true);assert.equal(saves,1);
 approved=false;assert.equal((await call('guildsync:request-admin-configuration')).ok,false);assert.equal(reads,1);
 approved=true;socket.guildSyncAuthType='discord-bot';assert.equal((await call('guildsync:request-admin-configuration')).ok,false);assert.equal(reads,1);
 socket.guildSyncAuthType='desktop';socket.guildSyncAuthenticated=false;assert.equal((await call('guildsync:request-admin-configuration')).ok,false);
});

test('onboarding role defaults and administrator overrides accept a single name or ID',async()=>{
 const service=createConfigurationService(memoryDB(),{env:{}});await service.initialize();
 const key='GUILDSYNC_ONBOARDING_GANGSTER_ROLE_ID';
 await service.registerBotDefaults({[key]:'Gangsters'});await service.save({revision:0,changes:{[key]:'123'}});
 assert.equal((await service.botConfiguration()).overrides[key],'123');
 await assert.rejects(service.save({revision:1,changes:{[key]:'Gangsters,Associates'}}),/one role/);
});

test('community highlight settings are live backend settings with guarded values',async()=>{
 const env={};const service=createConfigurationService(memoryDB(),{env});await service.initialize();
 const item=key=>configurationCatalog.find(setting=>setting.key===key);
 for(const [key,type,value] of [
  ['GUILDSYNC_COMMUNITY_TRADER_WINDOW','select','raffle'],
  ['GUILDSYNC_COMMUNITY_TRADER_TOP_LIMIT','number',5],
  ['GUILDSYNC_COMMUNITY_TRADER_GOLD_VISIBILITY','select','user'],
  ['GUILDSYNC_COMMUNITY_HIDDEN_HIGHLIGHTS','cards','']
 ]){
  assert.equal(item(key).group,'Community highlights');
  assert.equal(item(key).owner,'backend');
  assert.equal(item(key).type,type);
  assert.equal(item(key).defaultValue,value);
 }
 await service.save({revision:0,changes:{
  GUILDSYNC_COMMUNITY_TRADER_WINDOW:'14 days',
  GUILDSYNC_COMMUNITY_TRADER_TOP_LIMIT:10,
  GUILDSYNC_COMMUNITY_TRADER_GOLD_VISIBILITY:'admin',
  GUILDSYNC_COMMUNITY_HIDDEN_HIGHLIGHTS:'guild-joins, trader-visitor-buyers'
 }});
 assert.equal(env.GUILDSYNC_COMMUNITY_TRADER_WINDOW,'14 days');
 assert.equal(env.GUILDSYNC_COMMUNITY_TRADER_TOP_LIMIT,'10');
 assert.equal(env.GUILDSYNC_COMMUNITY_TRADER_GOLD_VISIBILITY,'admin');
 assert.equal(env.GUILDSYNC_COMMUNITY_HIDDEN_HIGHLIGHTS,'guild-joins, trader-visitor-buyers');
 const fresh=createConfigurationService(memoryDB(),{env:{}});await fresh.initialize();
 await assert.rejects(fresh.save({revision:0,changes:{GUILDSYNC_COMMUNITY_HIDDEN_HIGHLIGHTS:'not-a-card'}}),/card ids/);
 await assert.rejects(fresh.save({revision:0,changes:{GUILDSYNC_COMMUNITY_TRADER_TOP_LIMIT:26}}),/range/);
 await assert.rejects(fresh.save({revision:0,changes:{GUILDSYNC_COMMUNITY_TRADER_WINDOW:'weekly'}}),/Invalid/);
});

test('highlight schedules are admin-owned bot settings with validated Eastern rows',async()=>{
 const service=createConfigurationService(memoryDB(),{env:{}});await service.initialize();
 const item=key=>configurationCatalog.find(setting=>setting.key===key);
 assert.equal(item('GUILDSYNC_HIGHLIGHTS_ENABLED').owner,'bot');
 assert.equal(item('GUILDSYNC_HIGHLIGHTS_ENABLED').defaultValue,false);
 assert.equal(item('GUILDSYNC_HIGHLIGHTS_MOVEMENT_ENABLED').defaultValue,false);
 const schedules=item('GUILDSYNC_HIGHLIGHTS_SCHEDULES');
 assert.equal(schedules.type,'schedules');assert.equal(schedules.defaultValue,'[]');
 assert.ok(schedules.cardOptions.some(card=>card.id==='trader-top-items'));
 assert.ok(schedules.cardOptions.some(card=>card.id==='all'));
 const weekly={id:'monday-traders',enabled:true,channelId:'123456789012345678',card:'trader-top-items',frequency:'weekly',time:'18:00',weekdays:[1,3,1]};
 let view=await service.save({revision:0,changes:{GUILDSYNC_HIGHLIGHTS_SCHEDULES:JSON.stringify([weekly])}});
 assert.deepEqual(JSON.parse(view.settings.find(setting=>setting.key==='GUILDSYNC_HIGHLIGHTS_SCHEDULES').value),[{...weekly,weekdays:[1,3]}]);
 assert.equal(JSON.parse((await service.botConfiguration()).overrides.GUILDSYNC_HIGHLIGHTS_SCHEDULES)[0].id,'monday-traders');
 const reject=async changes=>assert.rejects(service.save({revision:service.view().revision,changes:{GUILDSYNC_HIGHLIGHTS_SCHEDULES:JSON.stringify(changes)}}),/schedules|schedule|channel|weekday|time|month|card|list/);
 await reject('not a list');
 await reject([{...weekly,time:'25:00'}]);
 await reject([{...weekly,channelId:'abc'}]);
 await reject([{...weekly,card:'not-a-card'}]);
 await reject([{...weekly,weekdays:[]}]);
 await reject([{...weekly,id:'duplicate'},{...weekly,id:'duplicate'}]);
 await reject([{...weekly,id:'same-slot-a'},{...weekly,id:'same-slot-b'}]);
 await reject([{...weekly,id:'monthly-1',frequency:'monthly',weekdays:undefined,dayOfMonth:32}]);
 // Different rows that would still land on the same card and minute are rejected.
 await reject([{...weekly,id:'all-1',card:'all'},{...weekly,id:'posts-1',card:'discord-posts'}]);
 await reject([{...weekly,id:'daily-a',frequency:'daily'},{...weekly,id:'weekly-a',weekdays:[1]}]);
 await reject([{...weekly,id:'monday-a',weekdays:[1]},{...weekly,id:'monday-b',weekdays:[1,3]}]);
 // Different cards, or weekly rows on different days, may share a time.
 const allowed=await service.save({revision:service.view().revision,changes:{GUILDSYNC_HIGHLIGHTS_SCHEDULES:JSON.stringify([
  {...weekly,id:'monday-a',weekdays:[1]}, {...weekly,id:'friday-a',weekdays:[5]},
  {...weekly,id:'posts-a',card:'discord-posts'}, {...weekly,id:'reactions-a',card:'discord-reactions'}
 ])}});
 assert.equal(JSON.parse(allowed.settings.find(setting=>setting.key==='GUILDSYNC_HIGHLIGHTS_SCHEDULES').value).length,4);
 // A string false from the environment or API is still off.
 const off=await service.save({revision:service.view().revision,changes:{GUILDSYNC_HIGHLIGHTS_SCHEDULES:JSON.stringify([{...weekly,enabled:'false'}])}});
 assert.equal(JSON.parse(off.settings.find(setting=>setting.key==='GUILDSYNC_HIGHLIGHTS_SCHEDULES').value)[0].enabled,false);
 // Daily and monthly rows drop fields that do not apply to them.
 view=await service.save({revision:service.view().revision,changes:{GUILDSYNC_HIGHLIGHTS_SCHEDULES:JSON.stringify([
     {...weekly,id:'daily-1',frequency:'daily',weekdays:[1]},
   {...weekly,id:'monthly-1',frequency:'monthly',time:'19:00',weekdays:undefined,dayOfMonth:1}
  ])}});
 const saved=JSON.parse(view.settings.find(setting=>setting.key==='GUILDSYNC_HIGHLIGHTS_SCHEDULES').value);
 assert.deepEqual(saved.map(row=>Object.keys(row)),[
  ['id','enabled','channelId','card','frequency','time'],
  ['id','enabled','channelId','card','frequency','time','dayOfMonth']
 ]);
});

test('membership DM pacing is a live backend setting with a valid window',async()=>{
 const env={};const service=createConfigurationService(memoryDB(),{env});await service.initialize();
 const min=configurationCatalog.find(item=>item.key==='GUILDSYNC_MEMBERSHIP_DM_MIN_SECONDS');
 const max=configurationCatalog.find(item=>item.key==='GUILDSYNC_MEMBERSHIP_DM_MAX_SECONDS');
 assert.equal(min.defaultValue,600);assert.equal(max.defaultValue,900);
 assert.equal(min.owner,'backend');assert.equal(max.owner,'backend');
 assert.equal(min.group,'Discord membership DMs');
 await service.save({revision:0,changes:{GUILDSYNC_MEMBERSHIP_DM_MIN_SECONDS:30,GUILDSYNC_MEMBERSHIP_DM_MAX_SECONDS:60}});
 assert.equal(env.GUILDSYNC_MEMBERSHIP_DM_MIN_SECONDS,'30');
 assert.equal(env.GUILDSYNC_MEMBERSHIP_DM_MAX_SECONDS,'60');
 const other=createConfigurationService(memoryDB(),{env:{}});await other.initialize();
 await assert.rejects(other.save({revision:0,changes:{GUILDSYNC_MEMBERSHIP_DM_MAX_SECONDS:30}}),/at least the minimum/);
 await assert.rejects(other.save({revision:0,changes:{GUILDSYNC_MEMBERSHIP_DM_MIN_SECONDS:30.5}}),/whole seconds/);
});
