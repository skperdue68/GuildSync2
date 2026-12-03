import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createSystemLogStore} from './system-log-store.js';

const event=severity=>({id:randomUUID(),instanceId:randomUUID(),timestamp:new Date().toISOString(),severity,service:'backend',hostname:'host',message:severity});

test('per-service severity overrides filter central storage without changing the global floor',async()=>{
 const inserted=[];
 const pool={query:async()=>[{}],execute:async(sql,params)=>{
  if(sql.startsWith('INSERT')){inserted.push(params);return [{affectedRows:1}];}
  if(sql.startsWith('DELETE'))return [{affectedRows:0}];
  if(sql.includes('information_schema'))throw Error('unavailable');
  return [[{total:0,oldest:null,newest:null}]];
 }};
 const store=createSystemLogStore({pool,settings:{enabled:true,level:'WARN',serviceLevels:{backend:'INFO','discord-bot':'INHERIT'},retentionDays:30,maxRows:100}});
 await store.appendBatch('backend',[event('INFO'),event('DEBUG')]);
 assert.equal(inserted.length,1);assert.match(inserted[0].join(','),/INFO/);
 await store.appendBatch('discord-bot',[event('INFO')]);
 assert.equal(inserted.length,1,'the bot inherits the global WARN floor');
});

test('statistics expose storage, flush and cleanup state and delete-before is bounded',async()=>{
 let deleted=0;
 const pool={query:async()=>[{}],execute:async sql=>{
  if(sql.startsWith('DELETE')){deleted=3;return [{affectedRows:3}];}
  if(sql.includes('information_schema'))return [[{bytes:8192}]];
  return [[{total:12,oldest:'2026-01-01 00:00:00.000',newest:'2026-02-01 00:00:00.000'}]];
 }};
 const store=createSystemLogStore({pool,settings:{enabled:true,level:'INFO',retentionDays:30,maxRows:100}});
 await store.appendBatch('backend',[event('INFO')]);
 const stats=await store.stats();
 assert.equal(stats.total,12);assert.equal(stats.storageBytes,8192);assert.ok(stats.lastSuccessfulWrite);
 await assert.rejects(store.deleteBefore('2999-01-01'),/future/);
 assert.equal(await store.deleteBefore('2026-01-15'),3);assert.equal(deleted,3);
 await store.resetStats();assert.equal((await store.stats()).failedWrites,0);
});