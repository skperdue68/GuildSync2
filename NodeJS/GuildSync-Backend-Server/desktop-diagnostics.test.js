import test from 'node:test';
import assert from 'node:assert/strict';
import {createDesktopDiagnosticsIngest,registerDesktopDiagnosticsSocket,validateDesktopDiagnosticReport} from './desktop-diagnostics.js';
import {SYSTEM_LOG_SERVICES,parseLogFilter} from './system-log-query.js';

const now=Date.parse('2026-12-03T12:00:00.000Z');
const report=overrides=>({reportId:'report-1234567890',clientId:'client-1234567890',version:'2.2.1',os:'windows',arch:'amd64',manual:false,temporary:false,generatedAt:'2026-12-03T12:00:00.000Z',
 events:[{at:'2026-12-03T11:59:00.000Z',level:'INFO',event:'backend.connection',message:'Connected'}],
 state:{backendConnected:true,backendMessage:'Connected',authStatus:'Signed in',authRole:'officer',esoRunning:false,esoMessage:'ESO does not appear to be running.',addOns:{directoryFound:true,found:['GuildSyncBanking'],missing:[],message:'Found 1 of 6.'},savedVariables:{directoryAvailable:true,files:[{key:'banking',label:'Banking',present:true,bytes:20,modifiedAt:'2026-12-03T11:00:00.000Z'}],message:'Found 1.'},fileWatcher:{watching:true,enabledFiles:1,totalFiles:6,message:'Watching.'},lastSyncAt:'2026-12-03T11:30:00.000Z',lastSyncKind:'banking',lastSyncOk:true,lastSyncMessage:'Synced.',queuePending:0},...overrides});

test('desktop report validation bounds identity, platform, events and redacts personal data',()=>{
 assert.ok(SYSTEM_LOG_SERVICES.includes('desktop'));assert.deepEqual(parseLogFilter({services:'desktop'}).services,['desktop']);
 const clean=validateDesktopDiagnosticReport(report({state:{...report().state,backendMessage:'token=abc123 at /home/bob/Documents/ESO',lastSyncMessage:'/home/bob/ESO/SavedVariables/GuildSyncBanking.lua failed',authStatus:'token=nested-secret at /home/bob',authRole:'api_key=role-secret',lastSyncKind:'password=kind-secret',addOns:{directoryFound:true,found:['/home/bob/AddOns/token=list-secret'],missing:[],message:'Found.'}}}),{now});
 assert.equal(clean.clientId,'client-1234567890');assert.equal(clean.state.backendMessage,'token=[redacted] at [path]');
 assert.equal(clean.state.lastSyncMessage,'[path] failed');
 assert.ok(!JSON.stringify(clean.state).includes('nested-secret'));assert.ok(!JSON.stringify(clean.state).includes('role-secret'));
 assert.ok(!JSON.stringify(clean.state).includes('kind-secret'));assert.ok(!JSON.stringify(clean.state).includes('list-secret'));
 assert.throws(()=>validateDesktopDiagnosticReport(report({clientId:'short'}),{now}),/client/);
 assert.throws(()=>validateDesktopDiagnosticReport(report({os:'plan9'}),{now}),/platform/);
 assert.throws(()=>validateDesktopDiagnosticReport(report({events:Array.from({length:101},()=>({at:'2026-12-03T11:59:00.000Z',level:'INFO',event:'x',message:'x'}))}),{now}),/100/);
 assert.throws(()=>validateDesktopDiagnosticReport(report({events:[{at:'2026-11-01T00:00:00.000Z',level:'INFO',event:'x',message:'x'}]}),{now}),/time/);
});

test('desktop ingestion writes desktop log entries, enforces rate limits, and caps per-client rows',async()=>{
 let clock=now;const batches=[],queries=[];
 const store={appendBatch:async(service,events)=>{batches.push({service,events});return events.map(event=>event.id);}};
 const database={execute:async(sql,args)=>{queries.push({sql,args});return [{}];}};
 const ingest=createDesktopDiagnosticsIngest({store,database,now:()=>clock,maxClientRows:25});
 const first=await ingest({userId:'42',report:report()});
 assert.equal(first.accepted,2);assert.equal(batches[0].service,'desktop');assert.equal(batches[0].events.length,2);
 assert.equal(batches[0].events[0].instanceId,'desktop-client-1234567890');assert.equal(batches[0].events[1].metadata.manual,false);
 assert.match(batches[0].events[0].id,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-8[a-f0-9]{3}-[a-f0-9]{12}$/);
 assert.match(queries[0].sql,/DELETE FROM guildsync_system_logs/);assert.deepEqual(queries[0].args,['desktop-client-1234567890','desktop-client-1234567890',25]);
 await assert.rejects(ingest({userId:'42',report:report()}),/every few minutes/);
 clock+=5*60000;await ingest({userId:'42',report:report()});
 assert.deepEqual(batches[1].events.map(event=>event.id),batches[0].events.map(event=>event.id));
 const manual=await ingest({userId:'42',report:report({manual:true})});
 assert.equal(manual.accepted,2);
 await assert.rejects(ingest({userId:'42',report:report({manual:true})}),/Wait a minute/);
});

test('desktop diagnostics socket requires an authenticated desktop client and returns validation errors',async()=>{
 const handlers=new Map();const socket={on:(name,handler)=>handlers.set(name,handler),guildSyncAuthenticated:true,guildSyncAuthType:'GuildSync user',guildSyncClientType:'desktop',guildSyncUser:{discord_user_id:'42'}};
 let seen=null;registerDesktopDiagnosticsSocket(socket,{ingest:async input=>{seen=input;return {accepted:2,receivedAt:'2026-12-03T12:00:00.000Z',clientId:input.report.clientId};}});
 let response;await handlers.get('guildsync:desktop-diagnostic-report')(report(),value=>response=value);
 assert.equal(response.ok,true);assert.equal(seen.userId,'42');assert.equal(response.accepted,2);
 socket.guildSyncClientType='web';response=undefined;await handlers.get('guildsync:desktop-diagnostic-report')(report(),value=>response=value);
 assert.equal(response.ok,false);assert.match(response.message,/desktop client/);
 socket.guildSyncClientType='desktop';socket.guildSyncAuthenticated=false;response=undefined;await handlers.get('guildsync:desktop-diagnostic-report')(report(),value=>response=value);
 assert.equal(response.ok,false);assert.match(response.message,/Sign in/);
});
