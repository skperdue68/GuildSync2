let reporter=null;
export function configureHealthReporter(value){reporter=value;}
export function reportHealth(component,patch){try{reporter?.report(component,patch);}catch{/* Never fail business work for telemetry. */}}
export function healthFailure(component,error,options){try{reporter?.failure(component,error,options);}catch{}}
export function healthSuccess(component,metrics){try{reporter?.success(component,metrics);}catch{}}
export async function withHealth(component,operation,options){return reporter?reporter.run(component,operation,options):operation();}
