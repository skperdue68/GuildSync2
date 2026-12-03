import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {readFileSync} from 'node:fs';
import {createSystemLogger,systemLogSettings} from './system-log-core.js';
import {createBotSystemHealth} from './system-health-runtime.js';

test('shared health protocols remain identical in independently packaged services',()=>{
 for(const name of ['system-health-core.js','system-health-hooks.js','system-health-producer.js'])assert.equal(readFileSync(new URL(name,import.meta.url),'utf8'),readFileSync(new URL('../../GuildSync-Backend-Server/'+name,import.meta.url),'utf8'));
});
test('bot reports gateway and backend separately, disabled workers, and no routine heartbeat logs',async()=>{
 const socket=new EventEmitter(),sent=[];socket.connected=true;
 socket.timeout=()=>({emit:(name,payload,callback)=>{sent.push([name,payload]);setImmediate(()=>callback(null,{ok:true,ids:(payload.entries||[]).map(e=>e.id)}));}});
 let ready=false;const client={isReady:()=>ready,ws:{ping:12}};
 const logger=createSystemLogger({service:'discord-bot',schedule:false,settings:{...systemLogSettings({}),enabled:false,fileFallback:false,consoleEnabled:false}});
 const bot=createBotSystemHealth({client,socket,logger,schedule:false,env:{SYSTEM_LOG_FILE_FALLBACK:'false'}});
 try{
  await new Promise(resolve=>setImmediate(resolve));ready=true;await bot.tick();
  let rows=bot.registry.snapshot().components;assert.equal(rows.find(r=>r.component==='discord-gateway').state,'Operational');assert.equal(rows.find(r=>r.component==='membership-dms').state,'Disabled');
  const pending=bot.queue.stats().queued;await bot.tick();assert.equal(bot.queue.stats().queued,pending);
  socket.connected=false;socket.emit('disconnect');await bot.tick();rows=bot.registry.snapshot().components;
  assert.equal(rows.find(r=>r.component==='backend-socket').state,'Offline');assert.equal(rows.find(r=>r.component==='discord-gateway').state,'Operational');
  socket.connected=true;await bot.tick();assert.ok(sent.some(([name])=>name==='guildsync:report-system-health'));
 }finally{await bot.stop();await logger.close();}
});
