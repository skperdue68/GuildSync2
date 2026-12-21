const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const flag=value=>value===false?'Disabled':value===true?'Enabled':'Not explicitly set';
// Native code independently verifies access before every read. No data is uploaded.
export function createSmartChatMsgAccess({desktop=false,load,save,preview,cancel=()=>{},session,onChange=()=>{},schedule=setTimeout,unschedule=clearTimeout,now=Date.now}) {
 let generation=0,state={},timer,barrier=Promise.resolve(),previewData=null,previewBusy=false;
 const reset=(clearPreview=true)=>{generation++;unschedule(timer);state={};if(clearPreview||previewBusy)previewData=null;previewBusy=false;barrier=Promise.resolve(cancel()).catch(()=>{});onChange();};
 async function update(operation){
  reset();const current=generation,key=session();if(!key)return;
  try{
   await barrier;if(current!==generation||key!==session())return;
   const value=await operation();if(current!==generation||key!==session())return;
   const expires=Date.parse(value?.validUntil);
   state=value?.available && (!value.enabled||!Number.isFinite(expires)||expires<=now()||expires>now()+60000)?{}:(value||{});
   if(state.available)timer=schedule(()=>reset(false),Math.max(1,expires-now()));
  }catch{if(current===generation)state={message:'SmartChatMsg capability could not be confirmed.'};}
  if(current===generation)onChange();
 }
 async function requestPreview(account=''){
  if(!desktop||!preview||!state.enabled||!state.available||!state.localEnabled||previewBusy)return;
  const current=generation,key=session();if(!key)return;
  previewBusy=true;previewData=null;onChange();
  try{const result=await preview(account);if(current!==generation||key!==session())return;previewData=result;}
  catch{if(current===generation)previewData={message:'Local preview failed. Check availability and try again.'};}
  finally{if(current===generation){previewBusy=false;onChange();}}
 }
 function renderPreview(){
  if(!previewData)return '';
  const accounts=previewData.accounts||[],commands=previewData.commands||[];
  return `<div class="smartchatmsg-preview" role="status"><p>${escape(previewData.message)}</p>${accounts.length>1?`<label>ESO account<select id="smartChatMsgPreviewAccount" class="discord-search-input"><option value="">Select an account…</option>${accounts.map(a=>`<option value="${escape(a)}" ${previewData.account===a?'selected':''}>${escape(a)}</option>`).join('')}</select></label>`:''}${previewData.ok?`<p>${escape(previewData.account)} · ${escape(previewData.guildName)} · ESO guild ${escape(previewData.guildId)} · ${commands.length} commands · ${commands.reduce((n,c)=>n+(c.messages||[]).length,0)} messages</p><div class="smartchatmsg-preview-list">${commands.map(c=>`<details><summary>${escape(c.displayName||c.name)} — ${escape(c.runAt||'Not specified')} · ${(c.messages||[]).length} messages</summary><p>ID: ${escape(c.id)} · Guild choice: ${flag(previewData.localChoices?.commands?.[c.id]?.enabled)} · Global choice: ${flag(previewData.localChoices?.commands?.[c.id]?.commandEnabled)}</p>${(c.messages||[]).slice(0,20).map(m=>`<div class="smartchatmsg-preview-message"><strong>${escape(m.name||m.id)}</strong> · ${flag(previewData.localChoices?.messages?.[m.id]?.enabled)}<p>${escape(m.text.slice(0,1000))}${m.text.length>1000?'…':''}</p></div>`).join('')}${c.messages?.length>20?'<p>First 20 messages shown; all are included in the structured preview.</p>':''}</details>`).join('')}</div><details><summary>Structured definitions and separate local choices</summary><pre>${escape(JSON.stringify({commands,localChoices:previewData.localChoices},null,2))}</pre></details>`:''}</div>`;
 }
 function render(){return `<section class="smartchatmsg-settings"><h4>SmartChatMsg integration</h4><p>${escape(state.message||'Availability is not confirmed. Check availability to continue.')}</p><div class="smartchatmsg-preview-actions"><button id="smartChatMsgRefreshButton" class="discord-secondary-button" type="button">CHECK AVAILABILITY</button></div>${desktop&&state.enabled&&state.available?`<label><input id="smartChatMsgFileAccess" type="checkbox" ${state.localEnabled?'checked':''}> Allow SmartChatMsg file access on this desktop</label>${state.localEnabled?`<button id="smartChatMsgPreviewButton" class="discord-secondary-button" type="button" ${previewBusy?'disabled':''}>${previewBusy?'READING…':'PREVIEW LOCAL DATA'}</button>`:''}`:''}${renderPreview()}<p class="roster-history-muted">Published guild messages use the database as their authority. Local enabled/disabled choices stay local. ${desktop?'Preview reads only the selected account’s bound guild from SmartChatMsg.lua after opt-in.':'Local preview is available in the desktop client after opt-in.'} No files are watched or written and no definitions are uploaded or published.</p></section>`;}
 return {reset,refresh:()=>update(load),preview:requestPreview,render,wire(root){
  root.querySelector('#smartChatMsgRefreshButton')?.addEventListener('click',()=>void update(load));
  root.querySelector('#smartChatMsgFileAccess')?.addEventListener('change',event=>{if(desktop&&save)void update(()=>save(Boolean(event.target.checked)));});
  root.querySelector('#smartChatMsgPreviewButton')?.addEventListener('click',()=>void requestPreview(root.querySelector('#smartChatMsgPreviewAccount')?.value||''));
 }};
}
