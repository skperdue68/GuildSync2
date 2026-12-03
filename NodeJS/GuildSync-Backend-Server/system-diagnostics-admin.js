import path from 'node:path';
import {systemLogSettings} from './system-log-core.js';
import {systemHealthSettings} from './system-health-core.js';

export const DIAGNOSTICS_SURFACE = 'diagnostics';
export const DIAGNOSTICS_ENV_KEYS = Object.freeze([
 'SYSTEM_LOG_ENABLED','SYSTEM_LOG_LEVEL','SYSTEM_LOG_BACKEND_LEVEL','SYSTEM_LOG_BOT_LEVEL','SYSTEM_LOG_RETENTION_DAYS','SYSTEM_LOG_MAX_ROWS',
 'SYSTEM_LOG_LIVE_ENABLED','SYSTEM_LOG_CONSOLE_ENABLED','SYSTEM_LOG_BATCH_SIZE','SYSTEM_LOG_FLUSH_INTERVAL_MS','SYSTEM_LOG_QUEUE_LIMIT',
 'SYSTEM_LOG_FILE_FALLBACK','SYSTEM_LOG_FALLBACK_MAX_BYTES','SYSTEM_LOG_FALLBACK_RETENTION_DAYS','SYSTEM_LOG_FALLBACK_DIR',
 'SYSTEM_LOG_FALLBACK_FILE_BYTES','SYSTEM_LOG_FALLBACK_FILES','SYSTEM_LOG_QUEUE_BYTES','SYSTEM_LOG_WRITE_TIMEOUT_MS','SYSTEM_LOG_SHUTDOWN_TIMEOUT_MS',
 'SYSTEM_HEALTH_HEARTBEAT_INTERVAL_SECONDS','SYSTEM_HEALTH_STALE_SECONDS','SYSTEM_HEALTH_UNREACHABLE_SECONDS','SYSTEM_HEALTH_DESKTOP_RETENTION_SECONDS','SYSTEM_HEALTH_DB_CHECK_INTERVAL_SECONDS',
 'SYSTEM_HEALTH_DB_TIMEOUT_MS','SYSTEM_HEALTH_HISTORY_RETENTION_DAYS','SYSTEM_HEALTH_HISTORY_MAX_ROWS','SYSTEM_HEALTH_OPTIONAL_COMPONENTS_ENABLED','SYSTEM_HEALTH_FALLBACK_DIR'
]);

// The administrative control plane is optional. Call it only after the main
// listener is ready, and publish the service only after its audit gate is ready.
export async function initializeOptionalDiagnosticsAdmin({create,onUnavailable=()=>{}}){
 try{
  const candidate=create();
  await candidate.initialize();
  return candidate;
 }catch{
  try{onUnavailable();}catch{/* A diagnostic warning cannot break startup. */}
  return null;
 }
}

export function diagnosticsSocketEnvironment(env=process.env){
 return {
  logging:Object.fromEntries(DIAGNOSTICS_ENV_KEYS.filter(key=>key.startsWith('SYSTEM_LOG_')).map(key=>[key,env[key]??''])),
  health:Object.fromEntries(DIAGNOSTICS_ENV_KEYS.filter(key=>key.startsWith('SYSTEM_HEALTH_')).map(key=>[key,env[key]??'']))
 };
}

const auditSchema=`CREATE TABLE IF NOT EXISTS guildsync_admin_audit (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 actor_id VARCHAR(128) NOT NULL,
 action VARCHAR(64) NOT NULL,
 details_json TEXT NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 INDEX idx_admin_audit_created (created_at,id)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`;

const rowsOf=result=>Array.isArray(result?.[0])?result[0]:Array.isArray(result)?result:[];
const iso=value=>value?new Date(value).toISOString():null;
const safeJson=value=>{try{return JSON.stringify(value);}catch{return JSON.stringify({truncated:true});}};

export function createDiagnosticsAudit(db){
 let initialized=null;
 const ensure=()=>initialized ||= Promise.resolve(db.query(auditSchema)).catch(error=>{initialized=null;throw error;});
 return {
  ensure,
  async record({actorId='unknown',action,details={}}={}){
   if(!/^[a-z0-9_.-]{2,64}$/i.test(String(action||'')))throw Error('Invalid audit action.');
   await ensure();
   await db.execute('INSERT INTO guildsync_admin_audit (actor_id,action,details_json) VALUES (?,?,?)',[String(actorId||'unknown').slice(0,128),String(action).slice(0,64),safeJson(details).slice(0,60000)]);
  },
  async list(limit=20){
   await ensure();
   const result=await db.execute('SELECT id,actor_id,action,details_json,created_at FROM guildsync_admin_audit ORDER BY id DESC LIMIT ?',[Math.max(1,Math.min(100,Number(limit)||20))]);
   return rowsOf(result).map(row=>({id:Number(row.id),actorId:row.actor_id,action:row.action,details:row.details_json?JSON.parse(row.details_json):{},createdAt:iso(row.created_at)}));
  }
 };
}

export function createSystemDiagnosticsAdmin({configurationService,logger,store,healthRuntime,db,auditDb=db,root=process.cwd(),env=process.env,onApplied=()=>{},now=Date.now}={}){
 if(!configurationService||!logger)throw Error('System diagnostics settings require configuration and logging services.');
 const audit=createDiagnosticsAudit(auditDb);
 let lastApplyError=null,lastAppliedAt=null;
 const settingsView=()=>configurationService.view().settings.filter(setting=>setting.surface===DIAGNOSTICS_SURFACE);
 const diagnosticsKeys=new Set(settingsView().map(setting=>setting.key));
 const effective=()=>Object.fromEntries(settingsView().map(setting=>[setting.key,setting.value]));
 const environment=()=>diagnosticsSocketEnvironment(env);

 const applySettings=async()=>{
  try{
   const logging=systemLogSettings(env,root);
   await logger.updateSettings?.(logging);
   if(healthRuntime?.updateSettings){
    const health={...systemHealthSettings(env)};
    const healthLog={...logging,enabled:true,level:'TRACE',consoleEnabled:false,batchSize:100,directory:path.resolve(root,env.SYSTEM_HEALTH_FALLBACK_DIR||'logs/health-fallback')};
    await healthRuntime.updateSettings(health,healthLog);
   }
   lastApplyError=null;lastAppliedAt=new Date(now()).toISOString();
   try{onApplied(environment());}catch{/* A disconnected bot is not an apply failure. */}
   return true;
  }catch(error){lastApplyError=String(error?.message||error);return false;}
 };

 const stats=async()=>{
  const [storeStats,fallback]=await Promise.all([
   store?.stats?store.stats().catch(error=>({available:false,error:String(error?.message||error)})):Promise.resolve({available:false,error:'Central log storage is unavailable.'}),
   logger.fallbackStatus?logger.fallbackStatus().catch(error=>({enabled:logger.settings?.fileFallback===true,available:false,error:String(error?.message||error)})):Promise.resolve({enabled:false,available:false,files:0,bytes:0})
  ]);
  const runtime=logger.stats?.()||{};
  return {
   storedEntries:Number(storeStats?.total)||0,
   oldestEntry:storeStats?.oldest||null,
   newestEntry:storeStats?.newest||null,
   databaseBytes:storeStats?.storageBytes??null,
   databaseAvailable:storeStats?.available!==false,
   databaseError:storeStats?.error||'',
   pendingQueue:Number(runtime.queued)||0,
   pendingQueueBytes:Number(runtime.queuedBytes)||0,
   droppedEntries:Number(runtime.dropped)||0,
   failedWrites:Number(storeStats?.failedWrites ?? runtime.failed)||0,
   persistedEntries:Number(runtime.persisted)||0,
   replayedEntries:Number(runtime.replayed)||0,
   lastSuccessfulFlush:storeStats?.lastSuccessfulWrite||runtime.lastSuccessAt||null,
   lastFailureAt:storeStats?.lastFailureAt||runtime.lastFailureAt||null,
   lastFailure:storeStats?.lastFailure||runtime.lastFailure||'',
   fallback,
   lastRetentionCleanup:storeStats?.lastRetentionCleanup||null,
   lastRetentionDeleted:Number(storeStats?.lastRetentionDeleted)||0,
   healthQueue:healthRuntime?.queue?.stats?.()||null,
   lastAppliedAt,lastApplyError
  };
 };

 const snapshot=async()=>({
  revision:configurationService.view().revision,settings:settingsView(),logging:systemLogSettings(env,root),health:systemHealthSettings(env),
  stats:await stats(),audit:await audit.list(20),lastAppliedAt,lastApplyError
 });

 return {
  initialize:async()=>{await audit.ensure();if(!await applySettings())throw Error('System diagnostics settings could not be applied.');},
  view:snapshot,
  environment,
  applySettings,
  async save(input={},actorId='unknown'){
   if(!input.changes||typeof input.changes!=='object'||Array.isArray(input.changes))throw Error('Provide configuration changes.');
   for(const key of Object.keys(input.changes))if(!diagnosticsKeys.has(key))throw Error('That setting is not part of System Diagnostics: '+key);
   const before=effective();
   await audit.record({actorId,action:'diagnostics.settings.update.requested',details:{keys:Object.keys(input.changes),revision:input.revision??null}});
   await configurationService.save(input,{diagnostics:true});
   const after=effective();
   const changed=Object.keys(input.changes).filter(key=>JSON.stringify(before[key])!==JSON.stringify(after[key]));
   for(const key of changed)await audit.record({actorId,action:'diagnostics.settings.update',details:{key,before:before[key]??null,after:after[key]??null}});
   await applySettings();
   return snapshot();
  },
  async cleanup({actorId='unknown',confirm=false}={}){
   if(confirm!==true)throw Error('Confirm the retention cleanup before it runs.');
   await audit.record({actorId,action:'diagnostics.cleanup.requested',details:{}});
   const result=await store.prune();
   await audit.record({actorId,action:'diagnostics.cleanup.completed',details:{deleted:Number(result?.deleted)||0,skipped:Boolean(result?.skipped)}});
   return snapshot();
  },
  async deleteBefore(date,{actorId='unknown',confirm=false}={}){
   if(confirm!==true)throw Error('Confirm deleting logs before the selected date.');
   const cutoff=new Date(date);
   if(!Number.isFinite(cutoff.getTime()))throw Error('Choose a valid cutoff date.');
   if(cutoff.getTime()>now())throw Error('The cutoff date cannot be in the future.');
   await audit.record({actorId,action:'diagnostics.logs.delete.requested',details:{before:cutoff.toISOString()}});
   const deleted=await store.deleteBefore(cutoff);
   await audit.record({actorId,action:'diagnostics.logs.delete.completed',details:{before:cutoff.toISOString(),deleted:Number(deleted)||0}});
   return snapshot();
  },
  async resetStats({actorId='unknown',confirm=false}={}){
   if(confirm!==true)throw Error('Confirm resetting diagnostic statistics.');
   await audit.record({actorId,action:'diagnostics.stats.reset.requested',details:{}});
   logger.resetStats?.();store?.resetStats?.();
   await audit.record({actorId,action:'diagnostics.stats.reset',details:{}});
   return snapshot();
  }
 };
}

export function diagnosticsEnvironment(){return Object.fromEntries(DIAGNOSTICS_ENV_KEYS.map(key=>[key,process.env[key]??'']));}