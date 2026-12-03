import test from 'node:test';
import assert from 'node:assert/strict';
import {createOnboardingStore} from './discord-onboarding-store.js';
test('SQL claims lock guild state and commit or roll back before releasing',async()=>{
 for(const fail of [false,true]) {
  const calls=[];const connection={beginTransaction:async()=>calls.push('begin'),execute:async(sql,args)=>{calls.push(sql);return [[]];},
   commit:async()=>calls.push('commit'),rollback:async()=>calls.push('rollback'),release:()=>calls.push('release')};
  const store=createOnboardingStore({getConnection:async()=>connection});
  const run=store.atomic('123',async()=>{calls.push('work');if(fail)throw Error('failed');return 7;});
  if(fail)await assert.rejects(run,/failed/);else assert.equal(await run,7);
  assert.ok(calls[2].endsWith('FOR UPDATE'));assert.deepEqual(calls.slice(-3),['work',fail?'rollback':'commit','release']);
 }
});
test('SQL store retains completed state and queries confirmed links only',async()=>{
 const queries=[];const db={execute:async(sql,args)=>{
  queries.push({sql,args});
  if(sql.startsWith('SELECT * FROM guildsync_discord_onboarding_deliveries'))return [[{delivery_id:'job',guild_id:'g',discord_id:'u',kind:'reminder',status:'done',payload_json:'{"threadId":"thread","messageId":"message"}',claim_token:null,lease_until:0,retry_at:0}]];
  return [[]];
 }};
 const store=createOnboardingStore(db);const job=await store.job('job');assert.equal(job.status,'done');assert.equal(job.threadId,'thread');
 await store.confirmed('u');assert.match(queries.at(-1).sql,/link_status='linked' AND auto_link_blocked=0/);
 await store.promotionCandidates({gangsterRoleId:'123'});assert.match(queries.at(-1).sql,/r.role_id=\?/);assert.deepEqual(queries.at(-1).args,['123']);
 await store.putJob(job);assert.ok(queries.at(-1).args.every(value=>value!==undefined));
});

test('default promotion candidates use the plural Gangsters Discord rank',async()=>{
 const queries=[];const store=createOnboardingStore({execute:async(sql,args)=>{queries.push({sql,args});return [[]];}});
 await store.promotionCandidates({});assert.deepEqual(queries.at(-1).args,['gangsters']);
});

test('configured role names select promotion candidates case insensitively',async()=>{
 const queries=[],store=createOnboardingStore({execute:async(sql,args)=>{queries.push({sql,args});return [[]];}});
 await store.promotionCandidates({gangsterRoleId:' GANGSTERS '});assert.match(queries[0].sql,/LOWER\(TRIM\(r.role_name\)\)=\?/);assert.deepEqual(queries[0].args,['gangsters']);
});

const connection=(execute)=>({beginTransaction:async()=>{},execute,commit:async()=>{},rollback:async()=>{},release:()=>{}});
const deadlock=()=>Object.assign(Error('Deadlock found when trying to get lock; try restarting transaction'),{code:'ER_LOCK_DEADLOCK',errno:1213});

test('a deadlocked or timed-out transaction is replayed on a fresh connection',async()=>{
 let attempts=0;const delays=[];
 const store=createOnboardingStore({getConnection:async()=>{attempts++;return connection(async()=>{
  if(attempts===1)throw Object.assign(Error('Lock wait timeout exceeded; try restarting transaction'),{errno:1205});
  return [[]];});}},{sleep:async ms=>delays.push(ms)});
 assert.equal(await store.atomic('123',async()=>7),7);
 assert.equal(attempts,2);assert.deepEqual(delays,[20]);
});

test('a persistent deadlock fails after the retry budget',async()=>{
 let attempts=0;
 const store=createOnboardingStore({getConnection:async()=>{attempts++;return connection(async()=>{throw deadlock();});}},{sleep:async()=>{}});
 await assert.rejects(store.atomic('123',async()=>1),/Deadlock/);
 assert.equal(attempts,3);
});

test('non-deadlock failures are not replayed',async()=>{
 let attempts=0,sleeps=0;
 const store=createOnboardingStore({getConnection:async()=>{attempts++;return connection(async()=>{throw Object.assign(Error('missing table'),{code:'ER_NO_SUCH_TABLE'});});}},{sleep:async()=>{sleeps++;}});
 await assert.rejects(store.atomic('123',async()=>1),/missing table/);
 assert.equal(attempts,1);assert.equal(sleeps,0);
});
