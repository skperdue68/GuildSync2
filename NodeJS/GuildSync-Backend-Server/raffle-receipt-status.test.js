import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

for (const [client,path] of Object.entries({desktop:'../../GO/GuildSync-Frontend-Client/frontend/src/main.js',web:'./web/src/main.js'})) {
  function setup() {
    const source=readFileSync(new URL(path,import.meta.url),'utf8');
    const names=['renderDepositMailCheckoutButton','getReceiptEsoRunningState','getPendingDepositMailWriteCount','getCurrentDepositMailOwnerKeys','isDepositMailOwnedByCurrentUser','getWrittenDepositMailWaitingCount','getUnsentDepositMailCount'];
    const ctx=vm.createContext({canEditGuildSyncData:()=>true,isAuthenticatedSession:()=>true,getDisplayName:()=> 'Officer',
      guildSyncSession:{user:{discord_user_id:'self'}},guildSyncPresence:{users:[{user_id:'self',eso_running:true,client_types:['desktop']}]},
      bankingEntries:[],batches:[],loadPendingDepositMailBatches:()=>ctx.batches,normalizeBankingEntries:x=>x,
      esoRunningStatus:{running:true},depositMailPendingWriteRunning:false,depositMailCheckoutRunning:false,
      schedulePendingDepositMailAutoWrite(){},escapeHtml:String,escapeAttribute:String});
    vm.runInContext(names.map(name=>source.match(new RegExp(`(?:async )?function ${name}\\([^]*?(?=\\n(?:async )?function |$)`))?.[0]||'').join('\n'),ctx);
    return ctx;
  }
  const entry=(mailStatus,id='1')=>({eventId:id,type:'monthly',mailStatus,checkedOutBy:'self'});
  test(`${client}: checkout, prepare, start ESO, close without acknowledgement, acknowledge`,()=>{
    const c=setup();c.bankingEntries=[entry('checked_out')];
    assert.match(c.renderDepositMailCheckoutButton(),/1 Receipt Checked Out — Close ESO to Prepare Receipts/);
    c.bankingEntries=[entry('written_to_eso')];c.esoRunningStatus.running=false;c.guildSyncPresence.users[0].eso_running=false;
    assert.match(c.renderDepositMailCheckoutButton(),/1 Receipt Ready to Send — Log Into ESO/);
    c.esoRunningStatus.running=true;c.guildSyncPresence.users[0].eso_running=true;
    assert.match(c.renderDepositMailCheckoutButton(),/1 Receipt Awaiting Confirmation — Exit ESO to Save Send Results/);
    c.esoRunningStatus.running=false;c.guildSyncPresence.users[0].eso_running=false;
    assert.match(c.renderDepositMailCheckoutButton(),/Ready to Send/);
    c.bankingEntries=[entry('sent')];assert.equal(c.renderDepositMailCheckoutButton(),'');
  });
  test(`${client}: counts, ownership, partial acknowledgements and new available receipts`,()=>{
    const c=setup();c.bankingEntries=[entry('written_to_eso'),entry('written_to_eso','2'),{...entry('written_to_eso','3'),checkedOutBy:'other'},entry('unsent','4')];
    const html=c.renderDepositMailCheckoutButton();assert.match(html,/2 Receipts Awaiting Confirmation/);assert.match(html,/Check Out 1 Deposit Mail/);
    c.bankingEntries[0].mailStatus='sent';assert.match(c.renderDepositMailCheckoutButton(),/1 Receipt Awaiting Confirmation/);
    c.canEditGuildSyncData=()=>false;assert.equal(c.renderDepositMailCheckoutButton(),'');
  });
  if(client==='desktop') test('desktop: local and server checkout counts do not double count; write progress is accurate',()=>{
    const c=setup();c.bankingEntries=[entry('checked_out')];c.batches=[{records:[entry('checked_out')]}];
    assert.equal(c.getPendingDepositMailWriteCount(),1);
    c.bankingEntries[0].mailStatus='written_to_eso';
    assert.doesNotMatch(c.renderDepositMailCheckoutButton(),/Awaiting Confirmation/);
    c.depositMailPendingWriteRunning=true;assert.match(c.renderDepositMailCheckoutButton(),/1 Receipt Being Prepared/);
    c.esoRunningStatus.error='Detection failed';c.depositMailPendingWriteRunning=false;
    assert.match(c.renderDepositMailCheckoutButton(),/ESO Status Unknown/);
  });
  if(client==='web') test('web: unavailable desktop does not falsely claim ESO is closed or enable checkout',()=>{
    const c=setup();c.bankingEntries=[entry('written_to_eso')];c.guildSyncPresence.users[0].eso_status_known=false;
    assert.match(c.renderDepositMailCheckoutButton(),/Awaiting ESO Status/);
    c.guildSyncPresence.users=[];
    assert.match(c.renderDepositMailCheckoutButton(),/1 Receipt Awaiting ESO Status — Open GuildSync Desktop/);
    assert.match(c.renderDepositMailCheckoutButton(),/data-deposit-mail-action="disabled"/);
  });
}
