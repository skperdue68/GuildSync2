import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {createBotLogTransport} from './system-log-transport.js';
const entry=()=>({id:randomUUID(),message:'log',instanceId:randomUUID(),severity:'INFO',timestamp:new Date().toISOString()});

test('service-local logger and lifecycle contracts stay identical without runtime cross-service imports',()=>{
 for(const name of ['system-log-core.js','system-log-lifecycle.js'])assert.equal(readFileSync(new URL(name,import.meta.url),'utf8'),readFileSync(new URL('../../GuildSync-Backend-Server/'+name,import.meta.url),'utf8'));
});
test('bot uses existing socket ack, splits byte-limited batches and requires all persisted ids',async()=>{
 const calls=[];const socket={connected:true,timeout:()=>({emit:(name,payload,callback)=>{calls.push([name,payload]);callback(null,{ok:true,ids:payload.entries.map(e=>e.id)});}})};
 const send=createBotLogTransport(socket,100);
 await send(Array.from({length:10},()=>({...entry(),message:'.'.repeat(20000)})));
 assert.ok(calls.length>1);for(const [name,payload]of calls){assert.equal(name,'guildsync:submit-system-logs');assert.ok(Buffer.byteLength(JSON.stringify(payload))<=131072);}
});
test('offline, timeout and partial acknowledgement retain logs for retry',async()=>{
 await assert.rejects(createBotLogTransport({connected:false})([entry()]),/offline/i);
 const socket=result=>({connected:true,timeout:()=>({emit:(_n,_p,cb)=>cb(result.error,result.value)})});
 await assert.rejects(createBotLogTransport(socket({error:Error('timeout')}))([entry()]));
 await assert.rejects(createBotLogTransport(socket({value:{ok:true,ids:[]}}))([entry()]));
});

test('a malformed asynchronous acknowledgement rejects the batch without an uncaught callback error',{timeout:1000},async()=>{
 const socket={connected:true,timeout:()=>({emit:(_n,_p,cb)=>setImmediate(()=>cb(null,{ok:true,ids:{}}))})};
 await assert.rejects(createBotLogTransport(socket)([entry()]));
});
