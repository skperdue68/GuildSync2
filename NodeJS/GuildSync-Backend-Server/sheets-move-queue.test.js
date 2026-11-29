import test from 'node:test';
import assert from 'node:assert/strict';
import {initializeSheetsMoveQueue,enqueueSheetsMove,createSheetsMoveStore,startSheetsMoveRecovery,reconcileSheetsMovesBeforeArchive} from './sheets-move-queue.js';

function fixture(){
 const row={original_event_id:'11',moved_event_id:'12',uploaded_by:'banker',attempts:0,status:'pending',next_attempt_at:0};
 const calls=[];
 const store={
  async pending(id,now){calls.push(['pending',id]);return row.status==='pending'&&row.next_attempt_at<=now?[{...row}]:[];},
  async attempted(item,id,now){row.attempts++;row.next_attempt_at=now+Math.min(3600,60*2**Math.min(6,item.attempts));},
  async completed(){row.status='synced';},
  async failed(item,error){row.last_error=error.message;}
 };
 return {row,store,calls};
}
const config=()=>({enabled:true,spreadsheetId:'sheet'});
const log=async()=>{};
test('schema and enqueue use durable per-spreadsheet move key and preserve existing jobs',async()=>{
 const calls=[];const db={query:async(...a)=>calls.push(a),execute:async(...a)=>calls.push(a)};
 await initializeSheetsMoveQueue(db);
 assert.match(calls[0][0],/CREATE TABLE IF NOT EXISTS guildsync_sheets_move_queue/);
 assert.match(calls[0][0],/PRIMARY KEY \(spreadsheet_id, moved_event_id\)/);
 await enqueueSheetsMove(db,{originalEventId:11,movedEventId:12,uploadedBy:'banker'},{spreadsheetId:'sheet'});
 assert.match(calls[1][0],/INSERT IGNORE/);assert.deepEqual(calls[1][1],['sheet','11','12','banker']);
 await enqueueSheetsMove(db,{originalEventId:11,movedEventId:12},{});assert.equal(calls.length,2);
});
test('failed move persists retry and succeeds after a worker restart',async()=>{
 const f=fixture();let time=100;let invocations=0;const seen=[];
 const options={store:f.store,config,now:()=>time,log,schedule:false,loadEntries:async()=>[],sync:async(job,io)=>{seen.push(job);assert.equal(typeof io.loadEntries,'function');if(++invocations===1)throw Error('offline');return {deferred:false};}};
 const first=startSheetsMoveRecovery(null,options);await first.tick();first.stop();
 assert.equal(f.row.status,'pending');assert.equal(f.row.attempts,1);assert.equal(f.row.next_attempt_at,160);assert.equal(f.row.last_error,'offline');
 const second=startSheetsMoveRecovery(null,options);await second.tick();assert.equal(invocations,1);
 time=160;await second.tick();assert.equal(f.row.status,'synced');assert.equal(invocations,2);
 assert.deepEqual(seen[0],{spreadsheetId:'sheet',originalEventId:'11',movedEventId:'12',uploadedBy:'banker'});
});
test('deferred periods and disabled sync responses remain pending with backoff',async()=>{
 for(const result of [{deferred:true},{enabled:false,deferred:false}]){
  const f=fixture();let time=100;let count=0;
  const worker=startSheetsMoveRecovery(null,{store:f.store,config,now:()=>time,log,schedule:false,sync:async()=>{count++;return result;}});
  await worker.tick();await worker.tick();assert.equal(f.row.status,'pending');assert.equal(count,1);assert.equal(f.row.next_attempt_at,160);
  time=160;await worker.tick();assert.equal(count,2);assert.equal(f.row.next_attempt_at,280);
 }
});
test('disabled settings never read jobs, load entries, or write',async()=>{
 const f=fixture();const worker=startSheetsMoveRecovery(null,{store:f.store,config:()=>({enabled:false,spreadsheetId:'sheet'}),schedule:false,loadEntries:()=>assert.fail(),sync:()=>assert.fail(),log});
 await worker.tick();assert.deepEqual(f.calls,[]);assert.equal(f.row.attempts,0);
});
test('overlapping ticks share one operation and stop prevents future work',async()=>{
 const f=fixture();let release;const blocked=new Promise(r=>release=r);let count=0;
 const worker=startSheetsMoveRecovery(null,{store:f.store,config,schedule:false,now:()=>100,log,sync:async()=>{count++;await blocked;return {deferred:false};}});
 const a=worker.tick();const b=worker.tick();assert.equal(a,b);await new Promise(r=>setImmediate(r));assert.equal(count,1);
 release();await Promise.all([a,b]);worker.stop();await worker.tick();assert.equal(count,1);
});
test('SQL store scopes every operation to spreadsheet and pending jobs',async()=>{
 const calls=[];const db={execute:async(...a)=>{calls.push(a);return [[]];}};const store=createSheetsMoveStore(db);const row={moved_event_id:'12',attempts:0};
 await store.pending('sheet',100);await store.attempted(row,'sheet',100);await store.failed(row,Error('offline'),'sheet');await store.completed(row,'sheet');
 assert.deepEqual(calls[0][1],['sheet',100]);assert.deepEqual(calls[1][1],[160,'sheet','12']);assert.deepEqual(calls[2][1],['offline','sheet','12']);assert.deepEqual(calls[3][1],['sheet','12']);
 for(const [sql] of calls)assert.match(sql,/spreadsheet_id=\?/);
});

test('archive store loads every pending move regardless of future retry deadline or page size',async()=>{
 const calls=[];const rows=Array.from({length:101},(_,i)=>({moved_event_id:String(i)}));
 const store=createSheetsMoveStore({execute:async(...args)=>{calls.push(args);return [rows];}});
 assert.equal((await store.pendingForArchive('sheet')).length,101);
 assert.deepEqual(calls[0][1],['sheet']);assert.match(calls[0][0],/status='pending'/);
 assert.doesNotMatch(calls[0][0],/next_attempt_at\s*<=|LIMIT/i);
});
test('archive reconciliation processes future retries directly inside the existing coordinator',async()=>{
 const f=fixture();f.row.next_attempt_at=99999;
 f.store.pendingForArchive=async id=>{assert.equal(id,'sheet');return [{...f.row}];};
 const loadEntries=async()=>[];let called=0;
 await reconcileSheetsMovesBeforeArchive(null,{store:f.store,config,now:()=>100,log,loadEntries,sync:async(job,options)=>{
  called++;assert.deepEqual(job,{spreadsheetId:'sheet',originalEventId:'11',movedEventId:'12',uploadedBy:'banker'});
  assert.equal(options.loadEntries,loadEntries);assert.equal(options.log,log);
  assert.equal(await options.coordinate(()=>Promise.resolve('already held')),'already held');
  return {enabled:true,deferred:false};
 }});
 assert.equal(called,1);assert.equal(f.row.status,'synced');assert.equal(f.row.attempts,1);
});
test('archive reconciliation persists a failed attempt and throws to prevent archive copy',async()=>{
 const f=fixture();f.store.pendingForArchive=async()=>[{...f.row}];
 const error=Error('offline');
 await assert.rejects(reconcileSheetsMovesBeforeArchive(null,{store:f.store,config,now:()=>100,log,sync:async()=>{throw error;}}),e=>e===error);
 assert.equal(f.row.status,'pending');assert.equal(f.row.attempts,1);assert.equal(f.row.next_attempt_at,160);assert.equal(f.row.last_error,'offline');
});
test('archive reconciliation retains deferred moves and still processes completed moves',async()=>{
 const rows=[{original_event_id:'1',moved_event_id:'2',attempts:0},{original_event_id:'3',moved_event_id:'4',attempts:0}];
 const attempted=[],completed=[];const store={pendingForArchive:async()=>rows,attempted:async row=>attempted.push(row.moved_event_id),completed:async row=>completed.push(row.moved_event_id),failed:()=>assert.fail()};
 await reconcileSheetsMovesBeforeArchive(null,{store,config,log,sync:async job=>({enabled:true,deferred:job.movedEventId==='2'})});
 assert.deepEqual(attempted,['2','4']);assert.deepEqual(completed,['4']);
});
test('disabled archive reconciliation is inert; disabling during sync blocks archive',async()=>{
 const f=fixture();f.store.pendingForArchive=async()=>[{...f.row}];
 await reconcileSheetsMovesBeforeArchive(null,{config:()=>({enabled:false,spreadsheetId:'sheet'}),store:{pendingForArchive:()=>assert.fail()},loadEntries:()=>assert.fail(),sync:()=>assert.fail()});
 await assert.rejects(reconcileSheetsMovesBeforeArchive(null,{store:f.store,config,log,sync:async()=>({enabled:false,deferred:false})}),/disabled/i);
 assert.equal(f.row.status,'pending');assert.match(f.row.last_error,/disabled/i);
});
