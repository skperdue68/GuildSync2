import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

for(const client of ['web','../../GO/GuildSync-Frontend-Client/frontend']){
 const source=readFileSync(new URL(`./${client}/src/main.js`,import.meta.url),'utf8').replace(/\r\n/g,'\n');
 const body=source.match(/function wireReportPanels\(\) \{([\s\S]*?)\n\}\n\nfunction wireRaffleBonusSettings/)[1];
 for(const phase of ['switching','disconnected',...(client==='web'?[]:['handshake'])])test(`${client}: Admin does not activate request-producing panels during ${phase}`,()=>{
  const calls=[],noop=()=>{};
  const state={activeGuildSyncTab:'admin',userSwitchTransition:phase==='switching',desktopVersionAccepted:phase!=='handshake',socket:{connected:phase!=='disconnected'},document:{querySelector:()=>null,querySelectorAll:()=>[]},reportsAccordion:{},wireReportAccordions:noop,
   adminConfigurationPanel:{wire:()=>calls.push('configuration')},discordReminderControls:{wire:()=>calls.push('reminders')},sheetsExportQueuePanel:{wire:()=>calls.push('sheets')},systemDiagnosticsPanel:{setActive:()=>calls.push('diagnostics'),wire:()=>calls.push('diagnostics-wire')},wireRaffleBonusSettings:noop,renderGuildSyncTabLayout:noop};
  const scope=new Proxy(state,{has:()=>true,get:(o,k)=>k===Symbol.unscopables?undefined:o[k]??noop});
  new Function('scope',`with(scope){(function(){${body}})()}`)(scope);assert.deepEqual(calls,[]);
 });
}

for(const client of ['web','../../GO/GuildSync-Frontend-Client/frontend']){
 const {createConfigurationPanel}=await import(`./${client}/src/admin-configuration.js`);
 const {createSheetsExportQueuePanel}=await import(`./${client}/src/sheets-export-queue-panel.js`);
 test(`${client}: configuration clear isolates an unfinished read from the switched account`,async t=>{
  const original=globalThis.document;globalThis.document={getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[]};t.after(()=>globalThis.document=original);
  let release,draws=0,newRequests=0;const pending=new Promise(resolve=>release=resolve),panel=createConfigurationPanel({canEdit:()=>true});
  panel.wire({request:()=>pending,rerender:()=>draws++});panel.clear();
  panel.wire({request:async()=>{newRequests++;return {ok:true,configuration:{settings:[{key:'new',label:'Current account setting',group:'Group',value:1,defaultValue:1}]}};},rerender:()=>draws++});
  await new Promise(resolve=>setImmediate(resolve));assert.equal(newRequests,1,'old loading flag cannot block the new identity');
  const before=draws;release({ok:true,configuration:{settings:[{key:'old',label:'Previous account setting',group:'Group',value:1,defaultValue:1}]}});
  await new Promise(resolve=>setImmediate(resolve));assert.match(panel.render(),/Current account setting/);assert.doesNotMatch(panel.render(),/Previous account setting/);assert.equal(draws,before);
 });
 test(`${client}: queued spreadsheet read cannot refill cleared account state`,async()=>{
  let release,requests=0;const pending=new Promise(resolve=>release=resolve),root={querySelector:()=>null};
  const panel=createSheetsExportQueuePanel({canAdmin:()=>true,request:()=>++requests===1?pending:Promise.resolve({ok:true,exports:[{eventId:'new',accountName:'Current account'}]})});
  const old=panel.load(root);panel.clear();await panel.load(root);release({ok:true,exports:[{eventId:'old',accountName:'Previous account'}]});await old;
  assert.match(panel.render(),/Current account/);assert.doesNotMatch(panel.render(),/Previous account/);
 });
}

for(const client of ['web','../../GO/GuildSync-Frontend-Client/frontend']){
 const {createConfigurationPanel}=await import(`./${client}/src/admin-configuration.js`);
 const {createSheetsExportQueuePanel}=await import(`./${client}/src/sheets-export-queue-panel.js`);
 const {createDiscordReminderControls}=await import(`./${client}/src/discord-reminders.js`);
 const {createSystemDiagnosticsPanel,canViewSystemDiagnostics}=await import(`./${client}/src/system-diagnostics.js`);
 const source=readFileSync(new URL(`./${client}/src/main.js`,import.meta.url),'utf8').replace(/\r\n/g,'\n');
 const switchBody=source.match(/function applyUserSwitchProfile\(user\) \{([\s\S]*?)\n\}\n\nasync function changeGuildSyncRoleView/)[1];
 const wireBody=source.match(/function wireReportPanels\(\) \{([\s\S]*?)\n\}\n\nfunction wireRaffleBonusSettings/)[1];
 for(const role of ['user','admin'])test(`${client}: real Admin controllers survive switch to ${role} without diagnostics and return to actor`,async t=>{
  const original=globalThis.document,noop=()=>{},root={querySelector:()=>null};
  const document={getElementById:()=>null,querySelector:selector=>selector==='.admin-panel'?root:null,querySelectorAll:()=>[]};globalThis.document=document;t.after(()=>globalThis.document=original);
  const actor={discord_user_id:'actor',role:'admin',system_admin:true,user_switch:{active:false,actor_id:'actor',revision:0}};
  const requests=[];let renders=0,wire;
  const state={guildSyncSession:{token:'actor-token',user:actor},sessionGeneration:0,activeGuildSyncTab:'admin',userSwitchTransition:false,desktopVersionAccepted:true,socket:{connected:true},document,window:{clearTimeout},pendingTabDataRefreshes:new Set(),esoAccountRename:{reset:noop},userAdministrationPanel:{reset:noop},voiceHotkey:{stop:noop},reportsAccordion:{},wireReportAccordions:noop,wireRaffleBonusSettings:noop};
  const request=async(event,payload={})=>{
   requests.push({event,user:state.guildSyncSession.user.discord_user_id});
   if(!state.socket?.connected || !state.desktopVersionAccepted)throw Error('GuildSync connection is not supported or not ready.');
   if(event==='guildsync:request-admin-configuration')return {ok:true,configuration:{settings:[]}};
   if(event==='guildsync:discord-reminders')return {ok:true,officer:false};
   return {ok:true};
  };
  const redraw=()=>{if(++renders>40)throw Error('recursive Admin render');wire();};
  state.renderGuildSyncTabLayout=redraw;
  state.adminConfigurationPanel=createConfigurationPanel({canEdit:()=>state.guildSyncSession.user.role==='admin'});
  state.sheetsExportQueuePanel=createSheetsExportQueuePanel({request,canAdmin:()=>state.guildSyncSession.user.role==='admin'});
  state.discordReminderControls=createDiscordReminderControls({request:payload=>request('guildsync:discord-reminders',payload),canEdit:()=>['user','admin'].includes(state.guildSyncSession.user.role),changed:async()=>{}});
  state.systemDiagnosticsPanel=createSystemDiagnosticsPanel({request,getSessionKey:()=>String(state.sessionGeneration),canAccess:()=>canViewSystemDiagnostics(state.guildSyncSession.user),onChange:redraw,schedule:()=>null,cancel:noop});
  state.emitSocketWithAck=request;
  state.disconnectSocket=()=>{state.socket=null;state.desktopVersionAccepted=false;state.systemDiagnosticsPanel.onSocketDisconnected();};
  state.connectSocket=()=>{state.socket={connected:false};};
  const scope=new Proxy(state,{has:()=>true,get:(o,k)=>k===Symbol.unscopables?undefined:k in o?o[k]:globalThis[k]??noop,set:(o,k,v)=>(o[k]=v,true)});
  wire=new Function('scope',`with(scope){return function(){${wireBody}}}`)(scope);
  const apply=new Function('scope',`with(scope){return function(user){${switchBody}}}`)(scope);
  const switchTo=async user=>{
   const before=requests.length;apply(user);await new Promise(resolve=>setTimeout(resolve,0));
   assert.equal(state.guildSyncSession.user.discord_user_id,user.discord_user_id);assert.equal(requests.length,before,'no requests while the new connection is unavailable');
   state.socket.connected=true;state.desktopVersionAccepted=true;redraw();await new Promise(resolve=>setTimeout(resolve,0));
   assert.ok(renders<40,'render loop stayed bounded');
  };
  await switchTo({discord_user_id:'target',role,system_admin:false,user_switch:{active:true,actor_id:'actor',revision:1}});
  assert.equal(canViewSystemDiagnostics(state.guildSyncSession.user),false);
  const returned={...actor,user_switch:{...actor.user_switch,revision:2}};await switchTo(returned);
  assert.equal(canViewSystemDiagnostics(state.guildSyncSession.user),true);assert.equal(state.guildSyncSession.token,'actor-token');
  assert.ok(requests.some(item=>item.user==='actor'));assert.ok(requests.some(item=>item.user==='target'));
  state.systemDiagnosticsPanel.reset();
 });
}

for(const client of ['web','../../GO/GuildSync-Frontend-Client/frontend'])test(`${client}: a pending reconnect access check does not hide an already-authorized reminder card`,async()=>{
 const {createDiscordReminderControls}=await import(`./${client}/src/discord-reminders.js`);
 let release,attempt=0;const pending=new Promise(resolve=>release=resolve);
 const controls=createDiscordReminderControls({canEdit:()=>true,changed:async()=>{},request:()=>++attempt===1?Promise.resolve({ok:true,officer:true}):pending});
 await controls.refreshAccess();let html=controls.render();assert.match(html,/Discord Reminders/);
 const source=readFileSync(new URL(`./${client}/src/main.js`,import.meta.url),'utf8').replace(/\r\n/g,'\n');
 const body=source.match(/async function refreshDiscordReminderAccess\(\)\{([\s\S]*?)\n\}/)[1];
 const state={sessionGeneration:1,discordReminderControls:controls,renderGuildSyncTabLayout:()=>{html=controls.render();}};
 const refresh=new Function('scope',`with(scope){return async function(){${body}}}`)(state);
 const waiting=refresh();state.renderGuildSyncTabLayout();release({ok:true,officer:true});await waiting;assert.match(html,/Discord Reminders/);
});
