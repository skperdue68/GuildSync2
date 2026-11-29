export function pendingReceiptCount({allowed,unsent=0,queued=0,written=0}={}) {
 if(!allowed)return 0;
 return [unsent,queued,written].reduce((total,value)=>total+(Number.isFinite(value)&&value>0?Math.floor(value):0),0);
}

// Only one native request may be in flight. In particular, a logout clear must
// complete after every count sent by the previous account.
export function createReceiptTrayPublisher(send) {
 let desired=0;
 let revision=0;
 let inFlight=null;
 return function publish(count) {
  desired=count;
  revision++;
  if(inFlight)return inFlight;
  inFlight=(async()=>{
   let sentRevision;
   do {
    sentRevision=revision;
    const next=desired;
    try {await send(next);} catch { await Promise.resolve(); /* A later desired state must still flush. */ }
   } while(sentRevision!==revision);
   inFlight=null;
  })();
  return inFlight;
 };
}
