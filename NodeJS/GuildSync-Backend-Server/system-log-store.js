import {normalizeLogEvent} from './system-log-core.js';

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
 INDEX idx_system_logs_correlation (correlation_id)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`;

export async function initializeSystemLogSchema(db){await db.query(SYSTEM_LOG_SCHEMA);}

export function createSystemLogStore({pool,settings,env=process.env}={}){
 let initialized=null,active=0;const listeners=new Set(),pendingListeners=new Set();
 const ensure=()=>initialized ||= initializeSystemLogSchema(pool).catch(error=>{initialized=null;throw error;});
 const prune=async()=>{
  await ensure();
  await pool.execute('DELETE FROM guildsync_system_logs WHERE received_at < UTC_TIMESTAMP(3) - INTERVAL ? DAY',[settings.retentionDays]);
  // A derived table avoids modifying the same table directly selected by DELETE.
  await pool.execute(`DELETE FROM guildsync_system_logs WHERE row_id <= (
   SELECT row_id FROM (SELECT row_id FROM guildsync_system_logs ORDER BY row_id DESC LIMIT ?, 1) AS overflow_logs
  )`,[settings.maxRows]);
 };
 return {
  async appendBatch(service,events){
   if(settings.enabled===false)throw Error('Central logging is disabled.');
   if(!['backend','discord-bot'].includes(service)||!Array.isArray(events)||events.length<1||events.length>500)throw Error('Invalid log batch.');
   if(active>=2)throw Error('Log database writer is busy.');
   const safe=events.map(e=>normalizeLogEvent(e,service,env));
   active++;
   try {
    await ensure();
    const params=safe.flatMap(e=>[e.id,e.timestamp.slice(0,23).replace('T',' '),e.severity,e.message,e.service,e.instanceId,e.hostname,e.metadata===undefined?null:JSON.stringify(e.metadata),e.stack||null,e.correlationId||null,e.version||null,1]);
    await pool.execute(`INSERT IGNORE INTO guildsync_system_logs
     (event_id,occurred_at,severity,message,service,instance_id,hostname,metadata_json,error_stack,correlation_id,application_version,format_version,received_at)
     VALUES ${safe.map(()=>'(?,?,?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP(3))').join(',')}`,params);
    await prune();
    if(settings.liveEnabled)for(const listener of listeners){
     if(pendingListeners.has(listener))continue;
     pendingListeners.add(listener);
     try{Promise.resolve(listener(safe)).catch(()=>{}).finally(()=>pendingListeners.delete(listener));}catch{pendingListeners.delete(listener);}
    }
    return safe.map(e=>e.id);
   }finally{active--;}
  },
  prune:async()=>{if(active)return;active++;try{await prune();}finally{active--; }},
  subscribe(listener){if(typeof listener!=='function'||new Set([...listeners,...pendingListeners]).size>=10)return ()=>{};listeners.add(listener);return ()=>listeners.delete(listener);}
 };
}
