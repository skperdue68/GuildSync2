import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readdir, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createSystemLogger, systemLogSettings, redact, installConsoleCapture} from './system-log-core.js';

const settings = extra => ({...systemLogSettings({}), consoleEnabled:false, fileFallback:false, ...extra});
const logger = extra => createSystemLogger({service:'backend', instanceId:'test-instance', hostname:'test-host', version:'2.2.1', settings:settings(), schedule:false, ...extra});

test('legacy INFO and all six levels preserve UTC, Error stack, multiline and metadata', async()=>{
 const batches=[];
 const log=logger({settings:settings({level:'TRACE'}),writeBatch:async entries=>batches.push(entries)});
 const error=new Error('first\nsecond',{cause:new Error('cause')});
 log.info('operation\nfailed',error,{count:3,correlationId:'request-1'});
 for(const level of ['trace','debug','warn','error','fatal'])log[level](level);
 assert.equal(batches.length,0);
 await log.flush();
 const entries=batches.flat(); assert.equal(entries.length,6);
 assert.deepEqual(entries.map(x=>x.severity),['INFO','TRACE','DEBUG','WARN','ERROR','FATAL']);
 const e=entries[0]; assert.match(e.timestamp,/Z$/);assert.match(e.id,/^[a-f\d-]{36}$/);
 assert.equal(e.service,'backend');assert.equal(e.hostname,'test-host');assert.equal(e.instanceId,'test-instance');
 assert.equal(e.version,'2.2.1');assert.equal(e.correlationId,'request-1');assert.match(e.stack,/first\nsecond/);
 assert.match(JSON.stringify(e.metadata),/cause/);assert.match(e.message,/operation\nfailed/);
});

test('redacts credentials recursively and in messages, stacks, headers and cyclic metadata',()=>{
 const secret='private-discord-token-value';const env={DISCORD_TOKEN:secret};
 const circular={password:'secret',session_id:'private-session',authorization:'Bearer abc',apiKey:'private-key'};circular.self=circular;
 const result=JSON.stringify(redact({circular,error:new Error(`token=${secret}\npassword=hunter2`),jwt:'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signature',text:`Authorization: Bearer abc.def.ghi\n${secret}`},env));
 for(const value of [secret,'private-session','private-key','hunter2','abc.def.ghi'])assert.ok(!result.includes(value),value);
 assert.match(result,/redacted/i);
});

test('redacts quoted serialized credentials, partial private keys and session identifiers',()=>{
 const text=String(redact('{"password":"unknown-password","session_id":"private-login-session","api_key":"unknown-api-key"}'));
 for(const secret of ['unknown-password','private-login-session','unknown-api-key'])assert.ok(!text.includes(secret));
 assert.ok(!String(redact('-----BEGIN PRIVATE KEY-----\nprivate-key-material')).includes('private-key-material'));
});

test('GuildSync bot socket keys and service-account settings are recognized credentials',()=>{
 const text=JSON.stringify(redact({message:'known-socket-value known-bot-value',botKey:'unknown-bot-value',socket_key:'unknown-socket-value',serviceAccountJson:'private-service-json'},
  {GUILDSYNC_BOT_SOCKET_KEY:'known-socket-value',GUILDSYNC_BOT_KEY:'known-bot-value'}));
 for(const secret of ['known-socket-value','known-bot-value','unknown-bot-value','unknown-socket-value','private-service-json'])assert.ok(!text.includes(secret));
});

test('all authorization schemes are redacted before console, storage and transport',async()=>{
 const printed=[],saved=[];const log=logger({settings:settings({consoleEnabled:true}),consoleObject:{log:(...args)=>printed.push(args)},writeBatch:async entries=>saved.push(...entries)});
 log.info('Authorization: Basic dXNlcjpwYXNzd29yZA==');log.info('Authorization: token ghp_unknown_secret_value');
 log.info('Authorization: Digest username="u", realm="x", nonce="private-nonce", response="private-response"');
 log.info(JSON.stringify({Authorization:'Digest username="u", nonce="private-json-nonce"'}));log.info('session id=private-session-id');
 await log.flush();const outputs=JSON.stringify({printed,saved});
 assert.ok(!outputs.includes('dXNlcjpwYXNzd29yZA=='));assert.ok(!outputs.includes('ghp_unknown_secret_value'));
 for(const secret of ['private-nonce','private-response','private-json-nonce','private-session-id'])assert.ok(!outputs.includes(secret));
});

test('hostile metadata stays bounded and disk failure stays visible without rejecting logging',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'guildsync-log-file-'));
 try {
  const {writeFile}=await import('node:fs/promises');await writeFile(path.join(dir,'not-directory'),'occupied');
  const log=logger({settings:settings({fileFallback:true,directory:path.join(dir,'not-directory')}),writeBatch:async()=>{throw Error('offline');}});
  const wide=Object.fromEntries(Array.from({length:100},(_,i)=>['field'+i,'a'.repeat(10000)]));
  log.error('large',wide);await log.flush();assert.ok(log.stats().failed>0);assert.equal(log.stats().queued,1);assert.ok(log.stats().queuedBytes<=32768);await log.close();
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('queue and bytes are bounded while hung database cannot block callers or shutdown',async()=>{
 const log=logger({settings:settings({queueLimit:2,queueBytes:65536,shutdownMs:30,writeTimeoutMs:20}),writeBatch:()=>new Promise(()=>{})});
 for(let i=0;i<20;i++)log.info('entry '+i);
 assert.equal(log.stats().queued,2);assert.equal(log.stats().dropped,18);
 const start=Date.now();await log.close();assert.ok(Date.now()-start<1000);
 assert.ok(log.stats().failed>0);assert.ok(log.stats().queued<=2);
});

test('a saturated console queue suppresses the flood but explains the dropped output',async()=>{
 const printed=[];
 const log=logger({settings:settings({queueLimit:1,consoleEnabled:true}),consoleObject:{log:(...args)=>printed.push(args),warn:(...args)=>printed.push(args)},writeBatch:async()=>{}});
 log.info('first');log.info('second');
 assert.equal(log.stats().queued,1);assert.equal(log.stats().dropped,1);
 assert.equal(printed.length,2);assert.match(String(printed[1][0]),/queue is full/);
 await log.close();
});

test('batches honor threshold, minimum level and acknowledge only successful writes',async()=>{
 const batches=[];let fail=true;
 const log=logger({settings:settings({batchSize:2,level:'WARN'}),writeBatch:async entries=>{if(fail)throw Error('db down');batches.push(entries);}});
 log.debug('filtered');log.warn('one');log.error('two');log.fatal('three');
 await log.flush();assert.equal(log.stats().queued,3);assert.ok(log.stats().failed>0);
 fail=false;await log.flush();assert.deepEqual(batches.map(x=>x.length),[2,1]);assert.equal(log.stats().queued,0);
});

test('fallback rotates within total cap, survives restart and replays stable IDs',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'guildsync-logs-'));
 try {
  const config=settings({fileFallback:true,directory:dir,fileBytes:2048,fileCount:3,queueLimit:50});
  const first=logger({settings:config,writeBatch:async()=>{throw Error('offline');}});
  for(let i=0;i<30;i++)first.warn('retained '+i+' '+'.'.repeat(500));
  await first.flush();await first.close();
  const files=await readdir(dir);assert.ok(files.length<=3);
  let total=0;for(const name of files)total+=(await readFile(path.join(dir,name))).length;assert.ok(total<=6144);
  const received=[];const second=logger({settings:config,writeBatch:async entries=>received.push(...entries)});
  await second.flush();await second.close();assert.ok(received.length>0);
  assert.equal(new Set(received.map(e=>e.id)).size,received.length);
  const third=logger({settings:config,writeBatch:async()=>assert.fail('acknowledged fallback replayed')});await third.flush();await third.close();
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('direct console capture emits once, keeps severity, redacts output and never recurses',async()=>{
 const printed=[],saved=[];const consoleObject={log:(...a)=>printed.push(a),info:(...a)=>printed.push(a),warn:(...a)=>printed.push(a),error:(...a)=>printed.push(a),debug:(...a)=>printed.push(a),trace:(...a)=>printed.push(a)};
 const log=logger({settings:settings({consoleEnabled:true,level:'TRACE'}),consoleObject,env:{API_KEY:'known-private-key'},writeBatch:async e=>saved.push(...e)});
 const restore=installConsoleCapture(log,consoleObject);
 assert.equal(consoleObject.error('failed API_KEY=known-private-key',new Error('details')),undefined);log.info('legacy');await log.flush();restore();
 assert.equal(saved.length,2);assert.equal(printed.length,2);assert.equal(saved[0].severity,'ERROR');
 assert.ok(!JSON.stringify(printed).includes('known-private-key'));
});

test('bad configuration is clamped and disabled persistence preserves protected console output',async()=>{
 const defaults=systemLogSettings({});assert.equal(defaults.retentionDays,30);assert.equal(defaults.maxRows,500000);assert.equal(defaults.batchSize,100);assert.equal(defaults.flushIntervalMs,1000);
 assert.equal(systemLogSettings({SYSTEM_LOG_BATCH_SIZE:'NaN'}).batchSize,100);
 assert.ok(systemLogSettings({SYSTEM_LOG_BATCH_SIZE:'999999'}).batchSize<=500);
 const lines=[];const log=logger({settings:settings({enabled:false,consoleEnabled:true}),consoleObject:{log:x=>lines.push(x)},writeBatch:()=>assert.fail('disabled write')});
 log.info('normal console');await log.flush();assert.equal(lines.length,1);assert.equal(log.stats().queued,0);
});
