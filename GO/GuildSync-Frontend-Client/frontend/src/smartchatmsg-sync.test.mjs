import test from 'node:test';import assert from 'node:assert/strict';import {createSmartChatMsgSyncControls} from './smartchatmsg-sync.js';
test('automatic distribution is explicit and scoped to the selected account',async()=>{let saved=[];const c=createSmartChatMsgSyncControls({session:()=> 'one',account:()=> '@one',status:async()=>({state:'disabled',enabled:false}),configure:async(enabled,account)=>{saved.push({enabled,account});return {enabled,state:'waiting_for_eso',message:'Quit ESO',account};},check:async()=>({state:'checking'}),schedule:()=>1,unschedule:()=>{}});await c.open();assert.equal(saved.length,0);await c.setEnabled(true);assert.deepEqual(saved,[{enabled:true,account:'@one'}]);assert.match(c.render(true),/Quit ESO/);c.close();});
test('automatic updates can be enabled without a loaded preview and prepares the account first',async()=>{let saved=[],ensured=0;const c=createSmartChatMsgSyncControls({session:()=> 'one',account:()=> '',ensureAccount:async()=>{ensured++;return '@one';},status:async()=>({state:'disabled',enabled:false}),configure:async(enabled,account)=>{saved.push({enabled,account});return {enabled,state:'waiting_for_eso',message:'Quit ESO',account};},check:async()=>({}),schedule:()=>1,unschedule:()=>{}});await c.open();assert.doesNotMatch(c.render(true),/id="smartChatMsgAutomaticUpdates"[^>]*disabled/);await c.setEnabled(true);assert.equal(ensured,1);assert.deepEqual(saved,[{enabled:true,account:'@one'}]);c.close();});
test('closing account/settings discards stale status replies and polling',async()=>{let resolve;const c=createSmartChatMsgSyncControls({session:()=> 'one',account:()=> '',status:()=>new Promise(r=>resolve=r),configure:async()=>({}),check:async()=>({}),schedule:()=>1,unschedule:()=>{}});const pending=c.open();c.close();resolve({state:'applied',message:'OLD ACCOUNT'});await pending;assert.doesNotMatch(c.render(false),/OLD ACCOUNT/);});

test('a delayed configuration callback cannot restart the native worker after disconnection',async()=>{
 const fs=await import('node:fs/promises'),vm=await import('node:vm');const source=await fs.readFile(new URL('./main.js',import.meta.url),'utf8');const start=source.indexOf("onCurrentSocket('guildsync:smartchatmsg-capability-changed'");const code=source.slice(start,source.indexOf("\n  onCurrentSocket('connect'",start));
 for(const change of ['disconnect','session']){let handler,release,starts=0;const context={sessionGeneration:1,socket:{connected:true},desktopVersionAccepted:true,userSwitchTransition:false,guildSyncSession:{user:{}},userSettingsDialogOpen:false,smartChatMsgAccess:{reset(){}},AppBridge:{StopSmartChatMsgSync:()=>new Promise(r=>release=r),StartSmartChatMsgSync:async()=>starts++},onCurrentSocket:(_e,fn)=>handler=fn};vm.runInNewContext(code,context);const pending=handler();if(change==='disconnect')context.socket.connected=false;else context.sessionGeneration++;release();await pending;assert.equal(starts,0);}
});


test('review state provides explicit resume and status refresh does not recurse during rendering',async()=>{
 let calls=0,resumed=0,c;
 c=createSmartChatMsgSyncControls({session:()=> 'one',account:()=> '@one',status:async()=>{calls++;return {enabled:true,state:'needs_review',message:'Conflict <details>',intervalSeconds:120};},configure:async()=>({}),check:async()=>({}),resume:async()=>{resumed++;return {enabled:true,state:'update_available'};},schedule:()=>1,unschedule:()=>{},onChange:()=>void c.open()});
 await c.open();await new Promise(r=>setImmediate(r));assert.equal(calls,1);assert.match(c.render(true),/RESUME AFTER REVIEW/);assert.match(c.render(true),/Conflict &lt;details&gt;/);
 let click;c.wire({querySelector:id=>id==='#smartChatMsgResumeUpdates'?{addEventListener:(_e,f)=>click=f}:null});click();await new Promise(r=>setImmediate(r));assert.equal(resumed,1);c.close();
});
test('web never offers subscription controls and settings close does not stop native distribution',async()=>{
 const fs=await import('node:fs/promises');const main=await fs.readFile(new URL('./main.js',import.meta.url),'utf8');
 const cancel=main.slice(main.indexOf('cancel:async clear=>'),main.indexOf('session:()=>',main.indexOf('cancel:async clear=>')));assert.doesNotMatch(cancel,/StopSmartChatMsgSync/);
 const {createSmartChatMsgAccess}=await import('./smartchatmsg-access.js');const c=createSmartChatMsgAccess({desktop:false,session:()=> 'one',load:async()=>({enabled:false}),sync:{status:()=>{throw Error('native status called on web');}}});await c.refresh();assert.doesNotMatch(c.render(),/smartChatMsgAutomaticUpdates/);c.reset();
});


test('configuration restart waits for obsolete settings cleanup before starting a new worker',async()=>{
 const fs=await import('node:fs/promises'),vm=await import('node:vm');const source=await fs.readFile(new URL('./main.js',import.meta.url),'utf8'),start=source.indexOf("onCurrentSocket('guildsync:smartchatmsg-capability-changed'");
 const code=source.slice(start,source.indexOf("\n  onCurrentSocket('connect'",start));let handler,clean,starts=0;
 const context={sessionGeneration:1,socket:{connected:true},desktopVersionAccepted:true,userSwitchTransition:false,guildSyncSession:{user:{}},userSettingsDialogOpen:false,smartChatMsgAccess:{reset:()=>new Promise(r=>clean=r)},AppBridge:{StopSmartChatMsgSync:async()=>{},StartSmartChatMsgSync:async()=>starts++},onCurrentSocket:(_e,fn)=>handler=fn};vm.runInNewContext(code,context);
 const pending=handler();await new Promise(r=>setImmediate(r));assert.equal(starts,0);clean();await pending;assert.equal(starts,1);
});
