import mysql from 'mysql2/promise';
import {createSystemLogStore} from './system-log-store.js';
import {getSystemLogger} from './system-log.js';
import {withLogTimeout} from './system-log-core.js';

// Intentionally independent of the application's unbounded pool wait queue.
export function startSystemLogPersistence({logger=getSystemLogger(),createPool=mysql.createPool,schedule=true}={}){
 const settings=logger.settings;
 let pool;
 try{pool=createPool({host:process.env.MARIADB_HOST||'127.0.0.1',port:Number(process.env.MARIADB_PORT||3306),
  user:process.env.MARIADB_USER,password:process.env.MARIADB_PASSWORD,database:process.env.MARIADB_DATABASE||'guildsync',
  connectionLimit:2,maxIdle:2,queueLimit:2,connectTimeout:settings.writeTimeoutMs,timezone:'Z',charset:'utf8mb4'});}catch{
  logger.recordFailure();return {store:{appendBatch:async()=>{throw Error('Log database unavailable.');}},stop:()=>logger.close()};
 }
 const query=async(method,sql,args=[])=>{
  const pending=pool.getConnection();let connection;
  try{connection=await withLogTimeout(()=>pending,settings.writeTimeoutMs);}catch(error){pending.then(c=>{try{c.release();}catch{}},()=>{});throw error;}
  let broken=false;
  try{return await withLogTimeout(()=>connection[method]({sql,timeout:settings.writeTimeoutMs},args),settings.writeTimeoutMs);}
  catch(error){broken=true;connection.destroy();throw error;}
  finally{if(!broken)connection.release();}
 };
 const database={query:(sql,args)=>query('query',sql,args),execute:(sql,args)=>query('execute',sql,args)};
 const store=createSystemLogStore({pool:database,settings});
 logger.setTransport(entries=>store.appendBatch('backend',entries));
 // Independent cleanup also runs when no new entries arrive.
 const timer=settings.enabled&&schedule?setInterval(()=>{void store.prune().catch(()=>logger.recordFailure());},60000):null;timer?.unref?.();
 return {store,database,async stop(){clearInterval(timer);await logger.close();await withLogTimeout(()=>pool.end(),settings.shutdownMs).catch(()=>{});}};
}
