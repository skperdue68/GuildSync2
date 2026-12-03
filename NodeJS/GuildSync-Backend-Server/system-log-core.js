// Wire contract and bounded local producer. Mirrored in the bot so releases do
// not depend on a sibling service directory or an unshipped repository helper.
import fs from 'node:fs/promises';
import syncFS from 'node:fs';
import path from 'node:path';
import {hostname as hostName} from 'node:os';
import {randomUUID} from 'node:crypto';

export const LOG_LEVELS = Object.freeze({TRACE:0, DEBUG:1, INFO:2, WARN:3, ERROR:4, FATAL:5});
const secretKey = /password|passwd|secret|token|(?:api|bot|socket|access|client|signing|encryption)[_ -]?key|authorization|cookie|credential|private.?key|service[_ -]?account|session(?:.?id)?$|^jwt$/i;
const privateBody = /^(?:body|payload|savedvariables|rawlua|chatcontent|dmcontent|receiptbody)$/i;
const secretCache=new WeakMap();
const bounded = (v,n) => String(v ?? '').slice(0,n);
const number = (v,f,min,max) => Number.isFinite(Number(v)) && String(v ?? '').trim()!=='' ? Math.min(max,Math.max(min,Math.floor(Number(v)))) : f;
const bool = (v,f) => v===undefined ? f : /^(true|1)$/i.test(String(v));

export const LOG_SERVICE_KEYS = Object.freeze(['SYSTEM_LOG_BACKEND_LEVEL','SYSTEM_LOG_BOT_LEVEL']);
export const LOG_SERVICE_LEVELS = Object.freeze({backend:'SYSTEM_LOG_BACKEND_LEVEL','discord-bot':'SYSTEM_LOG_BOT_LEVEL'});

function serviceLevel(value) {
 const level=String(value || '').trim().toUpperCase();
 return !level || level==='INHERIT' ? 'INHERIT' : Object.hasOwn(LOG_LEVELS,level) ? level : 'INHERIT';
}

export function systemLogSettings(env=process.env, root=process.cwd()) {
 const level=String(env.SYSTEM_LOG_LEVEL || 'INFO').toUpperCase();
 const fileBytes=number(env.SYSTEM_LOG_FALLBACK_FILE_BYTES,1048576,32768,10485760);
 const fileCount=number(env.SYSTEM_LOG_FALLBACK_FILES,5,1,20);
 return {
  enabled:bool(env.SYSTEM_LOG_ENABLED,true),level:Object.hasOwn(LOG_LEVELS,level)?level:'INFO',
  retentionDays:number(env.SYSTEM_LOG_RETENTION_DAYS,30,1,365),maxRows:number(env.SYSTEM_LOG_MAX_ROWS,500000,100,5000000),
  batchSize:number(env.SYSTEM_LOG_BATCH_SIZE,100,1,500),flushIntervalMs:number(env.SYSTEM_LOG_FLUSH_INTERVAL_MS,1000,100,60000),
  liveEnabled:bool(env.SYSTEM_LOG_LIVE_ENABLED,true),consoleEnabled:bool(env.SYSTEM_LOG_CONSOLE_ENABLED,true),
  fileFallback:bool(env.SYSTEM_LOG_FILE_FALLBACK,true),directory:path.resolve(root,env.SYSTEM_LOG_FALLBACK_DIR || 'logs/system-fallback'),
  queueLimit:number(env.SYSTEM_LOG_QUEUE_LIMIT,1000,1,10000),queueBytes:number(env.SYSTEM_LOG_QUEUE_BYTES,4194304,32768,16777216),
  fileBytes,fileCount,fallbackMaxBytes:Math.max(fileBytes,number(env.SYSTEM_LOG_FALLBACK_MAX_BYTES,fileBytes*fileCount,fileBytes,268435456)),
  fallbackRetentionDays:number(env.SYSTEM_LOG_FALLBACK_RETENTION_DAYS,30,1,365),
  serviceLevels:{backend:serviceLevel(env.SYSTEM_LOG_BACKEND_LEVEL),'discord-bot':serviceLevel(env.SYSTEM_LOG_BOT_LEVEL)},
  writeTimeoutMs:number(env.SYSTEM_LOG_WRITE_TIMEOUT_MS,3000,50,10000),shutdownMs:number(env.SYSTEM_LOG_SHUTDOWN_TIMEOUT_MS,5000,100,15000)
 };
}

export function redact(value, env=process.env) {
 const seen=new WeakSet();
 let nodes=1000,characters=65536;
 let secrets=env&&typeof env==='object'?secretCache.get(env):null;
 if(!secrets){secrets=Object.entries(env||{}).filter(([k,v])=>secretKey.test(k)&&typeof v==='string'&&v.length>=4).map(([,v])=>v).sort((a,b)=>b.length-a.length);if(env&&typeof env==='object')secretCache.set(env,secrets);}
 const text=value=>{
  if(characters<=0)return '[size limit]';
  let result=bounded(value,Math.min(32768,characters));characters-=result.length;
  for(const secret of secrets)result=result.split(secret).join('[redacted]');
  return result
   .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g,'[redacted private key]')
   .replace(/\bBearer\s+[^\s"',;]+/gi,'Bearer [redacted]')
   .replace(/((?:proxy-)?authorization["']?\s*[:=]\s*)(?:"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[^\r\n]+)/gi,'$1[redacted]')
   .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,'[redacted JWT]')
   .replace(/\b(?:mfa\.[\w-]{20,}|[\w-]{23,28}\.[\w-]{6}\.[\w-]{20,})\b/g,'[redacted token]')
   .replace(/((?:password|passwd|secret|token|(?:api|bot|socket|access|client|signing|encryption)[ _-]?key|authorization|cookie|session[ _-]?id|session|client_secret)["']?\s*[=:]\s*)(?:"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[^\s,;}]+)/gi,'$1[redacted]')
   .replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/gi,'$1[redacted]@')
   .replace(/(?:[A-Z]:\\Users\\[^\s\\]+|\/(?:home|Users)\/[^\s/]+)/g,'[user-home]');
 };
 const visit=(item,depth=0)=>{
  if(--nodes<0)return '[size limit]';
  if(depth>6)return '[depth limit]';
  if(typeof item==='string')return text(item);
  if(item===null || typeof item==='boolean' || typeof item==='number')return item;
  if(typeof item==='bigint')return String(item);
  if(typeof item!=='object')return text(item);
  if(seen.has(item))return '[circular]';seen.add(item);
  if(item instanceof Error)return {name:text(item.name),message:text(item.message),stack:text(item.stack),...(item.cause?{cause:visit(item.cause,depth+1)}:{}),...Object.fromEntries(Object.keys(item).slice(0,30).filter(k=>k!=='cause').map(k=>[k,secretKey.test(k)||privateBody.test(k)?'[redacted]':visit(item[k],depth+1)]))};
  if(Array.isArray(item))return item.slice(0,50).map(v=>visit(v,depth+1));
  const result={};for(const key of Object.keys(item).slice(0,50))result[bounded(key,128)]=secretKey.test(key)||privateBody.test(key)?'[redacted]':visit(item[key],depth+1);
  return result;
 };
 try{return visit(value);}catch{return '[unserializable]';}
}

export function normalizeLogEvent(event, service, env=process.env) {
 if(!event || !/^[a-f\d-]{36}$/i.test(event.id || '') || !/^[a-f\d-]{36}$/i.test(event.instanceId || '') && !/^[\w-]{1,128}$/.test(event.instanceId || ''))throw Error('Invalid log identity.');
 if(!Object.hasOwn(LOG_LEVELS,event.severity) || !Number.isFinite(Date.parse(event.timestamp)))throw Error('Invalid log severity or timestamp.');
 const safe=redact(event,env);
 const result={id:event.id,instanceId:event.instanceId,timestamp:new Date(event.timestamp).toISOString(),severity:event.severity,
  service:bounded(service,32),hostname:bounded(safe.hostname,255),message:bounded(safe.message,8192),
  ...(safe.version?{version:bounded(safe.version,64)}:{}),...(safe.correlationId?{correlationId:bounded(safe.correlationId,128)}:{}),
  ...(safe.stack?{stack:bounded(safe.stack,8192)}:{}),...(safe.metadata!==undefined?{metadata:safe.metadata}:{})};
 if(Buffer.byteLength(JSON.stringify(result))>32768)result.metadata={truncated:true};
 if(Buffer.byteLength(JSON.stringify(result))>32768){result.message=bounded(result.message,2048);result.stack=bounded(result.stack,2048);}
 return result;
}

export async function withLogTimeout(work, ms) {
 let timer;
 try{return await Promise.race([Promise.resolve().then(work),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Log operation timed out.')),ms);})]);}
 finally{clearTimeout(timer);}
}

const ownedFile=/^system-log-\d+-[a-f\d-]+\.jsonl$/;
function createFallback(settings,counters) {
 let prepared=false;
 const prepare=async()=>{
  if(prepared)return;
  await fs.mkdir(settings.directory,{recursive:true,mode:0o700});
  if((await fs.lstat(settings.directory)).isSymbolicLink())throw Error('Unsafe log fallback directory.');
  for(const name of await fs.readdir(settings.directory))if(ownedFile.test(name.replace(/\.tmp$/,''))&&name.endsWith('.tmp'))await fs.unlink(path.join(settings.directory,name));
  prepared=true;
 };
 const files=async()=>{await prepare();return (await fs.readdir(settings.directory)).filter(n=>ownedFile.test(n)).sort();};
 const maxFileBytes=()=>Math.min(settings.fileBytes,settings.fallbackMaxBytes);
 const cleanupExpired=async()=>{
  if(!(settings.fallbackRetentionDays>0))return;
  const cutoff=Date.now()-settings.fallbackRetentionDays*86400000;
  for(const name of await files()){
   try{
    const filename=path.join(settings.directory,name),stat=await fs.lstat(filename);
    if(stat.isSymbolicLink() || !stat.isFile())continue;
    if(stat.mtimeMs<cutoff){await fs.unlink(filename);counters.expired=(counters.expired||0)+1;}
   }catch{/* A file removed by another cleanup is already gone. */}
  }
 };
 const read=async name=>{
  const filename=path.join(settings.directory,name),stat=await fs.lstat(filename);
  if(!stat.isFile() || stat.isSymbolicLink() || stat.size>maxFileBytes())throw Error('Unsafe log fallback file.');
  return (await fs.readFile(filename,'utf8')).split('\n').filter(Boolean).map(line=>JSON.parse(line));
 };
 return {
  async append(entries){
   await prepare();await cleanupExpired();let written=0,chunk=[],bytes=0;
   const save=async()=>{
    if(!chunk.length)return;
    const existing=await files();
    let total=0;for(const name of existing)try{total+=(await fs.lstat(path.join(settings.directory,name))).size;}catch{/* Removed concurrently. */}
    while(existing.length && (existing.length>=settings.fileCount || total+bytes>settings.fallbackMaxBytes)){
     const name=existing.shift();try{const size=(await fs.lstat(path.join(settings.directory,name))).size;total-=size;counters.dropped+=(await read(name)).length;}catch{counters.dropped++;}await fs.unlink(path.join(settings.directory,name)).catch(()=>{});
    }
    const name=`system-log-${Date.now()}-${randomUUID()}.jsonl`,temporary=path.join(settings.directory,name+'.tmp');
    try{await fs.writeFile(temporary,chunk.join(''),{flag:'wx',mode:0o600});await fs.rename(temporary,path.join(settings.directory,name));}
    finally{await fs.unlink(temporary).catch(()=>{});}
    written+=chunk.length;chunk=[];bytes=0;
   };
   for(const entry of entries){const line=JSON.stringify(entry)+'\n',size=Buffer.byteLength(line);if(size>maxFileBytes()){counters.dropped++;written++;continue;}if(bytes+size>maxFileBytes())await save();chunk.push(line);bytes+=size;}
   await save();return written;
  },
  async replay(send){
   for(const name of await files()){
    let entries;
    try{entries=await read(name);}catch{counters.dropped++;await fs.unlink(path.join(settings.directory,name));continue;}
    for(let start=0;start<entries.length;start+=settings.batchSize)await send(entries.slice(start,start+settings.batchSize));
    await fs.unlink(path.join(settings.directory,name));counters.replayed+=entries.length;
   }
  },
  async status(){
   if(!settings.fileFallback)return {enabled:false,directory:settings.directory,available:true,files:0,bytes:0,oldest:null,newest:null};
   try{
    await prepare();await cleanupExpired();
    const names=await files(),stats=[];
    for(const name of names)try{const stat=await fs.lstat(path.join(settings.directory,name));if(stat.isFile()&&!stat.isSymbolicLink())stats.push({name,bytes:stat.size,modifiedAt:stat.mtimeMs});}catch{/* Removed concurrently. */}
    stats.sort((a,b)=>a.modifiedAt-b.modifiedAt);
    return {enabled:settings.fileFallback,directory:settings.directory,available:true,files:stats.length,bytes:stats.reduce((sum,item)=>sum+item.bytes,0),
     oldest:stats[0]?new Date(stats[0].modifiedAt).toISOString():null,newest:stats.at(-1)?new Date(stats.at(-1).modifiedAt).toISOString():null};
   }catch(error){return {enabled:settings.fileFallback,directory:settings.directory,available:false,files:0,bytes:0,oldest:null,newest:null,error:bounded(redact(error?.message,process.env),500)};}
  }
 };
}

export function createSystemLogger({service,instanceId=randomUUID(),hostname=hostName(),version='',settings=systemLogSettings(),env=process.env,
 consoleObject=console,writeBatch=null,schedule=true,now=()=>new Date()}={}) {
 const startedAt=now().toISOString();
 const original=Object.fromEntries(['log','info','warn','error','debug','trace'].map(k=>[k,typeof consoleObject[k]==='function'?consoleObject[k].bind(consoleObject):()=>{}]));
 const prefix=service==='discord-bot'?'DISCORD BOT':'GUILDSYNC-NODE';
 const queue=[];let queueBytes=0,inFlight=null,transportPending=false,closed=false,printing=false,saturated=false,transport=writeBatch,timer;
 const counters={dropped:0,failed:0,persisted:0,replayed:0,expired:0,lastSuccessAt:null,lastFailureAt:null,lastFailure:null,statsResetAt:null};
 const fallback=createFallback(settings,counters);
 const syncTimer=()=>{
  clearInterval(timer);timer=null;
  if(schedule && settings.enabled){timer=setInterval(()=>{void flush();},settings.flushIntervalMs);timer.unref?.();}
 };
 const send=async entries=>{
  if(typeof transport!=='function')throw Error('Log transport unavailable.');
  if(transportPending)throw Error('Previous log transport is still pending.');
  transportPending=true;
  // Entries are normalized and redacted when they enter the queue. The central
  // store normalizes untrusted bot payloads again; doing it here would repeat
  // the expensive regex pass for every locally produced batch.
  const operation=Promise.resolve().then(()=>transport(entries)).finally(()=>{transportPending=false;});
  await withLogTimeout(()=>operation,settings.writeTimeoutMs);
  counters.persisted+=entries.length;counters.lastSuccessAt=new Date().toISOString();
 };
 const drain=async()=>{
  let available=true;
  if(settings.fileFallback)try{await fallback.replay(send);}catch{counters.failed++;available=false;}
  while(queue.length){
   const batch=queue.slice(0,settings.batchSize);let removed=0;
   if(available)try{await send(batch);removed=batch.length;}catch(error){counters.failed+=batch.length;counters.lastFailureAt=new Date().toISOString();counters.lastFailure=bounded(redact(error?.message,env),1000);available=false;}
   if(!removed && settings.fileFallback)try{removed=await fallback.append(batch);}catch(error){counters.failed+=batch.length;counters.lastFailureAt=new Date().toISOString();counters.lastFailure=bounded(redact(error?.message,env),1000);}
   if(!removed)break;
   const entries=queue.splice(0,removed);for(const e of entries)queueBytes-=Buffer.byteLength(JSON.stringify(e));
   if(queue.length<settings.queueLimit/2 && queueBytes<settings.queueBytes/2)saturated=false;
  }
 };
 const flush=()=>{
  if(!settings.enabled)return Promise.resolve();
  if(inFlight)return inFlight;
  inFlight=drain().catch(()=>{counters.failed++;}).finally(()=>{inFlight=null;});return inFlight;
 };
 const log=(severity,message,...details)=>{
  if(printing || closed){counters.dropped++;return;}
  try {
   if(!Object.hasOwn(LOG_LEVELS,severity))severity='INFO';
   if(LOG_LEVELS[severity]<LOG_LEVELS[settings.level])return;
   // Saturated queues must not spend the application's time formatting and
   // redacting entries that cannot be retained. Console output is also paused
   // during the flood; one non-sensitive warning explains why. It resumes when
   // the queue has drained enough to accept new entries again.
   if(settings.enabled && (queue.length>=settings.queueLimit || queueBytes>=settings.queueBytes)){
    counters.dropped++;
    if(!saturated){saturated=true;if(settings.consoleEnabled)try{original.warn(`${new Date().toLocaleString()} [${prefix}] Diagnostic log queue is full; additional console entries are suppressed until it drains.`);}catch{counters.failed++;}}
    return;
   }
   const error=details.find(v=>v instanceof Error) || (message instanceof Error?message:null);
   const event=normalizeLogEvent({id:randomUUID(),timestamp:now().toISOString(),severity,service,instanceId,hostname,version,
    message:typeof message==='string'?message:message instanceof Error?message.message:JSON.stringify(redact(message,env)),
    metadata:details.length?details:undefined,stack:error?.stack,
    correlationId:details.find(v=>v && typeof v==='object' && !(v instanceof Error) && v.correlationId)?.correlationId},service,env);
   if(settings.consoleEnabled){
    printing=true;
    try{const method=severity==='ERROR'||severity==='FATAL'?'error':severity==='WARN'?'warn':'log';
     original[method](`${new Date(event.timestamp).toLocaleString()} [${prefix}] ${event.message}`,...(event.metadata?[event.metadata]:[]),...(event.stack?[event.stack]:[]));
    }catch{counters.failed++;}finally{printing=false;}
   }
   if(!settings.enabled)return event;
   const bytes=Buffer.byteLength(JSON.stringify(event));
   if(queue.length>=settings.queueLimit || queueBytes+bytes>settings.queueBytes){counters.dropped++;return event;}
   queue.push(event);queueBytes+=bytes;
   return event;
  }catch{counters.failed++;}
 };
 const api={log,flush,settings,identity:()=>({service,instanceId,hostname,version,startedAt}),setTransport(fn){transport=fn;},recordFailure(){counters.failed++;counters.lastFailureAt=new Date().toISOString();},
  stats:()=>({...counters,queued:queue.length,queuedBytes:queueBytes}),
  fallbackStatus:()=>fallback.status(),
  resetStats(){for(const key of ['dropped','failed','persisted','replayed','expired'])counters[key]=0;counters.lastFailure=null;counters.lastFailureAt=null;counters.statsResetAt=new Date().toISOString();},
  async updateSettings(next={}){
   if(closed)return false;
   const wasEnabled=settings.enabled;
   if(wasEnabled && next.enabled===false)await flush().catch(()=>{});
   Object.assign(settings,next);
   if(wasEnabled!==settings.enabled || next.flushIntervalMs!==undefined)syncTimer();
   return true;
  },
  emergency(error,metadata){
   const event=log('FATAL',error,metadata);
   if(!event || !settings.enabled || !settings.fileFallback)return;
   // The only synchronous disk write is the last-resort fatal observer: the
   // process is already crashing and asynchronous callbacks cannot finish.
   try{
    syncFS.mkdirSync(settings.directory,{recursive:true,mode:0o700});
    if(syncFS.lstatSync(settings.directory).isSymbolicLink())return;
    const files=syncFS.readdirSync(settings.directory).filter(n=>ownedFile.test(n)).sort();
    while(files.length>=settings.fileCount){syncFS.unlinkSync(path.join(settings.directory,files.shift()));counters.dropped++;}
    const line=JSON.stringify(event)+'\n';
    if(Buffer.byteLength(line)>settings.fileBytes){counters.dropped++;return;}
    syncFS.writeFileSync(path.join(settings.directory,`system-log-${Date.now()}-${randomUUID()}.jsonl`),line,{flag:'wx',mode:0o600});
   }catch{counters.failed++;}
  },
  async close({timeoutMs=settings.shutdownMs}={}){if(closed)return;closed=true;clearInterval(timer);await withLogTimeout(flush,timeoutMs).catch(()=>{counters.failed++;});}};
 for(const level of Object.keys(LOG_LEVELS))api[level.toLowerCase()]=(message,...details)=>log(level,message,...details);
 syncTimer();
 return api;
}

export function installConsoleCapture(logger,target=console) {
 const originals={},methods={log:'INFO',info:'INFO',warn:'WARN',error:'ERROR',debug:'DEBUG',trace:'TRACE'};
 for(const [method,level] of Object.entries(methods)){
  originals[method]=target[method];target[method]=(message,...details)=>{logger.log(level,message,...details);};
 }
 return ()=>{for(const method of Object.keys(methods))target[method]=originals[method];};
}

export function formatSystemLogTimestamp(timestamp,locale, timeZone) {
 return new Intl.DateTimeFormat(locale,{dateStyle:'short',timeStyle:'medium',...(timeZone?{timeZone}:{})}).format(new Date(timestamp));
}
