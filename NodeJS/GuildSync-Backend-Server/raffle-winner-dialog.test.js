import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html=fs.readFileSync(new URL('../../scripts/google-apps-script/RaffleWinnerDialog.html',import.meta.url),'utf8');
function fixture(){
  const nodes=Object.fromEntries(['winnerForm','winnerName','fundsWarning','status','ok','reroll'].map(id=>[id,{handlers:{},addEventListener(type,fn){this.handlers[type]=fn;},focus(){this.focused=true;}}]));
  const calls=[];let success,failure,closed=0,focused=0;
  const run={withSuccessHandler(fn){success=fn;return run;},withFailureHandler(fn){failure=fn;return run;},resolveRaffleWinner(...args){calls.push(args);}};
  const code=html.match(/<script>([^]*?)<\/script>/)[1].replace('<?!= payloadJSON ?>',JSON.stringify({token:'opaque-token',name:'Hanali',fundsExhausted:true}));
  vm.runInNewContext(code,{document:{getElementById:id=>nodes[id]},google:{script:{run,host:{editor:{focus:()=>focused++},close:()=>closed++}}}});
  return {nodes,calls,submit:()=>nodes.winnerForm.handlers.submit({preventDefault(){}}),reroll:()=>nodes.reroll.handlers.click(),success:result=>success(result),failure:error=>failure(error),closed:()=>closed,focused:()=>focused};
}

test('OK is the default submit action and the separate reroll is red',()=>{
  assert.match(html,/<button id="ok" type="submit" autofocus>OK/);
  assert.match(html,/<button id="reroll" type="button">REROLL/);
  assert.match(html,/#reroll\{background:#b91c1c/);
  assert.match(html,/#ok\{background:#166534/);
  assert.ok(html.indexOf('<button id="ok"')<html.indexOf('<button id="reroll"'),'green OK is first');
  const f=fixture();assert.equal(f.nodes.ok.focused,true);assert.equal(f.nodes.winnerName.textContent,'Hanali');
  f.submit();assert.deepEqual(f.calls,[['opaque-token','ok']]);assert.equal(f.nodes.ok.disabled,true);
});

test('reroll disables both buttons, ignores repeat clicks and returns editor focus after success',()=>{
  const f=fixture();f.reroll();f.reroll();f.submit();assert.deepEqual(f.calls,[['opaque-token','reroll']]);
  f.success({ok:true,focus:true});assert.equal(f.focused(),1);assert.equal(f.closed(),1);
});

test('a server error keeps the dialog open and allows a deliberate retry',()=>{
  const f=fixture();f.reroll();f.failure({message:'The winner cell has changed.'});
  assert.equal(f.closed(),0);assert.equal(f.nodes.status.textContent,'The winner cell has changed.');assert.equal(f.nodes.reroll.disabled,false);
  f.reroll();assert.equal(f.calls.length,2);
});
