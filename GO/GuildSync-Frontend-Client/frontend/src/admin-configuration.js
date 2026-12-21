const escape=value=>String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function createAccordionState(){return {open:'',toggle(id){this.open=this.open===id?'':id;},close(){this.open='';}};}
// One line under each collapsed group header, so a closed section says what it
// changes without the reader opening it.
const groupDescriptions={
 'SmartChatMsg integration':'Allows access to the guild’s published message catalog while preserving each person’s local on/off choices.',
 'Discord membership DMs':'Lets officers send membership DMs from the roster, limits how often, and routes member replies.',
 'Voice channel mute':'Lets chosen roles hold a desktop hotkey to temporarily mute lower-ranked members in their voice channel.',
 'Member onboarding':'Links Discord members to ESO accounts, promotes Gangsters to Associates and reminds unlinked members.',
 'Raffle announcements':'Posts and refreshes the ESO raffle announcement, with bonus and sales-closing reminders.',
 'Archive notifications':'Copies closed raffle results to one or more archive channels.',
 'Spreadsheet automation':'Allows GuildSync to write to the workbooks and to roll the raffle over to a new sheet automatically.',
 'Community highlights':'Chooses what the community highlight cards show, how many entries they list and who sees trader gold.',
 'Guild fundraising':'Keeps auction and FFTG fundraising totals current by re-reading their workbooks on a schedule.',
 'Receipt messages':'Wording of the raffle purchase receipt mail: subject, body and the early-purchase nudge.',
 'Access and visibility':'Chooses which guild ranks may open Guild Chat and the Other deposits section.'
};
function isDefaultValue(setting,value) {
 if(setting.type==='boolean')return String(value).toLowerCase()===String(setting.defaultValue).toLowerCase();
 if(setting.type==='number')return String(value).trim()!=='' && Number(value)===Number(setting.defaultValue);
 return String(value ?? '')===String(setting.defaultValue ?? '');
}
export function draftSetting(setting,changes){
 const pending=Object.hasOwn(changes,setting.key);
 const value=pending?(changes[setting.key]===null?setting.defaultValue:changes[setting.key]):setting.value;
 const override=!isDefaultValue(setting,value);
 return {value,override,source:override?'Overridden':'Default'};
}
const scheduleList=value=>{
 try{const list=JSON.parse(String(value??'[]'));return Array.isArray(list)?list:[];}catch{return [];}
};
export function formatConfigurationValue(setting,value) {
 if(setting.type==='boolean')return value===true || String(value).toLowerCase()==='true'?'Enabled':'Disabled';
 if(setting.type==='select')return ({private_thread:'Private thread (public fallback)',channel:'Channel or thread',
  everyone:'Everyone (no restriction)',gangster:'Gangster',associate:'Associate',soldier:'Soldier',capo:'Capo',
  caporegime:'Caporegime',consigliere:'Consigliere',kingpin:'Kingpin'})[value] || String(value);
 if(setting.type==='schedules'){
  const list=scheduleList(value);
  if(!list.length)return 'No schedules';
  const active=list.filter(schedule=>schedule.enabled!==false).length;
  return `${list.length} schedule${list.length===1?'':'s'}, ${active} enabled`;
 }
 return value===undefined || value===null || value===''?'Not configured':String(value);
}
export function receiptPreview(template,{body=false,values={}}={}){
 const defaults={recipient:'@ExampleMember',account_name:'@ExampleMember',display_name:'@ExampleMember',amount:'10,001',deposit_amount:'10,001',raw_amount:'10001',raw_deposit_amount:'10001',event_id:'123456789',related_transaction_id:'',ticket_quantity:'20',tickets:'20',purchased_tickets:'20',bonus_percent:'20',bonus_tickets:'4',total_tickets:'24',bonus_deadline:'October 9, 2026 at 7:00 PM Eastern',bonus_label:'20% bonus · +4 · 24 total',bonus_schedule:'10% until October 3, 2026 at 7:00 PM ET, then 5% until October 8, 2026 at 7:00 PM ET',bonus_block:`Early Purchase Bonus: 20% for purchases before October 9, 2026 at 7:00 PM ET.
Bonus Tickets: 4
Total Tickets: 24`,bonus_upsell:'If you had bought your tickets by October 9, 2026 at 7:00 PM ET you could have earned 1 more ticket with the 20% bonus!! Buy Early!!',bonus_upsell_block:'If you had bought your tickets by October 9, 2026 at 7:00 PM ET you could have earned 1 more ticket with the 20% bonus!! Buy Early!!',bonus_upsell_tickets:'1',bonus_upsell_deadline:'October 9, 2026 at 7:00 PM ET',note:'',note_block:'',ticket_type:'Bi-Weekly',ticket_type_raw:'biweekly',transaction_type:'biweekly',ticket_gold_cost:'10,001',gold_cost:'10,001',raw_gold_cost:'10001',raw_ticket_gold_cost:'10001',purchase_date:'October 5, 2026',data_source:'Guild bank',event_datetime:'2026-10-05T12:00:00Z',event_timestamp:'1791201600',raffle_datetime_eastern:'October 10, 2026 at 8:00 PM Eastern',raffle_date_time_eastern:'October 10, 2026 at 8:00 PM Eastern',raffle_datetime:'October 10, 2026 at 8:00 PM Eastern',mail_request_id:'example',mail_batch_id:'example'};
 // A real purchase supplies every placeholder; without one the canned example above
 // shows the shape of the receipt (20% bonus, four bonus tickets).
 const merged={...defaults,...values};
 if(merged.bonus_note_block===undefined)merged.bonus_note_block=merged.bonus_block?merged.bonus_block+'\n':'';
 const rendered=String(template).replace(/{([a-zA-Z0-9_]+)}/g,(match,key)=>merged[key] ?? match);
 return body&&!/{(bonus_block|bonus_note_block)}/.test(String(template))?rendered+'\n\n'+merged.bonus_block:rendered;
}
export function wireReportAccordions(accordion,{refresh=false,root=document}={}){
 const update=()=>{
  for(const button of document.querySelectorAll('[data-report-toggle]')){
   const open=button.dataset.reportToggle===accordion.open;
   button.setAttribute('aria-expanded',String(open));
   const content=document.getElementById(button.getAttribute('aria-controls'));
   if(content){content.classList.toggle('is-open',open);content.inert=!open;}
  }
 };
 for(const button of root.querySelectorAll('[data-report-toggle]'))button.addEventListener('click',()=>{accordion.toggle(button.dataset.reportToggle);update();});
 for(const button of root.querySelectorAll('.reports-panel .report-run-button:not([type="submit"])'))button.addEventListener('click',()=>{accordion.close();update();});
 const sections=refresh?Array.from(document.querySelectorAll('.report-section-content')):[];
 const transitions=sections.map(section=>section.style.transition);
 for(const section of sections)section.style.transition='none';
 update();
 // Settle the reopened layout before restoring scrolling; later clicks still animate.
 for(const section of sections)void section.offsetHeight;
 sections.forEach((section,index)=>section.style.transition=transitions[index]);
}
const hasTwoOptions=setting=>setting.type==='boolean' || setting.type==='select' && setting.options.length===2;
function optionLabel(setting,value) {
 return formatConfigurationValue(setting,value)+(hasTwoOptions(setting) && isDefaultValue(setting,value)?' (Default)':'');
}
export function createConfigurationPanel({canEdit=()=>false}={}){
 let generation=0;
 let configuration=null,changes={},loading=false,message='',saving=false,openGroups=new Set();
 // Real receipts for the preview: recent purchases rendered by the backend with the
 // current bonus policy, so the example shows actual tickets, dates and bonuses.
 let previews=[],previewIndex=0,previewError='',previewLoading=false;
 const previewValues=()=>previews[previewIndex]?.values || {};
 const settingPreview=(setting,value)=>{
  if(setting.key==='GUILDSYNC_DEPOSIT_MAIL_BONUS_NUDGE_ENABLED') {
   if(String(value).toLowerCase()!=='true')return 'No early-purchase nudge will be included while this setting is disabled.';
   if(previews.length)return String(previewValues().bonus_upsell || previewValues().bonus_upsell_block || '').trim()
    || 'No early-purchase nudge is available for this purchase under the saved settings and bonus policy. Save changes and reload previews to refresh the example.';
   return receiptPreview('{bonus_upsell}');
  }
  return receiptPreview(value,{body:setting.key.endsWith('BODY_TEMPLATE'),values:previewValues()});
 };
 const previewControls=()=>`<div class="configuration-preview-controls">
  <button type="button" data-config-preview-load ${previewLoading?'disabled':''}>${previewLoading?'Loading purchases...':'Preview with recent purchases'}</button>
  ${previews.length?`<label>Preview purchase<select data-config-preview-select>${previews.map((preview,index)=>`<option value="${index}" ${index===previewIndex?'selected':''}>${escape(preview.label)}</option>`).join('')}</select></label>`:''}
  ${previewError?`<p role="status">${escape(previewError)}</p>`:''}
 </div>`;
 // One row per schedule. The values are held in the same draft/changes map as every
 // other setting, so Save sends one JSON string and the backend validates it.
 const scheduleEditor=(setting,draft)=>{
  const list=scheduleList(draft.value);
  const options=Array.isArray(setting.cardOptions)?setting.cardOptions:[];
  const weekdayNames=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const key=escape(setting.key);
  const row=(schedule,index)=>{
   const isEnabled=schedule.enabled!==false;
   const frequency=['daily','weekly','monthly'].includes(schedule.frequency)?schedule.frequency:'weekly';
   const selectedDays=Array.isArray(schedule.weekdays)?schedule.weekdays:[];
   return `<div class="configuration-schedule">
    <div class="configuration-schedule-top">
     <label>Status<select data-schedule-key="${key}" data-schedule-index="${index}" data-schedule-field="enabled"><option value="true" ${isEnabled?'selected':''}>Enabled</option><option value="false" ${isEnabled?'':'selected'}>Disabled</option></select></label>
     <label>Channel ID<input data-schedule-key="${key}" data-schedule-index="${index}" data-schedule-field="channelId" value="${escape(schedule.channelId||'')}" inputmode="numeric" placeholder="Discord channel ID"></label>
     <button type="button" class="configuration-schedule-remove" data-schedule-key="${key}" data-schedule-remove="${index}">Remove</button>
    </div>
    <div class="configuration-schedule-grid">
     <label>Card<select data-schedule-key="${key}" data-schedule-index="${index}" data-schedule-field="card">${options.map(option=>`<option value="${escape(option.id)}" ${option.id===schedule.card?'selected':''}>${escape(option.label)}</option>`).join('')}</select></label>
     <label>Repeat<select data-schedule-key="${key}" data-schedule-index="${index}" data-schedule-field="frequency"><option value="daily" ${frequency==='daily'?'selected':''}>Daily</option><option value="weekly" ${frequency==='weekly'?'selected':''}>Weekly</option><option value="monthly" ${frequency==='monthly'?'selected':''}>Monthly</option></select></label>
     <label>Eastern time<input type="time" data-schedule-key="${key}" data-schedule-index="${index}" data-schedule-field="time" value="${escape(schedule.time||'18:00')}"></label>
     ${frequency==='monthly'?`<label>Day of month<input type="number" min="1" max="31" data-schedule-key="${key}" data-schedule-index="${index}" data-schedule-field="dayOfMonth" value="${Number(schedule.dayOfMonth)||1}"></label>`:''}
    </div>
    ${frequency==='weekly'?`<fieldset class="configuration-weekdays"><legend>Days (Eastern)</legend>${weekdayNames.map((name,day)=>`<label class="configuration-weekday"><input type="checkbox" data-schedule-key="${key}" data-schedule-index="${index}" data-schedule-weekday="${day}" ${selectedDays.includes(day)?'checked':''}> ${name}</label>`).join('')}</fieldset>`:''}
   </div>`;
  };
  return `<div class="configuration-schedules" id="config-${key}" role="group" aria-describedby="config-help-${key}">
   ${list.length?list.map(row).join(''):'<p class="configuration-schedules-empty">No schedules. Add one to post a card or the entire listing automatically.</p>'}
   <button type="button" class="configuration-schedule-add" data-schedule-add="${key}">Add schedule</button>
  </div>`;
 };
 const input=(setting,draft)=>{
  if(!canEdit())return `<output class="configuration-readonly-value" id="config-${escape(setting.key)}" aria-describedby="config-help-${escape(setting.key)}">${escape(formatConfigurationValue(setting,draft.value))}</output>`;
  if(setting.type==='schedules')return scheduleEditor(setting,draft);
  const attrs=`data-config-value="${escape(setting.key)}" id="config-${escape(setting.key)}" aria-describedby="config-help-${escape(setting.key)}" `;
  if(setting.type==='boolean' || setting.type==='select') {
   const options=setting.type==='boolean'?['true','false']:setting.options;
   return `<select ${attrs}>${options.map(value=>`<option value="${escape(value)}" ${String(value)===String(draft.value)?'selected':''}>${escape(optionLabel(setting,value))}</option>`).join('')}</select>`;
  }
  if(setting.type==='template')return `<textarea ${attrs} rows="${setting.key.includes('BODY')?9:3}" maxlength="${setting.maxLength}">${escape(draft.value)}</textarea>`;
  const inputType=setting.type==='number'?'number':setting.type==='time'?'time':'text';
  return `<input ${attrs} type="${inputType}" ${setting.type==='number'?`min="${setting.min}" max="${setting.max}" step="any"`:''} value="${escape(draft.value)}" placeholder="Not configured">`;
 };
 const render=()=>{
  const editable=canEdit();
 // System Diagnostics has its own admin destination with audited saves and
 // statistics; keep those settings out of the generic configuration form.
 const settings=configuration?configuration.settings.filter(s=>s.surface!=='diagnostics'):[];
 const groups=configuration?[...new Set(settings.map(s=>s.group))]:[];
  return `<article class="report-option-card admin-configuration-card"><div class="report-option-copy">
   <h3><button type="button" class="report-section-toggle" data-report-toggle="configuration" aria-expanded="false" aria-controls="adminConfigurationContent">Administrator Configuration <span aria-hidden="true">▾</span></button></h3>
   <div id="adminConfigurationContent" class="report-section-content" inert><div class="report-section-inner">
   ${editable?'<p>Edit any setting to override its default. Changes take effect only after Save. Choose the option marked (Default) to restore a two-choice setting, or use Return to default for other fields. Settings apply live; active deliveries finish safely.</p>':'<p class="configuration-readonly-notice">Read-only. You can view current settings and defaults. Admin access is required to change Administrator Configuration or raffle bonus settings.</p>'}
   <p role="status" class="configuration-status">${escape(message)}</p>
   ${!configuration?`<p>${loading?'Loading configuration...':'Configuration is not loaded.'}</p><button type="button" id="reloadAdminConfiguration">Load configuration</button>`:`
   ${configuration.botDefaultsReported?'':'<p>Bot defaults have not been reported yet. Connect the updated bot before editing its settings.</p>'}
   <form id="adminConfigurationForm">
    ${groups.map((group,groupIndex)=>{
    const settings=configuration.settings.filter(setting=>setting.group===group&&setting.surface!=='diagnostics');
    const sections=[...new Set(settings.map(setting=>setting.section || ''))];
     const open=openGroups.has(group);
     const description=groupDescriptions[group]||'';
     return `<details class="configuration-group" data-config-group="${escape(group)}"${open?' open':''}>
      <summary><span class="configuration-group-title">${escape(group)}</span><small class="configuration-group-count">${settings.length} ${settings.length===1?'setting':'settings'}</small>${description?`<span class="configuration-group-help">${escape(description)}</span>`:''}</summary>
      <div class="configuration-group-body">
      ${group==='Receipt messages'&&editable?previewControls():''}
      ${sections.map((section,index)=>`<section class="configuration-subgroup" ${section?`aria-labelledby="config-section-${groupIndex}-${index}"`:''}>
       ${section?`<h4 id="config-section-${groupIndex}-${index}">${escape(section)}</h4>`:''}
       ${settings.filter(setting=>(setting.section || '')===section).map(setting=>{
        const draft=draftSetting(setting,editable?changes:{});
        return `<div class="configuration-setting" role="group" aria-labelledby="config-label-${escape(setting.key)}">
         <div class="configuration-setting-header"><label id="config-label-${escape(setting.key)}" for="config-${escape(setting.key)}">${escape(setting.label)}</label><span class="configuration-source" data-config-source="${escape(setting.key)}">${escape(draft.source)}</span></div>
         <small class="configuration-env-key">.env: <code>${escape(setting.key)}</code></small>
         <p class="configuration-help" id="config-help-${escape(setting.key)}">${escape(setting.help || 'Changes this setting after you save the configuration.')}</p>
         <div class="configuration-values${editable&&hasTwoOptions(setting)?' configuration-two-options':''}">
          <div class="configuration-selected-value"><span>${editable?'Current selection':'Current value'}</span>${input(setting,draft)}</div>
          ${editable&&hasTwoOptions(setting)?'':`<div class="configuration-default-value"><span>Default value</span><output>${escape(formatConfigurationValue(setting,setting.defaultValue))}</output>${editable?`<button type="button" class="configuration-default" data-config-default="${escape(setting.key)}" aria-label="Return ${escape(setting.label)} to default: ${escape(formatConfigurationValue(setting,setting.defaultValue))}">Return to default</button>`:''}</div>`}
         </div>
         ${setting.placeholders?`<small>Placeholders: ${setting.placeholders.map(k=>escape('{'+k+'}')).join(', ')}</small>`:''}
         ${setting.group==='Receipt messages'?`<label>${setting.type==='boolean'?'Early-purchase nudge preview':previews.length?'Preview with a real purchase':'Example preview (20% bonus)'}<pre data-config-preview="${escape(setting.key)}">${escape(settingPreview(setting,draft.value))}</pre></label>`:''}
        </div>`;
       }).join('')}
      </section>`).join('')}
      ${editable?`<div class="configuration-actions configuration-section-actions">
       <button type="button" data-config-save="${escape(group)}" ${saving?'disabled':''}>${saving?'Saving...':'Save configuration'}</button>
       <button type="button" data-config-reload="${escape(group)}" ${saving?'disabled':''}>Discard edits and reload</button>
      </div>`:''}
     </div></details>`;
    }).join('')}
    <div class="configuration-actions">${editable?`<button type="submit" ${saving?'disabled':''}>${saving?'Saving...':'Save Configuration'}</button>`:''}<button type="button" id="reloadAdminConfiguration" ${saving?'disabled':''}>${editable?'Discard edits and reload':'Refresh configuration'}</button></div>
   </form>`}
   </div></div></div></article>`;
 };
 const wire=({request,rerender})=>{
  const load=async()=>{
   if(loading)return;const current=generation;loading=true;message='';
   try{
    const response=await request('guildsync:request-admin-configuration',{});
    if(current!==generation)return;
    if(!response?.ok)throw Error(response?.message || 'Could not load configuration.');
    configuration=response.configuration;changes={};
   }catch(error){if(current===generation)message=error.message;}
   finally{if(current===generation){loading=false;rerender();}}
  };
  if(!configuration&&!loading&&!message)void load();
  document.getElementById('reloadAdminConfiguration')?.addEventListener('click',()=>void load());
  // A redraw replaces the groups, so the browser's open state is mirrored here;
  // every later render restores it and the section being worked on stays open.
  for(const group of document.querySelectorAll?.('details[data-config-group]')||[])group.addEventListener('toggle',()=>{
   if(group.open)openGroups.add(group.dataset.configGroup);else openGroups.delete(group.dataset.configGroup);
  });
  if(!canEdit())return;
  const loadPreviews=async()=>{
   if(previewLoading)return;const current=generation;previewLoading=true;previewError='';rerender();
   try{
    const response=await request('guildsync:request-receipt-previews',{limit:3});
    if(current!==generation)return;
    if(!response?.ok)throw Error(response?.message || 'Could not load receipt previews.');
    previews=Array.isArray(response.examples)?response.examples:[];previewIndex=0;
    if(!previews.length)previewError='No recent raffle purchases are available for a preview.';
   }catch(error){if(current===generation)previewError=error.message;}
   finally{if(current===generation){previewLoading=false;rerender();}}
  };
  document.querySelector?.('[data-config-preview-load]')?.addEventListener('click',()=>{if(canEdit())void loadPreviews();});
  document.querySelector?.('[data-config-preview-select]')?.addEventListener('change',event=>{
   const index=Number(event.target?.value);if(Number.isInteger(index)&&index>=0&&index<previews.length){previewIndex=index;rerender();}
  });
  for(const element of document.querySelectorAll('[data-config-value]'))element.addEventListener('input',()=>{
   if(!canEdit())return;
   const key=element.dataset.configValue;const setting=configuration.settings.find(s=>s.key===key);changes[key]=isDefaultValue(setting,element.value)?null:element.value;
   const source=document.querySelector(`[data-config-source="${key}"]`);if(source)source.textContent=draftSetting(setting,changes).source;
   const preview=document.querySelector(`[data-config-preview="${key}"]`);if(preview)preview.textContent=settingPreview(setting,element.value);
  });
  const scheduleSetting=key=>configuration?.settings.find(setting=>setting.key===key);
  const scheduleRows=setting=>scheduleList(draftSetting(setting,changes).value);
  const commitSchedules=(setting,list)=>{
   // Keep an explicit empty list; null would restore a non-empty .env default.
   changes[setting.key]=JSON.stringify(list);
   const source=document.querySelector(`[data-config-source="${setting.key}"]`);
   if(source)source.textContent=draftSetting(setting,changes).source;
  };
  const editSchedule=(element,refresh)=>{
   if(!canEdit())return;
   const setting=scheduleSetting(element.dataset.scheduleKey);if(!setting)return;
   const index=Number(element.dataset.scheduleIndex);const list=scheduleRows(setting);const row=list[index];if(!row)return;
   if(element.dataset.scheduleField){
    const field=element.dataset.scheduleField;
    let value=element.type==='checkbox'?element.checked:element.value;
    if(field==='enabled')value=element.value==='true';
    if(field==='channelId')value=String(value).replace(/\D/g,'');
    if(field==='dayOfMonth')value=Math.min(31,Math.max(1,Number(value)||1));
    const next={...row,[field]:value};
    if(field==='frequency'){
     if(value==='weekly'&&(!Array.isArray(next.weekdays)||!next.weekdays.length))next.weekdays=[1];
     if(value==='monthly'&&!Number.isInteger(Number(next.dayOfMonth)))next.dayOfMonth=1;
    }
    list[index]=next;
   } else {
    const day=Number(element.dataset.scheduleWeekday);const days=new Set(Array.isArray(row.weekdays)?row.weekdays:[]);
    if(element.checked)days.add(day);else days.delete(day);
    list[index]={...row,weekdays:[...days].sort((a,b)=>a-b)};
   }
   commitSchedules(setting,list);
   if(refresh)rerender();
  };
  for(const element of document.querySelectorAll('[data-schedule-field],[data-schedule-weekday]')){
   const refresh=element.dataset.scheduleWeekday!==undefined||element.dataset.scheduleField==='frequency';
   element.addEventListener(element.type==='text'||element.type==='number'||element.type==='time'?'input':'change',()=>editSchedule(element,refresh));
  }
  for(const button of document.querySelectorAll('[data-schedule-add]'))button.addEventListener('click',()=>{
   if(!canEdit())return;
   const setting=scheduleSetting(button.dataset.scheduleAdd);if(!setting)return;
   const list=scheduleRows(setting);const suffix=globalThis.crypto?.randomUUID?.()||`${Date.now().toString(36)}-${Math.random().toString(36).slice(2,7)}`;
   list.push({id:suffix.toLowerCase(),enabled:true,channelId:'',card:'all',frequency:'weekly',time:'18:00',weekdays:[1]});
   commitSchedules(setting,list);rerender();
  });
  for(const button of document.querySelectorAll('[data-schedule-remove]'))button.addEventListener('click',()=>{
   if(!canEdit())return;
   const setting=scheduleSetting(button.dataset.scheduleKey);if(!setting)return;
   const list=scheduleRows(setting);list.splice(Number(button.dataset.scheduleRemove),1);
   commitSchedules(setting,list);rerender();
  });
  for(const element of document.querySelectorAll('[data-config-default]'))element.addEventListener('click',()=>{if(!canEdit())return;changes[element.dataset.configDefault]=null;rerender();});
  const save=async()=>{
   if(!canEdit()||saving)return;if(!Object.keys(changes).length){message='No changes to save.';rerender();return;}saving=true;message='';
   const current=generation,pending={...changes};
   // Freeze this form during save so edits cannot be silently lost in the acknowledgement.
   rerender();document.getElementById('adminConfigurationForm')?.querySelectorAll('input,select,textarea,button').forEach(e=>e.disabled=true);
   try{const response=await request('guildsync:save-admin-configuration',{revision:configuration.revision,changes:pending});if(current!==generation)return;if(!response?.ok)throw Error(response?.message || 'Could not save configuration.');configuration=response.configuration;changes={};message='Configuration saved. Backend settings are active; the connected bot applies its settings after active deliveries finish. An offline bot applies them when it reconnects.';}
   catch(error){if(current===generation)message=error.message;}finally{if(current===generation){saving=false;rerender();}}
  };
  const form=document.getElementById('adminConfigurationForm');
  // Each settings group repeats the footer controls, so saving never requires scrolling to the end.
  form?.addEventListener('click',event=>{
   const button=event.target?.closest?.('button[data-config-save],button[data-config-reload]');
   if(!button)return;
   event.preventDefault();
   if(button.dataset.configSave!==undefined)void save();else void load();
  });
  form?.addEventListener('submit',async event=>{
   event.preventDefault();await save();
  });
 };
 return {render,wire,clear(){generation++;loading=false;saving=false;configuration=null;changes={};message='';previews=[];previewIndex=0;previewError='';previewLoading=false;openGroups=new Set();}};
}
