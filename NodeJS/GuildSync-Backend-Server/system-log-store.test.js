import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {initializeSystemLogSchema,createSystemLogStore,SYSTEM_LOG_SCHEMA,SYSTEM_LOG_INDEXES} from './system-log-store.js';
import {registerSystemLogSocket} from './system-log-socket.js';
import {createSystemLogLive, SYSTEM_LOG_EVENTS_NAME} from './system-log-live.js';
import {createSystemLogQuery} from './system-log-query.js';
import {createSystemDiagnosticsPanel} from './web/src/system-diagnostics.js';
const entry=()=>({id:randomUUID(),instanceId:randomUUID(),timestamp:new Date().toISOString(),severity:'ERROR',service:'forged',hostname:'host',message:'failed',metadata:{password:'private-password'},stack:'Error: failed'});

test('SQL-backed replay deduplication and retention keep distinct services and enforce row cap',async()=>{
 const sql=new DatabaseSync(':memory:');
 const schema=SYSTEM_LOG_SCHEMA.split('\n').filter(line=>!line.trim().startsWith('INDEX ')).join('\n')
  .replace('BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY','INTEGER PRIMARY KEY AUTOINCREMENT')
  .replace(/UNIQUE KEY \w+ /,'UNIQUE ').replace(/,\n\)/,'\n)').replace(/ CHARACTER SET[\s\S]*$/,'');
 const pool={query:async()=>{sql.exec(schema);return [{}];},execute:async(statement,args)=>{
  statement=statement.replace('INSERT IGNORE','INSERT OR IGNORE').replaceAll('UTC_TIMESTAMP(3)',"datetime('now')")
   .replace("datetime('now') - INTERVAL ? DAY","datetime('now', '-' || ? || ' days')");
  const prepared=sql.prepare(statement);
  return /^\s*SELECT/i.test(statement)?[prepared.all(...args)]:[{affectedRows:prepared.run(...args).changes}];
 }};
 try{
  const store=createSystemLogStore({pool,settings:{enabled:true,retentionDays:30,maxRows:2}}),one=entry();
  await store.appendBatch('backend',[one]);await store.appendBatch('backend',[one]);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM guildsync_system_logs').get().n,1);
  await store.appendBatch('discord-bot',[one]);assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM guildsync_system_logs').get().n,2);
  await store.appendBatch('backend',[entry()]);assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM guildsync_system_logs').get().n,2);
  sql.exec("UPDATE guildsync_system_logs SET received_at='1900-01-01'");await store.prune();assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM guildsync_system_logs').get().n,0);
 }finally{sql.close();}
});

test('ordinary INFO log events reach the live viewer with the historical row identity',async()=>{
 const sql=new DatabaseSync(':memory:');
 const schema=SYSTEM_LOG_SCHEMA.split('\n').filter(line=>!line.trim().startsWith('INDEX ')).join('\n')
  .replace('BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY','INTEGER PRIMARY KEY AUTOINCREMENT')
  .replace(/UNIQUE KEY \w+ /,'UNIQUE ').replace(/,\n\)/,'\n)').replace(/ CHARACTER SET[\s\S]*$/,'');
 const pool={query:async()=>{sql.exec(schema);return [[]];},execute:async(statement,args)=>{
  statement=statement.replace('INSERT IGNORE','INSERT OR IGNORE').replaceAll('UTC_TIMESTAMP(3)',"datetime('now')")
   .replace("datetime('now') - INTERVAL ? DAY","datetime('now', '-' || ? || ' days')");
  const prepared=sql.prepare(statement);
  return /^SELECT /i.test(statement)?[prepared.all(...args)]:[{affectedRows:prepared.run(...args).changes}];
 }};
 const store=createSystemLogStore({pool,settings:{enabled:true,level:'INFO',retentionDays:30,maxRows:100,liveEnabled:true}});
 const query=createSystemLogQuery({getPool:pool}),live=createSystemLogLive(),events=[];
 let panel;
 const socket={emit(name,payload){if(name===SYSTEM_LOG_EVENTS_NAME){events.push(...payload.logs);panel.applyLogEvents(payload);}}};
 const request=async(name,payload)=>{
  if(name==='guildsync:subscribe-system-logs')return {ok:true,subscription:live.subscribe(socket,payload)};
  if(name==='guildsync:request-system-logs')return {ok:true,...await query.list(payload)};
  if(name==='guildsync:request-system-log-statistics')return {ok:true,...await query.statistics(payload)};
  return {ok:true};
 };
 const nextTurn=()=>new Promise(resolve=>setImmediate(resolve));
 const one={...entry(),severity:'INFO',message:'Normal roster sync completed'};
 const two={...entry(),severity:'INFO',message:'Normal trader scan completed'};
 store.subscribe(rows=>live.publish(rows));
 try{
  await initializeSystemLogSchema(pool);
  panel=createSystemDiagnosticsPanel({request,canAccess:()=>true,connected:()=>true,sessionKey:()=>'admin'});
  panel.setSection('logs',{load:false});
  panel.setActive(true);
  await nextTurn();
  await panel.setMode('live');
  await nextTurn();
  await store.appendBatch('backend',[one]); await nextTurn();
  await store.appendBatch('backend',[two]); await nextTurn();
  const history=await query.list({sort:'asc'});
  assert.deepEqual(events.map(row=>[row.rowId,row.receivedAt,row.severity]),history.logs.map(row=>[row.rowId,row.receivedAt,row.severity]));
  assert.match(panel.render(),/Normal roster sync completed/);
  assert.match(panel.render(),/Normal trader scan completed/);
  await store.appendBatch('backend',[one]); await nextTurn();
  assert.equal(events.length,2,'a fully replayed batch must not re-emit old entries');
 }finally{panel?.setActive(false);sql.close();}
});

test('shipped migration creates every index the administrator filters use',async()=>{
 const migration=readFileSync(new URL('./migrations/20261202_system_logs.sql',import.meta.url),'utf8');
 // A database provisioned from the migration alone must match the runtime schema;
 // otherwise the startup migration is the only thing providing these indexes.
 for(const name of ['uq_system_logs_event','idx_system_logs_time','idx_system_logs_occurred','idx_system_logs_service_time','idx_system_logs_severity_time','idx_system_logs_service_severity_time',...SYSTEM_LOG_INDEXES.map(([index])=>index)])assert.ok(migration.includes(name),`${name} is missing from the shipped migration`);
});

test('additive schema provides unique replay identity and timestamp/service/severity indexes',async()=>{
 const statements=[];const db={query:async sql=>{statements.push(sql);if(sql.includes('information_schema'))return [SYSTEM_LOG_INDEXES.map(([name])=>({INDEX_NAME:name}))];}};
 await initializeSystemLogSchema(db);await initializeSystemLogSchema(db);
 assert.equal(statements.length,4);assert.match(SYSTEM_LOG_SCHEMA,/CREATE TABLE IF NOT EXISTS guildsync_system_logs/);
 for(const column of ['event_id','instance_id','occurred_at','received_at','severity','service','hostname','metadata_json','error_stack','correlation_id','application_version'])assert.ok(SYSTEM_LOG_SCHEMA.includes(column));
 assert.match(SYSTEM_LOG_SCHEMA,/UNIQUE KEY.*service.*instance_id.*event_id/);
 for(const name of ['idx_system_logs_time','idx_system_logs_service_time','idx_system_logs_severity_time','idx_system_logs_service_severity_time','idx_system_logs_instance_time','idx_system_logs_hostname_time','idx_system_logs_version_time','idx_system_logs_correlation_time'])assert.ok(SYSTEM_LOG_SCHEMA.includes(name));
});

test('existing databases receive only missing read-path indexes',async()=>{
 const statements=[];const db={query:async sql=>{
  statements.push(sql);
  if(sql.includes('information_schema'))return [[{INDEX_NAME:'idx_system_logs_instance_time'},{INDEX_NAME:'idx_system_logs_hostname_time'}]];
  return [{}];
 }};
 await initializeSystemLogSchema(db);
 assert.equal(statements.length,4);
 assert.match(statements[2],/idx_system_logs_version_time/);
 assert.match(statements[3],/idx_system_logs_correlation_time/);
});

test('one parameterized insert per batch, source binding, replay dedup and retention',async()=>{
 const calls=[],rows=new Map();
 const db={async query(sql){calls.push([sql,[]]);return [{}];},async execute(sql,args){calls.push([sql,args]);
  if(sql.includes('INSERT IGNORE'))for(let i=0;i<args.length;i+=12)rows.set(args[i+4]+args[i+5]+args[i],args.slice(i,i+12));
  return [{affectedRows:1}];}};
 const store=createSystemLogStore({pool:db,settings:{retentionDays:30,maxRows:500000,liveEnabled:true}});
 const events=[entry(),entry()];await store.appendBatch('discord-bot',events);await store.appendBatch('discord-bot',events);
 assert.equal(rows.size,2);assert.equal(calls.filter(([s])=>s.includes('INSERT IGNORE')).length,2);
 assert.ok(!JSON.stringify([...rows.values()]).includes('private-password'));
 for(const row of rows.values())assert.equal(row[4],'discord-bot');
 await store.prune();assert.ok(calls.some(([s])=>s.includes('UTC_TIMESTAMP')&&s.includes('DELETE')));
 const cutoff=calls.find(([s])=>s.startsWith('SELECT row_id FROM guildsync_system_logs ORDER BY row_id DESC LIMIT ?, 1'));
 assert.deepEqual(cutoff[1],[500000]);assert.ok(!calls.some(([s])=>s.startsWith('DELETE FROM guildsync_system_logs WHERE row_id <= ?')));
});

test('retention overflow deletes by primary-key range instead of scanning the table',async()=>{
 const calls=[];
 const db={async query(){return [{}];},async execute(sql,args){calls.push([sql,args]);
  if(/^\s*SELECT row_id/i.test(sql))return [[{row_id:40}]];
  return sql.includes('INTERVAL')?[{affectedRows:0}]:[{affectedRows:3}];}};
 const store=createSystemLogStore({pool:db,settings:{retentionDays:30,maxRows:100,liveEnabled:false}});
 assert.deepEqual(await store.prune(),{deleted:3,skipped:false});
 assert.deepEqual(calls.find(([s])=>s.startsWith('SELECT row_id'))[1],[100]);
 assert.deepEqual(calls.find(([s])=>s.startsWith('DELETE FROM guildsync_system_logs WHERE row_id <= ?'))[1],[40]);
 assert.ok(!calls.some(([s])=>s.includes('overflow_logs')));
});

test('a rejecting live consumer cannot crash logging or create unbounded pending callbacks',async()=>{
 const pool={query:async()=>[{}],execute:async sql=>sql.startsWith('SELECT')?[[{row_id:1,severity:'ERROR'}]]:[{affectedRows:1}]};
 const store=createSystemLogStore({pool,settings:{retentionDays:30,maxRows:500000,liveEnabled:true}});
 store.subscribe(async()=>{throw Error('consumer failed');});
 let calls=0,release;store.subscribe(()=>{calls++;return new Promise(resolve=>release=resolve);});
 await store.appendBatch('backend',[entry()]);await store.appendBatch('backend',[entry()]);
 await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,1);release();
});

test('a transient database outage rejects the write, then the same stable event succeeds on recovery',async()=>{
 let offline=true,inserted=0;const event=entry();
 const pool={query:async()=>[{}],execute:async(sql,args)=>{
  if(sql.includes('INSERT IGNORE')){if(offline)throw Error('database offline');inserted++;return [{affectedRows:1}];}
  return [{affectedRows:0}];
 }};
 const store=createSystemLogStore({pool,settings:{retentionDays:30,maxRows:100}});
 await assert.rejects(store.appendBatch('backend',[event]),/offline/);
 offline=false;assert.deepEqual(await store.appendBatch('backend',[event]),[event.id]);assert.equal(inserted,1);
});

test('bot ingestion rejects every other auth type, oversized batches, and acknowledges persisted ids only',async()=>{
 for(const type of ['anonymous','GuildSync user','voice-mute','discord-bot']){
  const handlers={},saved=[];const socket={guildSyncAuthenticated:type!=='anonymous',guildSyncAuthType:type,on:(n,f)=>handlers[n]=f};
  registerSystemLogSocket(socket,{store:{appendBatch:async(service,events)=>{saved.push(service);return events.map(e=>e.id);}},settings:{enabled:true,batchSize:100},now:()=>1000});
  const event=entry();let result;
  await handlers['guildsync:submit-system-logs']({entries:[event]},r=>result=r);
  assert.equal(result.ok,type==='discord-bot');if(type==='discord-bot'){assert.deepEqual(result.ids,[event.id]);assert.deepEqual(saved,['discord-bot']);}
 }
});

test('failed database write, malformed event and concurrent floods never receive success acknowledgement',async()=>{
 const handlers={};let writes=0;
 const socket={guildSyncAuthenticated:true,guildSyncAuthType:'discord-bot',on:(n,f)=>handlers[n]=f};
 registerSystemLogSocket(socket,{store:{appendBatch:async()=>{writes++;throw Error('db password=private');}},settings:{enabled:true,batchSize:2},now:()=>1000});
 const submit=async payload=>{let result;await handlers['guildsync:submit-system-logs'](payload,r=>result=r);return result;};
 assert.equal((await submit({entries:[entry()]})).ok,false);
 assert.equal((await submit({entries:Array.from({length:501},entry)})).ok,false);
 assert.equal((await submit({entries:[{...entry(),id:'bad'}]})).ok,false);
 assert.equal(writes,1);
 assert.ok(!JSON.stringify(await submit({entries:[entry()]})).includes('private'));
});

test('an acknowledgement callback failure cannot reject the logging socket handler',async()=>{
 const handlers={},socket={guildSyncAuthenticated:true,guildSyncAuthType:'discord-bot',on:(name,fn)=>handlers[name]=fn};
 registerSystemLogSocket(socket,{store:{appendBatch:async(_s,entries)=>entries.map(e=>e.id)},settings:{enabled:true}});
 await assert.doesNotReject(handlers['guildsync:submit-system-logs']({entries:[entry()]},()=>{throw Error('connection closed');}));
});
