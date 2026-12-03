import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createCommunityStatisticsPanel,renderCommunityStatistics} from './web/src/community-statistics.js';

test('membership details display browser-local date and zone, preserving and escaping other text',()=>{
 const timestamp='2026-10-24T16:45:10.000Z';
 const local=new Date(timestamp).toLocaleString(undefined,{timeZoneName:'short'});
 const html=renderCommunityStatistics({highlights:[{id:'newest-member',unit:'days',rows:[{name:'Member',value:1,detail:'Latest recorded join: '+timestamp},{name:'Other',value:2,detail:'<script>invalid date</script>'}]}]});
 assert.ok(html.includes(local));assert.ok(!html.includes(timestamp));
 assert.match(html,/1 <small>day<\/small>/);assert.match(html,/2 <small>days<\/small>/);
 assert.match(html,/&lt;script&gt;invalid date&lt;\/script&gt;/);
});

test('known membership and activity cards label their counts and explain the terms',()=>{
 const html=renderCommunityStatistics({highlights:[{id:'guild-joins',unit:'events',rows:[{name:'A',value:2}]},{id:'guild-leaves',unit:'events',rows:[{name:'B',value:1}]},{id:'discord-busiest',unit:'actions',rows:[{name:'C',value:3}]}]});
 assert.match(html,/2 <small>joins<\/small>/);assert.match(html,/1 <small>departure<\/small>/);
 assert.match(html,/3 <small>posts \+ reactions<\/small>/);assert.match(html,/Posts are new messages/);
 assert.match(html,/reactions are emoji/);assert.match(html,/button clicks/);
});

test('highlights handle empty results and escape every server-provided text field',()=>{
 assert.match(renderCommunityStatistics({overview:[],highlights:[],notes:[]}),/No community statistics/);
 const html=renderCommunityStatistics({overview:[{label:'<total>',value:1200}],highlights:[{title:'<leaders>',description:'<coverage>',unit:'<days>',rows:[{name:'<Alice>',value:10,detail:'<tie>'},{name:'Bob',value:10}]}],notes:['<note>']});
 assert.match(html,/1,200/);assert.match(html,/&lt;Alice&gt;/);assert.match(html,/Bob/);assert.match(html,/&lt;note&gt;/);assert.doesNotMatch(html,/<Alice>|<leaders>|<days>|<coverage>|<tie>/);
});

test('every opening fetches fresh data, deduplicates in-flight refresh and preserves scroll',async()=>{
 const listeners={};let resolveRequest,calls=0,expanded='false';
 const scroll={scrollTop:287,scrollLeft:3};
 const body={set innerHTML(value){this.html=value;scroll.scrollTop=0;},html:''};
 const status={textContent:''},refresh={disabled:false,addEventListener:(event,fn)=>listeners.refresh=fn};
 const toggle={getAttribute:()=>expanded,addEventListener:(event,fn)=>listeners.open=fn};
 const card={querySelector:selector=>selector==='[data-community-toggle]'?toggle:selector==='[data-community-refresh]'?refresh:selector==='[data-community-status]'?status:body,closest:()=>scroll};
 const root={querySelector:()=>card};
 const panel=createCommunityStatisticsPanel({request:()=>{calls++;return calls===1?new Promise(resolve=>resolveRequest=resolve):Promise.resolve({ok:true,report:{overview:[{label:'Fresh members',value:calls}],highlights:[]}});}});
 panel.wire(root);panel.wire(root);assert.equal(calls,0);expanded='true';const pending=listeners.open();listeners.refresh();assert.equal(calls,1);assert.equal(scroll.scrollTop,287);assert.match(status.textContent,/Loading/);
 resolveRequest({ok:true,report:{overview:[{label:'Members',value:2}],highlights:[],notes:['History is partial.']}});await pending;
 assert.equal(scroll.scrollTop,287);assert.equal(scroll.scrollLeft,3);assert.match(body.html,/History is partial/);assert.equal(refresh.disabled,false);
 expanded='false';await listeners.open();assert.equal(calls,1);
 expanded='true';await listeners.open();assert.equal(calls,2);assert.match(body.html,/Fresh members/);
 await listeners.refresh();assert.equal(calls,3);assert.equal(scroll.scrollTop,287);
});

test('failed requests show retryable errors without clearing previously loaded results',async()=>{
 let first=true;
 const panel=createCommunityStatisticsPanel({request:async()=>{if(first){first=false;return {ok:true,report:{overview:[{label:'Members',value:23}],highlights:[],notes:[]}};}return {ok:false,message:'Unavailable <now>'};}});
 await panel.load();assert.match(panel.render(),/<dd>23<\/dd>/);
 await panel.load();const html=panel.render();assert.match(html,/Unavailable &lt;now&gt;/);assert.match(html,/Refresh/);assert.doesNotMatch(html,/type="submit"|data-config-value/);
 assert.match(html,/<dd>23<\/dd>/);
});

test('desktop and web share the same statistics component',()=>{
 assert.equal(fs.readFileSync(new URL('./web/src/community-statistics.js',import.meta.url),'utf8'),fs.readFileSync(new URL('../../GO/GuildSync-Frontend-Client/frontend/src/community-statistics.js',import.meta.url),'utf8'));
});

test('session changes clear cached results and discard requests completing after logout or another login',async()=>{
 let session='first',resolveFirst;
 const panel=createCommunityStatisticsPanel({getSessionKey:()=>session,request:()=>new Promise(resolve=>resolveFirst=resolve)});
 const pending=panel.load();session='';assert.doesNotMatch(panel.render(),/Loading community/);
 resolveFirst({ok:true,report:{overview:[{label:'Private first session',value:99}]}});await pending;
 assert.doesNotMatch(panel.render(),/Private first session/);
 session='second';const second=panel.load();resolveFirst({ok:true,report:{overview:[{label:'Second session',value:2}]}});await second;
 assert.match(panel.render(),/Second session/);session='third';assert.doesNotMatch(panel.render(),/Second session/);
 const third=panel.load();session='fourth';panel.render();const fourth=panel.load();const resolveFourth=resolveFirst;
 // Only the fourth session's request can set its loaded state.
 resolveFourth({ok:true,report:{overview:[{label:'Fourth session',value:4}]}});await fourth;
 assert.match(panel.render(),/Fourth session/);
});

test('logout and account changes discard cached and in-flight statistics',async()=>{
 let session='first',resolveFirst,calls=0;
 const panel=createCommunityStatisticsPanel({getSessionKey:()=>session,request:()=>{calls++;return calls===1?new Promise(resolve=>resolveFirst=resolve):Promise.resolve({ok:true,report:{overview:[{label:'New account',value:2}],highlights:[],notes:[]}});}});
 const pending=panel.load();session='second';panel.render();resolveFirst({ok:true,report:{overview:[{label:'Old account',value:1}],highlights:[],notes:[]}});await pending;
 assert.doesNotMatch(panel.render(),/Old account/);await panel.load();assert.match(panel.render(),/New account/);
 session='';assert.doesNotMatch(panel.render(),/New account/);await panel.load();assert.equal(calls,2);
});


test('returning to an already expanded section refreshes cached results without a click',async()=>{
 let calls=0;const body={innerHTML:'',setAttribute:()=>{}},status={},refresh={addEventListener:()=>{}},toggle={getAttribute:()=> 'true',addEventListener:()=>{}};
 const card={querySelector:selector=>selector==='[data-community-toggle]'?toggle:selector==='[data-community-refresh]'?refresh:selector==='[data-community-status]'?status:body,closest:()=>null};
 const panel=createCommunityStatisticsPanel({request:async()=>({ok:true,report:{overview:[{label:'Fresh count',value:++calls}]}})});
 await panel.load();assert.equal(calls,1);await panel.wire({querySelector:()=>card});assert.equal(calls,2);assert.match(body.innerHTML,/<dd>2<\/dd>/);
});

test('the section is titled Community Highlights and private cards list names without values',()=>{
 const html=renderCommunityStatistics({highlights:[{id:'trader-sales',title:'Market Moguls (last 14 days, Top 5)',unit:'',hideValue:true,rows:[{name:'Alice'},{name:'Bob'}]}]});
 assert.match(html,/Alice/);assert.doesNotMatch(html,/<strong>|NaN|undefined/);
 assert.match(createCommunityStatisticsPanel({request:async()=>({ok:true,report:{}})}).render(),/Community Highlights/);
});

// Community Highlights is a read-only report, so it belongs at the top of Reports;
// Admin holds only the editable settings.
test('Community Highlights is the first card on Reports and never renders on Admin',()=>{
 for(const path of ['./web/src/main.js','../../GO/GuildSync-Frontend-Client/frontend/src/main.js']){
  const source=fs.readFileSync(new URL(path,import.meta.url),'utf8');
  const fn=name=>source.match(new RegExp(`function ${name}\\([^]*?(?=\\n(?:async )?function )`))?.[0]||'';
  const reports=fn('renderReportsPanel'),admin=fn('renderAdminPanel');
  assert.ok(reports.includes('communityStatisticsPanel.render()'),`${path}: Reports renders Community Highlights`);
  assert.ok(reports.indexOf('communityStatisticsPanel.render()')<reports.indexOf('reports-list'),`${path}: Community Highlights comes before the report list`);
  assert.ok(!admin.includes('communityStatisticsPanel'),`${path}: Admin does not render Community Highlights`);
 }
});

test('bonus tickets stay out of the panel unless a current raffle awards them',()=>{
 const report=rows=>({highlights:[
  {id:'raffle-bonus',title:'Bonus Tickets Awarded (current raffles)',unit:'bonus tickets',rows},
  {id:'discord-posts',title:'Most Posts',unit:'posts',rows:[{name:'Alice',value:3}]}
 ]});
 const off=renderCommunityStatistics(report([{name:'Bi-Weekly',value:0,enabled:false},{name:'50/50',value:0,enabled:false}]));
 assert.doesNotMatch(off,/Bonus Tickets Awarded|Bi-Weekly|50\/50/);
 assert.match(off,/Most Posts/);
 const mixed=renderCommunityStatistics(report([{name:'Bi-Weekly',value:0,enabled:false},{name:'50/50',value:4,enabled:true}]));
 assert.match(mixed,/Bonus Tickets Awarded/);
 assert.match(mixed,/50\/50/);
 assert.doesNotMatch(mixed,/Bi-Weekly/);
 const legacy=renderCommunityStatistics(report([{name:'Bi-Weekly',value:3}]));
 assert.match(legacy,/Bonus Tickets Awarded/);
 assert.match(legacy,/Bi-Weekly/);
});
