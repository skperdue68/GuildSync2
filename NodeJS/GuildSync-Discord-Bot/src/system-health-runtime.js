import {fileURLToPath} from 'node:url';
import {createHealthProducer} from './system-health-producer.js';
import {configureHealthReporter} from './system-health-hooks.js';
import {createBotLogTransport} from './system-log-transport.js';

export function createBotSystemHealth({client,socket,logger,env=process.env,schedule=true}){
 const producer=createHealthProducer({logger,root:fileURLToPath(new URL('../',import.meta.url)),env,schedule}),{registry,queue,settings,identity}=producer;
 configureHealthReporter(registry);let sequence=0,sending=false,stopped=false,hasBeenReady=false;
 queue.setTransport(createBotLogTransport(socket,settings.dbTimeoutMs,'guildsync:submit-health-events'));
 const workers={
  'discord-bot':{kind:'service'},'discord-gateway':{kind:'connection'},'backend-socket':{kind:'connection'},'operational-config':{kind:'event'},
  'discord-membership-sync':{kind:'event',state:'Unknown'},'guild-applications':{kind:'event',state:'Unknown'},'trader-notifications':{kind:'event',state:'Unknown'},
  'membership-dms':{expectedIntervalMs:15000},'onboarding':{expectedIntervalMs:60000},'voice-mute':{expectedIntervalMs:1000},
  'raffle-announcements':{expectedIntervalMs:300000},'archive-announcements':{expectedIntervalMs:60000},'community-highlights':{expectedIntervalMs:60000}
 };
 for(const [name,options]of Object.entries(workers))registry.register(name,options);
 const enabled=(name,value)=>registry.report(name,{enabled:value});
 const configure=current=>{
  enabled('membership-dms',/^true$/i.test(current.GUILDSYNC_MEMBERSHIP_DM_ENABLED||'false'));
  enabled('onboarding',/^true$/i.test(current.GUILDSYNC_ONBOARDING_ENABLED||'false'));
  enabled('voice-mute',/^true$/i.test(current.GUILDSYNC_VOICE_MUTE_ENABLED||'false'));
  enabled('raffle-announcements',Boolean(current.GUILDSYNC_RAFFLE_CHANNEL_ID)&&!/^false$/i.test(current.GUILDSYNC_RAFFLE_ANNOUNCEMENTS_ENABLED||'true'));
  enabled('archive-announcements',Boolean(current.GUILDSYNC_RAFFLE_ARCHIVE_CHANNEL_IDS)&&!/^false$/i.test(current.GUILDSYNC_RAFFLE_ARCHIVE_ANNOUNCEMENTS_ENABLED||'true'));
  const highlightsEnabled=/^(true|1|on|yes)$/i.test(current.GUILDSYNC_HIGHLIGHTS_ENABLED||'false');
  let schedules=[];try{schedules=JSON.parse(current.GUILDSYNC_HIGHLIGHTS_SCHEDULES||'[]');if(!Array.isArray(schedules))throw Error('Highlights schedules must be an array.');}
  catch(error){enabled('community-highlights',highlightsEnabled);if(highlightsEnabled)registry.failure('community-highlights',error);return;}
  enabled('community-highlights',highlightsEnabled&&schedules.some(item=>item.enabled!==false));
 };
 configure(env);
 const tick=async()=>{
  if(stopped)return;
  const ready=client.isReady();hasBeenReady ||= ready;
  registry.report('discord-gateway',{state:ready?'Operational':hasBeenReady?'Unreachable':'Starting',connected:ready,alive:ready||null,functionalEvidence:ready?'gateway-ready':'none',responseLatencyMs:client.ws?.ping>=0?client.ws.ping:null});
  registry.report('backend-socket',{state:socket.connected?'Operational':'Offline',connected:socket.connected,functionalEvidence:socket.connected?'authenticated-socket-connected':'none'});
  registry.report('discord-bot',{state:ready&&socket.connected?'Operational':hasBeenReady?'Degraded':'Starting',alive:true,connected:socket.connected,
   functionalEvidence:ready?'gateway-ready; operation evidence is in worker rows':'process-alive',metrics:{rssBytes:process.memoryUsage().rss,heapUsedBytes:process.memoryUsage().heapUsed,uptimeSeconds:process.uptime()}});
  if(!socket.connected||sending)return;sending=true;
  try{
   const health=registry.snapshot();
   await new Promise((resolve,reject)=>socket.timeout(settings.dbTimeoutMs).emit('guildsync:report-system-health',{identity,sequence:++sequence,components:health.components},(error,result)=>error||result?.ok!==true?reject(Error('Health collector did not acknowledge heartbeat.')):resolve()));
  }catch(error){registry.report('backend-socket',{state:'Warning',lastError:error.message,functionalEvidence:'connected-without-heartbeat-ack'});}
  finally{sending=false;}
 };
 const connected=()=>{void tick();void queue.flush();};
 const disconnected=()=>registry.report('backend-socket',{state:'Offline',connected:false,reason:'Backend socket disconnected.'});
 socket.on('connect',connected);socket.on('disconnect',disconnected);
 let timer=schedule?setInterval(()=>{void tick();},settings.heartbeatMs):null;timer?.unref?.();void tick();
 const configureSettings=next=>{
  Object.assign(settings,next);
  clearInterval(timer);timer=null;
  if(schedule){timer=setInterval(()=>{void tick();},settings.heartbeatMs);timer.unref?.();}
 };
 return {...producer,configure,configureSettings,tick,async stop(){if(stopped)return;stopped=true;clearInterval(timer);socket.off('connect',connected);socket.off('disconnect',disconnected);registry.report('discord-bot',{state:'Stopping',reason:'Graceful shutdown requested.'});await queue.close();configureHealthReporter(null);}};
}
