import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {createHealthProducer} from './system-health-producer.js';
import {configureHealthReporter} from './system-health-hooks.js';
import {createSystemHealthStore} from './system-health-store.js';
import {createDatabaseHealthCheck} from './system-health-db.js';
import {registerSystemHealthSocket} from './system-health-socket.js';
import {getSystemLogger} from './system-log.js';

export function createBackendSystemHealth({logger=getSystemLogger(),getPool,env=process.env,schedule=true,now=Date.now,onUpdate=()=>{}}={}){
 const publish=()=>{try{onUpdate(registry.snapshot());}catch{/* Live delivery is never a business dependency. */}};
 const producer=createHealthProducer({logger,root:fileURLToPath(new URL('.',import.meta.url)),env,now,schedule,onTransition:publish}),{registry,queue,settings}=producer;
 configureHealthReporter(registry);
 const bindings=new Map(),lastSaved=new Map(),listeners=new Map();let store,flushing=false,stopped=false,timer=null,cleanup=null,dbTimer=null;
 const check=createDatabaseHealthCheck({getPool,registry,now,timeoutMs:settings.dbTimeoutMs});
 const catalog={
  'backend':{kind:'service'},'guildsync-api':{kind:'listener'},'mafia-api':{kind:'listener'},'health-history':{kind:'worker'},'logging':{kind:'worker'},
  'roster-sync':{kind:'event',state:'Unknown'},'banking-sync':{kind:'event',state:'Unknown'},'guild-applications':{kind:'event',state:'Unknown'},
  'discord-membership-sync':{kind:'event',state:'Unknown'},'trader-sync':{kind:'event',state:'Unknown'},'chat-sync':{kind:'event',state:'Unknown'},
  'trader-notifications':{kind:'event',state:'Unknown'},'receipt-lease-sweep':{expectedIntervalMs:60000},
  'sheets-export':{expectedIntervalMs:60000,maxRunMs:900000},'sheets-moves':{expectedIntervalMs:60000,maxRunMs:900000},
  'raffle-processing':{expectedIntervalMs:60000,maxRunMs:900000},'fundraising':{expectedIntervalMs:30000,maxRunMs:900000},
  'sheet-change-sync':{kind:'event',state:'Unknown',maxRunMs:900000}
 };
 for(const [name,options] of Object.entries(catalog))registry.register(name,options);
 const enabled=()=>{
  const optional=settings.optionalComponentsEnabled!==false;
  registry.report('logging',{enabled:logger.settings.enabled});
  for(const name of ['roster-sync','banking-sync','guild-applications','discord-membership-sync','trader-sync','chat-sync','trader-notifications','receipt-lease-sweep','sheet-change-sync'])registry.report(name,{enabled:optional});
  if(!optional)return;
  const sheets=/^true$/i.test(env.GUILDSYNC_GOOGLE_SHEETS_ENABLED||'false');
  for(const name of ['sheets-export','sheets-moves'])registry.report(name,{enabled:sheets});
  registry.report('raffle-processing',{enabled:sheets&&/^true$/i.test(env.GUILDSYNC_GOOGLE_SHEETS_ROLLOVER_ENABLED||'false')});
  registry.report('fundraising',{enabled:! /^(false|0|off|no)$/i.test(String(env.GUILDSYNC_FUNDRAISING_ENABLED??'true'))});
  registry.report('sheet-change-sync',{enabled:Boolean(env.GUILDSYNC_SHEETS_NOTIFY_SECRET)});
 };
 const persist=async()=>{
  if(!store||flushing)return;flushing=true;
  try{
   const records=registry.snapshot().components,keys=new Set();
   const changed=records.filter(row=>{const id=JSON.stringify([row.collectorId,row.service,row.instanceId,row.component]);keys.add(id);return lastSaved.get(id)!==row.sequence;});
   for(let i=0;i<changed.length;i+=100){const batch=changed.slice(i,i+100);await store.saveSnapshots(batch);for(const row of batch)lastSaved.set(JSON.stringify([row.collectorId,row.service,row.instanceId,row.component]),row.sequence);}
   for(const id of lastSaved.keys())if(!keys.has(id))lastSaved.delete(id);
   registry.report('health-history',{state:'Operational',lastSuccessfulOperation:new Date(now()).toISOString(),functionalEvidence:'snapshot-persisted',metrics:queue.stats()});
  }catch(error){registry.report('health-history',{state:'Warning',lastError:error.message,reason:'History persistence is unavailable; the in-memory snapshot remains available.',metrics:queue.stats()});}
  finally{flushing=false;}
 };
 let previousCpu=process.cpuUsage(),previousAt=now(),lastLogFailures=0;
 const tick=()=>{
  if(stopped)return;enabled();
  const cpu=process.cpuUsage(),elapsed=Math.max(1,now()-previousAt),cpuPercent=((cpu.user-previousCpu.user)+(cpu.system-previousCpu.system))/(elapsed*10);
  previousCpu=cpu;previousAt=now();
  const rows=registry.snapshot().components,db=rows.find(r=>r.component==='database'&&r.service==='backend');
  const ready=listeners.get('guildsync-api')&&listeners.get('mafia-api');
  registry.report('backend',{state:!ready?'Starting':db?.state==='Operational'?'Operational':db?.state==='Starting'?'Starting':'Degraded',alive:true,connected:Boolean(ready),
   functionalEvidence:db?.state==='Operational'&&ready?'listeners-and-database':'process-alive',metrics:{cpuPercent,rssBytes:process.memoryUsage().rss,heapUsedBytes:process.memoryUsage().heapUsed,uptimeSeconds:process.uptime()}});
  const stats=logger.stats();registry.report('logging',{state:stats.failed>lastLogFailures?'Warning':'Operational',pendingWorkCount:stats.queued,metrics:stats});lastLogFailures=stats.failed;
  void persist();
  publish();
 };
 const startTimers=()=>{
  clearInterval(timer);clearInterval(cleanup);clearInterval(dbTimer);timer=cleanup=dbTimer=null;
  if(!schedule||stopped)return;
  timer=setInterval(tick,settings.heartbeatMs);timer.unref?.();
  cleanup=setInterval(()=>{void store?.prune().catch(()=>logger.recordFailure());},60000);cleanup.unref?.();
  if(store){dbTimer=setInterval(()=>{void check.tick().then(tick);},settings.dbCheckMs);dbTimer.unref?.();}
 };
 startTimers();
 tick();
 return {...producer,tick,
  attachDatabase(database){store=createSystemHealthStore({pool:database,settings});queue.setTransport(events=>store.appendEvents('backend',events));void queue.flush();void check.tick().then(tick);
   startTimers();},
  async updateSettings(next={},logging={}){
   Object.assign(settings,next);
   if(logging)await queue.updateSettings(logging);
   startTimers();tick();
   return true;
  },
  listener(name,ready){listeners.set(name,ready);registry.report(name,{state:ready?'Operational':'Offline',connected:ready,alive:true,functionalEvidence:ready?'local-listener-bound':'listener-closed'});tick();},
  httpMiddleware(component){return (req,res,next)=>{const start=now();res.once('finish',()=>{
   if(req.path.startsWith('/health/'))return;
   registry.report(component,{responseLatencyMs:now()-start,...(res.statusCode>=500?{state:'Warning',lastFailedOperation:new Date(now()).toISOString(),reason:'Recent API response failed.'}:{state:'Operational',lastSuccessfulOperation:new Date(now()).toISOString(),reason:'API response completed.'}),metrics:{lastStatus:res.statusCode}});
  });next();};},
  readiness(){const rows=registry.snapshot().components;return {ready:Boolean(listeners.get('guildsync-api'))&&rows.some(r=>r.service==='backend'&&r.component==='database'&&r.state==='Operational')&&!stopped};},
  history:{history:async(...args)=>{if(!store)throw Error('Health history is unavailable.');return store.history(...args);}},
  registerSocket(socket,authorizeAdmin){
   registerSystemHealthSocket(socket,{registry,authorizeAdmin,bindings,history:{appendEvents:(...args)=>{if(!store)throw Error('Health persistence is not ready.');return store.appendEvents(...args);},history:async(...args)=>{if(!store)throw Error('Health history is unavailable.');return store.history(...args);}}});
   if(socket.guildSyncAuthType!=='GuildSync user'||!socket.guildSyncUser?.discord_user_id)return;
   // Web and desktop both report here; the client type is displayed, while the
   // service bucket keeps its existing name for history and log filters.
   const clientType=socket.guildSyncClientType==='web'?'web':'desktop';
   const source={service:'desktop',instanceId:randomUUID(),hostname:null,version:socket.guildSyncClientVersion,startedAt:new Date(now()).toISOString()};
   const beat=()=>registry.reportFor(source,'desktop',{state:'Operational',alive:true,connected:true,functionalEvidence:'authenticated-connection-only',metrics:{clientType}});
   beat();socket.conn?.on('heartbeat',beat);socket.on('disconnect',()=>{socket.conn?.off('heartbeat',beat);registry.disconnect('desktop',source.instanceId,{graceful:true});});
  },
  async stop(){if(stopped)return;stopped=true;clearInterval(timer);clearInterval(cleanup);clearInterval(dbTimer);configureHealthReporter(null);
   registry.report('backend',{state:'Stopping',reason:'Graceful shutdown requested.'});await queue.close();await persist();}
 };
}
