import {withHealth,reportHealth,healthFailure,healthSuccess} from './system-health-hooks.js';
import {config as sheetsConfig, exportLog} from './google-sheets-banking-sync.js';
import {syncBankingMoveToGoogleSheets} from './google-sheets-banking-move.js';

export async function initializeSheetsMoveQueue(db) {
 await db.query(`CREATE TABLE IF NOT EXISTS guildsync_sheets_move_queue (
  spreadsheet_id VARCHAR(191) NOT NULL, original_event_id VARCHAR(32) NOT NULL,
  moved_event_id VARCHAR(32) NOT NULL, uploaded_by VARCHAR(255) NOT NULL DEFAULT '',
  status VARCHAR(16) NOT NULL DEFAULT 'pending', attempts INT UNSIGNED NOT NULL DEFAULT 0,
  next_attempt_at BIGINT UNSIGNED NOT NULL DEFAULT 0, last_error TEXT NULL, completed_at DATETIME NULL,
  PRIMARY KEY (spreadsheet_id, moved_event_id),
  INDEX idx_sheets_move_retry (spreadsheet_id, status, next_attempt_at)
 ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
}

// Pass the banking transaction's connection so a committed move always has a job.
export async function enqueueSheetsMove(db,{originalEventId,movedEventId,uploadedBy=''}, {spreadsheetId}={}) {
 if(!spreadsheetId)return;
 if(originalEventId==null||movedEventId==null)throw new Error('Move event IDs are required.');
 await db.execute(`INSERT IGNORE INTO guildsync_sheets_move_queue (spreadsheet_id,original_event_id,moved_event_id,uploaded_by) VALUES (?,?,?,?)`,
  [String(spreadsheetId),String(originalEventId),String(movedEventId),String(uploadedBy).slice(0,255)]);
}

export function createSheetsMoveStore(db){return {
 async pending(spreadsheetId,now){
  const [rows]=await db.execute(`SELECT original_event_id,moved_event_id,uploaded_by,attempts FROM guildsync_sheets_move_queue WHERE spreadsheet_id=? AND status='pending' AND next_attempt_at<=? ORDER BY next_attempt_at,moved_event_id LIMIT 100`,[spreadsheetId,now]);
  return rows;
 },
 async pendingForArchive(spreadsheetId){
  const [rows]=await db.execute(`SELECT original_event_id,moved_event_id,uploaded_by,attempts FROM guildsync_sheets_move_queue WHERE spreadsheet_id=? AND status='pending' ORDER BY next_attempt_at,moved_event_id`,[spreadsheetId]);
  return rows;
 },
 async attempted(row,spreadsheetId,now){
  const delay=Math.min(3600,60*2**Math.min(6,Number(row.attempts)||0));
  await db.execute(`UPDATE guildsync_sheets_move_queue SET attempts=attempts+1,next_attempt_at=?,last_error=NULL WHERE spreadsheet_id=? AND moved_event_id=? AND status='pending'`,[now+delay,spreadsheetId,String(row.moved_event_id)]);
 },
 async completed(row,spreadsheetId){
  await db.execute(`UPDATE guildsync_sheets_move_queue SET status='synced',completed_at=NOW(),last_error=NULL WHERE spreadsheet_id=? AND moved_event_id=? AND status='pending'`,[spreadsheetId,String(row.moved_event_id)]);
 },
 async failed(row,error,spreadsheetId){
  await db.execute(`UPDATE guildsync_sheets_move_queue SET last_error=? WHERE spreadsheet_id=? AND moved_event_id=? AND status='pending'`,[String(error?.message||error).slice(0,4000),spreadsheetId,String(row.moved_event_id)]);
 }
};}

export function startSheetsMoveRecovery(db,{
 loadEntries,config=sheetsConfig,sync=syncBankingMoveToGoogleSheets,store=createSheetsMoveStore(db),
 now=()=>Math.floor(Date.now()/1000),log=exportLog,schedule=true,intervalMs=60000
}={}){
 let stopped=false,inFlight,timer,initial;
 async function run(){
  if(stopped)return;
  const settings=typeof config==='function'?config():config;
  if(!settings?.enabled||!settings.spreadsheetId)return;
  const spreadsheetId=String(settings.spreadsheetId);
  const rows=await store.pending(spreadsheetId,now());reportHealth('sheets-moves',{pendingWorkCount:rows.length});
  for(const row of rows){
   if(stopped)return;
   // Persist a retry deadline before network I/O, including process interruption.
   await store.attempted(row,spreadsheetId,now());
   const job={spreadsheetId,originalEventId:String(row.original_event_id),movedEventId:String(row.moved_event_id),uploadedBy:String(row.uploaded_by||'')};
   try{
    const result=await withHealth('sheets-moves',()=>sync(job,{loadEntries,log}),{workCount:r=>r?.deferred===false?1:0});
    if(result?.enabled!==false&&result?.deferred===false)await store.completed(row,spreadsheetId);
   }catch(error){
    healthFailure('sheets-moves',error,{retry:true});await store.failed(row,error,spreadsheetId);
    await log('Google Sheets move reconciliation failed: '+String(error?.message||error));
   }
  }
 }
 function tick(){
  if(inFlight)return inFlight;
  inFlight=withHealth('sheets-moves',run,{check:true,workCount:()=>0}).finally(()=>{inFlight=undefined;});
  return inFlight;
 }
 const scheduledTick=()=>{void tick().catch(error=>Promise.resolve().then(()=>log('Google Sheets move recovery could not run: '+String(error?.message||error))).catch(console.error));};
 if(schedule){timer=setInterval(scheduledTick,intervalMs);timer.unref?.();initial=setTimeout(scheduledTick,0);initial.unref?.();}
 return {tick,stop(){stopped=true;clearInterval(timer);clearTimeout(initial);}};
}


// The rollover caller already holds the spreadsheet coordinator. Reconcile even
// jobs in backoff before copying the source, without waiting on the normal worker
// (which might itself be waiting for that coordinator).
export async function reconcileSheetsMovesBeforeArchive(db,{
 loadEntries,config=sheetsConfig,store=createSheetsMoveStore(db),sync=syncBankingMoveToGoogleSheets,
 now=()=>Math.floor(Date.now()/1000),log=exportLog
}={}){
 const settings=typeof config==='function'?config():config;
 if(!settings?.enabled||!settings.spreadsheetId)return;
 const spreadsheetId=String(settings.spreadsheetId);
 const rows=await store.pendingForArchive(spreadsheetId);
 for(const row of rows){
  await store.attempted(row,spreadsheetId,now());
  const job={spreadsheetId,originalEventId:String(row.original_event_id),movedEventId:String(row.moved_event_id),uploadedBy:String(row.uploaded_by||'')};
  try{
   const result=await sync(job,{loadEntries,log,coordinate:operation=>operation()});
   if(result?.enabled===false)throw new Error('Google Sheets move reconciliation was disabled during archive preparation.');
   if(result?.deferred===false)await store.completed(row,spreadsheetId);
   else if(result?.deferred!==true)throw new Error('Google Sheets move reconciliation did not confirm archive readiness.');
  }catch(error){
   await store.failed(row,error,spreadsheetId);
   throw error;
  }
 }
}
