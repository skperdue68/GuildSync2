import {withLogTimeout} from './system-log-core.js';
export function createDatabaseHealthCheck({getPool,registry,timeoutMs=3000,now=Date.now}){
 registry.register('database',{kind:'dependency',state:'Starting'});
 let outstanding=false,current=null;
 return {tick(){
  if(outstanding)return current||Promise.resolve();
  outstanding=true;let timedOut=false,connection,destroyed=false;const start=now();
  const operation=(async()=>{
   const pool=getPool();if(!pool)throw Error('Application database is not initialized.');
   connection=await pool.getConnection();
   if(timedOut){connection.release();connection=null;return;}
   try{await connection.query({sql:'SELECT 1 AS guildsync_health',timeout:timeoutMs});}
   catch(error){destroyed=true;connection.destroy();throw error;}
  })().finally(()=>{if(connection&&!destroyed)try{connection.release();}catch{}outstanding=false;});
  current=withLogTimeout(()=>operation,timeoutMs).then(()=>{
   registry.report('database',{state:'Operational',connected:true,alive:true,lastSuccessfulOperation:new Date(now()).toISOString(),responseLatencyMs:now()-start,functionalEvidence:'application-pool-query',reason:'Application pool query succeeded.'});
  }).catch(error=>{
   timedOut=true;if(connection&&!destroyed){destroyed=true;try{connection.destroy();}catch{}}
   registry.report('database',{state:'Unreachable',connected:false,lastFailedOperation:new Date(now()).toISOString(),lastError:error.message,responseLatencyMs:now()-start,reason:'Application database check failed or timed out.'});
  });
  return current;
 }};
}
