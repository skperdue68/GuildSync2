import test from 'node:test';
import assert from 'node:assert/strict';
import {createSystemLogger,systemLogSettings} from './system-log-core.js';
import {startSystemLogPersistence} from './system-log-runtime.js';
const logger=()=>createSystemLogger({service:'backend',schedule:false,settings:{...systemLogSettings({}),consoleEnabled:false,fileFallback:false,writeTimeoutMs:20,shutdownMs:100}});

test('logging pool construction failure cannot prevent service startup',async()=>{
 const log=logger();const runtime=startSystemLogPersistence({logger:log,createPool:()=>{throw Error('pool setup failed');},schedule:false});
 assert.equal(log.stats().failed,1);log.info('still operational');await runtime.stop();
});

test('timed out acquisition releases a late connection and never grows the application pool queue',async()=>{
 let releaseConnection,releaseCount=0;
 const pending=new Promise(resolve=>releaseConnection=resolve);const log=logger();
 const runtime=startSystemLogPersistence({logger:log,schedule:false,createPool:options=>{
  assert.equal(options.connectionLimit,2);assert.equal(options.queueLimit,2);
  return {getConnection:()=>pending,end:async()=>{}};
 }});
 log.info('record');await log.flush();await new Promise(resolve=>setTimeout(resolve,30));releaseConnection({release(){releaseCount++;}});await new Promise(resolve=>setImmediate(resolve));
 assert.equal(releaseCount,1);assert.ok(log.stats().failed>0);await runtime.stop();
});

test('query timeout destroys diagnostic connection instead of retaining it forever',async()=>{
 let destroyed=0;const log=logger();
 const runtime=startSystemLogPersistence({logger:log,schedule:false,createPool:()=>({
  getConnection:async()=>({query:()=>new Promise(()=>{}),destroy(){destroyed++;},release(){assert.fail('broken connection reused');}}),end:async()=>{}
 })});
 log.info('record');await log.flush();await new Promise(resolve=>setTimeout(resolve,30));assert.equal(destroyed,1);await runtime.stop();
});
