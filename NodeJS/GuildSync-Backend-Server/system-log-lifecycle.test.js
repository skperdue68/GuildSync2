import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {spawnSync} from 'node:child_process';
import {mkdtemp, readdir, readFile, rm} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createSystemLogger,systemLogSettings,formatSystemLogTimestamp} from './system-log-core.js';
import {installSystemLogLifecycle} from './system-log-lifecycle.js';

test('shutdown flushes once within deadline and removes hooks without changing rejection policy',async()=>{
 const processObject=new EventEmitter();const calls=[];
 const logger={settings:{shutdownMs:50},info:()=>{},close:async()=>calls.push('flush')};
 const life=installSystemLogLifecycle({logger,processObject,beforeFlush:async()=>calls.push('stop'),afterFlush:async()=>calls.push('close')});
 await Promise.all([life.shutdown('first'),life.shutdown('second')]);assert.deepEqual(calls,['stop','flush','close']);
 assert.equal(processObject.listenerCount('unhandledRejection'),0);
 life.remove();assert.equal(processObject.listenerCount('uncaughtExceptionMonitor'),0);
});

test('fatal monitor saves a redacted replayable entry and keeps real nonzero crash behavior',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'guildsync-fatal-'));
 try{
  const code=`import {createSystemLogger,systemLogSettings} from './system-log-core.js';import {installSystemLogLifecycle} from './system-log-lifecycle.js';
   const logger=createSystemLogger({service:'backend',settings:{...systemLogSettings({}),directory:${JSON.stringify(dir)},consoleEnabled:false},env:{API_KEY:'private-fatal-key'}});
   installSystemLogLifecycle({logger});setTimeout(()=>{throw Error('API_KEY=private-fatal-key');},0);`;
  const child=spawnSync(process.execPath,['--input-type=module','-e',code],{cwd:new URL('.',import.meta.url),encoding:'utf8',timeout:3000});
  assert.notEqual(child.status,0);assert.ok(!child.stderr.includes('private-fatal-key'));const files=await readdir(dir);assert.ok(files.some(x=>x.endsWith('.jsonl')));
  for(const file of files){const text=await readFile(path.join(dir,file),'utf8');assert.ok(!text.includes('private-fatal-key'));assert.match(text,/FATAL/);}
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('local display formatting is explicit while stored timestamps remain UTC',()=>{
 const utc='2026-12-02T12:00:00.000Z';
 assert.notEqual(formatSystemLogTimestamp(utc,'en-US','UTC'),formatSystemLogTimestamp(utc,'en-US','America/Chicago'));
});
