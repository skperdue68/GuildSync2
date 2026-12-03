import {LOG_LEVELS,normalizeLogEvent} from './system-log-core.js';
import {normalizeSystemLogRow,SELECT_COLUMNS} from './system-log-query.js';

export const SYSTEM_LOG_SCHEMA=`CREATE TABLE IF NOT EXISTS guildsync_system_logs (
 row_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 event_id CHAR(36) NOT NULL,
 occurred_at DATETIME(3) NOT NULL,
 received_at DATETIME(3) NOT NULL,
 severity VARCHAR(8) NOT NULL,
 message TEXT NOT NULL,
 service VARCHAR(32) NOT NULL,
 instance_id VARCHAR(128) NOT NULL,
 hostname VARCHAR(255) NOT NULL,
 metadata_json MEDIUMTEXT NULL,
 error_stack TEXT NULL,
 correlation_id VARCHAR(128) NULL,
 application_version VARCHAR(64) NULL,
 format_version SMALLINT UNSIGNED NOT NULL DEFAULT 1,
 UNIQUE KEY uq_system_logs_event (service, instance_id, event_id),
 INDEX idx_system_logs_time (received_at, row_id),
 INDEX idx_system_logs_occurred (occurred_at, row_id),
 INDEX idx_system_logs_service_time (service, received_at, row_id),
 INDEX idx_system_logs_severity_time (severity, received_at, row_id),
 INDEX idx_system_logs_service_severity_time (service, severity, received_at, row_id),
 INDEX idx_system_logs_correlation (correlation_id),
 INDEX idx_system_logs_instance_time (instance_id, received_at, row_id),
 INDEX idx_system_logs_hostname_time (hostname, received_at, row_id),
 INDEX idx_system_logs_version_time (application_version, received_at, row_id),
 INDEX idx_system_logs_correlation_time (correlation_id, received_at, row_id)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`;

// Keep the additive schema safe for an existing deployment. CREATE TABLE IF NOT
// EXISTS does not add indexes to a table created by an earlier release, so the
// startup migration checks information_schema before issuing the small set of
// read-path indexes the administrator queries need.
export const SYSTEM_LOG_INDEXES = Object.freeze([
 ['idx_system_logs_instance_time','ALTER TABLE guildsync_system_logs ADD INDEX idx_system_logs_instance_time (instance_id, received_at, row_id)'],
 ['idx_system_logs_hostname_time','ALTER TABLE guildsync_system_logs ADD INDEX idx_system_logs_hostname_time (hostname, received_at, row_id)'],
 ['idx_system_logs_version_time','ALTER TABLE guildsync_system_logs ADD INDEX idx_system_logs_version_time (application_version, received_at, row_id)'],
 ['idx_system_logs_correlation_time','ALTER TABLE guildsync_system_logs ADD INDEX idx_system_logs_correlation_time (correlation_id, received_at, row_id)']
]);
export async function initializeSystemLogSchema(db){
 await db.query(SYSTEM_LOG_SCHEMA);
 try{
  const result=await db.query(`SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'guildsync_system_logs'`);
  const rows=Array.isArray(result?.[0])?result[0]:Array.isArray(result)?result:[];
  const existing=new Set(rows.map(row=>String(row.INDEX_NAME||row.index_name||'')));
  for(const [name,sql] of SYSTEM_LOG_INDEXES)if(!existing.has(name)){
   // Another backend instance may have added the same index between the
   // introspection and ALTER. Keep applying the remaining independent indexes.
   try{await db.query(sql);}catch{/* Duplicate, concurrent or non-MySQL migration. */}
  }
 }catch{/* A database without information_schema can still use the additive table schema. */}
}

export function createSystemLogStore({pool,settings,env=process.env}={}){
 let initialized=null,active=0;const listeners=new Map(),pendingListeners=new Set();
 const counters={failedWrites:0,lastSuccessAt:null,lastFailureAt:null,lastFailure:null,lastPruneAt:null,lastPruneDeleted:0,pruneRuns:0,statsResetAt:null};
 const ensure=()=>initialized ||= initializeSystemLogSchema(pool).catch(error=>{initialized=null;throw error;});
 const affected=result=>{const value=Array.isArray(result)?result[0]:result;return Number(value?.affectedRows ?? value?.rowsAffected ?? 0)||0;};
 const first=result=>{const value=Array.isArray(result)?result[0]:result;return Array.isArray(value)?value[0]:value;};
 const noteFailure=error=>{counters.failedWrites++;counters.lastFailureAt=new Date().toISOString();counters.lastFailure=String(error?.message || error || 'Log database write failed.').slice(0,1000);};
 const serviceLevel=service=>{
  const override=settings.serviceLevels?.[service];
  return LOG_LEVELS[override] === undefined ? LOG_LEVELS[settings.level] ?? 0 : LOG_LEVELS[override];
 };
 const prune=async()=>{
  await ensure();
  const aged=await pool.execute('DELETE FROM guildsync_system_logs WHERE received_at < UTC_TIMESTAMP(3) - INTERVAL ? DAY',[settings.retentionDays]);
  // Read the cutoff first. Comparing row_id against a subquery makes the delete a
  // full table scan; an explicit cutoff is a primary-key range.
  const cutoffRow=first(await pool.execute('SELECT row_id FROM guildsync_system_logs ORDER BY row_id DESC LIMIT ?, 1',[settings.maxRows]));
  const cutoff=Number(cutoffRow?.row_id)||0;
  const overflow=cutoff?await pool.execute('DELETE FROM guildsync_system_logs WHERE row_id <= ?',[cutoff]):{affectedRows:0};
  const deleted=affected(aged)+affected(overflow);
  counters.lastPruneAt=new Date().toISOString();counters.lastPruneDeleted=deleted;counters.pruneRuns++;
  return deleted;
 };
 return {
  async appendBatch(service,events){
   if(settings.enabled===false)throw Error('Central logging is disabled.');
   if(!['backend','discord-bot','desktop'].includes(service)||!Array.isArray(events)||events.length<1||events.length>500)throw Error('Invalid log batch.');
   if(active>=2)throw Error('Log database writer is busy.');
   const minimum=serviceLevel(service);
   const safe=events.map(e=>normalizeLogEvent(e,service,env)).filter(e=>LOG_LEVELS[e.severity]>=minimum);
   if(!safe.length)return [];
   active++;
   try {
    await ensure();
    const params=safe.flatMap(e=>[e.id,e.timestamp.slice(0,23).replace('T',' '),e.severity,e.message,e.service,e.instanceId,e.hostname,e.metadata===undefined?null:JSON.stringify(e.metadata),e.stack||null,e.correlationId||null,e.version||null,1]);
    const inserted=await pool.execute(`INSERT IGNORE INTO guildsync_system_logs
     (event_id,occurred_at,severity,message,service,instance_id,hostname,metadata_json,error_stack,correlation_id,application_version,format_version,received_at)
     VALUES ${safe.map(()=>'(?,?,?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP(3))').join(',')}`,params);
    counters.lastSuccessAt=new Date().toISOString();
    await prune();
    if(settings.liveEnabled&&affected(inserted)>0){
     const ready=[...listeners].filter(([listener,isActive])=>!pendingListeners.has(listener)&&isActive());
     if(ready.length){
      // Deliver the same row identity and receive time as historical queries.
      // Use the persisted, service-bound key rather than trusting producer fields.
      const firstId=Number(inserted?.[0]?.insertId)||0;
      const keys=safe.map(()=>'(?,?)').join(',');
      for(const [listener] of ready)pendingListeners.add(listener);
      const delivery=Promise.resolve().then(()=>pool.execute(
       `SELECT ${SELECT_COLUMNS} FROM guildsync_system_logs
        WHERE service = ? AND (instance_id,event_id) IN (${keys}) AND row_id >= ? ORDER BY row_id`,
       [service,...safe.flatMap(event=>[event.instanceId,event.id]),firstId]
      )).then(([rows])=>rows.map(normalizeSystemLogRow));
      for(const [listener] of ready){
       void delivery.then(rows=>rows.length&&listeners.has(listener)?listener(rows):undefined)
        .catch(()=>{}).finally(()=>pendingListeners.delete(listener));
      }
     }
    }
    return safe.map(e=>e.id);
   }catch(error){noteFailure(error);throw error;}finally{active--;}
  },
  async prune(){if(active)return {deleted:0,skipped:true};active++;try{return {deleted:await prune(),skipped:false};}catch(error){noteFailure(error);throw error;}finally{active--;}},
  async deleteBefore(date){
   const at=new Date(date);
   if(!Number.isFinite(at.getTime()))throw Error('Choose a valid cutoff date.');
   if(at.getTime()>Date.now())throw Error('The cutoff date cannot be in the future.');
   if(active>=2)throw Error('Log database writer is busy.');
   active++;
   try{
    await ensure();
    const result=await pool.execute('DELETE FROM guildsync_system_logs WHERE received_at < ?',[at.toISOString().slice(0,23).replace('T',' ')]);
    return affected(result);
   }catch(error){noteFailure(error);throw error;}finally{active--;}
  },
  async stats(){
   try{
    await ensure();
    const [rows]=await pool.execute(`SELECT COUNT(*) AS total, MIN(received_at) AS oldest, MAX(received_at) AS newest FROM guildsync_system_logs`);
    const row=Array.isArray(rows)?rows[0]:rows;
    let storage=null;
    try{
     const [tableRows]=await pool.execute(`SELECT DATA_LENGTH + INDEX_LENGTH AS bytes FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'guildsync_system_logs'`);
     const table=Array.isArray(tableRows)?tableRows[0]:tableRows;
     storage=table?.bytes===undefined || table.bytes===null ? null : Number(table.bytes);
    }catch{/* Some managed databases do not expose table sizes. */}
    return {available:true,total:Number(row?.total)||0,oldest:row?.oldest?new Date(row.oldest).toISOString():null,newest:row?.newest?new Date(row.newest).toISOString():null,storageBytes:storage,
     failedWrites:counters.failedWrites,lastSuccessfulWrite:counters.lastSuccessAt,lastFailureAt:counters.lastFailureAt,lastFailure:counters.lastFailure,
     lastRetentionCleanup:counters.lastPruneAt,lastRetentionDeleted:counters.lastPruneDeleted,retentionRuns:counters.pruneRuns,statsResetAt:counters.statsResetAt};
   }catch(error){return {available:false,total:0,oldest:null,newest:null,storageBytes:null,failedWrites:counters.failedWrites,lastSuccessfulWrite:counters.lastSuccessAt,lastFailureAt:counters.lastFailureAt,lastFailure:String(error?.message || error),lastRetentionCleanup:counters.lastPruneAt,lastRetentionDeleted:counters.lastPruneDeleted,retentionRuns:counters.pruneRuns,statsResetAt:counters.statsResetAt,error:String(error?.message || error)};}
  },
  resetStats(){for(const key of ['failedWrites','lastFailureAt','lastFailure','lastPruneDeleted','pruneRuns'])counters[key]=key==='failedWrites'||key==='lastPruneDeleted'||key==='pruneRuns'?0:null;counters.statsResetAt=new Date().toISOString();},
  subscribe(listener,{isActive=()=>true}={}){if(typeof listener!=='function'||typeof isActive!=='function'||new Set([...listeners.keys(),...pendingListeners]).size>=10)return ()=>{};listeners.set(listener,isActive);return ()=>listeners.delete(listener);}
 };
}
