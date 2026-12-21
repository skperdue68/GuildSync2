import {randomUUID} from 'node:crypto';
import {smartChatMsgConnection} from './smartchatmsg-capability.js';
import {canPublishSmartChatMsg} from './smartchatmsg-publish-access.js';
import {sharedSmartChatMsgProposal,canonicalSmartChatMsg as canonical} from './smartchatmsg-definition.js';
export {canPublishSmartChatMsg,sharedSmartChatMsgProposal};
const owner=c=>JSON.stringify([c.sub,c.jti,c.iat,c.role,c.actual_role,c.user_switch?.epoch,c.user_switch?.revision,c.user_switch?.active]);
const failure=(code,message)=>Object.assign(Error(message),{code,publicError:true});
const revision=v=>typeof v==='string'&&/^(0|[1-9][0-9]{0,19})$/.test(v)&&BigInt(v)<=18446744073709551615n;
export function createSmartChatMsgPublication({capability,env=process.env,fetchImpl=fetch,now=Date.now,audit=()=>{}}){
 const reviews=new Map();let preparing=0;
 const cleanup=()=>{for(const [id,r]of reviews)if(r.expires<=now()&&!r.inFlight)reviews.delete(id);};
 async function context(claims,recheck,expectedEpoch=capability.epoch(),guildId){
  const fresh=await recheck();if(owner(fresh)!==owner(claims)||!canPublishSmartChatMsg(fresh,env))throw failure('FORBIDDEN','Designated officer/admin publishing access is required.');
  const c=await capability.get(fresh);const last=await recheck();
  if(owner(last)!==owner(claims)||!canPublishSmartChatMsg(last,env)||expectedEpoch!==capability.epoch()||!c.enabled||!c.available||guildId&&c.guildId!==guildId)throw failure('UNAVAILABLE','Publication capability changed or is unavailable.');
  return {guildId:c.guildId,epoch:expectedEpoch,connection:smartChatMsgConnection(env)};
 }
 async function request(ctx,method,body){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6000);
  try{
   const response=await fetchImpl(`${ctx.connection.origin}/api/integration/commands?guildId=${encodeURIComponent(ctx.guildId)}`,{method,redirect:'manual',signal:controller.signal,headers:{Authorization:`Bearer ${ctx.connection.token}`,...(body?{'Content-Type':'application/json'}:{})},...(body?{body}:{})});
   if(response.headers.get('x-smartchatmsg-publication-version')!=='1'||(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase()!=='application/json')throw failure('PROTOCOL_REQUIRED','The versioned SmartChatMsg publication API is required.');
   let size=0,text='';const decoder=new TextDecoder();if(response.body){for await(const chunk of response.body){size+=chunk.length;if(size>2*1024*1024){controller.abort();throw failure('RESPONSE_LIMIT','Publication response exceeds the review limit.');}text+=decoder.decode(chunk,{stream:true});}text+=decoder.decode();}
   if(method==='HEAD'){if(![200,404].includes(response.status))throw failure('REMOTE_UNAVAILABLE','Versioned publication API is unavailable.');return {};}
   const data=JSON.parse(text);
   if(response.status===409)throw failure('REVISION_CONFLICT','The database changed. Cancel and review the latest catalog before publishing.');
   if(method==='GET'&&response.status===404)return {guild:{guildId:ctx.guildId,guildName:'',revision:'0',commands:[]}};
   if(response.status!==200)throw failure(response.status===400||response.status===428?'INVALID_DEFINITION':'REMOTE_UNAVAILABLE','SmartChatMsg did not accept this request. Check the shared definitions or server availability.');
   return data;
  }catch(error){if(error.publicError)throw error;throw failure('OUTCOME_UNKNOWN',method==='PUT'?'Publication outcome is unknown. Retry this same reviewed update; do not create a replacement yet.':'The published catalog could not be read.');}
  finally{clearTimeout(timer);}
 }
 async function prepare(claims,input,recheck=async()=>claims){
  cleanup();if(preparing>=4)throw failure('BUSY','Publication review is busy; retry shortly.');preparing++;
  try{
   const ctx=await context(claims,recheck);let candidate;try{candidate=sharedSmartChatMsgProposal(input);}catch(error){throw failure('INVALID_DEFINITION',error.message);}if(candidate.guildId!==ctx.guildId)throw failure('WRONG_GUILD','The proposal is for another ESO guild.');
   const data=await request(ctx,'GET');const current=data.guild;if(!current||current.guildId!==ctx.guildId||!revision(current.revision)||!Array.isArray(current.commands))throw failure('PROTOCOL_REQUIRED','A versioned catalog is required.');
   await context(claims,recheck,ctx.epoch,ctx.guildId);
   const identity=owner(claims);for(const [id,r]of reviews)if(r.owner===identity){if(r.inFlight)throw failure('BUSY','An earlier publication is still processing.');reviews.delete(id);}
   const changes=candidate.commands.map(after=>{const before=current.commands.find(c=>c.id===after.id)||null;const old=new Map((before?.messages||[]).map(m=>[m.id,m]));const next=new Map(after.messages.map(m=>[m.id,m]));return {id:after.id,name:after.displayName||after.name,kind:before?'update':'add',addedMessages:after.messages.filter(m=>!old.has(m.id)).length,updatedMessages:after.messages.filter(m=>old.has(m.id)&&canonical(old.get(m.id))!==canonical(m)).length,removedMessages:[...old.keys()].filter(id=>!next.has(id)).length,before,after};});
   const reviewId=randomUUID(),publicationId=randomUUID(),body=JSON.stringify({expectedRevision:current.revision,publicationId,guildName:candidate.guildName,commands:candidate.commands});
   const bytes=new TextEncoder().encode(body).length;
   if(reviews.size>=20||[...reviews.values()].reduce((n,r)=>n+r.bytes,0)+bytes>8*1024*1024)throw failure('BUSY','Publication review storage is full; retry later.');
   const expires=now()+10*60*1000;reviews.set(reviewId,{owner:identity,guildId:ctx.guildId,epoch:ctx.epoch,body,bytes,expires,publicationId});
   return {reviewId,publicationId,guildId:ctx.guildId,guildName:candidate.guildName,expectedRevision:current.revision,expiresAt:new Date(expires).toISOString(),changes};
  }finally{preparing--;}
 }
 async function publish(claims,reviewId,recheck=async()=>claims){
  cleanup();const r=reviews.get(reviewId);if(!r||r.owner!==owner(claims))throw failure('REVIEW_EXPIRED','Review not found for this session. Review the catalog again.');
  const ctx=await context(claims,recheck,r.epoch,r.guildId);if(r.result)return r.result;
  if(!r.inFlight){
   await request(ctx,'HEAD');await context(claims,recheck,r.epoch,r.guildId);
   if(reviews.get(reviewId)!==r||r.expires<=now())throw failure('REVIEW_EXPIRED','The review was cancelled or expired.');
  }
  if(r.result)return r.result;
  if(!r.inFlight){r.inFlight=(async()=>{
   const data=await request(ctx,'PUT',r.body);const receipt=data.publication;
   const expected=JSON.parse(r.body).expectedRevision;
   if(data.guild?.guildId!==r.guildId||receipt?.id!==r.publicationId||!revision(receipt.revision)||!revision(data.guild?.revision)||BigInt(data.guild.revision)<BigInt(receipt.revision)||typeof receipt.changed!=='boolean'||typeof receipt.replayed!=='boolean'||BigInt(receipt.revision)!==BigInt(expected)+(receipt.changed?1n:0n))throw failure('OUTCOME_UNKNOWN','The publication receipt could not be verified. Retry this same reviewed update.');
   r.result={publicationId:r.publicationId,revision:receipt.revision,changed:receipt.changed===true,replayed:receipt.replayed===true};
   try{audit({userId:String(claims.sub),guildId:r.guildId,...r.result});}catch{}
   return r.result;
  })();}
  const flight=r.inFlight;try{const result=await flight;await context(claims,recheck,r.epoch,r.guildId);return result;}
  finally{if(r.inFlight===flight)r.inFlight=null;}
 }
 function cancel(claims,reviewId){const r=reviews.get(reviewId);if(r?.owner===owner(claims)&&!r.inFlight)reviews.delete(reviewId);return {cancelled:true};}
 return {prepare,publish,cancel};
}
export function registerSmartChatMsgPublicationSocket(socket,service,{verify}){
 const authorized=async()=>{if(!socket.guildSyncAuthenticated||socket.guildSyncAuthType!=='GuildSync user')throw failure('FORBIDDEN','Sign in with designated publishing access.');return verify(socket.guildSyncToken);};
 for(const [event,method]of [['guildsync:prepare-smartchatmsg-publication','prepare'],['guildsync:publish-smartchatmsg-publication','publish'],['guildsync:cancel-smartchatmsg-publication','cancel']]){
  socket.on(event,async(payload,callback)=>{if(typeof callback!=='function')return;try{const claims=await authorized();const data=await service[method](claims,method==='prepare'?payload:payload?.reviewId,authorized);callback({ok:true,...data});}catch(error){callback({ok:false,code:error.publicError?error.code:'UNAVAILABLE',message:error.publicError?error.message:'SmartChatMsg publication could not be authorized.'});}});
 }
}
