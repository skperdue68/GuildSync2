import {canPublishSmartChatMsg} from './smartchatmsg-publish-access.js';
const roles = new Set(['viewer','user','admin']);
const numericID = value => /^[1-9][0-9]{0,31}$/.test(String(value || ''));
const enabled = env => String(env.GUILDSYNC_SMARTCHATMSG_ENABLED || '').toLowerCase() === 'true';
const identity = c => JSON.stringify([c.sub,c.jti,c.role,c.actual_role,c.user_switch?.epoch,c.user_switch?.revision,c.user_switch?.active]);

export function createSmartChatMsgCapability({db,env=process.env,fetchImpl=fetch,now=Date.now}={}) {
 let generation=0,cache=null,pending=null;
 const controllers=new Set();
 const invalidate=()=>{generation++;cache=null;pending=null;for(const controller of controllers)controller.abort();controllers.clear();};
 const base=(claims,message)=>({enabled:enabled(env),available:false,userId:String(claims.sub||''),accountContext:JSON.stringify([claims.role,claims.actual_role,claims.user_switch?.epoch,claims.user_switch?.revision,Boolean(claims.user_switch?.active)]),guildId:'',validUntil:null,message,canPublish:false});
 async function get(claims={}) {
  if(!roles.has(claims.role)||!numericID(claims.sub))return base(claims,'Approved GuildSync access is required.');
  if(!enabled(env))return base(claims,'SmartChatMsg integration is disabled by an administrator.');
  if(claims.user_switch?.active)return base(claims,'SmartChatMsg file access is paused while viewing another account.');
  const requestGeneration=generation;
  let origin,token,guildId;
  try {
   ({origin,token}=smartChatMsgConnection(env));
   const [rows]=await db.execute('SELECT value FROM guildsync_settings WHERE setting_key = ?',['eso_guild_id']);
   guildId=String(rows[0]?.value||'');if(!numericID(guildId))throw Error('binding');
  } catch {return base(claims,'SmartChatMsg server connection or ESO guild binding is unavailable.');}
  if(requestGeneration!==generation||!enabled(env))return base(claims,'SmartChatMsg capability changed; retry.');
  const matches=value=>value&&value.origin===origin&&value.token===token&&value.guildId===guildId;
  let result;
  if(matches(cache)&&cache.expires>now())result=cache.result;
  else {
   if(!matches(pending)) {
    const controller=new AbortController();controllers.add(controller);
    const timer=setTimeout(()=>controller.abort(),5000);
    const promise=(async()=>{
     try {
      const url=`${origin}/api/integration/commands?guildId=${encodeURIComponent(guildId)}`;
      const options={method:'HEAD',redirect:'manual',signal:controller.signal};
      const challenge=await fetchImpl(url,options);
      if(controller.signal.aborted||requestGeneration!==generation)throw Error('cancelled');
      if(challenge.status!==401||!/^Bearer\b/i.test(challenge.headers.get('www-authenticate')||''))return false;
      const response=await fetchImpl(url,{...options,headers:{Authorization:`Bearer ${token}`}});
      if(controller.signal.aborted||requestGeneration!==generation)throw Error('cancelled');
      return [200,404].includes(response.status)&&/^application\/json\b/i.test(response.headers.get('content-type')||'');
     } catch {return false;}
     finally {clearTimeout(timer);controllers.delete(controller);}
    })();
    pending={origin,token,guildId,promise};
   }
   const current=pending;result=await current.promise;
   if(requestGeneration!==generation||!enabled(env))return base(claims,'SmartChatMsg capability changed; retry.');
   cache={origin,token,guildId,result,expires:now()+10000};
   if(pending===current)pending=null;
  }
  return {...base(claims,result?'SmartChatMsg file access can be enabled on this desktop.':'The protected SmartChatMsg API is unavailable or does not authorize this ESO guild.'),
    guildId,available:result,canPublish:result&&canPublishSmartChatMsg(claims,env),validUntil:result?new Date(now()+15000).toISOString():null};
 }
 return {get,invalidate,epoch:()=>generation};
}

async function verifiedCapability(service,verify,token) {
 if(!token)throw Object.assign(Error('Sign in required.'),{status:401});
 const before=await verify(token);
 if(!before||!roles.has(before.role))throw Object.assign(Error('Approved access required.'),{status:403});
 const epoch=service.epoch();
 const capability=await service.get(before);
 const after=await verify(token);
 if(identity(before)!==identity(after)||epoch!==service.epoch())throw Object.assign(Error('Account or capability changed.'),{status:403});
 return capability;
}
export function registerSmartChatMsgCapabilityRoutes(app,service,{verify,getToken}) {
 app.get('/api/guildsync/smartchatmsg/capability',async(req,res)=>{
  res.set('Cache-Control','no-store');
  try {res.json({ok:true,capability:await verifiedCapability(service,verify,getToken(req))});}
  catch(error){res.status(error.status||(/TokenError/.test(error.name)||error.message==='Session was logged out.'?401:503)).json({ok:false,message:'SmartChatMsg capability could not be verified.'});}
 });
}
export function registerSmartChatMsgCapabilitySocket(socket,service,{verify}) {
 socket.on('guildsync:request-smartchatmsg-capability',async(_payload={},callback)=>{
  if(typeof callback!=='function')return;
  try {
   if(!socket.guildSyncAuthenticated||socket.guildSyncAuthType!=='GuildSync user')throw Error('Sign in required.');
   callback({ok:true,capability:await verifiedCapability(service,verify,socket.guildSyncToken)});
  } catch {callback({ok:false,message:'SmartChatMsg capability could not be verified.'});}
 });
}

export function smartChatMsgConnection(env){
 const url=new URL(env.GUILDSYNC_SMARTCHATMSG_API_URL||'https://scm.perdues.me');
 if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||!(url.protocol==='https:'||url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)))throw Error('Invalid server connection.');
 const token=env.GUILDSYNC_SMARTCHATMSG_SERVICE_TOKEN||'';if(!/^[A-Za-z0-9._~+/-]{32,512}={0,2}$/.test(token))throw Error('Invalid server credential.');return {origin:url.origin,token};
}
