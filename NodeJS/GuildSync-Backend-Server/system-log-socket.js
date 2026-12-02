import {normalizeLogEvent} from './system-log-core.js';

export function registerSystemLogSocket(socket,{store,settings,now=Date.now,budget={at:0,count:0}}){
 let busy=false;
 socket.on('guildsync:submit-system-logs',async(payload={},callback)=>{
  if(typeof callback!=='function')return;
  const respond=value=>{try{callback(value);}catch{/* Lost acknowledgements are safely retried. */}};
  try{
   if(!settings.enabled || !socket.guildSyncAuthenticated || socket.guildSyncAuthType!=='discord-bot')throw Error('Authenticated bot logging required.');
   if(busy)throw Error('Log upload already in progress.');
   const entries=payload.entries;
   if(!Array.isArray(entries)||entries.length<1||entries.length>500||Buffer.byteLength(JSON.stringify(payload))>131072)throw Error('Invalid or oversized log batch.');
   const safe=entries.map(e=>normalizeLogEvent(e,'discord-bot'));
   if(now()-budget.at>=60000){budget.at=now();budget.count=0;}
   if(budget.count+safe.length>1000)throw Error('Log upload rate exceeded.');
   budget.count+=safe.length;busy=true;
   try{const ids=await store.appendBatch('discord-bot',safe);respond({ok:true,ids});}finally{busy=false;}
  }catch{respond({ok:false,message:'Log batch was not accepted; retain it for retry.'});}
 });
}
