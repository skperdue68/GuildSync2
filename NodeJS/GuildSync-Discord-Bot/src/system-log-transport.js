// Ack only when every event was persisted; a partial send is safely replayed
// with its original IDs and the database's unique constraint removes duplicates.
export function createBotLogTransport(socket,timeoutMs=3000,eventName='guildsync:submit-system-logs'){
 return async entries=>{
  const deadline=Date.now()+timeoutMs;
  if(!socket.connected)throw Error('Backend logging is offline.');
  const batches=[];let batch=[],bytes=20;
  for(const event of entries){
   const size=Buffer.byteLength(JSON.stringify(event))+1;
   if(size>120000)throw Error('Oversized log event.');
   if(batch.length && (bytes+size>120000 || batch.length>=500)){batches.push(batch);batch=[];bytes=20;}
   batch.push(event);bytes+=size;
  }
  if(batch.length)batches.push(batch);
  for(const events of batches)await new Promise((resolve,reject)=>{
   const remaining=deadline-Date.now();if(remaining<=0)return reject(Error('Log transmission deadline reached.'));
   socket.timeout(remaining).emit(eventName,{entries:events},(error,result)=>{
    if(!Array.isArray(result?.ids)||result.ids.length!==events.length)return reject(Error('Invalid log acknowledgement.'));
    const ids=new Set(result.ids);
    if(error || result?.ok!==true || !events.every(e=>ids.has(e.id)))return reject(Error('Log batch was not acknowledged.'));
    resolve();
   });
  });
 };
}
