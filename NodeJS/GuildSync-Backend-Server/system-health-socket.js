import {withLogTimeout} from './system-log-core.js';

export function registerSystemHealthSocket(socket,{registry,history,authorizeAdmin,bindings=new Map(),now=Date.now}){
 let eventBusy=false,readBusy=false,lastReport=-Infinity,boundInstance=null;
 const reply=(callback,value)=>{try{callback(value);}catch{}};
 socket.on('guildsync:request-system-health',async(_payload={},callback)=>{
  if(typeof callback!=='function')return;
  if(readBusy)return reply(callback,{ok:false,message:'A health read is already pending.'});readBusy=true;
  try{
   if(!socket.guildSyncAuthenticated||socket.guildSyncAuthType!=='GuildSync user'||socket.guildSyncUser?.role!=='admin'||socket.guildSyncUser?.user_switch?.active||!await withLogTimeout(()=>authorizeAdmin(socket),3000))throw Error('Current administrator authorization is required.');
   reply(callback,{ok:true,health:registry.snapshot()});
  }catch{reply(callback,{ok:false,message:'Current administrator authorization could not be verified. Health details remain private.'});}finally{readBusy=false;}
 });
 socket.on('guildsync:request-system-health-history',async(payload={},callback)=>{
  if(typeof callback!=='function')return;
  if(readBusy)return reply(callback,{ok:false,message:'A health read is already pending.'});readBusy=true;
  try{
   if(!socket.guildSyncAuthenticated||socket.guildSyncAuthType!=='GuildSync user'||socket.guildSyncUser?.role!=='admin'||socket.guildSyncUser?.user_switch?.active||!await withLogTimeout(()=>authorizeAdmin(socket),3000))throw Error('Admin required.');
   reply(callback,{ok:true,...await history.history(payload)});
  }catch{reply(callback,{ok:false,message:'Health history is unavailable or current administrator authorization could not be verified.'});}finally{readBusy=false;}
 });
 socket.on('guildsync:report-system-health',async(payload={},callback)=>{
  if(typeof callback!=='function')return;
  try{
   if(!socket.guildSyncAuthenticated||socket.guildSyncAuthType!=='discord-bot'||now()-lastReport<4000)throw Error('Bot heartbeat unavailable.');
   if(!payload.identity||!/^[a-f\d-]{36}$/i.test(payload.identity.instanceId)||!Array.isArray(payload.components)||payload.components.length>50||Buffer.byteLength(JSON.stringify(payload))>131072)throw Error('Invalid heartbeat.');
   if(boundInstance&&boundInstance!==payload.identity.instanceId)throw Error('Instance changed on an active connection.');
   if(!registry.acceptHeartbeat('discord-bot',payload.identity,payload.components,payload.sequence))throw Error('Stale or invalid heartbeat.');
   boundInstance=payload.identity.instanceId;bindings.set(boundInstance,socket.id);lastReport=now();
   reply(callback,{ok:true});
  }catch{reply(callback,{ok:false,message:'Health heartbeat was not accepted.'});}
 });
 socket.on('guildsync:submit-health-events',async(payload={},callback)=>{
  if(typeof callback!=='function')return;
  if(eventBusy)return reply(callback,{ok:false,message:'A health event batch is already pending.'});
  try{
   if(!socket.guildSyncAuthenticated||socket.guildSyncAuthType!=='discord-bot'||!Array.isArray(payload.entries)||payload.entries.length<1||payload.entries.length>100||Buffer.byteLength(JSON.stringify(payload))>131072)throw Error('Invalid health events.');
   eventBusy=true;reply(callback,{ok:true,ids:await history.appendEvents('discord-bot',payload.entries)});
  }catch{reply(callback,{ok:false,message:'Health events were not persisted; retain them for retry.'});}finally{eventBusy=false;}
 });
 socket.on('disconnect',()=>{
  if(boundInstance&&bindings.get(boundInstance)===socket.id){bindings.delete(boundInstance);registry.disconnect('discord-bot',boundInstance);}
 });
}
