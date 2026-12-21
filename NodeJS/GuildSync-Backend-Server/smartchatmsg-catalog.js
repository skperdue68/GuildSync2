import {smartChatMsgConnection} from './smartchatmsg-capability.js';
import {sharedSmartChatMsgProposal} from './smartchatmsg-definition.js';
const identity=c=>JSON.stringify([c?.sub,c?.jti,c?.role,c?.actual_role,c?.user_switch?.epoch,c?.user_switch?.revision,c?.user_switch?.active]);
export function createSmartChatMsgCatalog({capability,verify,env=process.env,fetchImpl=fetch}){
 let active=0;
 async function verified(token){try{return await verify(token);}catch{throw Object.assign(Error('Authentication failed.'),{status:401});}}
 async function read(token,revisionOnly=false){
  if(!token)throw Object.assign(Error('Authentication required.'),{status:401});let before;try{before=await verified(token);}catch{throw Object.assign(Error('Authentication failed.'),{status:401});}
  if(!['viewer','user','admin'].includes(before?.role)||before.user_switch?.active)throw Object.assign(Error('Own approved account required.'),{status:403});
  const epoch=capability.epoch(),scope=await capability.get(before);
  if(!scope.enabled)throw Object.assign(Error('Integration disabled.'),{status:403});
  if(!scope.available)throw Error('Integration unavailable.');
  if(identity(before)!==identity(await verified(token)))throw Object.assign(Error('Account changed.'),{status:403});
  if(active>=4)throw Error('Catalog reads are busy.');active++;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6000);
  try{
   const connection=smartChatMsgConnection(env);
   const response=await fetchImpl(`${connection.origin}/api/integration/commands?guildId=${encodeURIComponent(scope.guildId)}`,{method:revisionOnly?'HEAD':'GET',redirect:'manual',signal:controller.signal,headers:{Authorization:`Bearer ${connection.token}`}});
   if(response.headers.get('x-smartchatmsg-publication-version')!=='1'||!revisionOnly&&!['application/json'].includes((response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase())||![200,404].includes(response.status))throw Error('Versioned catalog unavailable.');
   let result;
   if(revisionOnly){
    const guildId=response.headers.get('x-smartchatmsg-guild-id'),revision=response.headers.get('x-smartchatmsg-revision');
    if(guildId!==scope.guildId||typeof revision!=='string'||!/^(0|[1-9][0-9]{0,19})$/.test(revision)||BigInt(revision)>18446744073709551615n||response.status===404&&revision!=='0')throw Error('Invalid revision metadata.');
    result={guildId,revision,exists:response.status===200,...(scope.accountContext?{accountContext:scope.accountContext}:{})};
   }else{
   let text='',size=0;const decoder=new TextDecoder();if(response.body)for await(const bytes of response.body){size+=bytes.length;if(size>2*1024*1024){controller.abort();throw Error('Catalog exceeds size limit.');}text+=decoder.decode(bytes,{stream:true});}text+=decoder.decode();
   const raw=JSON.parse(text),guild=response.status===404?{guildId:scope.guildId,guildName:'',revision:'0',commands:[]}:raw.guild;
   if(!Array.isArray(guild?.commands)||guild?.guildId!==scope.guildId||typeof guild?.revision!=='string'||!/^(0|[1-9][0-9]{0,19})$/.test(guild.revision)||BigInt(guild.revision)>18446744073709551615n)throw Error('Invalid catalog revision or guild.');
   const clean=guild.revision==='0'&&guild.commands?.length===0?{guildId:guild.guildId,guildName:guild.guildName,commands:[]}:sharedSmartChatMsgProposal({guildId:guild.guildId,guildName:guild.guildName,commands:guild.commands},{catalog:true});
   result={...clean,revision:guild.revision};
   }
   const after=await verified(token),confirmed=await capability.get(after);
   if(controller.signal.aborted||epoch!==capability.epoch()||identity(before)!==identity(after)||!confirmed.enabled||confirmed.guildId!==scope.guildId)throw Object.assign(Error('Catalog account/scope changed.'),{status:403});
   if(!confirmed.available)throw Error('Integration unavailable.');
   return result;
  }finally{clearTimeout(timer);active--;}
 }
 return {read:token=>read(token),revision:token=>read(token,true)};
}
export function registerSmartChatMsgCatalogRoute(app,service,{getToken}){
 for(const kind of ['catalog','revision'])app.get(`/api/guildsync/smartchatmsg/${kind}`,async(req,res)=>{res.set('Cache-Control','no-store');try{res.json({ok:true,[kind]:await service[kind==='catalog'?'read':'revision'](getToken(req))});}catch(error){res.status(error.status||503).json({ok:false,message:'Published SmartChatMsg updates could not be authorized or retrieved.'});}});
}
