const message=error=>String(error?.message||error||'System diagnostics request failed.');
const reply=(callback,payload)=>{if(typeof callback==='function')callback(payload);};

export function registerSystemDiagnosticsSocket(socket,{service,authorizeAdmin}={}) {
 if(!socket||!service)return;
 const actor=()=>socket.guildSyncUser?.discord_user_id||socket.guildSyncBot?.guild_id||'unknown';
 const requireAdmin=async()=>{if(typeof authorizeAdmin!=='function')throw Error('System administrator access is required.');await authorizeAdmin();};
 const requireBot=()=>{
  if(socket.guildSyncAuthenticated&&socket.guildSyncAuthType==='discord-bot')return;
  throw Error('The Discord bot connection is required.');
 };
 const admin=(event,handler)=>socket.on(event,async(payload={},callback)=>{
  try{await requireAdmin();reply(callback,{ok:true,...await handler(payload||{})});}
  catch(error){reply(callback,{ok:false,message:message(error)});}
 });

 admin('guildsync:request-system-diagnostics-settings',async()=>service.view());
 admin('guildsync:save-system-diagnostics-settings',async payload=>service.save(payload,actor()));
 admin('guildsync:run-system-log-cleanup',async payload=>service.cleanup({actorId:actor(),confirm:payload.confirm===true}));
 admin('guildsync:delete-system-logs-before',async payload=>service.deleteBefore(payload.date,{actorId:actor(),confirm:payload.confirm===true}));
 admin('guildsync:reset-system-diagnostics-stats',async payload=>service.resetStats({actorId:actor(),confirm:payload.confirm===true}));

 socket.on('guildsync:request-system-diagnostics-environment',(payload={},callback)=>{
  try{requireBot();reply(callback,{ok:true,...service.environment()});}
  catch(error){reply(callback,{ok:false,message:message(error)});}
 });
}