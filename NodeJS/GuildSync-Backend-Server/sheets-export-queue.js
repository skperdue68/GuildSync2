import {withHealth,reportHealth,healthFailure,healthSuccess} from './system-health-hooks.js';
import {config as sheetsConfig, syncBankingEntriesToGoogleSheets, exportLog} from './google-sheets-banking-sync.js';

export async function initializeSheetsExportQueue(db) {
 await db.query(`CREATE TABLE IF NOT EXISTS guildsync_sheets_export_queue (
  spreadsheet_id VARCHAR(191) NOT NULL, event_id VARCHAR(32) NOT NULL,
  uploaded_by VARCHAR(255) NOT NULL DEFAULT '', status VARCHAR(16) NOT NULL DEFAULT 'pending',
  attempts INT UNSIGNED NOT NULL DEFAULT 0, next_attempt_at BIGINT UNSIGNED NOT NULL DEFAULT 0,
  last_error TEXT NULL, completed_at DATETIME NULL,
  PRIMARY KEY (spreadsheet_id, event_id), INDEX idx_sheets_retry (spreadsheet_id, status, next_attempt_at)
 ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
}

export async function enqueueSheetsExports(db, entries, {spreadsheetId,uploadedBy=''}={}) {
 if(!spreadsheetId)return;
 const ids=[...new Set((entries||[]).filter(e=>['biweekly','monthly'].includes(e.type)&&e.eventId!=null).map(e=>String(e.eventId)))];
 for(let start=0;start<ids.length;start+=250){
  const batch=ids.slice(start,start+250);
  await db.execute(`INSERT IGNORE INTO guildsync_sheets_export_queue (spreadsheet_id,event_id,uploaded_by) VALUES ${batch.map(()=>'(?,?,?)').join(',')}`,
   batch.flatMap(id=>[spreadsheetId,id,String(uploadedBy).slice(0,255)]));
 }
}

export function createSheetsExportStore(db){return {
 enqueue:(entries,settings)=>enqueueSheetsExports(db,entries,settings),
 async pending(spreadsheetId,now){const [rows]=await db.execute(`SELECT event_id,uploaded_by,attempts FROM guildsync_sheets_export_queue WHERE spreadsheet_id=? AND status='pending' AND next_attempt_at<=? ORDER BY next_attempt_at,event_id LIMIT 100`,[spreadsheetId,now]);return rows;},
 async attempted(items,spreadsheetId,now){for(const row of items){const wait=Math.min(3600,60*2**Math.min(6,Number(row.attempts)||0));await db.execute(`UPDATE guildsync_sheets_export_queue SET attempts=attempts+1,next_attempt_at=?,last_error=NULL WHERE spreadsheet_id=? AND event_id=? AND status='pending'`,[now+wait,spreadsheetId,String(row.event_id)]);}},
 async completed(ids,spreadsheetId){for(const id of ids)await db.execute(`UPDATE guildsync_sheets_export_queue SET status='synced',completed_at=NOW(),last_error=NULL WHERE spreadsheet_id=? AND event_id=?`,[spreadsheetId,String(id)]);},
 async failed(items,error,spreadsheetId){for(const row of items)await db.execute(`UPDATE guildsync_sheets_export_queue SET last_error=? WHERE spreadsheet_id=? AND event_id=? AND status='pending'`,[String(error.message||error).slice(0,4000),spreadsheetId,String(row.event_id)]);}
};}

// Failed exports are retried independently of file uploads and survive backend restarts.
export function startSheetsExportRecovery(db,{loadEntries,selectBootstrapEntries=e=>e,store=createSheetsExportStore(db),config=sheetsConfig,sync=syncBankingEntriesToGoogleSheets,now=()=>Math.floor(Date.now()/1000),log=exportLog,schedule=true,intervalMs=60000}={}){
 let running,seededFor='',stopped=false;
 const run=async()=>{
  const settings=config();if(stopped||!settings.enabled||!settings.spreadsheetId)return {enabled:false};
  const entries=await loadEntries();const byId=new Map(entries.map(e=>[String(e.eventId),e]));
  if(seededFor!==settings.spreadsheetId){await store.enqueue(await selectBootstrapEntries(entries,now()),{spreadsheetId:settings.spreadsheetId,uploadedBy:'GuildSync automatic recovery'});seededFor=settings.spreadsheetId;}
  const pending=await store.pending(settings.spreadsheetId,now());reportHealth('sheets-export',{pendingWorkCount:pending.length});if(!pending.length)return {pending:0};
  const groups=new Map();for(const row of pending){const key=row.uploaded_by||'GuildSync automation';if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);}
  for(const [uploadedBy,items] of groups){
   if(stopped)break;
   await store.attempted(items,settings.spreadsheetId,now());
   const missing=items.filter(row=>!byId.has(String(row.event_id)));
   if(missing.length)await store.failed(missing,Error('Banking transaction no longer exists; export retained for review.'),settings.spreadsheetId);
   const batch=items.filter(row=>byId.has(String(row.event_id))).map(row=>byId.get(String(row.event_id)));if(!batch.length)continue;
   try{
    let completed=0;
    await sync(batch,{uploadedBy,log,onCompleted:async ids=>{await store.completed(ids,settings.spreadsheetId);completed+=ids.length;healthSuccess('sheets-export',{completed:ids.length});}});
    if(completed)await log(`Automatic spreadsheet recovery confirmed ${completed} transaction(s).`);
   }catch(error){healthFailure('sheets-export',error,{retry:true});await store.failed(items,error,settings.spreadsheetId);await log('Automatic spreadsheet export will retry: '+error.message);}
  }
  return {pending:pending.length};
 };
 const tick=()=>{if(running)return running;running=withHealth('sheets-export',run,{check:true,workCount:()=>0}).finally(()=>{running=null;});return running;};
 const safelyTick=()=>tick().catch(error=>log('Automatic spreadsheet recovery could not run: '+error.message).catch(console.error));
 let timer,initial;if(schedule){timer=setInterval(safelyTick,intervalMs);timer.unref?.();initial=setTimeout(safelyTick,0);initial.unref?.();}
 return {tick,stop(){stopped=true;clearInterval(timer);clearTimeout(initial);}};
}

const EXPORT_LIST_LIMIT = 200;

const normalizeExportRow = row => {
  const purchased = Number(row.event_timestamp);
  const tickets = row.ticket_quantity == null ? null : Number(row.ticket_quantity);
  return {
    spreadsheetId: String(row.spreadsheet_id || ''),
    eventId: String(row.event_id || ''),
    status: String(row.status || ''),
    uploadedBy: String(row.uploaded_by || ''),
    attempts: Number(row.attempts) || 0,
    nextAttemptAt: Number(row.next_attempt_at) || 0,
    lastError: String(row.last_error || ''),
    completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : '',
    accountName: String(row.account_name || ''),
    amount: Number(row.deposit_amount) || 0,
    tickets: Number.isFinite(tickets) ? tickets : null,
    purchasedAt: Number.isFinite(purchased) ? purchased : 0
  };
};

// Everything still owed to a spreadsheet, including purchases the exporter is holding
// because the sheet is showing another raffle. Failed rows are the same rows with
// last_error set; completed rows are history and need no administrator.
export async function listSheetsExportQueue(db,{limit=EXPORT_LIST_LIMIT,spreadsheetId=sheetsConfig().spreadsheetId}={}) {
  if(!spreadsheetId)return [];
  const bound = Math.max(1,Math.min(500,Number(limit)||EXPORT_LIST_LIMIT));
  const [rows] = await db.execute(`SELECT q.spreadsheet_id,q.event_id,q.uploaded_by,q.status,q.attempts,q.next_attempt_at,q.last_error,q.completed_at,
    b.account_name,b.deposit_amount,b.ticket_quantity,b.event_timestamp
   FROM guildsync_sheets_export_queue q
   LEFT JOIN guildsync_banking_entries b ON b.event_id = q.event_id
   WHERE q.status='pending' AND q.spreadsheet_id=?
   ORDER BY (q.event_id REGEXP '^[0-9]+$') DESC,
     CASE WHEN q.event_id REGEXP '^[0-9]+$' THEN CAST(q.event_id AS DECIMAL(32,0)) END,
     q.event_id
   LIMIT ${bound}`,[spreadsheetId]);
  return rows.map(normalizeExportRow);
}

const exportTarget = ({spreadsheetId,eventId}={}) => {
  const spreadsheet = String(spreadsheetId || '').trim();
  const event = String(eventId || '').trim();
  if(!spreadsheet || !event) throw Error('A spreadsheet and transaction are required.');
  return [spreadsheet,event];
};

// Leaves the purchase in GuildSync and in the database but retires its export marker,
// so the retry loop stops asking for a row the sheet will not take.
export async function stopSheetsExportRetry(db,{spreadsheetId,eventId}={}) {
  const [result] = await db.execute(`UPDATE guildsync_sheets_export_queue SET status='synced',completed_at=NOW(),last_error=NULL
   WHERE spreadsheet_id=? AND event_id=? AND status='pending'`,exportTarget({spreadsheetId,eventId}));
  return {updated:Number(result?.affectedRows)||0};
}

// Clears the backoff so the next recovery pass picks the purchase up immediately.
export async function retrySheetsExportNow(db,{spreadsheetId,eventId}={}) {
  const [result] = await db.execute(`UPDATE guildsync_sheets_export_queue SET attempts=0,next_attempt_at=0,last_error=NULL
   WHERE spreadsheet_id=? AND event_id=? AND status='pending'`,exportTarget({spreadsheetId,eventId}));
  return {updated:Number(result?.affectedRows)||0};
}

export function registerSheetsExportQueueSocket(socket,db,{authorizeAdmin,log=exportLog,config=sheetsConfig}={}) {
  const list = () => listSheetsExportQueue(db,{spreadsheetId:config().spreadsheetId});
  const requireAdmin = async () => {
    if(!socket.guildSyncAuthenticated || socket.guildSyncAuthType === 'discord-bot' || !socket.guildSyncUser?.discord_user_id) throw Error('Admin access is required to manage the spreadsheet export queue.');
    if(!(await authorizeAdmin(socket.guildSyncUser.discord_user_id))) throw Error('Admin access is required to manage the spreadsheet export queue.');
    return socket.guildSyncUser;
  };
  const settle = async (callback,work) => {
    try{callback({ok:true,...await work()});}catch(error){callback({ok:false,message:error.message});}
  };
  socket.on('guildsync:request-sheets-export-queue',(payload,callback) => {
    if(typeof callback !== 'function') return;
    void settle(callback,async() => {await requireAdmin();return {exports:await list()};});
  });
  socket.on('guildsync:sheets-export-queue-action',(payload,callback) => {
    if(typeof callback !== 'function') return;
    void settle(callback,async() => {
      const user = await requireAdmin();
      const action = String(payload?.action || '');
      if(action === 'stop') await stopSheetsExportRetry(db,payload);
      else if(action === 'retry') await retrySheetsExportNow(db,payload);
      else throw Error('Unknown spreadsheet export action.');
      await log(`Spreadsheet export ${action} for transaction ${String(payload?.eventId || '').trim()} requested by ${user.username || user.display_name || 'an administrator'}.`);
      return {exports:await list()};
    });
  });
}
