import test from 'node:test';
import assert from 'node:assert/strict';
import {syncBankingMoveToGoogleSheets} from './google-sheets-banking-move.js';
const target = {eventId:'new',type:'monthly',time:100,displayName:'Player',amount:2503,ticketAmount:1,dataSource:'ManualMovedMonthlyTicket'};
function fixture({entry=target,full=false,period='09/26/26',fail=false}={}) {
 const cells=new Map(),notes=new Map(),batches=[];
 const key=(id,r,c)=>`${id}:${r}:${c}`;
 const set=(id,r,c,v)=>cells.set(key(id,r,c),v);
 const get=(id,r,c)=>cells.get(key(id,r,c))??'';
 set(7,4,3,'old');set(7,4,4,'Player');set(7,4,5,500);set(7,4,6,'=F5/500');set(7,4,7,20);
 set(7,5,3,'unrelated');set(7,5,7,30);set(8,4,6,'=F5/2500');
 if(full)for(let r=4;r<254;r++)set(8,r,3,'occupied-'+r);
 const request=async(token,url,init={})=>{
  const decoded=decodeURIComponent(url);
  if(decoded.includes('?fields=sheets('))return {sheets:[{properties:{title:'bi-weekly raffle',sheetId:7,gridProperties:{rowCount:300,columnCount:20}}},{properties:{title:'50/50',sheetId:8,gridProperties:{rowCount:300,columnCount:20}}}]};
  if(decoded.includes('includeGridData=true')) {
   const id=decoded.includes("'50/50'")?8:7;
   const m=/!([A-Z]+)(\d+):([A-Z]+)(\d+)/.exec(decoded);assert.ok(m,decoded);
   const col=x=>[...x].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1;
   return {sheets:[{data:[{startRow:Number(m[2])-1,startColumn:col(m[1]),rowData:Array.from({length:Number(m[4])-Number(m[2])+1},(_,r)=>({values:Array.from({length:col(m[3])-col(m[1])+1},(_,c)=>({note:notes.get(key(id,Number(m[2])-1+r,col(m[1])+c))||''}))}))}]}]};
  }
  if(decoded.includes('!P7')||decoded.includes('!R7'))return {values:[[period]]};
  if(decoded.includes('/values/')) {
   const m=/!'?([A-Z]+)(\d+):([A-Z]+)(\d+)/.exec(decoded);
   assert.ok(m,decoded);const col=s=>[...s].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1;
   const id=decoded.includes("'50/50'")?8:7;
   return {values:Array.from({length:Number(m[4])-Number(m[2])+1},(_,i)=>Array.from({length:col(m[3])-col(m[1])+1},(_,j)=>get(id,Number(m[2])-1+i,col(m[1])+j)))};
  }
  if(decoded.endsWith(':batchUpdate')) {
   if(fail)throw Error('Google unavailable');
   const requests=JSON.parse(init.body).requests;batches.push(requests);
   for(const req of requests){if(req.addConditionalFormatRule || req.deleteConditionalFormatRule)continue;assert.ok(req.updateCells,'only managed cell updates allowed');const u=req.updateCells;assert.equal(u.fields.includes('Format'),false);const range=u.range||u.start;const r=range.startRowIndex??range.rowIndex,c=range.startColumnIndex??range.columnIndex;
    if(u.rows)u.rows[0].values.forEach((cell,j)=>{set(range.sheetId,r,c+j,Object.values(cell.userEnteredValue||{})[0]??'');if(u.fields.includes('note'))notes.set(key(range.sheetId,r,c+j),cell.note||'');});
    else for(let j=c;j<range.endColumnIndex;j++)set(range.sheetId,r,j,'');
   }
   return {};
  }
  throw Error(decoded);
 };
 const opts={request,context:async()=>({settings:{biweeklyTab:'bi-weekly raffle',fiftyFiftyTab:'50/50'},token:'test',url:'https://sheets.googleapis.com/v4/spreadsheets/fixture'}),coordinate:async fn=>fn(),loadEntries:async()=>[entry],raffleDay:async()=> '2026-09-26',log:async()=>{}};
 return {get,set,setNote:(id,r,c,n)=>notes.set(key(id,r,c),n),getNote:(id,r,c)=>notes.get(key(id,r,c))||'',batches,opts,run:()=>syncBankingMoveToGoogleSheets({spreadsheetId:'fixture',originalEventId:'old',movedEventId:'new'},opts)};
}
test('move clears only original inputs and bonus, writes replacement atomically and preserves formulas and other rows',async()=>{
 const f=fixture();await f.run();assert.equal(f.batches.length,1);assert.equal(f.get(7,4,3),'unrelated');assert.equal(f.get(7,4,7),30);assert.equal(f.get(7,4,6),'=F5/500');assert.equal(f.get(7,5,3),'');assert.equal(f.get(7,5,7),'');assert.equal(f.get(8,4,3),'new');assert.equal(f.get(8,4,5),2500);assert.equal(f.get(8,4,6),'=F5/2500');
 await f.run();assert.equal(f.get(8,4,3),'new','retry must not duplicate rows');assert.equal(f.get(8,5,3),'');
});
test('full destination and failed Google batch leave original intact',async()=>{
 for(const options of [{full:true},{fail:true}]){const f=fixture(options);await assert.rejects(f.run());assert.equal(f.get(7,4,3),'old');assert.equal(f.batches.length,0);}
});
test('Other and an intermediate moved replacement remove the original without inserting raffle data',async()=>{
 for(const type of ['other','moved']){const f=fixture({entry:{...target,type}});assert.equal((await f.run()).deferred,false);assert.equal(f.get(7,4,3),'unrelated');assert.equal(f.get(8,4,3),'');}
});
test('a different destination period clears the old row and defers the replacement',async()=>{
 const f=fixture({period:'10/24/26'});assert.equal((await f.run()).deferred,true);assert.equal(f.get(7,4,3),'unrelated');assert.equal(f.get(8,4,3),'');
});
test('formula cells in managed ranges are preserved and cannot be chosen as empty destination inputs',async()=>{
 const f=fixture();f.set(7,4,5,'=SUM(A1:A2)');f.set(7,4,7,'=2+2');f.set(8,4,5,'=42');await f.run();assert.equal(f.get(7,4,5),'=SUM(A1:A2)');assert.equal(f.get(7,4,7),'=2+2');assert.equal(f.get(8,4,5),'=42');assert.equal(f.get(8,5,3),'new');
});
test('donation sources and destinations use their own bounded input ranges',async()=>{
 const f=fixture({entry:{...target,ticketAmount:0}});f.set(7,4,3,'');f.set(7,61,15,'old');f.set(7,61,16,'Player');f.set(7,61,17,100);await f.run();assert.equal(f.get(7,61,15),'');assert.equal(f.get(8,35,13),'new');assert.equal(f.get(8,35,15),2500);
});
test('missing replacement fails before any removal',async()=>{const f=fixture();f.opts.loadEntries=async()=>[];await assert.rejects(f.run(),/replacement/i);assert.equal(f.batches.length,0);});

test('reverse move removes the 50/50 input and puts replacement on Bi-Weekly without moving formulas',async()=>{
 const f=fixture({entry:{...target,type:'biweekly',amount:1001,ticketAmount:2}});f.set(7,4,3,'');f.set(7,4,4,'');f.set(7,4,5,'');f.set(7,4,7,'');f.set(8,4,3,'old');f.set(8,4,4,'Player');f.set(8,4,5,1000);await f.run();assert.equal(f.get(8,4,3),'');assert.equal(f.get(7,4,3),'new');assert.equal(f.get(7,4,5),1000);assert.equal(f.get(7,4,6),'=F5/500');
});
test('a mismatched officer ticket count keeps actual gold and sheet formula and installs an amber review rule',async()=>{
 const f=fixture({entry:{...target,amount:501,ticketAmount:1,totalTickets:1}});await f.run();assert.equal(f.get(8,4,5),500);assert.equal(f.get(8,4,6),'=F5/2500');const rule=f.batches[0].find(r=>r.addConditionalFormatRule).addConditionalFormatRule.rule;assert.ok(rule.booleanRule.condition.values[0].userEnteredValue.includes('N($G5)+N($H5)'));assert.ok(rule.booleanRule.format.backgroundColor.red>0.8);
});
test('compaction stops at an unidentified input row or formula in a managed input cell',async()=>{
 const f=fixture();f.set(7,5,3,'');f.set(7,5,4,'Reserved manually');f.set(7,6,3,'below-barrier');f.set(7,6,4,'Player B');f.set(7,6,5,1000);await f.run();assert.equal(f.get(7,4,3),'');assert.equal(f.get(7,5,4),'Reserved manually');assert.equal(f.get(7,6,3),'below-barrier');
});


test('input compaction keeps purchase and bonus notes with the surviving entry',async()=>{
 const f=fixture();f.setNote(7,5,4,'Member reference');f.setNote(7,5,7,'30 bonus tickets');await f.run();assert.equal(f.get(7,4,3),'unrelated');assert.equal(f.getNote(7,4,4),'Member reference');assert.equal(f.getNote(7,4,7),'30 bonus tickets');assert.equal(f.getNote(7,5,4),'');assert.equal(f.getNote(7,5,7),'');
});


test('insertion preserves standalone officer notes instead of attaching them to a new purchase',async()=>{
 for(const col of [4,7]){const f=fixture();f.setNote(8,4,col,'Officer reserved this cell');await f.run();assert.equal(f.get(8,4,3),'');assert.equal(f.getNote(8,4,col),'Officer reserved this cell');assert.equal(f.get(8,5,3),'new');}
});
