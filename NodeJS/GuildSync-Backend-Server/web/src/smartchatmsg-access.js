import {createSmartChatMsgSyncControls} from './smartchatmsg-sync.js';
import {createSmartChatMsgManualControls} from './smartchatmsg-manual.js';
import {sharedSmartChatMsgProposal} from './smartchatmsg-definition.js';
import {createSmartChatMsgPublicationControls} from './smartchatmsg-publication.js';
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const flag=value=>value===false?'Disabled':value===true?'Enabled':'Not explicitly set';
// Native code independently verifies access before every read. No data is uploaded.
export function createSmartChatMsgAccess({desktop=false,load,save,preview,publication:publicationOptions,manual:manualOptions,sync:syncOptions,cancel=()=>{},session,onChange=()=>{},schedule=setTimeout,unschedule=clearTimeout,now=Date.now}) {
 let generation=0,state={},timer,barrier=Promise.resolve(),previewData=null,previewBusy=false,selectedCommands=new Set(),selectedAccount='',previewScope=null,expiryGeneration=0;
 const publication=desktop&&publicationOptions?createSmartChatMsgPublicationControls({...publicationOptions,session,onChange}):null;
 const manual=desktop&&manualOptions?createSmartChatMsgManualControls({...manualOptions,session,account:()=>previewData?.account||'',onChange}):null;
 const sync=desktop&&syncOptions?createSmartChatMsgSyncControls({...syncOptions,session,account:()=>previewData?.account||'',onChange}):null;
 const scope=value=>JSON.stringify([value?.userId,value?.guildId,value?.accountContext]);
 const stopExpiry=()=>{expiryGeneration++;unschedule(timer);};
 function acceptAccess(value){
  const expires=Date.parse(value?.validUntil);
  state=value?.available&&(!value.enabled||!Number.isFinite(expires)||expires<=now()||expires>now()+60000)?{}:(value||{});
  return Boolean(state.enabled&&state.available&&state.localEnabled);
 }
 function armExpiry(){
  stopExpiry();if(!state.available)return;
  const epoch=expiryGeneration,current=generation;
  timer=schedule(()=>{if(epoch===expiryGeneration&&current===generation&&!previewBusy)reset(false);},Math.max(1,Date.parse(state.validUntil)-now()));
 }
 const reset=(clearPreview=true)=>{generation++;stopExpiry();state=clearPreview?{}:{canPublish:state.canPublish};let manualCleanup;if(clearPreview){sync?.close();manualCleanup=manual?.reset();selectedCommands.clear();publication?.reset();selectedAccount='';previewScope=null;}if(clearPreview||previewBusy)previewData=null;previewBusy=false;barrier=Promise.all([manualCleanup,Promise.resolve(cancel(clearPreview))]).catch(()=>{});onChange();return barrier;};
 async function update(operation){
  reset();const current=generation,key=session();if(!key)return;
  try{
   await barrier;if(current!==generation||key!==session())return;
   const value=await operation();if(current!==generation||key!==session())return;
   if(acceptAccess(value))previewScope=state;
   armExpiry();
  }catch{if(current===generation)state={message:'SmartChatMsg capability could not be confirmed.'};}
  if(current===generation)onChange();
 }
 async function requestPreview(account=''){
  if(!desktop||!preview||!previewScope||previewBusy||publication?.blocked()||manual?.blocked()||sync?.blocked())return;
  const current=generation,key=session(),expectedScope=scope(previewScope);if(!key)return;
  const target=account||selectedAccount||previewData?.account||'';
  selectedAccount=target;previewBusy=true;stopExpiry();selectedCommands.clear();publication?.reset();const manualCleanup=manual?.reset();onChange();
  try{
   await Promise.all([barrier,manualCleanup]);if(current!==generation||key!==session())return;
   // Renew the short UI lease without clearing the selected account. Native
   // Preview independently reauthorizes before reading the actual local file.
   const fresh=await load();if(current!==generation||key!==session())return;
   const allowed=acceptAccess(fresh),changedScope=scope(state)!==expectedScope;
   if(!allowed||changedScope){previewScope=null;previewData={message:changedScope?'Account or guild changed. Check availability before previewing again.':state.message||'File access is unavailable. Check availability before previewing again.'};selectedAccount='';return;}
   previewScope=state;
   const result=await preview(target);if(current!==generation||key!==session())return;
   if(result?.ok&&target&&result.account!==target){previewData={message:'The ESO account changed during preview. Select the intended account again.'};return;}
   previewData=result;selectedAccount=result?.account||target;
  }catch{if(current===generation&&key===session())previewData={message:'Local preview failed. Check availability and try again.'};}
  finally{if(current===generation){previewBusy=false;armExpiry();onChange();}}
 }
 function renderPreview(){
  if(!previewData)return '';
  const accounts=previewData.accounts||[],commands=previewData.commands||[];
  return `<div class="smartchatmsg-preview" role="status"><p>${escape(previewData.message)}</p>${accounts.length>1?`<label>ESO account<select id="smartChatMsgPreviewAccount" class="discord-search-input" ${publication?.blocked()||manual?.blocked()||sync?.blocked()||previewBusy?'disabled':''}><option value="">Select an account…</option>${accounts.map(a=>`<option value="${escape(a)}" ${selectedAccount===a?'selected':''}>${escape(a)}</option>`).join('')}</select></label>`:''}${previewData.ok?`<p>${escape(previewData.account)} · ${escape(previewData.guildName)} · ESO guild ${escape(previewData.guildId)} · ${commands.length} commands · ${commands.reduce((n,c)=>n+(c.messages||[]).length,0)} messages</p>${publication&&state.canPublish?'<p>Select the command definitions to publish; none are selected automatically. Local choices are excluded.</p>':''}<div class="smartchatmsg-preview-list">${commands.map(c=>`<details><summary>${escape(c.displayName||c.name)} — ${escape(c.runAt||'Not specified')} · ${(c.messages||[]).length} messages</summary>${publication&&state.canPublish?`<label><input type="checkbox" data-smartchatmsg-publish-command value="${escape(c.id)}" ${selectedCommands.has(c.id)?'checked':''} ${previewBusy||publication.blocked()?'disabled':''}> Include this command definition in publication</label>`:''}<p>ID: ${escape(c.id)} · Guild choice: ${flag(previewData.localChoices?.commands?.[c.id]?.enabled)} · Global choice: ${flag(previewData.localChoices?.commands?.[c.id]?.commandEnabled)}</p>${(c.messages||[]).slice(0,20).map(m=>`<div class="smartchatmsg-preview-message"><strong>${escape(m.name||m.id)}</strong> · ${previewData.localChoices?.commands?.[c.id]?.disabledMessageIds?.[m.id]===true?'Disabled (local guild choice)':flag(previewData.localChoices?.messages?.[m.id]?.enabled)}<p>${escape(m.text.slice(0,1000))}${m.text.length>1000?'…':''}</p></div>`).join('')}${c.messages?.length>20?'<p>First 20 messages shown; all are included in the structured preview.</p>':''}</details>`).join('')}</div><details><summary>Structured definitions and separate local choices</summary><pre>${escape(JSON.stringify({commands,localChoices:previewData.localChoices},null,2))}</pre></details>`:''}</div>`;
 }
 function render(){return `<section class="smartchatmsg-settings"><h4>SmartChatMsg integration</h4><p>${escape(state.message||'Availability is not confirmed. Check availability to continue.')}</p><div class="smartchatmsg-preview-actions"><button id="smartChatMsgRefreshButton" class="discord-secondary-button" type="button" ${previewBusy||publication?.blocked()||manual?.blocked()||sync?.blocked()?'disabled':''}>CHECK AVAILABILITY</button></div>${desktop&&state.enabled&&state.available?`<label><input id="smartChatMsgFileAccess" type="checkbox" ${previewBusy||publication?.blocked()||manual?.blocked()||sync?.blocked()?'disabled':''} ${state.localEnabled?'checked':''}> Allow SmartChatMsg file access on this desktop</label>${state.localEnabled?`<button id="smartChatMsgPreviewButton" class="discord-secondary-button" type="button" ${previewBusy||previewBusy||publication?.blocked()||manual?.blocked()||sync?.blocked()?'disabled':''}>${previewBusy?'READING…':'PREVIEW LOCAL DATA'}</button>`:''}`:''}${renderPreview()}${publication&&state.canPublish&&previewData?.ok?`<button id="smartChatMsgReviewPublicationButton" class="discord-secondary-button" type="button" ${previewBusy||publication.blocked()||manual?.blocked()||!selectedCommands.size?'disabled':''}>REVIEW FOR PUBLICATION (${selectedCommands.size})</button>`:''}${publication?.render()||''}${manual?.render(Boolean(state.enabled&&state.available&&state.localEnabled),previewBusy||publication?.blocked()||sync?.blocked())||''}${sync?.render(Boolean(state.enabled&&state.available&&state.localEnabled&&previewData?.ok),previewBusy||manual?.blocked()||publication?.blocked())||''}<p class="roster-history-muted">Published guild messages use the database as their authority. Local enabled/disabled choices stay local. ${desktop?'Preview reads only the selected account’s bound guild from SmartChatMsg.lua after opt-in.':'Local preview is available in the desktop client after opt-in.'} Automatic distribution is an optional desktop subscription. It uses the same verified Apply path and waits for ESO to close. Subscriber changes are never uploaded automatically. Only designated officers/admins can explicitly review and publish shared definitions; local choices stay on this computer.</p></section>`;}
 return {reset,refresh:()=>update(load),preview:requestPreview,render,wire(root){
  publication?.wire(root);manual?.wire(root);if(sync){sync.wire(root);void sync.open();}
  for(const input of root.querySelectorAll?.('[data-smartchatmsg-publish-command]')||[])input.addEventListener('change',()=>{if(previewBusy||!publication||publication.blocked()||manual?.blocked())return;if(input.checked)selectedCommands.add(input.value);else selectedCommands.delete(input.value);onChange();});
  root.querySelector('#smartChatMsgReviewPublicationButton')?.addEventListener('click',()=>{if(!previewBusy&&publication&&!publication.blocked()&&!manual?.blocked()&&state.canPublish&&previewData?.ok&&selectedCommands.size)void publication.review(()=>sharedSmartChatMsgProposal({guildId:previewData.guildId,guildName:previewData.guildName,commands:previewData.commands.filter(c=>selectedCommands.has(c.id))}));});
  root.querySelector('#smartChatMsgRefreshButton')?.addEventListener('click',()=>void update(load));
  root.querySelector('#smartChatMsgFileAccess')?.addEventListener('change',event=>{if(desktop&&save)void update(()=>save(Boolean(event.target.checked)));});
  root.querySelector('#smartChatMsgPreviewAccount')?.addEventListener('change',event=>{
   if(previewBusy||publication?.blocked()||manual?.blocked()||sync?.blocked())return;
   selectedAccount=String(event.target.value||'');
   if(selectedAccount)void requestPreview(selectedAccount);
   else{previewData={...previewData,ok:false,account:'',commands:[],message:'Select the ESO account to preview.'};onChange();}
  });
  root.querySelector('#smartChatMsgPreviewButton')?.addEventListener('click',()=>void requestPreview(root.querySelector('#smartChatMsgPreviewAccount')?.value||''));
 }};
}
