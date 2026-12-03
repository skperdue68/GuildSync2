import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readdir, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {appendProtectedLogLine} from './system-log-file.js';
test('legacy Sheets diagnostics are redacted and rotated without throwing into business work',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'guildsync-sheets-log-'));
 try{
  for(let i=0;i<12;i++)assert.equal(await appendProtectedLogLine(path.join(dir,'sheets.log'),'password=private-value '+'.'.repeat(80),{fileBytes:256,fileCount:3}),true);
  const files=await readdir(dir);assert.ok(files.length<=3);let total=0;
  for(const name of files){const text=await readFile(path.join(dir,name),'utf8');assert.ok(!text.includes('private-value'));total+=Buffer.byteLength(text);}assert.ok(total<=768);
  assert.equal(await appendProtectedLogLine(path.join(dir,'sheets.log','invalid'),'message',{fileBytes:256,fileCount:3}),false);
 }finally{await rm(dir,{recursive:true,force:true});}
});
