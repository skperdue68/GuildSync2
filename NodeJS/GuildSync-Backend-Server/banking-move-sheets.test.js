import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('./guildsync-database-actions.js',import.meta.url),'utf8');
const start=source.indexOf('export async function moveBankingEntry('),end=source.indexOf('\nfunction normalizeRosterEvents',start);
function fixture({failQueue=false,targetType='monthly'}={}) {
 const events=[],writes=[];const connection={
  async beginTransaction(){events.push('begin');},async commit(){events.push('commit');},async rollback(){events.push('rollback');},release(){events.push('release');},
  async execute(sql,args){writes.push({sql,args});if(sql.includes('SELECT *'))return [[{event_id:'old',transaction_type:'biweekly',account_name:'Player',event_timestamp:100,deposit_amount:501,note:''}]];return [{affectedRows:1}];}
 };
 const context=vm.createContext({console,Date,Math,coordinateBankingMove:async operation=>operation(),
  googleSheetsBankingConfig:()=>({spreadsheetId:'working'}),
  enqueueSheetsMove:async(db,job,settings)=>{assert.equal(db,connection);events.push('enqueue');if(failQueue)throw Error('queue unavailable');assert.equal(job.originalEventId,'old');assert.match(job.movedEventId,/^ManualMove/);assert.equal(settings.spreadsheetId,'working');},
  setSetting:async()=>events.push('refresh'),safeRollback:db=>db.rollback()
 });
 vm.runInContext(source.slice(start,end).replace('export async','async')+'\nglobalThis.move=moveBankingEntry;',context);
 return {events,writes,run:()=>context.move({getConnection:async()=>connection},{eventId:'old',targetType,tickets:1,movedBy:'Officer'})};
}
test('banking move durably enqueues spreadsheet reconciliation before committing replacement',async()=>{
 for(const targetType of ['monthly','other']){const f=fixture({targetType});await f.run();assert.deepEqual(f.events,['begin','enqueue','refresh','commit','release']);const insert=f.writes.find(w=>w.sql.includes('INSERT INTO guildsync_banking_entries'));assert.equal(insert.args[9],targetType==='other'?'N/A':'unsent');}
});
test('failed queue persistence rolls back the banking move instead of losing its spreadsheet task',async()=>{
 const f=fixture({failQueue:true});await assert.rejects(f.run(),/queue unavailable/);assert.deepEqual(f.events,['begin','enqueue','rollback','release']);
});
