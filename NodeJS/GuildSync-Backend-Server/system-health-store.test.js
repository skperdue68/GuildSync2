import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {createSystemHealthStore,initializeSystemHealthSchema,HEALTH_SNAPSHOT_SCHEMA,HEALTH_HISTORY_SCHEMA} from './system-health-store.js';
const record=()=>{const instanceId=randomUUID();return {collectorId:instanceId,service:'discord-bot',instanceId,component:'gateway',state:'Degraded',sequence:3,observedAt:new Date().toISOString(),metrics:{}};};
test('health history has additive schemas, idempotent batches and guarded snapshot ordering',async()=>{
 const calls=[];const pool={query:async sql=>{calls.push([sql,[]]);return [[]];},execute:async(sql,args)=>{calls.push([sql,args]);return [[]];}};
 await initializeSystemHealthSchema(pool);assert.ok(calls.some(([s])=>s.includes('guildsync_health_history')));assert.ok(calls.some(([s])=>s.includes('guildsync_service_health')));
 const store=createSystemHealthStore({pool,settings:{retentionDays:30,maxHistoryRows:500000}}),r=record();
 const event={id:randomUUID(),instanceId:r.instanceId,timestamp:new Date().toISOString(),severity:'WARN',message:'state changed',metadata:[{healthTransition:{fromState:'Operational',toState:r.state,record:r}}]};
 assert.deepEqual(await store.appendEvents('discord-bot',[event]),[event.id]);await store.appendEvents('discord-bot',[event]);
 assert.ok(calls.some(([s])=>s.includes('INSERT IGNORE INTO guildsync_health_history')));
 assert.ok(calls.some(([s])=>s.includes('VALUES(sequence) >= sequence')));
 await store.prune();assert.ok(calls.some(([s])=>s.includes('INTERVAL ? DAY')));
});
test('health history overflow prunes by primary-key range',async()=>{
 const calls=[];const pool={query:async()=>[[]],execute:async(sql,args)=>{calls.push([sql,args]);
  return /^\s*SELECT row_id/i.test(sql)?[[{row_id:7}]]:[{affectedRows:2}];}};
 await createSystemHealthStore({pool,settings:{retentionDays:30,maxHistoryRows:5}}).prune();
 assert.deepEqual(calls.find(([s])=>s.startsWith('SELECT row_id'))[1],[5]);
 assert.deepEqual(calls.find(([s])=>s.startsWith('DELETE FROM guildsync_health_history WHERE row_id <= ?'))[1],[7]);
 assert.ok(!calls.some(([s])=>s.includes('health_overflow')));
});
test('bot cannot forge backend observations and health history reads are bounded and parameterized',async()=>{
 const calls=[],pool={query:async()=>[[]],execute:async(sql,args)=>{calls.push([sql,args]);return [[]];}};
 const store=createSystemHealthStore({pool,settings:{retentionDays:30,maxHistoryRows:500000}}),r=record();
 await assert.rejects(store.appendEvents('discord-bot',[{id:randomUUID(),instanceId:r.instanceId,timestamp:new Date().toISOString(),severity:'INFO',metadata:[{healthTransition:{record:{...r,service:'backend'}}}]}]));
 await store.history({service:"x' OR 1=1",limit:9999,cursor:0});const [sql,args]=calls.at(-1);assert.ok(!sql.includes("x' OR"));assert.equal(args.at(-1),100);
});

test('SQL-backed history replay deduplicates and older replay cannot replace a newer snapshot',async()=>{
 const db=new DatabaseSync(':memory:');
 const schema=s=>s.replace(/,? INDEX [^\n]+/g,'').replace(/,\n INDEX[^\n]+/g,'')
 .replace('BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY','INTEGER PRIMARY KEY AUTOINCREMENT')
 .replace(/UNIQUE KEY \w+ /g,'UNIQUE ').replace(/,\s*\)/g,')').replace(/ CHARACTER SET[\s\S]*$/,'');
 const pool={query:async sql=>{db.exec(schema(sql));return [[]];},execute:async(sql,args)=>{
 if(sql.includes('INSERT INTO guildsync_service_health'))sql=sql.split(' ON DUPLICATE KEY UPDATE')[0]+` ON CONFLICT(collector_id,service,instance_id,component) DO UPDATE SET state=excluded.state,observed_at=excluded.observed_at,snapshot_json=excluded.snapshot_json,sequence=excluded.sequence WHERE excluded.sequence>=guildsync_service_health.sequence`;
 sql=sql.replace('INSERT IGNORE','INSERT OR IGNORE').replaceAll('UTC_TIMESTAMP(3)',"datetime('now')");
 return [{affectedRows:db.prepare(sql).run(...args).changes}];}};
 try{
 const store=createSystemHealthStore({pool,settings:{retentionDays:30,maxHistoryRows:500000}}),r=record();
 const event=(row)=>({id:randomUUID(),instanceId:r.instanceId,timestamp:new Date().toISOString(),severity:'INFO',message:'state',metadata:[{healthTransition:{fromState:'Unknown',record:row}}]});
 const first=event(r);await store.appendEvents('discord-bot',[first]);await store.appendEvents('discord-bot',[first]);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM guildsync_health_history').get().n,1);
 await store.appendEvents('discord-bot',[event({...r,state:'Operational',sequence:4})]);await store.appendEvents('discord-bot',[first]);
 assert.equal(db.prepare('SELECT state FROM guildsync_service_health').get().state,'Operational');
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM guildsync_health_history').get().n,2);
 }finally{db.close();}
});
