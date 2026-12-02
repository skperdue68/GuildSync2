import test from 'node:test';
import assert from 'node:assert/strict';
import {createLiveConfiguration,warnAboutIgnoredHighlightSettings} from './live-configuration.js';
test('live configuration drains old workers before starting new ones and restores baseline',async()=>{const actions=[];let release;const controller=createLiveConfiguration({env:{GUILDSYNC_RAFFLE_CHANNEL_ID:'123'},start:env=>{actions.push('start:'+env.GUILDSYNC_RAFFLE_CHANNEL_ID);return [async()=>{actions.push('stop');await new Promise(r=>release=r);actions.push('drained');}];}});const first={revision:1,keys:[{key:'GUILDSYNC_RAFFLE_CHANNEL_ID',defaultValue:''}],overrides:{GUILDSYNC_RAFFLE_CHANNEL_ID:'456'}};await controller.apply(first);const update=controller.apply({...first,revision:2,overrides:{}});await new Promise(r=>setImmediate(r));assert.deepEqual(actions,['start:456','stop']);release();await update;assert.deepEqual(actions,['start:456','stop','drained','start:123']);assert.equal(controller.defaults(first.keys).GUILDSYNC_RAFFLE_CHANNEL_ID,'123');});

test('disconnect immediately stops stale listeners and reconnect reload resumes even unchanged defaults',async()=>{const {EventEmitter}=await import('node:events');const socket=new EventEmitter();let emitted=0;const controller=createLiveConfiguration({start:()=>{const tick=()=>emitted++;socket.on('connect',tick);return [()=>socket.off('connect',tick)];}});const config={revision:0,keys:[],overrides:{}};await controller.apply(config);await controller.pause();socket.emit('connect');assert.equal(emitted,0);await controller.apply(config,{resume:true});socket.emit('connect');assert.equal(emitted,1);});
test('disconnect during a slow start prevents stale generation from running',async()=>{let complete,stopped=0;const controller=createLiveConfiguration({start:async()=>{await new Promise(r=>complete=r);return [()=>stopped++];}});const starting=controller.apply({keys:[],overrides:{}});await new Promise(r=>setImmediate(r));const paused=controller.pause();complete();await Promise.all([starting,paused]);assert.equal(stopped,1);});

test('updates received while reconnect is paused supersede an older refresh response',async()=>{const seen=[];const controller=createLiveConfiguration({start:env=>{seen.push(env.GUILDSYNC_RAFFLE_CHANNEL_ID);return[];}});await controller.pause();const keys=[{key:'GUILDSYNC_RAFFLE_CHANNEL_ID',defaultValue:''}];await controller.apply({revision:2,keys,overrides:{GUILDSYNC_RAFFLE_CHANNEL_ID:'new'}});await controller.apply({revision:1,keys,overrides:{GUILDSYNC_RAFFLE_CHANNEL_ID:'old'}},{resume:true});assert.deepEqual(seen,['new']);});


test('sales reminder live override supersedes baseline and deletion restores baseline', async () => {
  const {parseReminderHours} = await import('./raffle.js');
  const key='GUILDSYNC_RAFFLE_SALES_CLOSE_REMINDER_HOURS', seen=[];
  const controller=createLiveConfiguration({env:{[key]:'2'},start:env=>{seen.push(parseReminderHours(env[key],[2]));return [];}});
  const keys=[{key,defaultValue:'2'}];
  await controller.apply({revision:1,keys,overrides:{}});
  await controller.apply({revision:2,keys,overrides:{[key]:'1'}});
  await controller.apply({revision:3,keys,overrides:{}});
  assert.deepEqual(seen,[[2],[1],[2]]);
});

test('administrator configuration is authoritative over highlight .env defaults', async () => {
  const keys = [
    {key: 'GUILDSYNC_HIGHLIGHTS_ENABLED', defaultValue: false},
    {key: 'GUILDSYNC_HIGHLIGHTS_SCHEDULES', defaultValue: '[]'},
    {key: 'GUILDSYNC_HIGHLIGHTS_MOVEMENT_ENABLED', defaultValue: false}
  ];
  const seen = [];
  const controller = createLiveConfiguration({
    env: {
      GUILDSYNC_HIGHLIGHTS_ENABLED: 'true',
      GUILDSYNC_HIGHLIGHTS_SCHEDULES: JSON.stringify([{id: 'env-schedule'}]),
      GUILDSYNC_HIGHLIGHTS_MOVEMENT_ENABLED: 'true'
    },
    start: env => { seen.push({...env}); return []; }
  });
  await controller.apply({revision: 1, keys, overrides: {}});
  assert.equal(seen[0].GUILDSYNC_HIGHLIGHTS_ENABLED, false);
  assert.equal(seen[0].GUILDSYNC_HIGHLIGHTS_SCHEDULES, '[]');
  assert.equal(seen[0].GUILDSYNC_HIGHLIGHTS_MOVEMENT_ENABLED, false);
  assert.deepEqual(controller.defaults(keys), {
    GUILDSYNC_HIGHLIGHTS_ENABLED: false,
    GUILDSYNC_HIGHLIGHTS_SCHEDULES: '[]',
    GUILDSYNC_HIGHLIGHTS_MOVEMENT_ENABLED: false
  });

  await controller.apply({revision: 2, keys, overrides: {
    GUILDSYNC_HIGHLIGHTS_ENABLED: true,
    GUILDSYNC_HIGHLIGHTS_SCHEDULES: JSON.stringify([{id: 'admin-schedule'}]),
    GUILDSYNC_HIGHLIGHTS_MOVEMENT_ENABLED: true
  }});
  assert.equal(seen[1].GUILDSYNC_HIGHLIGHTS_ENABLED, 'true');
  assert.equal(seen[1].GUILDSYNC_HIGHLIGHTS_MOVEMENT_ENABLED, 'true');
  assert.deepEqual(JSON.parse(seen[1].GUILDSYNC_HIGHLIGHTS_SCHEDULES).map(schedule => schedule.id), ['admin-schedule']);
 });

test('a stale .env highlight setting is reported at startup with the panel that owns it', async () => {
  const logs = [];
  const reported = warnAboutIgnoredHighlightSettings({
    GUILDSYNC_HIGHLIGHTS_ENABLED: 'true',
    GUILDSYNC_HIGHLIGHTS_CHANNEL_ID: '123456789012345678',
    GUILDSYNC_HIGHLIGHTS_INTERVAL_HOURS: '168',
    GUILDSYNC_HIGHLIGHTS_STATE_FILE: 'data/community-highlights.json',
    DISCORD_TOKEN: 'not-a-highlight-setting'
  }, message => logs.push(message));
  assert.deepEqual(reported, [
    'GUILDSYNC_HIGHLIGHTS_CHANNEL_ID',
    'GUILDSYNC_HIGHLIGHTS_ENABLED',
    'GUILDSYNC_HIGHLIGHTS_INTERVAL_HOURS'
  ]);
  assert.equal(logs.length, 1, 'one line covers every ignored key');
  assert.match(logs[0], /Administrator Configuration/);
  assert.match(logs[0], /GUILDSYNC_HIGHLIGHTS_CHANNEL_ID/);
  assert.doesNotMatch(logs[0], /STATE_FILE|DISCORD_TOKEN/);

  // Values that are already off, and the state-file path the bot still reads, stay quiet.
  assert.deepEqual(warnAboutIgnoredHighlightSettings({
    GUILDSYNC_HIGHLIGHTS_ENABLED: 'false',
    GUILDSYNC_HIGHLIGHTS_SCHEDULES: '[]',
    GUILDSYNC_HIGHLIGHTS_MOVEMENT_ENABLED: '',
    GUILDSYNC_HIGHLIGHTS_STATE_FILE: 'data/community-highlights.json'
  }, message => logs.push(message)), []);
  assert.equal(logs.length, 1);
 });
