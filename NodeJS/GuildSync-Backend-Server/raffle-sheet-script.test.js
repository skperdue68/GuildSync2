import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';

const source=fs.readFileSync(new URL('../../scripts/google-apps-script/RaffleSheet.gs',import.meta.url),'utf8');

function fixture(){
  const alerts=[],dialogs=[],sleeps=[],formatting=[],writes=[],properties=new Map(),cache=new Map();
  let locked=false,serial=0,onSleep=()=>{},beforeClear=()=>{},beforeFormat=()=>{},beforeNotes=()=>{},afterNotes=()=>{},afterValues=()=>{};
  const triggers=[];
  const column=text=>[...text].reduce((value,c)=>value*26+c.charCodeAt(0)-64,0);
  const address=(r,c)=>`${r}:${c}`;
  function makeSheet(name,id){
    const cells=new Map(),notes=new Map();let selected='';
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
          getNotes:()=>Array.from({length:height},(_,r)=>Array.from({length:width},(_,c)=>notes.get(address(row+r,col+c))??'')),
          setNotes:values=>{beforeNotes();values.forEach((values,r)=>values.forEach((value,c)=>notes.set(address(row+r,col+c),value)));afterNotes();return range;},
          getDisplayValue:()=>String(range.getValue()),getDisplayValues:()=>range.getValues().map(values=>values.map(String)),
          setValue:value=>{writes.push([name,notation,value]);cells.set(address(row,col),value);return range;},
          setValues:values=>{values.forEach((values,r)=>values.forEach((value,c)=>cells.set(address(row+r,col+c),value)));afterValues();return range;},
          clearContent:()=>{beforeClear(notation);writes.push([name,notation,'']);for(let r=0;r<height;r++)for(let c=0;c<width;c++)cells.delete(address(row+r,col+c));return range;}
        };
        for(const method of ['setBackground','setFontColor','setFontWeight','setHorizontalAlignment','setVerticalAlignment','setBorder'])range[method]=(...args)=>{beforeFormat(method);formatting.push([method,name,notation,...args]);return range;};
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
    Utilities:{DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(algorithm,value)=>[...createHash(algorithm).update(value).digest()],getUuid:()=>`draw-${++serial}`,sleep:ms=>{sleeps.push(ms);onSleep();}},
    HtmlService:{createTemplateFromFile:name=>{const template={name,evaluate:()=>({template,setWidth(){return this;},setHeight(){return this;}})};return template;}}
  });
  vm.runInContext(source,context);
  biweekly.getRange('R28').setValue(12345);biweekly.getRange('R29').setValue('1) Hanali 1 50000');
  biweekly.getRange('R33').setValue(200000);biweekly.getRange('T31').setValue(150000);biweekly.getRange('R7').setValue('12/05/26');
  writes.length=0;
  const edit=(sheet=biweekly,cell='R28')=>{active=sheet;return context.handleRaffleSheetEdit({source:book,range:sheet.getRange(cell)});};
  const token=()=>JSON.parse(dialogs.at(-1).payloadJSON).token;
  return {context,biweekly,monthly,edit,token,alerts,dialogs,sleeps,formatting,writes,triggers,
    onSleep:fn=>{onSleep=fn;},beforeClear:fn=>{beforeClear=fn;},beforeFormat:fn=>{beforeFormat=fn;},beforeNotes:fn=>{beforeNotes=fn;},afterNotes:fn=>{afterNotes=fn;},afterValues:fn=>{afterValues=fn;}};
}

test('installation creates one authorized edit trigger and preserves unrelated triggers',()=>{
  const f=fixture();const unrelated={getHandlerFunction:()=> 'reportSheetChange',getEventType:()=> 'edit',getTriggerSourceId:()=> 'workbook'};
  f.triggers.push(unrelated,{getHandlerFunction:()=> 'onEdit',getEventType:()=> 'edit',getTriggerSourceId:()=> 'workbook'});
  f.context.installRaffleSheetTrigger();f.context.installRaffleSheetTrigger();
  assert.deepEqual(f.triggers.map(t=>t.getHandlerFunction()),['reportSheetChange','handleRaffleSheetEdit']);
  assert.doesNotMatch(source,/function onEdit\(/,'do not also fire an unauthorized simple trigger');
});

for(const type of ['biweekly','monthly']) {
  const setup=()=>{
    const f=fixture(),sheet=f[type],input=type==='biweekly'?'R28':'P31';
    if(type==='monthly'){sheet.getRange('P31').setValue(456);sheet.getRange('P32').setValue('1) Example 1 1000');sheet.getRange('P7').setValue('12/05/26');}
    return {...f,sheet,input,winner:type==='biweekly'?'Q33':'P25',result:type==='biweekly'?'S74':'Q48',person:type==='biweekly'?'Hanali':'Example',draw:()=>f.edit(sheet,input)};
  };
  test(`${type} waits for a choice before writing the winner or roll log`,()=>{
    const f=setup();f.draw();
    assert.equal(f.sheet.getRange(f.winner).getValue(),'');assert.equal(f.sheet.getRange(f.result).getValue(),'');
    assert.equal(f.dialogs.length,1);assert.equal(f.sheet.getRange(f.input).getValue(),type==='biweekly'?12345:456);
    assert.equal(f.biweekly.getRange('U31').getValue(),'','no rounding-note mutation for a candidate');
  });
  test(`${type} OK commits the plain winner and exactly one Winner outcome`,()=>{
    const f=setup();f.draw();const token=f.token();f.context.resolveRaffleWinner(token,'ok');f.context.resolveRaffleWinner(token,'ok');
    assert.equal(f.sheet.getRange(f.winner).getValue(),f.person);assert.equal(f.sheet.getRange(f.result).getValue(),'Winner');
    const next=type==='biweekly'?'S75':'Q49';assert.equal(f.sheet.getRange(next).getValue(),'');
    if(type==='biweekly'){assert.deepEqual(f.sleeps,[5000]);assert.equal(f.sheet.getRange('R28').getValue(),'');assert.equal(f.sheet.selected(),'');}
  });
  test(`${type} REROLL records only the declined outcome and clears/selects its input`,()=>{
    const f=setup();f.draw();const token=f.token();f.context.resolveRaffleWinner(token,'reroll');f.context.resolveRaffleWinner(token,'reroll');
    assert.equal(f.sheet.getRange(f.winner).getValue(),'');assert.equal(f.sheet.getRange(f.result).getValue(),'Reroll (winner declined)');
    assert.equal(f.sheet.getRange(f.input).getValue(),'');assert.equal(f.sheet.selected(),f.input);
    assert.equal(f.sheet.getRange(type==='biweekly'?'S75':'Q49').getValue(),'');assert.equal(f.sleeps.length,0);
  });
  test(`${type} an old dialog cannot commit after reset clears the input`,()=>{
    const f=setup();f.draw();f.sheet.getRange(f.input).clearContent();
    assert.throws(()=>f.context.resolveRaffleWinner(f.token(),'ok'),/search|changed|reset/i);
    assert.equal(f.sheet.getRange(f.winner).getValue(),'');assert.equal(f.sheet.getRange(f.result).getValue(),'');
  });
  test(`${type} rejects stale winner and draw-date edits`,()=>{
    for(const changed of ['winner','date']){const f=setup();f.draw();
      if(changed==='winner')f.sheet.getRange(f.winner).setValue('Replacement');else f.sheet.getRange(type==='biweekly'?'R7':'P7').setValue('12/19/26');
      assert.throws(()=>f.context.resolveRaffleWinner(f.token(),'ok'),/changed|different raffle/i);
      assert.equal(f.sheet.getRange(f.result).getValue(),'');
    }
  });
  test(`${type} audit formatting failure retries without duplicate outcomes`,()=>{
    for(const action of ['ok','reroll'])for(const search of ['12345','00123','123.0','1e3']){
      const f=setup();f.sheet.getRange(f.input).setValue(search);f.draw();const token=f.token();
      f.beforeFormat(method=>{if(method==='setBorder')throw Error('Temporary Sheets failure');});
      assert.throws(()=>f.context.resolveRaffleWinner(token,action),/Temporary Sheets failure/);
      f.beforeFormat(()=>{});f.context.resolveRaffleWinner(token,action);
      assert.equal(f.sheet.getRange(f.result).getValue(),action==='ok'?'Winner':'Reroll (winner declined)');
      assert.equal(f.sheet.getRange(type==='biweekly'?'S75':'Q49').getValue(),'');
    }
  });
}

test('a new Bi-Weekly edit interrupts the existing OK delayed clear',()=>{
  const f=fixture();f.biweekly.getRange('R34').setValue(200000);f.edit();const token=f.token();
  f.onSleep(()=>{f.biweekly.getRange('R28').setValue(999);f.biweekly.getRange('R29').setValue('No Such Ticket');f.edit();});
  f.context.resolveRaffleWinner(token,'ok');assert.equal(f.biweekly.getRange('R28').getValue(),999);
});

test('a confirmed 50/50 winner exhausts its single prize and cannot be overwritten',()=>{
  const f=fixture();f.monthly.getRange('P25').setValue('Previous winner');f.monthly.getRange('P31').setValue(456);f.monthly.getRange('P32').setValue('Example 1 1000');
  f.edit(f.monthly,'P31');assert.equal(f.monthly.getRange('P25').getValue(),'Previous winner');assert.equal(f.dialogs.length,0);
  assert.match(f.alerts[0][1],/exhausted/i);assert.equal(f.monthly.getRange('Q48').getValue(),'No funds');
});

test('invalid ticket searches log ---- as the name on both sheets',()=>{
  const f=fixture();f.biweekly.getRange('R29').setValue('No Such Ticket');f.edit();
  f.monthly.getRange('P31').setValue(456);f.monthly.getRange('P32').setValue('No Such Ticket');f.edit(f.monthly,'P31');
  assert.equal(f.biweekly.getRange('R74').getValue(),'----');assert.equal(f.monthly.getRange('P48').getValue(),'----');
});

test('uncertain audit writes can retry append and full-log decisions without duplicate outcomes or double eviction',()=>{
  for(const full of [false,true])for(const action of ['ok','reroll'])for(const hook of ['beforeNotes','afterNotes','afterValues']){
    const f=fixture();
    if(full)for(let i=1;i<=200;i++)f.context.logTicketSearch(f.biweekly,i,'Member'+i,'No such ticket');
    f.edit();const token=f.token();f[hook](()=>{throw Error('Notes temporarily unavailable');});
    assert.throws(()=>f.context.resolveRaffleWinner(token,action),/Notes temporarily unavailable/);
    f[hook](()=>{});f.context.resolveRaffleWinner(token,action);
    const rows=f.biweekly.getRange('Q74:S273').getValues();
    assert.equal(rows.filter(row=>row[2]===(action==='ok'?'Winner':'Reroll (winner declined)')).length,1);
    if(full)assert.equal(f.biweekly.getRange('Q74').getValue(),2,'drop exactly the oldest record once');
  }
});

test('duplicate winners, missing tickets, unfunded draws and full lists retain their guards',()=>{
  const duplicate=fixture();duplicate.biweekly.getRange('Q33').setValue('Hanali');duplicate.edit();
  assert.match(duplicate.alerts[0][0],/REROLL/);assert.equal(duplicate.biweekly.getRange('S74').getValue(),'Reroll');
  const missing=fixture();missing.biweekly.getRange('R29').setValue('No Such Ticket');missing.edit();assert.equal(missing.biweekly.getRange('S74').getValue(),'No such ticket');
  const unfunded=fixture();unfunded.biweekly.getRange('R33').clearContent();unfunded.edit();assert.equal(unfunded.biweekly.getRange('Q33').getValue(),'');assert.equal(unfunded.biweekly.getRange('S74').getValue(),'No funds');
  const full=fixture();full.biweekly.getRange('Q33:Q52').setValues(Array.from({length:20},(_,i)=>['Winner'+i]));full.edit();assert.equal(full.biweekly.getRange('S74').getValue(),'List full');
});

test('the 200-line roll log preserves eviction and right-aligns count numbers on both paths',()=>{
  const f=fixture();for(let i=1;i<=201;i++)f.context.logTicketSearch(f.biweekly,i,'Member'+i,'No such ticket');
  assert.equal(f.biweekly.getRange('O73').getValue(),'#');assert.equal(f.biweekly.getRange('Q73').getValue(),'Raffle Roll');
  assert.equal(f.biweekly.getRange('O74').getValue(),'1)');assert.equal(f.biweekly.getRange('Q74').getValue(),2);
  assert.equal(f.biweekly.getRange('O273').getValue(),'200)');assert.equal(f.biweekly.getRange('Q273').getValue(),201);
  const aligns=f.formatting.filter(row=>row[0]==='setHorizontalAlignment'&&row[2]==='O74');
  assert.ok(aligns.length>=2);assert.ok(aligns.every(row=>row.at(-1)==='right'));
  assert.ok(f.formatting.some(row=>row[0]==='setBorder'&&row.at(-1)==='medium'));
});
