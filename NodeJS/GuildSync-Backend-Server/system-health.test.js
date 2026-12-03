import test from 'node:test';
import assert from 'node:assert/strict';
import {createHealthRegistry,systemHealthSettings,HEALTH_STATES} from './system-health-core.js';
const identity={service:'backend',instanceId:'backend-one',hostname:'host',version:'2.2.1',startedAt:'2026-12-02T00:00:00.000Z'};

test('all requested states and defaults are supported',()=>{
 assert.deepEqual([...HEALTH_STATES].sort(),['Operational','Degraded','Warning','Unreachable','Offline','Unknown','Disabled','Starting','Stopping'].sort());
 const config=systemHealthSettings({});assert.equal(config.heartbeatMs,15000);assert.equal(config.staleMs,45000);assert.equal(config.unreachableMs,90000);assert.equal(config.dbCheckMs,30000);assert.equal(config.retentionDays,30);assert.equal(config.desktopRetentionMs,300000);
});

test('idle checks are operational without inventing successful work; failure and real recovery retain evidence',async()=>{
 let time=1000;const transitions=[];const registry=createHealthRegistry({identity,now:()=>time,onTransition:e=>transitions.push(e)});
 registry.register('banking-sync',{kind:'event'});
 await registry.run('banking-sync',async()=>0,{check:true,workCount:()=>0});
 let row=registry.snapshot().components[0];assert.equal(row.state,'Operational');assert.equal(row.lastSuccessfulOperation,null);assert.equal(row.performing,false);
 time+=100;await assert.rejects(registry.run('banking-sync',async()=>{throw Error('password=private');}));
 row=registry.snapshot().components[0];assert.equal(row.state,'Degraded');assert.ok(!row.lastError.includes('private'));assert.equal(row.failedWorkCount,1);
 time+=100;await registry.run('banking-sync',async()=>3,{workCount:n=>n});
 row=registry.snapshot().components[0];assert.equal(row.state,'Operational');assert.ok(row.lastSuccessfulOperation);assert.ok(row.lastFailedOperation);
 registry.report('banking-sync',{enabled:false});time+=1000000;assert.equal(registry.snapshot().components[0].state,'Disabled');
 assert.ok(transitions.some(t=>t.toState==='Degraded'));assert.ok(transitions.some(t=>t.fromState==='Degraded'&&t.toState==='Operational'));
});

test('fresh, stale, unreachable, disconnected and recovered remote instances remain separate',()=>{
 let time=1000;const transitions=[];const registry=createHealthRegistry({identity,now:()=>time,onTransition:e=>transitions.push(e)});
 const report=(instance,sequence)=>registry.acceptHeartbeat('discord-bot',{...identity,service:'discord-bot',instanceId:instance},[{component:'bot',state:'Operational',connected:true}],sequence);
 assert.equal(report('bot-one',1),true);assert.equal(report('bot-two',1),true);
 const initial=transitions.length;time+=15000;report('bot-one',2);assert.equal(transitions.length,initial);
 time=50000;let rows=registry.snapshot().components;assert.equal(rows.find(r=>r.instanceId==='bot-two').state,'Warning');assert.equal(rows.find(r=>r.instanceId==='bot-one').state,'Operational');
 time=92000;rows=registry.snapshot().components;assert.equal(rows.find(r=>r.instanceId==='bot-two').state,'Unreachable');
 assert.equal(report('bot-one',1),false);assert.equal(report('bot-two',2),true);
 registry.disconnect('discord-bot','bot-two');assert.equal(registry.snapshot().components.find(r=>r.instanceId==='bot-two').state,'Unreachable');
 report('bot-two',3);assert.equal(registry.snapshot().components.find(r=>r.instanceId==='bot-two').state,'Operational');
});

test('desktop instances are removed after their retention window, even without a disconnect',()=>{
 let time=1000;const settings={...systemHealthSettings({}),desktopRetentionMs:120000};
 const registry=createHealthRegistry({identity,now:()=>time,settings});
 const source={service:'desktop',instanceId:'client-one',hostname:null,version:'2.2.7',startedAt:'2026-12-03T00:00:00.000Z'};
 registry.reportFor(source,'desktop',{state:'Operational',connected:true});
 time=200000;registry.reportFor(source,'desktop',{state:'Operational',connected:true});
 assert.equal(registry.snapshot().components.length,1,'a connected instance is kept');
 registry.disconnect('desktop','client-one',{graceful:true});
 assert.equal(registry.snapshot().components[0].state,'Offline');
 time+=119000;assert.equal(registry.snapshot().components.length,1,'the disconnect stays visible inside the window');
 time+=2000;assert.deepEqual(registry.snapshot().components,[]);
 // A client that vanished without a disconnect event is dropped on age alone.
 const second={...source,instanceId:'client-two'};
 registry.reportFor(second,'desktop',{state:'Operational',connected:true});
 time+=121000;assert.deepEqual(registry.snapshot().components,[]);
});

test('stuck work is degraded even while a process keeps heartbeating; disabled work is not overdue',()=>{
 let time=1000;const registry=createHealthRegistry({identity,now:()=>time});
 registry.register('archive',{maxRunMs:1000});registry.report('archive',{performing:true,operationStartedAt:time,state:'Operational'});
 registry.register('optional',{enabled:false,expectedIntervalMs:1000});
 time=5000;const rows=registry.snapshot().components;assert.equal(rows[0].state,'Degraded');assert.equal(rows[1].state,'Disabled');
});

test('component registry is bounded and transitions cannot throw into business processing',async()=>{
 const registry=createHealthRegistry({identity,maxComponents:2,onTransition:()=>{throw Error('history offline');}});
 registry.register('one');registry.register('two');assert.equal(registry.register('three'),false);
 assert.equal(registry.snapshot().components.length,2);assert.equal(await registry.run('one',async()=>42),42);
});

 test('a failure reported through failure() survives idle checks until real work succeeds',async()=>{
 const registry=createHealthRegistry({identity});registry.failure('delivery',Error('delivery failed'));
 await registry.run('delivery',async()=>0,{check:true,workCount:()=>0});
 let row=registry.snapshot().components[0];assert.equal(row.state,'Degraded');assert.equal(row.lastError,'delivery failed');assert.ok(row.lastFailedOperation);assert.equal(row.failedWorkCount,1);
 await registry.run('delivery',async()=>1);row=registry.snapshot().components[0];assert.equal(row.state,'Operational');assert.ok(row.lastSuccessfulOperation);assert.equal(row.lastError,null);
 });
 test('a failure reported during a check clears on the next successful check',async()=>{
 const registry=createHealthRegistry({identity});
 await registry.run('voice-mute',async()=>{registry.failure('voice-mute',Error('Another Discord worker controls voice mute for this guild.'));},{check:true,workCount:()=>0});
 let row=registry.snapshot().components[0];assert.equal(row.state,'Degraded');assert.equal(row.lastError,'Another Discord worker controls voice mute for this guild.');
 await registry.run('voice-mute',async()=>0,{check:true,workCount:()=>0});
 row=registry.snapshot().components[0];assert.equal(row.state,'Operational');assert.equal(row.lastError,null);
 });
 test('a reported failure is not downgraded by one raised during a check',async()=>{
 const registry=createHealthRegistry({identity});registry.failure('delivery',Error('delivery failed'));
 await registry.run('delivery',async()=>{registry.failure('delivery',Error('check-time failure'));return 0;},{check:true,workCount:()=>0});
 await registry.run('delivery',async()=>0,{check:true,workCount:()=>0});
 let row=registry.snapshot().components[0];assert.equal(row.state,'Degraded');assert.equal(row.lastError,'check-time failure');
 await registry.run('delivery',async()=>1);row=registry.snapshot().components[0];assert.equal(row.state,'Operational');
 });
 test('an intervening check failure does not erase a reported failure',async()=>{
 const registry=createHealthRegistry({identity});registry.failure('delivery',Error('delivery failed'));
 await assert.rejects(registry.run('delivery',async()=>{throw Error('check failed');},{check:true,workCount:()=>0}),/check failed/);
 await registry.run('delivery',async()=>0,{check:true,workCount:()=>0});
 let row=registry.snapshot().components[0];assert.equal(row.state,'Degraded');assert.equal(row.lastError,'check failed');
 await registry.run('delivery',async()=>1);row=registry.snapshot().components[0];assert.equal(row.state,'Operational');
 });
 test('a degraded row without a recorded failure recovers on the next successful check',async()=>{
 const registry=createHealthRegistry({identity});registry.register('legacy',{state:'Degraded'});
 await registry.run('legacy',async()=>0,{check:true,workCount:()=>0});
 assert.equal(registry.snapshot().components[0].state,'Operational');
 });
 test('a failed check degrades only until the next successful check',async()=>{
 const registry=createHealthRegistry({identity});registry.register('queue');
 await assert.rejects(registry.run('queue',async()=>{throw Error('Another worker controls this lease.');},{check:true,workCount:()=>0}),/Another worker/);
 assert.equal(registry.snapshot().components[0].state,'Degraded');
 await registry.run('queue',async()=>0,{check:true,workCount:()=>0});
 const row=registry.snapshot().components[0];assert.equal(row.state,'Operational');assert.equal(row.lastError,null);assert.ok(row.lastFailedOperation);
 });
 test('a successful report clears the resolved error and keeps the failed attempt',async()=>{
 const registry=createHealthRegistry({identity});
 await assert.rejects(registry.run('sheets-export',async()=>{throw Error('upload failed');}),/upload failed/);
 let row=registry.snapshot().components[0];assert.equal(row.state,'Degraded');assert.equal(row.lastError,'upload failed');
 registry.success('sheets-export',{completed:2});
 row=registry.snapshot().components[0];assert.equal(row.state,'Operational');assert.equal(row.lastError,null);assert.ok(row.lastFailedOperation);assert.equal(row.metrics.completed,2);
});
test('capacity rejection is atomic and old remote instances release bounded capacity',()=>{
 let time=1000;const registry=createHealthRegistry({identity,maxComponents:2,now:()=>time});registry.register('local');
 const source={...identity,instanceId:'remote'};
 assert.equal(registry.acceptHeartbeat('discord-bot',source,[{component:'one',state:'Operational'},{component:'two',state:'Operational'}],1),false);
 assert.equal(registry.snapshot().components.length,1);
 assert.equal(registry.acceptHeartbeat('discord-bot',source,[{component:'one',state:'Operational'}],1),true);
 registry.disconnect('discord-bot','remote');time+=86400001;registry.snapshot();
 assert.equal(registry.acceptHeartbeat('discord-bot',{...source,instanceId:'replacement'},[{component:'one',state:'Operational'}],1),true);
 });
