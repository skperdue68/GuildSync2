import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readReleaseVersion} from './release-version.js';
test('the packaged version is the only source, so a stale env value is ignored',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'guildsync-runtime-version-'));
  try {const file=path.join(dir,'package.json');const original=JSON.stringify({version:'1.4.0'});fs.writeFileSync(file,original);
    const previous=process.env.GUILDSYNC_CLIENT_VERSION;process.env.GUILDSYNC_CLIENT_VERSION='0.0.1';
    try {assert.equal(readReleaseVersion(file),'1.4.0');}
    finally {if(previous===undefined)delete process.env.GUILDSYNC_CLIENT_VERSION;else process.env.GUILDSYNC_CLIENT_VERSION=previous;}
    assert.equal(fs.readFileSync(file,'utf8'),original);
    fs.writeFileSync(file,JSON.stringify({version:'invalid'}));assert.throws(()=>readReleaseVersion(file));
  } finally {assert.equal(path.dirname(path.resolve(dir)),path.resolve(os.tmpdir()));assert(path.basename(dir).startsWith('guildsync-runtime-version-'));fs.rmSync(dir,{recursive:true,force:true});}
});
