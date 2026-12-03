// Service-local mirror: the bot bundle must not import the backend directory.
import {redact} from './system-log-core.js';
export const HEALTH_STATES=new Set(['Operational','Degraded','Warning','Unreachable','Offline','Unknown','Disabled','Starting','Stopping']);
const limit=(v,f,min,max)=>Number.isFinite(Number(v))&&String(v??'').trim()!==''?Math.min(max,Math.max(min,Math.floor(Number(v)))):f;
const text=(v,n=255)=>String(v??'').slice(0,n);
const key=(service,instance,component)=>JSON.stringify([service,instance,component]);
const date=value=>Number.isFinite(Date.parse(value))?new Date(value).toISOString():null;
export function systemHealthSettings(env=process.env){
 const heartbeatMs=limit(env.SYSTEM_HEALTH_HEARTBEAT_INTERVAL_SECONDS,15,5,300)*1000;
 const staleMs=Math.max(heartbeatMs*2,limit(env.SYSTEM_HEALTH_STALE_SECONDS,45,10,3600)*1000);
   return {heartbeatMs,staleMs,unreachableMs:Math.max(staleMs+heartbeatMs,limit(env.SYSTEM_HEALTH_UNREACHABLE_SECONDS,90,15,7200)*1000),
  desktopRetentionMs:limit(env.SYSTEM_HEALTH_DESKTOP_RETENTION_SECONDS,300,30,86400)*1000,
  dbCheckMs:limit(env.SYSTEM_HEALTH_DB_CHECK_INTERVAL_SECONDS,30,10,3600)*1000,retentionDays:limit(env.SYSTEM_HEALTH_HISTORY_RETENTION_DAYS,30,1,365),
  dbTimeoutMs:limit(env.SYSTEM_HEALTH_DB_TIMEOUT_MS,3000,100,10000),maxHistoryRows:limit(env.SYSTEM_HEALTH_HISTORY_MAX_ROWS,500000,100,5000000),
  optionalComponentsEnabled:!/^(false|0)$/i.test(String(env.SYSTEM_HEALTH_OPTIONAL_COMPONENTS_ENABLED ?? 'true'))};
}
export function sanitizeHealthRecord(record){
 if(!record||!HEALTH_STATES.has(record.state)||!/^[\w.-]{1,80}$/.test(record.component||''))throw Error('Invalid health component.');
 const clean=redact(record);
 const metrics={};for(const [k,v] of Object.entries(clean.metrics||{}).slice(0,24))if(typeof v==='number'&&Number.isFinite(v)||typeof v==='boolean'||typeof v==='string')metrics[text(k,64)]=typeof v==='string'?text(v,255):v;
 return {...Object.fromEntries(['collectorId','service','instanceId','hostname','version','kind','reason','functionalEvidence','lastError'].map(k=>[k,clean[k]==null?null:text(clean[k],k==='lastError'?1000:255)])),
  component:record.component,state:record.state,sequence:limit(record.sequence,0,0,Number.MAX_SAFE_INTEGER),enabled:record.enabled!==false,
  alive:typeof record.alive==='boolean'?record.alive:null,connected:typeof record.connected==='boolean'?record.connected:null,performing:record.performing===true,
  startedAt:date(record.startedAt),observedAt:date(record.observedAt),lastHeartbeat:date(record.lastHeartbeat),lastCheckAt:date(record.lastCheckAt),
  lastSuccessfulOperation:date(record.lastSuccessfulOperation),lastFailedOperation:date(record.lastFailedOperation),nextRunAt:date(record.nextRunAt),
  uptimeSeconds:limit(record.uptimeSeconds,0,0,1e12),responseLatencyMs:Number.isFinite(record.responseLatencyMs)?Math.max(0,record.responseLatencyMs):null,
  pendingWorkCount:Number.isFinite(record.pendingWorkCount)?limit(record.pendingWorkCount,0,0,1e9):null,failedWorkCount:limit(record.failedWorkCount,0,0,1e9),retryCount:limit(record.retryCount,0,0,1e9),
  restartCount:Number.isFinite(record.restartCount)?limit(record.restartCount,0,0,1e9):null,metrics};
}

export function createHealthRegistry({identity,now=Date.now,onTransition=()=>{},maxComponents=512,settings=systemHealthSettings()}={}){
 const records=new Map(),sourceSequences=new Map();let dropped=0;
 const evict=()=>{
  for(const [id,row]of records)if(row.remote){const age=now()-Date.parse(row.lastHeartbeat);
   // Every desktop launch or reconnect registers a new instance, so a stale client row
   // can never report again. Drop it on age alone so a client that vanished without a
   // disconnect event cannot linger either. Other services keep their offline rows so a
   // stopped bot still appears as an outage.
   if(age>86400000||(row.service==='desktop'&&age>settings.desktopRetentionMs))records.delete(id);}
  for(const id of sourceSequences.keys()){const [service,instance]=JSON.parse(id);if(![...records.values()].some(row=>row.service===service&&row.instanceId===instance))sourceSequences.delete(id);}
 };
 const iso=()=>new Date(now()).toISOString();
 const localKey=component=>key(identity.service,identity.instanceId,component);
 const emit=(row,previous)=>{
  if(previous===row.state)return;
  const transition={fromState:previous||'Unknown',toState:row.state,observedAt:iso(),record:sanitizeHealthRecord(row)};
  try{Promise.resolve(onTransition(transition)).catch(()=>{});}catch{/* Monitoring is never a business dependency. */}
 };
 const derive=row=>{
  if(!row.enabled)return ['Disabled','Intentionally disabled.'];
  if(row.baseState==='Stopping'||row.baseState==='Offline')return [row.baseState,row.baseReason];
  if(row.remote){
   const age=now()-Date.parse(row.lastHeartbeat);
   if(row.disconnected||age>=settings.unreachableMs)return ['Unreachable','No current connection or recent heartbeat; process state is unknown.'];
   if(age>=settings.staleMs)return ['Warning','Heartbeat is stale.'];
  }
  if(row.performing&&now()-row.operationStartedAt>row.maxRunMs)return ['Degraded','Operation exceeded its expected duration.'];
  if(row.expectedIntervalMs&&row.lastProgressAt){
   const elapsed=now()-row.lastProgressAt;
   if(elapsed>Math.max(settings.unreachableMs,row.expectedIntervalMs*6))return ['Degraded','Worker progress has stopped despite service heartbeats.'];
   if(elapsed>Math.max(settings.staleMs,row.expectedIntervalMs*3))return ['Warning','Expected worker check is overdue.'];
  }
  return [row.baseState,row.baseReason];
 };
 const refresh=row=>{
  const previous=row.state;[row.state,row.reason]=derive(row);
  row.uptimeSeconds=Math.max(0,(now()-(Date.parse(row.startedAt)||now()))/1000);
  if(previous!==row.state){row.sequence++;row.observedAt=iso();emit(row,previous);}
 };
 const register=(component,options={})=>{
  if(!/^[\w.-]{1,80}$/.test(component))return false;
  const given={...identity,...options.identity};
  const source={service:text(given.service,32),instanceId:text(given.instanceId,128),hostname:given.hostname==null?null:text(given.hostname),version:text(given.version,64),startedAt:date(given.startedAt)||iso()};
  if(!source.service||!source.instanceId)return false;const id=key(source.service,source.instanceId,component);
  if(records.has(id))return id;
  if(records.size>=maxComponents){dropped++;return false;}
  const row={...source,collectorId:identity.instanceId,component,kind:options.kind||'worker',enabled:options.enabled!==false,
   state:'Unknown',baseState:options.state||'Starting',baseReason:'Awaiting evidence.',sequence:1,remote:options.remote===true,
   observedAt:iso(),lastHeartbeat:iso(),lastCheckAt:null,lastSuccessfulOperation:null,lastFailedOperation:null,lastError:null,
   pendingWorkCount:null,failedWorkCount:0,failureSource:null,retryCount:0,restartCount:null,performing:false,active:0,activeChecks:0,
   alive:options.remote?null:true,connected:null,functionalEvidence:'none',metrics:{},
   startedAt:source.startedAt||iso(),lastProgressAt:now(),expectedIntervalMs:limit(options.expectedIntervalMs,0,0,86400000),maxRunMs:limit(options.maxRunMs,300000,1000,3600000)};
  records.set(id,row);refresh(row);return id;
 };
 const reportByKey=(id,patch)=>{
  const row=records.get(id);if(!row)return false;
  const previous=row.state;
  for(const name of ['enabled','alive','connected','performing','operationStartedAt','pendingWorkCount','failedWorkCount','retryCount','restartCount','lastError','lastCheckAt','lastSuccessfulOperation','lastFailedOperation','nextRunAt','responseLatencyMs','functionalEvidence'])if(patch[name]!==undefined)row[name]=patch[name];
  if(patch.metrics)row.metrics=sanitizeHealthRecord({...row,metrics:{...row.metrics,...redact(patch.metrics)}}).metrics;
  if(HEALTH_STATES.has(patch.state)){row.baseState=patch.state;if(patch.state!=='Degraded')row.failureSource=null;}
  if(patch.reason!==undefined)row.baseReason=text(redact(patch.reason),1000);
  if(patch.lastError!==undefined)row.lastError=patch.lastError==null?null:text(redact(patch.lastError),1000);
  if(patch.lastCheckAt!==undefined){row.lastProgressAt=now();row.checkSequence=(row.checkSequence||0)+1;}
  row.lastHeartbeat=iso();row.observedAt=iso();row.sequence++;
  [row.state,row.reason]=derive(row);emit(row,previous);return true;
 };
 const report=(component,patch={})=>reportByKey(register(component),patch);
 return {
  identity,register,report,
  failure(component,error,{retry=false}={}){const id=register(component),row=records.get(id);if(row){row.failureSource=row.activeChecks&&row.failureSource!=='operation'?'check':'operation';reportByKey(id,{state:'Degraded',lastFailedOperation:iso(),lastError:error?.message||String(error),failedWorkCount:row.failedWorkCount+1,retryCount:row.retryCount+(retry?1:0),reason:'An operation failed.'});}},
  success(component,metrics={}){report(component,{state:'Operational',lastSuccessfulOperation:iso(),lastError:null,functionalEvidence:'successful-operation',reason:'Work completed.',metrics});},
  reportFor(source,component,patch){return reportByKey(register(component,{identity:source,remote:true,kind:'connection'}),patch);},
  async run(component,operation,{check=false,workCount=()=>1}={}){
   const id=register(component),row=records.get(id);if(!row)return operation();
   row.active++;if(check)row.activeChecks++;row.operationStartedAt ||= now();reportByKey(id,{performing:true});
   const start=now(),failuresBefore=row.failedWorkCount;
   try{const result=await operation();let count=0;try{count=Math.max(0,Number(workCount(result))||0);}catch{}
    // Only a failure reported outside a check stays unresolved; a Degraded row with no recorded source must not pin itself.
    const unresolvedFailure=row.baseState==='Degraded'&&row.failureSource==='operation';
    const degraded=check&&(row.failedWorkCount>failuresBefore||unresolvedFailure);
    // A resolved failure must not stay on display as the current message; an unresolved
    // reported failure keeps its error for the operator.
    reportByKey(id,{state:degraded?'Degraded':'Operational',...(degraded?{}:{lastError:null}),lastCheckAt:iso(),...(count>0?{lastSuccessfulOperation:iso()}:{}),responseLatencyMs:now()-start,
     functionalEvidence:count>0?'successful-operation':check?'idle-check':'successful-check',reason:count>0?'Work completed.':'No work was due.'});return result;
   }catch(error){row.failureSource=check&&row.failureSource!=='operation'?'check':'operation';reportByKey(id,{state:'Degraded',lastCheckAt:iso(),lastFailedOperation:iso(),lastError:error?.message||String(error),failedWorkCount:row.failedWorkCount+1,reason:'An operation failed.'});throw error;}
   finally{row.active--;if(check)row.activeChecks--;if(!row.active)row.operationStartedAt=0;reportByKey(id,{performing:row.active>0});}
  },
  acceptHeartbeat(service,source,components,sequence){
   evict();const sourceId=key(service,source.instanceId,'source');
   if(!Number.isSafeInteger(sequence)||sequence<=0||sequence<=(sourceSequences.get(sourceId)||0)||!Array.isArray(components)||components.length>50)return false;
   if(!sourceSequences.has(sourceId)&&sourceSequences.size>=128)return false;
   for(const component of components)sanitizeHealthRecord({...component,service,instanceId:source.instanceId});
   const incoming=new Set(components.map(row=>key(service,source.instanceId,row.component)));
   if(records.size+[...incoming].filter(id=>!records.has(id)).length>maxComponents){dropped++;return false;}
   sourceSequences.set(sourceId,sequence);
   for(const component of components){
    const id=register(component.component,{identity:{...source,service},remote:true,kind:component.kind,enabled:component.enabled,expectedIntervalMs:component.expectedIntervalMs,maxRunMs:component.maxRunMs});
    const row=records.get(id);if(!row)continue;const previous=row.state,progress=component.metrics?.checkSequence;
    const normalized=sanitizeHealthRecord({...component,service,instanceId:source.instanceId});
    for(const name of ['enabled','connected','performing','lastCheckAt','lastSuccessfulOperation','lastFailedOperation','lastError','pendingWorkCount','failedWorkCount','retryCount','restartCount','responseLatencyMs','functionalEvidence','metrics','nextRunAt'])row[name]=normalized[name];
    if(progress!==undefined&&progress!==row.remoteProgress){row.remoteProgress=progress;row.lastProgressAt=now();}
    if(row.performing&&!row.operationStartedAt)row.operationStartedAt=now();if(!row.performing)row.operationStartedAt=0;
    row.baseState=normalized.state;row.baseReason=normalized.reason||'Reported by service.';row.disconnected=false;row.alive=true;
    row.lastHeartbeat=iso();row.observedAt=iso();row.sequence++;[row.state,row.reason]=derive(row);emit(row,previous);
   }
   return true;
  },
  disconnect(service,instanceId,{graceful=false}={}){
   for(const row of records.values())if(row.service===service&&row.instanceId===instanceId){row.disconnected=true;row.connected=false;row.alive=null;
    if(graceful||row.baseState==='Stopping')row.baseState='Offline';refresh(row);}
  },
  snapshot(){evict();for(const row of records.values())refresh(row);return {generatedAt:iso(),collectorId:identity.instanceId,dropped,components:[...records.values()].map(row=>({...sanitizeHealthRecord(row),expectedIntervalMs:row.expectedIntervalMs,maxRunMs:row.maxRunMs,metrics:{...sanitizeHealthRecord(row).metrics,checkSequence:row.remote?row.metrics.checkSequence||0:row.checkSequence||0}}))};}
 };
}
