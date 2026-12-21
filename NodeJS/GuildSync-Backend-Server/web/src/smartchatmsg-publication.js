const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function smartChatMsgPublicationReply(result){if(!result?.ok)throw Object.assign(Error(result?.message||'Publication request failed.'),{code:result?.code});return result;}
export function createSmartChatMsgPublicationControls({prepare,publish,cancel,session,onChange=()=>{},now=Date.now}){
 let generation=0,review=null,busy=false,error=null,result=null;
 const abandon=id=>{if(id)void Promise.resolve(cancel(id)).catch(()=>{});};
 const reset=()=>{generation++;abandon(review?.reviewId);review=null;busy=false;error=null;result=null;onChange();};
 async function load(input){
  reset();const current=generation,key=session();if(!key)return;busy=true;onChange();
  try{const next=await prepare(typeof input==='function'?input():input);if(current!==generation||key!==session()){abandon(next?.reviewId);return;}review=next;}
  catch(e){if(current===generation)error=e;}
  finally{if(current===generation){busy=false;onChange();}}
 }
 async function confirm(){
  if(busy||!review||error?.code==='REVISION_CONFLICT')return;
  const current=generation,key=session(),id=review.reviewId;if(!key)return;
  if(Date.parse(review.expiresAt)<=now()){error=Error('Review expired. Cancel and review again.');onChange();return;}
  busy=true;error=null;onChange();
  try{const next=await publish(id);if(current!==generation||key!==session())return;result=next;review=null;}
  catch(e){if(current===generation)error=e;}
  finally{if(current===generation){busy=false;onChange();}}
 }
 function render(){
  if(!review&&!busy&&!error&&!result)return '';
  return `<section class="smartchatmsg-publication"><h4>Shared database publication</h4>${busy?'<p role="status">Processing the reviewed publication request…</p>':''}${error?`<p class="discord-data-error" role="alert">${escape(error.message)}</p>`:''}${result?`<p role="status">Database publication confirmed at revision ${escape(result.revision)}. Local enabled/disabled choices and SavedVariables were not changed.</p>`:''}${review?`<p>${escape(review.guildName)} · ESO guild ${escape(review.guildId)} · Database revision ${escape(review.expectedRevision)}</p><p>This updates the shared definitions below. Each supplied command’s message list replaces its published list; commands absent from this proposal remain unchanged. Local enabled/disabled choices are excluded.</p><div class="smartchatmsg-publication-review">${review.changes.map(c=>`<details><summary>${escape(c.name)}: ${escape(c.kind)} · ${c.addedMessages} messages added · ${c.updatedMessages} changed · ${c.removedMessages} removed</summary><h5>Current database definition</h5><pre>${escape(JSON.stringify(c.before,null,2))}</pre><h5>Reviewed replacement</h5><pre>${escape(JSON.stringify(c.after,null,2))}</pre></details>`).join('')}</div><p>Publication ID: ${escape(review.publicationId)} · Review expires: ${escape(new Date(review.expiresAt).toLocaleString())}</p><div class="smartchatmsg-preview-actions"><button id="smartChatMsgPublishButton" type="button" class="refresh-discord-button" ${busy||error?.code==='REVISION_CONFLICT'?'disabled':''}>${error?.code==='OUTCOME_UNKNOWN'?'RETRY SAME UPDATE':'PUBLISH REVIEWED UPDATE'}</button><button id="smartChatMsgCancelPublicationButton" type="button" class="discord-secondary-button" ${busy?'disabled':''}>CANCEL</button></div>`:''}</section>`;
 }
 return {review:load,confirm,reset,render,blocked:()=>busy||Boolean(review),wire(root){root.querySelector('#smartChatMsgPublishButton')?.addEventListener('click',()=>void confirm());root.querySelector('#smartChatMsgCancelPublicationButton')?.addEventListener('click',reset);}};
}
