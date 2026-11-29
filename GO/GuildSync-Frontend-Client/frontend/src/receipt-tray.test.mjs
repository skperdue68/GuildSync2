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
