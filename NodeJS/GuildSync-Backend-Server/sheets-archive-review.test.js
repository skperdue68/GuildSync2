import test from 'node:test';
import assert from 'node:assert/strict';
import {clearArchiveMoveReviews} from './sheets-archive-review.js';
const own={booleanRule:{condition:{type:'CUSTOM_FORMULA',values:[{userEnteredValue:'=AND(N("GuildSync move review:123")=0,TRUE)'}]}}};
test('verified archive removes only owned review rules, never values, formulas, formatting or working workbook',async()=>{
 const calls=[];const opts={context:async id=>{assert.equal(id,'archive');return {token:'test',url:'https://sheets.example/archive'};},request:async(token,url,init)=>{calls.push({url,init});return {sheets:[{properties:{sheetId:7},conditionalFormats:[{booleanRule:{condition:{type:'NUMBER_GREATER'}}},own]}]};}};
 assert.equal(await clearArchiveMoveReviews('archive','working',opts),1);assert.equal(calls.length,2);assert.deepEqual(JSON.parse(calls[1].init.body),{requests:[{deleteConditionalFormatRule:{sheetId:7,index:1}}]});
 await assert.rejects(clearArchiveMoveReviews('working','working',opts),/distinct/);assert.equal(calls.length,2);
});
test('archive without review rules performs no write',async()=>{
 let calls=0;assert.equal(await clearArchiveMoveReviews('archive','working',{context:async()=>({token:'x',url:'archive'}),request:async()=>{calls++;return {sheets:[]};}}),0);assert.equal(calls,1);
});
