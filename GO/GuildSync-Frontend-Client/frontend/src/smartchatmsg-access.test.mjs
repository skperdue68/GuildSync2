import test from 'node:test';
import assert from 'node:assert/strict';
import {createSmartChatMsgAccess} from './smartchatmsg-access.js';
const capability=()=>({enabled:true,available:true,userId:'123',guildId:'456',validUntil:new Date(Date.now()+15000).toISOString(),message:'Confirmed',localEnabled:false});
test('disabled and web status never offer file access',async()=>{const c=createSmartChatMsgAccess({load:async()=>({enabled:false}),session:()=> 'a'});await c.refresh();assert.doesNotMatch(c.render(),/type="checkbox"/);c.reset();});
test('desktop opt-in is explicit and confirmed; account switch discards replies',async()=>{let resolve,key='a';const c=createSmartChatMsgAccess({desktop:true,session:()=>key,load:()=>new Promise(r=>resolve=r)});const pending=c.refresh();await new Promise(r=>setImmediate(r));key='b';c.reset();resolve(capability());await pending;assert.doesNotMatch(c.render(),/type="checkbox"/);});
test('confirmed desktop offers opt-in while web never does',async()=>{for(const desktop of [true,false]){const c=createSmartChatMsgAccess({desktop,session:()=> 'a',load:async()=>capability()});await c.refresh();assert.equal(c.render().includes('type="checkbox"'),desktop);assert.match(c.render(),/File writes require the separate automatic-update opt-in/);c.reset();}});
test('expiry and cancellation clear an opted-in capability',async()=>{let expire;const c=createSmartChatMsgAccess({desktop:true,session:()=> 'a',load:async()=>({...capability(),localEnabled:true}),schedule:fn=>{expire=fn;return 1;},unschedule:()=>{}});await c.refresh();assert.match(c.render(),/checked/);expire();assert.doesNotMatch(c.render(),/type="checkbox"/);});

test('desktop and web keep the same controller and use the correct signed-in field',async()=>{
 const fs=await import('node:fs/promises');
 const desktop=await fs.readFile(new URL('./smartchatmsg-access.js',import.meta.url),'utf8');
 const web=await fs.readFile(new URL('../../../../NodeJS/GuildSync-Backend-Server/web/src/smartchatmsg-access.js',import.meta.url),'utf8');assert.equal(desktop,web);
 for(const url of ['./main.js','../../../../NodeJS/GuildSync-Backend-Server/web/src/main.js']){
  const main=await fs.readFile(new URL(url,import.meta.url),'utf8');assert.match(main,/session:\(\)=>socket\?\.connected&&guildSyncSession\.logged_in&&guildSyncSession\.allowed/);assert.match(main,/smartChatMsgAccess\.reset\(\)/);
 }
});

test('only opted-in desktop exposes local preview; web never calls the reader',async()=>{
 let calls=0;for(const desktop of [false,true]){const c=createSmartChatMsgAccess({desktop,session:()=> 'a',load:async()=>({...capability(),localEnabled:true}),preview:async()=>{calls++;return {ok:true,account:'@one',guildId:'456',commands:[],message:'Read-only'};}});await c.refresh();assert.equal(c.render().includes('smartChatMsgPreviewButton'),desktop);await c.preview('');c.reset();}assert.equal(calls,1);
});
test('preview escapes content and late account replies cannot restore it',async()=>{
 let resolve;const c=createSmartChatMsgAccess({desktop:true,session:()=> 'a',load:async()=>({...capability(),localEnabled:true}),preview:()=>new Promise(r=>resolve=r)});await c.refresh();const pending=c.preview('');c.reset();resolve({ok:true,message:'<script>old</script>',commands:[]});await pending;assert.doesNotMatch(c.render(),/old/);
});

test('completed preview escapes text, remains read-only on expiry, and clears on explicit reset',async()=>{
 let expire;const c=createSmartChatMsgAccess({desktop:true,session:()=> 'a',load:async()=>({...capability(),localEnabled:true}),schedule:fn=>{expire=fn;return 1;},unschedule:()=>{},preview:async()=>({ok:true,account:'@one',guildId:'456',guildName:'Alpha',message:'<script>payload</script>',commands:[],localChoices:{commands:{},messages:{}}})});
 await c.refresh();await c.preview('');assert.match(c.render(),/&lt;script&gt;payload/);assert.doesNotMatch(c.render(),/<script>/);expire();assert.match(c.render(),/@one/);assert.doesNotMatch(c.render(),/id="smartChatMsgPreviewButton"/);c.reset();assert.doesNotMatch(c.render(),/@one/);
});

test('only designated desktop publishers can review and no local choices are transmitted',async()=>{
 for(const designated of [false,true]){let sent=null;const snapshot={ok:true,account:'@one',guildId:'456',guildName:'Alpha',commands:[{id:'c',name:'hello',enabled:false,settings:{scheduledSendingEnabled:false},messages:[{id:'m',text:'Hi',enabled:false}]}],localChoices:{commands:{c:{enabled:false}}}};
 const c=createSmartChatMsgAccess({desktop:true,session:()=> 'one',load:async()=>({...capability(),localEnabled:true,canPublish:designated}),preview:async()=>snapshot,publication:{prepare:async payload=>{sent=payload;return {reviewId:'r',publicationId:'p',guildId:'456',guildName:'Alpha',expectedRevision:'0',expiresAt:new Date(Date.now()+600000).toISOString(),changes:[]};},publish:async()=>{throw Error('must not publish automatically');},cancel:async()=>{}}});
 await c.refresh();await c.preview('');assert.equal(c.render().includes('smartChatMsgReviewPublicationButton'),designated);if(designated){let click,select;const input={checked:true,value:'c',addEventListener:(_event,fn)=>select=fn};c.wire({querySelectorAll:()=>[input],querySelector:id=>id==='#smartChatMsgReviewPublicationButton'?{addEventListener:(_event,fn)=>click=fn}:null});assert.match(c.render(),/REVIEW FOR PUBLICATION \(0\)/);select();click();await new Promise(r=>setImmediate(r));assert.equal(JSON.stringify(sent).includes('enabled'),false);assert.equal(sent.localChoices,undefined);assert.equal(snapshot.commands[0].enabled,false);}c.reset();
 }
});
