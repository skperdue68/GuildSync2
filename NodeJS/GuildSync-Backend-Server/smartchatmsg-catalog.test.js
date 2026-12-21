import test from 'node:test';import assert from 'node:assert/strict';
import {createSmartChatMsgCatalog,registerSmartChatMsgCatalogRoute} from './smartchatmsg-catalog.js';
const claims={sub:'123',role:'user',jti:'s'};const env={GUILDSYNC_SMARTCHATMSG_API_URL:'https://scm.example',GUILDSYNC_SMARTCHATMSG_SERVICE_TOKEN:'test-only-credential-0123456789012345'};
function setup({available=true,fetchImpl,verify=async()=>claims}={}){let calls=0;const capability={epoch:()=>0,get:async()=>({enabled:available,available,guildId:'761817'})};const service=createSmartChatMsgCatalog({capability,env,verify,fetchImpl:async(...args)=>{calls++;return fetchImpl?fetchImpl(...args):new Response(JSON.stringify({guild:{guildId:'761817',guildName:'Alpha',revision:'3',commands:[{id:'c',name:'hello',messages:[{id:'m',text:'Hi'}]}]}}),{headers:{'content-type':'application/json','x-smartchatmsg-publication-version':'1'}});}});return {service,get calls(){return calls;}};}
test('published reads use bound guild and private service authorization',async()=>{const s=setup();const catalog=await s.service.read('session');assert.equal(catalog.guildId,'761817');assert.equal(catalog.revision,'3');assert.equal(s.calls,1);assert.equal(JSON.stringify(catalog).includes('credential'),false);});
test('disabled, switched, unauthenticated and revoked sessions cannot read',async()=>{for(const options of [{available:false},{verify:async()=>({...claims,user_switch:{active:true}})},{verify:async()=>{throw Error('revoked');}}]){const s=setup(options);await assert.rejects(s.service.read('session'));assert.equal(s.calls,0);}});
test('wrong-guild, old API and unavailable database replies fail closed',async()=>{for(const [status,guild,marker]of [[200,'202','1'],[200,'761817',''],[503,'761817','1']]){const s=setup({fetchImpl:async()=>new Response(JSON.stringify({guild:{guildId:guild,revision:'1',commands:[]}}),{status,headers:{'content-type':'application/json','x-smartchatmsg-publication-version':marker}})});await assert.rejects(s.service.read('session'));}});

test('account or configuration changes during fetch discard the catalog',async()=>{
 let checks=0;const changed=setup({verify:async()=>++checks>=3?{...claims,jti:'other'}:claims});await assert.rejects(changed.service.read('session'));
 let epoch=0;const service=createSmartChatMsgCatalog({env,verify:async()=>claims,capability:{epoch:()=>epoch,get:async()=>({enabled:true,available:true,guildId:'761817'})},fetchImpl:async()=>{epoch++;return new Response(JSON.stringify({guild:{guildId:'761817',guildName:'Alpha',revision:'1',commands:[]}}),{headers:{'content-type':'application/json','x-smartchatmsg-publication-version':'1'}});}});await assert.rejects(service.read('session'));
});
test('HTTP read never trusts requested guild and returns no-store authenticated data only',async()=>{
 const s=setup();let handler;registerSmartChatMsgCatalogRoute({get:(path,fn)=>{if(path.endsWith('/catalog'))handler=fn;}},s.service,{getToken:req=>req.token});let result,status=200,cache;const res={set:(_k,v)=>cache=v,status:code=>{status=code;return res;},json:reply=>result=reply};await handler({token:'',query:{guildId:'202'}},res);assert.equal(status,401);assert.equal(s.calls,0);await handler({token:'session',query:{guildId:'202'}},res);assert.equal(result.catalog.guildId,'761817');assert.equal(cache,'no-store');
});


test('revision checks use authenticated HEAD metadata and never consume a catalog body',async()=>{
 const s=setup({fetchImpl:async(url,options)=>{assert.equal(options.method,'HEAD');assert.match(url,/guildId=761817$/);return new Response(null,{headers:{'x-smartchatmsg-publication-version':'1','x-smartchatmsg-guild-id':'761817','x-smartchatmsg-revision':'18446744073709551615'}});}});
 assert.deepEqual(await s.service.revision('session'),{guildId:'761817',revision:'18446744073709551615',exists:true});
 for(const headers of [{},{'x-smartchatmsg-guild-id':'202','x-smartchatmsg-revision':'1'},{'x-smartchatmsg-guild-id':'761817','x-smartchatmsg-revision':'18446744073709551616'}]){
 const bad=setup({fetchImpl:async()=>new Response(null,{headers:{'x-smartchatmsg-publication-version':'1',...headers}})});await assert.rejects(bad.service.revision('session'));
 }
});
test('revision zero distinguishes missing catalogs and disabled/revoked scopes stop subscribers',async()=>{
 const s=setup({fetchImpl:async()=>new Response(null,{status:404,headers:{'x-smartchatmsg-publication-version':'1','x-smartchatmsg-guild-id':'761817','x-smartchatmsg-revision':'0'}})});
 assert.equal((await s.service.revision('session')).exists,false);
 await assert.rejects(setup({available:false}).service.revision('session'),e=>e.status===403);
});
