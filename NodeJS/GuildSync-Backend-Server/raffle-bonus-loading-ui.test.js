import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
for(const client of ['../../GO/GuildSync-Frontend-Client/frontend','./web']){
 const source=readFileSync(new URL(`${client}/src/main.js`,import.meta.url),'utf8').replace(/\r\n/g,'\n');
 const body=name=>source.match(new RegExp(`(?:async )?function ${name}\\([^]*?(?=\\n(?:async )?function |$)`))[0];
 const noop=()=>{};
 test(`${client}: Admin requests missing bonus settings once for a switched Viewer`,()=>{
  let requests=0;const state={activeGuildSyncTab:'admin',guildSyncSession:{user:{role:'viewer',user_switch:{active:true}}},raffleBonusSettings:null,raffleBonusSettingsRequested:false,bankingEntries:[],bankingDataLoading:false,socket:{connected:true},desktopVersionAccepted:true,userSwitchTransition:false,desktopSupport:{blocked:false},document:{querySelector:()=>null},captureGuildSyncScrollPosition:()=>noop,memberLinksReportDialogOpen:false,refreshBankingDataFromBackend:()=>{requests++;}};
  const scope=new Proxy(state,{has:()=>true,get:(o,k)=>k===Symbol.unscopables?undefined:k in o?o[k]:globalThis[k]??noop,set:(o,k,v)=>(o[k]=v,true)});
  const render=new Function('scope',`with(scope){return ${body('renderGuildSyncTabLayout')}}`)(scope);
  render();render();assert.equal(requests,1);assert.equal(state.raffleBonusSettingsRequested,true);
 });
 test(`${client}: a banking response replaces the Admin loading card`,()=>{
  let replaced=0;const replacement={},card={parentElement:{},querySelector:()=>null,replaceWith:()=>replaced++};
  const context=vm.createContext({activeGuildSyncTab:'admin',raffleBonusSettings:{},raffleBonusSettingsError:'',document:{querySelector:()=>card,createElement:()=>({content:{firstElementChild:{cloneNode:()=>replacement}}})},captureGuildSyncScrollPosition:()=>noop,renderRaffleBonusSettings:()=>'<article>Bonus rules</article>',wireRaffleBonusSettings:noop,wireReportAccordions:noop,reportsAccordion:{}});
  vm.runInContext(body('updateBonusSettingsView')+'; updateBonusSettingsView();',context);assert.equal(replaced,1);
 });
 test(`${client}: failed read shows a retryable error instead of an endless loading placeholder`,async()=>{
  const context=vm.createContext({sessionGeneration:1,socket:{connected:true},isAuthenticatedSession:()=>true,raffleBonusSettings:null,raffleBonusSettingsError:'',bankingDataLoading:false,updateBankingDataView:noop,refreshPendingTabData:noop,emitSocketWithAck:async()=>{throw Error('Temporary banking read failure');},addSystemMessage:noop,formatError:error=>error.message,TRANSIENT_MESSAGE_TTL_MS:1,escapeHtml:String});
  vm.runInContext(body('refreshBankingDataFromBackend'),context);await vm.runInContext('refreshBankingDataFromBackend({silent:true})',context);
  assert.equal(context.raffleBonusSettingsError,'Temporary banking read failure');
  vm.runInContext(body('renderRaffleBonusSettings'),context);const html=vm.runInContext('renderRaffleBonusSettings()',context);
  assert.match(html,/Temporary banking read failure/);assert.match(html,/retryRaffleBonusSettings/);assert.doesNotMatch(html,/Loading raffle bonus settings/);
 });
 test(`${client}: a stale banking failure cannot change the next account loading state`,async()=>{
  let reject;const pending=new Promise((_,fail)=>reject=fail);let updates=0;
  const context=vm.createContext({sessionGeneration:1,socket:{connected:true},isAuthenticatedSession:()=>true,raffleBonusSettings:null,raffleBonusSettingsError:'',bankingDataLoading:false,updateBankingDataView:()=>updates++,refreshPendingTabData:noop,emitSocketWithAck:()=>pending,addSystemMessage:noop,formatError:error=>error.message});
  vm.runInContext(body('refreshBankingDataFromBackend'),context);const old=vm.runInContext('refreshBankingDataFromBackend({silent:true})',context);
  context.sessionGeneration++;context.bankingDataLoading=true;const before=updates;reject(Error('Old account read failed'));await old;
  assert.equal(context.bankingDataLoading,true);assert.equal(context.raffleBonusSettingsError,'');assert.equal(updates,before);
 });
 test(`${client}: Retry clears the failed attempt and starts one new render-driven request`,()=>{
  let click,renders=0;const button={addEventListener:(event,handler)=>click=handler};
  const context=vm.createContext({bankingDataLoading:false,raffleBonusSettingsRequested:true,raffleBonusSettingsError:'temporary failure',renderGuildSyncTabLayout:()=>renders++,document:{querySelector:selector=>selector==='#retryRaffleBonusSettings'?button:null}});
  vm.runInContext(body('wireRaffleBonusSettings')+';wireRaffleBonusSettings();',context);
  click();assert.equal(context.raffleBonusSettingsRequested,false);assert.equal(context.raffleBonusSettingsError,'');assert.equal(renders,1);
  context.bankingDataLoading=true;click();assert.equal(renders,1,'do not duplicate an in-flight read');
 });

}
