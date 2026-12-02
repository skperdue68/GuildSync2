import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanItemName,normalizeStoredTraderItemNames} from './trader-item-name.js';

test('ESO display and plural codes never reach a stored item name',()=>{
  assert.equal(cleanItemName('Raw Ancestor Silk^ns'),'Raw Ancestor Silk');
  assert.equal(cleanItemName('Sanded Maple^ps'),'Sanded Maple');
  assert.equal(cleanItemName('Dreugh Wax^n'),'Dreugh Wax');
  assert.equal(cleanItemName('Kresh Breeches of Stamina^p'),'Kresh Breeches of Stamina');
  assert.equal(cleanItemName('Rubedite Sword^m'),'Rubedite Sword');
  assert.equal(cleanItemName('  Raw Ancestor Silk^ns  '),'Raw Ancestor Silk');
  assert.equal(cleanItemName('Raw   Ancestor   Silk'),'Raw Ancestor Silk');
  assert.equal(cleanItemName('Dreugh Wax'),'Dreugh Wax');
  assert.equal(cleanItemName(undefined),'');
});

test('stored names are rewritten once, and clean names are left alone',async()=>{
  const calls=[];
  const db={async execute(sql,args){calls.push({sql,args});
    if(sql.startsWith('SELECT DISTINCT'))return [[{item_name:'Raw Ancestor Silk^ns'},{item_name:'Dreugh Wax'},{item_name:'Sanded Maple^ps'}]];
    return [{affectedRows:1}];
  }};
  const logged=[];
  const result=await normalizeStoredTraderItemNames(db,{log:message=>logged.push(message)});
  assert.deepEqual(result,{updated:2});
  const updates=calls.filter(call=>call.sql.startsWith('UPDATE'));
  assert.equal(updates.length,2,'a clean name is never updated');
  assert.deepEqual(updates.map(call=>call.args),[['Raw Ancestor Silk','Raw Ancestor Silk^ns'],['Sanded Maple','Sanded Maple^ps']]);
  assert.deepEqual(logged,['Normalized 2 trader item name(s) recorded with ESO display codes.']);
});

test('a database with nothing to fix reports zero and logs nothing',async()=>{
  const calls=[];
  const db={async execute(sql,args){calls.push({sql,args});return [[]];}};
  const logged=[];
  assert.deepEqual(await normalizeStoredTraderItemNames(db,{log:message=>logged.push(message)}),{updated:0});
  assert.equal(calls.length,1);
  assert.deepEqual(logged,[]);
});
