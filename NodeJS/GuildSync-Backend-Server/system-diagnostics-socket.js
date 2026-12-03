const message=error=>String(error?.message||error||'System diagnostics request failed.');
const reply=(callback,payload)=>{if(typeof callback==='function')callback(payload);};

export function registerSystemDiagnosticsSocket(socket,{service,getService=()=>service,getEnvironment=()=>getService()?.environment(),authorizeAdmin}={}) {
 if(!socket)return;
 const actor=()=>socket.guildSyncUser?.discord_user_id||socket.guildSyncBot?.guild_id||'unknown';
 const requireAdmin=async()=>{if(typeof authorizeAdmin!=='function')throw Error('System administrator access is required.');await authorizeAdmin();};
 const requireBot=()=>{
  if(socket.guildSyncAuthenticated&&socket.guildSyncAuthType==='discord-bot')return;
  throw Error('The Discord bot connection is required.');
 };
 const admin=(event,handler)=>socket.on(event,async(payload={},callback)=>{
  if(typeof callback!=='function')return;
  try{
   await requireAdmin();
   const active=getService();
   if(!active)throw Error('System Diagnostics Settings are unavailable. Core GuildSync services do not depend on these settings.');
   reply(callback,{ok:true,...await handler(active,payload||{})});
  }
  catch(error){reply(callback,{ok:false,message:message(error)});}
 });

 admin('guildsync:request-system-diagnostics-settings',async active=>active.view());
 admin('guildsync:save-system-diagnostics-settings',async(active,payload)=>active.save(payload,actor()));
 admin('guildsync:run-system-log-cleanup',async(active,payload)=>active.cleanup({actorId:actor(),confirm:payload.confirm===true}));
 admin('guildsync:delete-system-logs-before',async(active,payload)=>active.deleteBefore(payload.date,{actorId:actor(),confirm:payload.confirm===true}));
 admin('guildsync:reset-system-diagnostics-stats',async(active,payload)=>active.resetStats({actorId:actor(),confirm:payload.confirm===true}));

 socket.on('guildsync:request-system-diagnostics-environment',(payload={},callback)=>{
  if(typeof callback!=='function')return;
  try{requireBot();const environment=getEnvironment();if(!environment)throw Error('Diagnostics settings are unavailable.');reply(callback,{ok:true,...environment});}
  catch(error){reply(callback,{ok:false,message:message(error)});}
 });
}