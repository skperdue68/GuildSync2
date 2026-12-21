const escape=value=>String(value||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Capability contains no service credentials. Native code independently verifies access.
export function createSmartChatMsgAccess({desktop=false,load,save,cancel=()=>{},session,onChange=()=>{},schedule=setTimeout,unschedule=clearTimeout,now=Date.now}) {
 let generation=0,state={},timer,barrier=Promise.resolve();
 const reset=()=>{generation++;unschedule(timer);state={};barrier=Promise.resolve(cancel()).catch(()=>{});onChange();};
 async function update(operation){
  reset();const current=generation,key=session();if(!key)return;
  try{
   await barrier;if(current!==generation||key!==session())return;
   const value=await operation();if(current!==generation||key!==session())return;
   const expires=Date.parse(value?.validUntil);
   state=value?.available && (!value.enabled||!Number.isFinite(expires)||expires<=now()||expires>now()+60000)?{}:(value||{});
   if(state.available)timer=schedule(reset,Math.max(1,expires-now()));
  }catch{if(current===generation)state={message:'SmartChatMsg capability could not be confirmed.'};}
  if(current===generation)onChange();
 }
 function render(){return `<section class="smartchatmsg-settings"><h4>SmartChatMsg integration</h4><p>${escape(state.message||'Availability is not confirmed. Reopen Settings to check again.')}</p>${desktop&&state.enabled&&state.available?`<label><input id="smartChatMsgFileAccess" type="checkbox" ${state.localEnabled?'checked':''}> Allow SmartChatMsg file access on this desktop</label>`:''}<p class="roster-history-muted">Published guild messages use the database as their authority. Local enabled/disabled choices stay local. No SmartChatMsg files are read or watched in this release.</p></section>`;}
 return {reset,refresh:()=>update(load),render,wire(root){root.querySelector('#smartChatMsgFileAccess')?.addEventListener('change',event=>{if(desktop&&save)void update(()=>save(Boolean(event.target.checked)));});}};
}
