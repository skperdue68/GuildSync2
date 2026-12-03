import {withLogTimeout} from './system-log-core.js';

// A fatal observer must not turn Node's nonzero crash into normal execution.
export function installSystemLogLifecycle({logger,beforeFlush=async()=>{},afterFlush=async()=>{},processObject=process}={}){
 let stopping=null;
 const shutdown=reason=>stopping ||= (async()=>{
  logger.info('Service stopping.',{reason});
  await withLogTimeout(async()=>{
   await withLogTimeout(beforeFlush,Math.max(10,Math.min(1000,logger.settings.shutdownMs/3))).catch(()=>{});
   await logger.close();await afterFlush();
  },logger.settings.shutdownMs).catch(()=>{});
 })();
 const signal=reason=>{void shutdown(reason).finally(()=>processObject.exit(0));};
 const interrupt=()=>signal('SIGINT'),terminate=()=>signal('SIGTERM');
 const fatal=(error,origin)=>logger.emergency?.(error,{origin});
 // Suppress Node's second, unredacted fatal print. Exit immediately after the
 // synchronous monitor; never resume the damaged application or await a sink.
 const exitFatal=()=>processObject.exit(1);
 processObject.on('SIGINT',interrupt);processObject.on('SIGTERM',terminate);processObject.on('uncaughtExceptionMonitor',fatal);processObject.on('uncaughtException',exitFatal);
 return {shutdown,remove(){processObject.off('SIGINT',interrupt);processObject.off('SIGTERM',terminate);processObject.off('uncaughtExceptionMonitor',fatal);processObject.off('uncaughtException',exitFatal);}};
}
