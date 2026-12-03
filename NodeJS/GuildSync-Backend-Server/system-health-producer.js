import path from 'node:path';
import {createSystemLogger,systemLogSettings} from './system-log-core.js';
import {createHealthRegistry,systemHealthSettings} from './system-health-core.js';
export function createHealthProducer({logger,root,env=process.env,now=Date.now,schedule=true,onTransition=()=>{}}){
 const identity=logger.identity(),settings=systemHealthSettings(env);
 const queue=createSystemLogger({...identity,env,schedule,settings:{...systemLogSettings(env,root),enabled:true,level:'TRACE',consoleEnabled:false,
  batchSize:100,directory:path.resolve(root,env.SYSTEM_HEALTH_FALLBACK_DIR||'logs/health-fallback')}});
 const registry=createHealthRegistry({identity,now,settings,onTransition:transition=>{
  queue.info('System health state transition.',{healthTransition:transition});
  const level=['Warning','Degraded','Unreachable','Offline'].includes(transition.toState)?'warn':'info';
  logger[level](`Health ${transition.record.service}/${transition.record.component}: ${transition.fromState} -> ${transition.toState}.`,{reason:transition.record.reason,instanceId:transition.record.instanceId});
  try{onTransition(transition);}catch{/* Live delivery is never a business dependency. */}
 }});
 return {registry,queue,identity,settings};
}
