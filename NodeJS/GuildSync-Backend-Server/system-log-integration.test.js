import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {Server} from 'socket.io';
import {createRequire} from 'node:module';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createSystemLogger,systemLogSettings} from './system-log-core.js';
import {registerSystemLogSocket} from './system-log-socket.js';
import {createBotLogTransport} from '../GuildSync-Discord-Bot/src/system-log-transport.js';
const {io:connect}=createRequire(new URL('../GuildSync-Discord-Bot/package.json',import.meta.url))('socket.io-client');

test('real authenticated bot socket recovers fallback and retries stable event ids without duplicates',async()=>{
 const server=createServer(),io=new Server(server),directory=await mkdtemp(path.join(tmpdir(),'guildsync-wire-'));
 const stored=new Map();let unavailable=true,client,logger;
 io.use((socket,next)=>{
  if(socket.handshake.auth.botKey!=='test-only-key')return next(Error('unauthorized'));
  socket.guildSyncAuthenticated=true;socket.guildSyncAuthType='discord-bot';next();
 });
 io.on('connection',socket=>registerSystemLogSocket(socket,{settings:{enabled:true},store:{appendBatch:async(service,entries)=>{
  if(unavailable)throw Error('database offline');
  for(const e of entries)stored.set(e.id,{...e,service});return entries.map(e=>e.id);
 }}}));
 try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  client=connect('http://127.0.0.1:'+server.address().port,{auth:{botKey:'test-only-key'},transports:['websocket'],reconnection:false});
  await new Promise((resolve,reject)=>{client.once('connect',resolve);client.once('connect_error',reject);});
  logger=createSystemLogger({service:'discord-bot',schedule:false,env:{API_KEY:'wire-private-key'},settings:{...systemLogSettings({}),directory,consoleEnabled:false},writeBatch:createBotLogTransport(client)});
  logger.error('delivery failed API_KEY=wire-private-key',new Error('transport failed'));
  await logger.flush();assert.equal(stored.size,0);assert.equal(logger.stats().queued,0);
  unavailable=false;await logger.flush();assert.equal(stored.size,1);
  const event=[...stored.values()][0];assert.equal(event.service,'discord-bot');assert.ok(!JSON.stringify(event).includes('wire-private-key'));
  await new Promise((resolve,reject)=>client.timeout(1000).emit('guildsync:submit-system-logs',{entries:[event]},(error,result)=>error?reject(error):result.ok?resolve():reject(Error('replay rejected'))));
  assert.equal(stored.size,1);assert.equal(logger.stats().replayed,1);
 }finally{
  await logger?.close();client?.disconnect();await new Promise(resolve=>io.close(resolve));await rm(directory,{recursive:true,force:true});
 }
});
