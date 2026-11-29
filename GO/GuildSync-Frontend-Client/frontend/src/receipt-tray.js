export function pendingReceiptCount({allowed,unsent=0,queued=0,written=0}={}) {
 if(!allowed)return 0;
 return [unsent,queued,written].reduce((total,value)=>total+(Number.isFinite(value)&&value>0?Math.floor(value):0),0);
}
