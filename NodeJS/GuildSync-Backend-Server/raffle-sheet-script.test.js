import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../../scripts/google-apps-script/RaffleSheet.gs',import.meta.url),'utf8');

function fixture(){
  const alerts=[],dialogs=[],sleeps=[],formatting=[],writes=[],properties=new Map(),cache=new Map();
  let locked=false,serial=0,onSleep=()=>{},beforeClear=()=>{},beforeFormat=()=>{};
  const triggers=[];
  const column=text=>[...text].reduce((value,c)=>value*26+c.charCodeAt(0)-64,0);
  const address=(r,c)=>`${r}:${c}`;
  function makeSheet(name,id){
    const cells=new Map();let selected='';
    const sheet={getName:()=>name,getSheetId:()=>id,setActiveSelection:range=>{selected=range.getA1Notation();},
      getRange(first,col,height=1,width=1){
        let row=first,notation;
        if(typeof first==='string'){
          notation=first;const [a,b=a]=first.split(':');const one=/([A-Z]+)(\d+)/.exec(a),two=/([A-Z]+)(\d+)/.exec(b);
          row=Number(one[2]);col=column(one[1]);height=Number(two[2])-row+1;width=column(two[1])-col+1;
        }else{
          let letters='',n=col;while(n){letters=String.fromCharCode(65+(n-1)%26)+letters;n=Math.floor((n-1)/26);}notation=letters+row;
        }
        const range={getSheet:()=>sheet,getA1Notation:()=>notation,getNumRows:()=>height,getNumColumns:()=>width,
          getValue:()=>cells.get(address(row,col))??'',
          getValues:()=>Array.from({length:height},(_,r)=>Array.from({length:width},(_,c)=>cells.get(address(row+r,col+c))??'')),
          getDisplayValue:()=>String(range.getValue()),getDisplayValues:()=>range.getValues().map(values=>values.map(String)),
          setValue:value=>{writes.push([name,notation,value]);cells.set(address(row,col),value);return range;},
          setValues:values=>{values.forEach((values,r)=>values.forEach((value,c)=>cells.set(address(row+r,col+c),value)));return range;},
          clearContent:()=>{beforeClear(notation);writes.push([name,notation,'']);for(let r=0;r<height;r++)for(let c=0;c<width;c++)cells.delete(address(row+r,col+c));return range;}
        };
        for(const method of ['setBackground','setFontColor','setFontWeight','setHorizontalAlignment','setVerticalAlignment','setBorder'])range[method]=(...args)=>{beforeFormat(method);formatting.push([method,...args]);return range;};
        return range;
      },selected:()=>selected};return sheet;
  }
  const biweekly=makeSheet('Bi-Weekly Raffle',10),monthly=makeSheet('50/50',20);
  let active=biweekly;
  const book={getId:()=> 'workbook',getSheets:()=>[biweekly,monthly],getActiveSheet:()=>active};
  const store={getProperty:key=>properties.get(key)??null,setProperty:(key,value)=>{properties.set(key,value);return store;},deleteProperty:key=>{properties.delete(key);return store;},getProperties:()=>Object.fromEntries(properties)};
  const context=vm.createContext({console,
    SpreadsheetApp:{BorderStyle:{SOLID_MEDIUM:'medium'},getActiveSpreadsheet:()=>book,flush:()=>{},getUi:()=>({
      ButtonSet:{OK:'OK'},alert:(...args)=>alerts.push(args),showModalDialog:html=>{assert.equal(locked,false,'do not retain a document lock while showing UI');dialogs.push(html.template);}
    })},
    CacheService:{getScriptCache:()=>({get:key=>cache.get(key)??null,put:(key,value)=>cache.set(key,value),remove:key=>cache.delete(key)})},
    PropertiesService:{getDocumentProperties:()=>store},
    ScriptApp:{EventType:{ON_EDIT:'edit'},getProjectTriggers:()=>triggers,deleteTrigger:trigger=>triggers.splice(triggers.indexOf(trigger),1),
      newTrigger:handler=>({forSpreadsheet:()=>({onEdit:()=>({create:()=>triggers.push({getHandlerFunction:()=>handler,getEventType:()=> 'edit',getTriggerSourceId:()=> 'workbook'})})})})},
    LockService:{getDocumentLock:()=>({tryLock:()=>{assert.equal(locked,false);locked=true;return true;},releaseLock:()=>{locked=false;}})},
    Utilities:{getUuid:()=>`draw-${++serial}`,sleep:ms=>{sleeps.push(ms);onSleep();}},
    HtmlService:{createTemplateFromFile:name=>{const template={name,evaluate:()=>({template,setWidth(){return this;},setHeight(){return this;}})};return template;}}
  });
  vm.runInContext(source,context);
  biweekly.getRange('R28').setValue(12345);biweekly.getRange('R29').setValue('1) Hanali 1 50000');
  biweekly.getRange('R33').setValue(200000);biweekly.getRange('T31').setValue(150000);biweekly.getRange('R7').setValue('12/05/26');
  writes.length=0;
  const edit=(sheet=biweekly,cell='R28')=>{active=sheet;return context.handleRaffleSheetEdit({source:book,range:sheet.getRange(cell)});};
  const token=()=>JSON.parse(dialogs.at(-1).payloadJSON).token;
  return {context,biweekly,monthly,edit,token,alerts,dialogs,sleeps,formatting,writes,triggers,
    onSleep:fn=>{onSleep=fn;},beforeClear:fn=>{beforeClear=fn;},beforeFormat:fn=>{beforeFormat=fn;}};
}

test('installation creates one authorized edit trigger and preserves unrelated triggers',()=>{
  const f=fixture();const unrelated={getHandlerFunction:()=> 'reportSheetChange',getEventType:()=> 'edit',getTriggerSourceId:()=> 'workbook'};
  f.triggers.push(unrelated,{getHandlerFunction:()=> 'onEdit',getEventType:()=> 'edit',getTriggerSourceId:()=> 'workbook'});
  f.context.installRaffleSheetTrigger();f.context.installRaffleSheetTrigger();
  assert.deepEqual(f.triggers.map(t=>t.getHandlerFunction()),['reportSheetChange','handleRaffleSheetEdit']);
  assert.doesNotMatch(source,/function onEdit\(/,'do not also fire an unauthorized simple trigger');
});

test('a funded Bi-Weekly winner keeps the plain name, roll log and rounding notes and offers a reroll',()=>{
  const f=fixture();f.edit();
  assert.equal(f.biweekly.getRange('Q33').getValue(),'Hanali');
  assert.equal(f.biweekly.getRange('Q74').getValue(),12345);
  assert.equal(f.biweekly.getRange('R74').getValue(),'Hanali');
  assert.equal(f.biweekly.getRange('S74').getValue(),'Winner');
  assert.equal(f.biweekly.getRange('U31').getValue(),'(rounded up to 200k)');
  assert.equal(f.dialogs.length,1);
  assert.equal(JSON.parse(f.dialogs[0].payloadJSON).fundsExhausted,true);
  assert.equal(f.biweekly.getRange('R28').getValue(),12345,'wait for an officer choice before clearing');
});

test('reroll removes only that winner, preserves formula cells, records the decline and clears/selects R28 even when exhausted',()=>{
  const f=fixture();f.biweekly.getRange('Q34').setValue('Existing winner');f.edit();
  const result=f.context.resolveRaffleWinner(f.token(),'reroll');
  assert.equal(result.ok,true);
  assert.equal(f.biweekly.getRange('Q33').getValue(),'');
  assert.equal(f.biweekly.getRange('Q34').getValue(),'Existing winner');
  assert.equal(f.biweekly.getRange('R33').getValue(),200000);
  assert.equal(f.biweekly.getRange('R28').getValue(),'');
  assert.equal(f.biweekly.selected(),'R28');
  assert.equal(f.biweekly.getRange('S75').getValue(),'Reroll (winner declined)');
  assert.equal(f.sleeps.length,0);
  f.context.resolveRaffleWinner(f.token(),'reroll');
  assert.equal(f.biweekly.getRange('S76').getValue(),'','repeated callback must not undo/log twice');
});

test('OK retains the winner and the existing five-second clear and exhausted-funds focus behavior',()=>{
  const f=fixture();f.edit();f.context.resolveRaffleWinner(f.token(),'ok');
  assert.equal(f.biweekly.getRange('Q33').getValue(),'Hanali');
  assert.deepEqual(f.sleeps,[5000]);
  assert.equal(f.biweekly.getRange('R28').getValue(),'');
  assert.equal(f.biweekly.selected(),'','no focus steal when the draw is exhausted');
});

test('a new edit interrupts a previous OK delayed clear',()=>{
  const f=fixture();f.biweekly.getRange('R34').setValue(200000);f.edit();
  f.onSleep(()=>{f.biweekly.getRange('R28').setValue(999);f.biweekly.getRange('R29').setValue('No Such Ticket');f.edit();});
  f.context.resolveRaffleWinner(f.token(),'ok');
  assert.equal(f.biweekly.getRange('R28').getValue(),999);
});

test('stale dialog cannot remove a changed winner or a winner from another raffle',()=>{
  for(const changed of ['winner','date']){
    const f=fixture();f.edit();
    if(changed==='winner')f.biweekly.getRange('Q33').setValue('Replacement');else f.biweekly.getRange('R7').setValue('12/19/26');
    assert.throws(()=>f.context.resolveRaffleWinner(f.token(),'reroll'),/changed|different raffle/i);
    assert.equal(f.biweekly.getRange('R28').getValue(),12345);
  }
});

test('reroll retries finish safely after an operation fails following the winner clear',()=>{
  for(const failure of ['notes','audit'])for(const search of ['12345','00123','123.0','1e3']){
    const f=fixture();f.biweekly.getRange('R28').setValue(search);f.edit();const token=f.token();
    if(failure==='notes')f.beforeClear(cell=>{if(cell==='U31:U50')throw Error('Temporary Sheets failure');});
    else f.beforeFormat(method=>{if(method==='setBorder')throw Error('Temporary Sheets failure');});
    assert.throws(()=>f.context.resolveRaffleWinner(token,'reroll'),/Temporary Sheets failure/);
    assert.equal(f.biweekly.getRange('Q33').getValue(),'');
    f.beforeClear(()=>{});f.beforeFormat(()=>{});
    f.context.resolveRaffleWinner(token,'reroll');
    assert.equal(f.biweekly.getRange('R28').getValue(),'');
    assert.equal(f.biweekly.getRange('S75').getValue(),'Reroll (winner declined)');
    assert.equal(f.biweekly.getRange('S76').getValue(),'','recovery should not duplicate the audit');
  }
});

test('an interrupted old reroll cannot remove a newer draw with the same winner name',()=>{
  const f=fixture();f.edit();const old=f.token();
  f.beforeClear(cell=>{if(cell==='U31:U50')throw Error('Temporary Sheets failure');});
  assert.throws(()=>f.context.resolveRaffleWinner(old,'reroll'),/Temporary/);
  f.beforeClear(()=>{});f.biweekly.getRange('R28').setValue(6789);f.edit();
  assert.throws(()=>f.context.resolveRaffleWinner(old,'reroll'),/changed|newer/i);
  assert.equal(f.biweekly.getRange('Q33').getValue(),'Hanali');
  assert.equal(f.biweekly.getRange('R28').getValue(),6789);
});

test('duplicate winners, missing tickets, unfunded draws and full lists retain their guards',()=>{
  const duplicate=fixture();duplicate.biweekly.getRange('Q33').setValue('Hanali');duplicate.edit();
  assert.match(duplicate.alerts[0][0],/REROLL/);assert.equal(duplicate.biweekly.getRange('S74').getValue(),'Reroll');
  const missing=fixture();missing.biweekly.getRange('R29').setValue('No Such Ticket');missing.edit();
  assert.equal(missing.biweekly.getRange('S74').getValue(),'No such ticket');assert.equal(missing.dialogs.length,0);
  const unfunded=fixture();unfunded.biweekly.getRange('R33').clearContent();unfunded.edit();
  assert.equal(unfunded.biweekly.getRange('Q33').getValue(),'');assert.equal(unfunded.biweekly.getRange('S74').getValue(),'No funds');
  const full=fixture();full.biweekly.getRange('Q33:Q52').setValues(Array.from({length:20},(_,i)=>['Winner'+i]));full.edit();
  assert.equal(full.biweekly.getRange('S74').getValue(),'List full');assert.equal(full.dialogs.length,0);
});

test('50/50 keeps its direct-overwrite plain-name behavior and separate roll log',()=>{
  const f=fixture();f.monthly.getRange('P31').setValue(456);f.monthly.getRange('P32').setValue('1) Example 1 1000');f.edit(f.monthly,'P31');
  assert.equal(f.monthly.getRange('P25').getValue(),'Example');
  assert.equal(f.monthly.getRange('O48').getValue(),456);assert.equal(f.monthly.getRange('P48').getValue(),'Example');assert.equal(f.monthly.getRange('Q48').getValue(),'Winner');
});

test('the supplied 200-line roll log retains its headers, numbering and oldest-line eviction',()=>{
  const f=fixture();for(let i=1;i<=201;i++)f.context.logTicketSearch(f.biweekly,i,'Member'+i,'No such ticket');
  assert.equal(f.biweekly.getRange('O73').getValue(),'#');assert.equal(f.biweekly.getRange('Q73').getValue(),'Raffle Roll');
  assert.equal(f.biweekly.getRange('O74').getValue(),'1)');assert.equal(f.biweekly.getRange('Q74').getValue(),2);
  assert.equal(f.biweekly.getRange('O273').getValue(),'200)');assert.equal(f.biweekly.getRange('Q273').getValue(),201);
  assert.ok(f.formatting.some(row=>row[0]==='setBorder'&&row.at(-1)==='medium'));
});
