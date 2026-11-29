import test from 'node:test';
import assert from 'node:assert/strict';
import {pendingReceiptCount} from './receipt-tray.js';
test('receipt indicator includes actionable unsent, queued, and own written receipts',()=>{
 assert.equal(pendingReceiptCount({allowed:true,unsent:3,queued:2,written:4}),9);
});
test('logout, user switch, and revoked permissions clear receipt indicator',()=>{
 for(const allowed of [false,undefined])assert.equal(pendingReceiptCount({allowed,unsent:3,queued:2,written:4}),0);
});
test('invalid counts cannot leak NaN or negative badges',()=>{
 assert.equal(pendingReceiptCount({allowed:true,unsent:NaN,queued:-1,written:2}),2);
});
import {createReceiptTrayPublisher} from './receipt-tray.js';
test('a pending native update finishes before logout clear; intermediate counts coalesce',async()=>{
 let release;
 const sent=[];
 const publish=createReceiptTrayPublisher(count=>{
  sent.push(count);
  return sent.length===1 ? new Promise(resolve=>{release=resolve;}) : Promise.resolve();
 });
 const flushing=publish(8);
 publish(3);
 publish(0);
 assert.deepEqual(sent,[8]);
 release();
 await flushing;
 assert.deepEqual(sent,[8,0]);
});
test('a rejected native update does not prevent a queued logout clear',async()=>{
 let reject;
 const sent=[];
 const publish=createReceiptTrayPublisher(count=>{
  sent.push(count);
  return sent.length===1 ? new Promise((_,fail)=>{reject=fail;}) : Promise.resolve();
 });
 const flushing=publish(4);
 publish(0);
 reject(new Error('temporary bridge failure'));
 await flushing;
 assert.deepEqual(sent,[4,0]);
});
