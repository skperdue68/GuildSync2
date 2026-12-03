import test from 'node:test';
import assert from 'node:assert/strict';
import {createHealthRegistry} from './system-health-core.js';
import {configureHealthReporter} from './system-health-hooks.js';
import {startDepositMailSweep} from './deposit-mail-sweep.js';
import {startSheetsMoveRecovery} from './sheets-move-queue.js';
test('real receipt sweep reports idle checks and successful work without changing results',async()=>{
 const registry=createHealthRegistry({identity:{service:'backend',instanceId:'test'}});configureHealthReporter(registry);
 try{
  let count=0;const worker=startDepositMailSweep({}, {schedule:false,release:async()=>count,notify:async()=>{}});
  assert.equal(await worker.tick(),0);let row=registry.snapshot().components.find(r=>r.component==='receipt-lease-sweep');assert.equal(row.state,'Operational');assert.equal(row.lastSuccessfulOperation,null);
  count=2;assert.equal(await worker.tick(),2);row=registry.snapshot().components.find(r=>r.component==='receipt-lease-sweep');assert.ok(row.lastSuccessfulOperation);worker.stop();
 }finally{configureHealthReporter(null);}
});
test('a swallowed Sheets retry failure remains visible as degraded health',async()=>{
 const registry=createHealthRegistry({identity:{service:'backend',instanceId:'test'}});configureHealthReporter(registry);
 try{
  const worker=startSheetsMoveRecovery({}, {schedule:false,config:()=>({enabled:true,spreadsheetId:'test'}),loadEntries:async()=>[],log:async()=>{},
   store:{pending:async()=>[{original_event_id:'one',moved_event_id:'two'}],attempted:async()=>{},failed:async()=>{}},sync:async()=>{throw Error('Google unavailable');}});
  await worker.tick();const row=registry.snapshot().components.find(r=>r.component==='sheets-moves');assert.equal(row.state,'Degraded');assert.ok(row.lastError.includes('Google'));assert.equal(row.retryCount,1);worker.stop();
 }finally{configureHealthReporter(null);}
});
