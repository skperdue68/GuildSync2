const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function createSmartChatMsgManualControls({prepare,apply,cancel,session,account,onChange=()=>{},now=Date.now}){
 let generation=0,plan=null,busy=false,message='',result=null,barrier=Promise.resolve();
 const abandon=id=>Promise.resolve(cancel(id)).catch(()=>{});
 const reset=()=>{generation++;barrier=abandon(plan?.planId||'');plan=null;busy=false;message='';result=null;onChange();return barrier;};
 async function review(){
  if(busy)return;const target=account();if(!target){message='Preview local data and select the ESO account first.';onChange();return;}
  reset();const current=generation,key=session();if(!key)return;busy=true;onChange();
  try{await barrier;if(current!==generation||key!==session())return;const reply=await prepare(target);if(current!==generation||key!==session()){if(reply?.planId)void abandon(reply.planId);return;}if(reply?.ok){plan=reply;message=reply.message||'Review the published update before applying.';}else message=reply?.message||'A validated merge plan could not be prepared.';}
  catch{if(current===generation)message='The published update could not be checked.';}
  finally{if(current===generation){busy=false;onChange();}}
 }
 async function confirm(){
  if(busy||!plan)return;const current=generation,key=session();if(!key)return;
  if(Date.parse(plan.expiresAt)<=now()){message='The merge plan expired. Check the published update again.';onChange();return;}
  busy=true;message='Rechecking ESO and merging the actual file…';onChange();
  try{const reply=await apply(plan.planId);if(current!==generation||key!==session())return;message=reply?.message||'Apply could not be confirmed.';if(reply?.ok){result=reply;plan=null;}}
  catch{if(current===generation)message='Apply could not be confirmed. Check the file/status before trying again.';}
  finally{if(current===generation){busy=false;onChange();}}
 }
 function render(canCheck=false,blocked=false){return `<section class="smartchatmsg-manual"><h4>Apply a published update</h4><p>This manual action does not queue or retry a write. Automatic distribution is a separate optional subscription. Fully quit ESO before Apply. Local choices and other accounts/guilds are preserved.</p><button id="smartChatMsgCheckManualUpdate" type="button" class="discord-secondary-button" ${busy||blocked||!canCheck&&!plan?'disabled':''}>CHECK PUBLISHED UPDATE</button>${message?`<p role="status">${escape(message)}</p>`:''}${plan?`<p>${escape(plan.account)} · ESO guild ${escape(plan.guildId)} · Published revision ${escape(plan.revision)}</p><div class="smartchatmsg-manual-changes">${plan.changes.length?plan.changes.map(c=>`<p><strong>${escape(c.name)}</strong>: ${escape(c.action)} · ${c.addedMessages} messages added · ${c.changedMessages} changed · ${c.removedMessages} removed</p>`).join(''):'<p>Shared definitions already match. Apply verifies or installs revision tracking as needed.</p>'}</div><p>Apply rereads the actual file and recomputes this merge. Recent local on/off and private changes are retained. Review expires ${escape(new Date(plan.expiresAt).toLocaleString())}.</p><div class="smartchatmsg-preview-actions"><button id="smartChatMsgApplyManualUpdate" type="button" class="refresh-discord-button" ${busy||blocked?'disabled':''}>APPLY UPDATE</button><button id="smartChatMsgCancelManualUpdate" type="button" class="discord-secondary-button">CANCEL</button></div>`:''}${result?.ok?`<p>Verified installed revision: ${escape(result.installedRevision)}</p>`:''}</section>`;}
 return {review,confirm,reset,render,blocked:()=>busy||Boolean(plan),wire(root){root.querySelector('#smartChatMsgCheckManualUpdate')?.addEventListener('click',()=>void review());root.querySelector('#smartChatMsgApplyManualUpdate')?.addEventListener('click',()=>void confirm());root.querySelector('#smartChatMsgCancelManualUpdate')?.addEventListener('click',reset);}};
}
