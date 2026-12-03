import fs from 'node:fs/promises';
import path from 'node:path';
import {redact,withLogTimeout} from './system-log-core.js';

const writers=new Map();let pending=0;
export async function flushProtectedLogFiles(timeoutMs=1000){await withLogTimeout(()=>Promise.all([...writers.values()]),timeoutMs).catch(()=>{});}
// Compatibility sink for the existing Sheets diagnostic file; it is not a
// replay source, so the same central entry is never imported a second time.
export function appendProtectedLogLine(filename,line,settings){
 if(pending>=100 || writers.size>=4&&!writers.has(filename))return Promise.resolve(false);
 let safe=String(redact(line));
 if(Buffer.byteLength(safe+'\n')>settings.fileBytes)safe='[oversized diagnostic omitted]';
 pending++;
 const job=(writers.get(filename)||Promise.resolve()).then(async()=>{
  await fs.mkdir(path.dirname(filename),{recursive:true,mode:0o700});
  let size=0;
  try{const stat=await fs.lstat(filename);if(!stat.isFile()||stat.isSymbolicLink())throw Error('Unsafe diagnostic file.');size=stat.size;}catch(error){if(error.code!=='ENOENT')throw error;}
  if(size+Buffer.byteLength(safe+'\n')>settings.fileBytes){
   await fs.unlink(filename+'.'+(settings.fileCount-1)).catch(error=>{if(error.code!=='ENOENT')throw error;});
   for(let i=settings.fileCount-2;i>=1;i--)await fs.rename(filename+'.'+i,filename+'.'+(i+1)).catch(error=>{if(error.code!=='ENOENT')throw error;});
   if(settings.fileCount>1)await fs.rename(filename,filename+'.1').catch(error=>{if(error.code!=='ENOENT')throw error;});
   else await fs.unlink(filename).catch(error=>{if(error.code!=='ENOENT')throw error;});
  }
  await fs.appendFile(filename,safe+'\n',{mode:0o600});return true;
 }).catch(()=>false).finally(()=>{pending--;if(writers.get(filename)===job)writers.delete(filename);});
 writers.set(filename,job);return job;
}
