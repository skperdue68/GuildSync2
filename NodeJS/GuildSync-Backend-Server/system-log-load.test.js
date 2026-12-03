import test from 'node:test';
import assert from 'node:assert/strict';
import {createSystemLogger,systemLogSettings} from './system-log-core.js';

// A saturated producer must stay cheap: formatting/redacting entries that cannot
// enter the bounded queue would otherwise turn a log flood into application
// latency. This is deliberately a smoke budget, not a database benchmark.
test('a synthetic high-volume flood stays bounded and does not block the producer',async()=>{
 const settings={...systemLogSettings({}),consoleEnabled:false,fileFallback:false,level:'TRACE',queueLimit:1000,queueBytes:4194304,batchSize:500,flushIntervalMs:60000};
 const batches=[];
 const logger=createSystemLogger({service:'backend',instanceId:'load-test',hostname:'load-host',settings,schedule:false,
  writeBatch:async entries=>{batches.push(entries.length);}});
 const started=performance.now();
 for(let i=0;i<50000;i++)logger.info('synthetic request '+i,{requestId:'r'+i,module:'load'});
 const elapsed=performance.now()-started;
 assert.ok(elapsed<5000,`producer took ${elapsed.toFixed(0)}ms for 50k entries`);
 assert.equal(logger.stats().queued,1000);
 assert.equal(logger.stats().dropped,49000);
 await logger.flush();
 assert.equal(logger.stats().queued,0);
 assert.equal(batches.reduce((sum,count)=>sum+count,0),1000);
 await logger.close();
});