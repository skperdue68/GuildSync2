import {normalizeLogEvent} from './system-log-core.js';
import {HEALTH_STATES,sanitizeHealthRecord} from './system-health-core.js';
export const HEALTH_SNAPSHOT_SCHEMA=`CREATE TABLE IF NOT EXISTS guildsync_service_health (
 collector_id VARCHAR(128) NOT NULL, service VARCHAR(32) NOT NULL, instance_id VARCHAR(128) NOT NULL,
 component VARCHAR(80) NOT NULL, state VARCHAR(16) NOT NULL, observed_at DATETIME(3) NOT NULL,
 sequence BIGINT UNSIGNED NOT NULL, snapshot_json MEDIUMTEXT NOT NULL,
 PRIMARY KEY (collector_id,service,instance_id,component), INDEX idx_health_observed (observed_at)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`;
export const HEALTH_HISTORY_SCHEMA=`CREATE TABLE IF NOT EXISTS guildsync_health_history (
 row_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 event_id CHAR(36) NOT NULL, producer_service VARCHAR(32) NOT NULL, producer_instance VARCHAR(128) NOT NULL,
 collector_id VARCHAR(128) NOT NULL, service VARCHAR(32) NOT NULL, instance_id VARCHAR(128) NOT NULL,
 component VARCHAR(80) NOT NULL, from_state VARCHAR(16) NOT NULL, to_state VARCHAR(16) NOT NULL,
 observed_at DATETIME(3) NOT NULL, received_at DATETIME(3) NOT NULL, snapshot_json MEDIUMTEXT NOT NULL,
 UNIQUE KEY uq_health_event (producer_service,producer_instance,event_id),
 INDEX idx_health_history_time (received_at,row_id), INDEX idx_health_history_service (service,component,received_at,row_id),
 INDEX idx_health_history_instance (instance_id,received_at,row_id)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`;
export async function initializeSystemHealthSchema(pool){await pool.query(HEALTH_SNAPSHOT_SCHEMA);await pool.query(HEALTH_HISTORY_SCHEMA);}
const sqlDate=value=>new Date(value).toISOString().slice(0,23).replace('T',' ');
const first=result=>{const value=Array.isArray(result)?result[0]:result;return Array.isArray(value)?value[0]:value;};
export function createSystemHealthStore({pool,settings}){
 let initialized=null,active=0;
 const ensure=()=>initialized ||= initializeSystemHealthSchema(pool).catch(error=>{initialized=null;throw error;});
 const save=async records=>{
  if(!records.length)return;const safe=records.map(sanitizeHealthRecord);await ensure();
  await pool.execute(`INSERT INTO guildsync_service_health (collector_id,service,instance_id,component,state,observed_at,sequence,snapshot_json)
   VALUES ${safe.map(()=>'(?,?,?,?,?,?,?,?)').join(',')} ON DUPLICATE KEY UPDATE
   state=IF(VALUES(sequence) >= sequence,VALUES(state),state), observed_at=IF(VALUES(sequence) >= sequence,VALUES(observed_at),observed_at),
   snapshot_json=IF(VALUES(sequence) >= sequence,VALUES(snapshot_json),snapshot_json),sequence=GREATEST(sequence,VALUES(sequence))`,
   safe.flatMap(r=>[r.collectorId,r.service,r.instanceId,r.component,r.state,sqlDate(r.observedAt),r.sequence,JSON.stringify(r)]));
 };
 const guarded=async action=>{if(active>=2)throw Error('Health writer is busy.');active++;try{return await action();}finally{active--;}};
 return {
  saveSnapshots:records=>guarded(async()=>{if(records.length>100)throw Error('Oversized health snapshot.');await save(records);}),
  appendEvents:(service,events)=>guarded(async()=>{
   if(!['backend','discord-bot'].includes(service)||!Array.isArray(events)||events.length<1||events.length>100)throw Error('Invalid health history batch.');
   const safe=events.map(e=>normalizeLogEvent(e,service));
   const transitions=safe.map(e=>{
    const transition=e.metadata?.find?.(m=>m?.healthTransition)?.healthTransition;
    const row=sanitizeHealthRecord(transition?.record);
    if(!row.collectorId||!row.service||!row.instanceId||!row.observedAt||service==='discord-bot'&&(row.service!==service||row.instanceId!==e.instanceId||row.collectorId!==e.instanceId))throw Error('Invalid health event source.');
    if(!HEALTH_STATES.has(transition.fromState||'Unknown'))throw Error('Invalid prior health state.');
    return {row,from:transition.fromState||'Unknown',to:row.state};
   });
   await ensure();
   await pool.execute(`INSERT IGNORE INTO guildsync_health_history
    (event_id,producer_service,producer_instance,collector_id,service,instance_id,component,from_state,to_state,observed_at,received_at,snapshot_json)
    VALUES ${safe.map(()=>'(?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP(3),?)').join(',')}`,
    safe.flatMap((e,i)=>{const {row,from,to}=transitions[i];return [e.id,service,e.instanceId,row.collectorId,row.service,row.instanceId,row.component,from,to,sqlDate(row.observedAt),JSON.stringify(row)];}));
   await save(transitions.map(t=>t.row));return safe.map(e=>e.id);
  }),
  prune:()=>guarded(async()=>{
   await ensure();await pool.execute('DELETE FROM guildsync_health_history WHERE received_at < UTC_TIMESTAMP(3) - INTERVAL ? DAY',[settings.retentionDays]);
   await pool.execute('DELETE FROM guildsync_service_health WHERE observed_at < UTC_TIMESTAMP(3) - INTERVAL ? DAY',[settings.retentionDays]);
   // Read the cutoff first so the overflow delete is a primary-key range scan.
   const cutoffRow=first(await pool.execute('SELECT row_id FROM guildsync_health_history ORDER BY row_id DESC LIMIT ?, 1',[settings.maxHistoryRows]));
   const cutoff=Number(cutoffRow?.row_id)||0;
   if(cutoff)await pool.execute('DELETE FROM guildsync_health_history WHERE row_id <= ?',[cutoff]);
  }),
  history:async({service,component,instanceId,fromState,toState,since,cursor=0,limit=100}={})=>guarded(async()=>{
   await ensure();const where=[],args=[];
   for(const [name,value] of [['service',service],['component',component],['instance_id',instanceId],['from_state',fromState],['to_state',toState]])if(value){where.push(name+' = ?');args.push(String(value).slice(0,128));}
   if(since){const time=new Date(since);if(!Number.isFinite(time.getTime()))throw Error('Invalid history start time.');where.push('received_at >= ?');args.push(sqlDate(time));}
   if(Number.isSafeInteger(Number(cursor))&&Number(cursor)>0){where.push('row_id < ?');args.push(Number(cursor));}
   args.push(Math.max(1,Math.min(100,Math.floor(Number(limit))||100)));
   const [rows]=await pool.execute(`SELECT row_id,event_id,service,instance_id,component,from_state,to_state,observed_at,received_at,snapshot_json FROM guildsync_health_history ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY row_id DESC LIMIT ?`,args);
   return {rows,nextCursor:rows.length?rows.at(-1).row_id:null};
  })
 };
}
