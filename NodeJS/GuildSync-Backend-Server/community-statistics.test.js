import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCommunityStatistics, registerCommunityStatisticsSocket, initializeCommunityStatisticsSchema, buyerRaffleWindow} from './community-statistics.js';
test('history counts real joins only; tenure uses latest recorded join, not snapshot',()=>{
 const report=buildCommunityStatistics({now:200000,roster:[{account_name:'A',in_roster:1,joined_timestamp:'1'}],rosterEvents:[{account_name:'A',event_type:'joined',event_timestamp:'100000'},{account_name:'A',event_type:'joined',event_timestamp:'150000'}],discordHistory:[{discord_id:'1',username:'Snapshot',event_type:'joined_server',source:'bulk_sync'},{discord_id:'2',username:'Live',event_type:'joined_server',source:'live_event'}]});
 assert.equal(report.highlights.find(x=>x.id==='guild-joins').rows[0].value,2);
 assert.equal(report.highlights.find(x=>x.id==='longest-member').rows[0].value,0);
 assert.deepEqual(report.highlights.find(x=>x.id==='discord-joins').rows.map(x=>x.name),['Live']);
});
test('community activity groups posts and reactions by actor, excluding bot command telemetry',()=>{
 const report=buildCommunityStatistics({activity:[
  {discord_id:'1',username:'Alice',activity_type:'post',activity_count:3,activity_timestamp:Math.floor(Date.now()/1000)},
  {discord_id:'1',username:'Alice',activity_type:'reaction',activity_count:4,activity_timestamp:Math.floor(Date.now()/1000)},
  {discord_id:'2',username:'Bob',activity_type:'post',activity_count:5,activity_timestamp:Math.floor(Date.now()/1000)},
 ],interactions:[{discord_id:'3',username:'Commands',interaction_count:100}],commandUsage:[{interaction_name:'tickets',interaction_count:100}]});
 const rows=id=>report.highlights.find(h=>h.id===id).rows.map(r=>[r.name,r.value]);
 assert.deepEqual(rows('discord-busiest'),[['Alice',7],['Bob',5]]);
 assert.deepEqual(rows('discord-posts'),[['Bob',5],['Alice',3]]);
 assert.deepEqual(rows('discord-reactions'),[['Alice',4]]);
 assert.equal(report.overview.find(r=>r.label==='Discord activity (last 30 days)').value,12);
 assert.ok(!report.highlights.some(h=>['discord-commands','discord-interactions'].includes(h.id)));
});
test('membership coverage explains missing actual joins rather than treating import dates as membership',()=>{
 const report=buildCommunityStatistics({now:100000,roster:[{account_name:'Known',in_roster:1},{account_name:'Unknown',in_roster:1,joined_timestamp:'1'}],rosterEvents:[{account_name:'Known',event_type:'joined',event_timestamp:100}]});
 const longest=report.highlights.find(h=>h.id==='longest-member');
 assert.equal(longest.title,'Longest membership with a known join date');
 assert.match(longest.description,/1 of 2 current members/);
 assert.deepEqual(longest.rows.map(r=>r.name),['Known']);
});
test('activity writes require matching guild bot, deduplicate event keys, and omit extra payload',async()=>{
 const handlers={},calls=[];const socket={on:(e,h)=>handlers[e]=h,guildSyncAuthenticated:true,guildSyncAuthType:'discord-bot',guildSyncBot:{guild_id:'456'}};
 registerCommunityStatisticsSocket(socket,{db:{execute:async(...args)=>calls.push(args)}});
 const payload={guildId:'456',eventKey:'a'.repeat(64),userId:'789',displayName:'Actor',type:'post',content:'private'};
 let result;await handlers['guildsync:record-discord-activity'](payload,r=>result=r);
 assert.equal(result.ok,true);assert.match(calls[0][0],/INSERT IGNORE/);assert.ok(!JSON.stringify(calls).includes('private'));
 await handlers['guildsync:record-discord-activity']({...payload,guildId:'999'},r=>result=r);assert.equal(result.ok,false);
 socket.guildSyncAuthType='GuildSync user';await handlers['guildsync:record-discord-activity'](payload,r=>result=r);assert.equal(result.ok,false);
 socket.guildSyncAuthType='discord-bot';await handlers['guildsync:record-discord-activity']({...payload,type:'slash'},r=>result=r);assert.equal(result.ok,false);
 assert.equal(calls.length,1);
});
test('approved report auth and bot-only write reject unauthorized sockets before querying',async()=>{
 const handlers={};let queries=0;const socket={on:(e,h)=>handlers[e]=h,emit(){},guildSyncAuthenticated:false};
 registerCommunityStatisticsSocket(socket,{db:{execute:async()=>{queries++;return [[]];}},loadBanking:async()=>[]});
 let result;await handlers['guildsync:request-community-statistics']({},r=>result=r);assert.equal(result.ok,false);
 await handlers['guildsync:record-discord-interaction']({},r=>result=r);assert.equal(result.ok,false);assert.equal(queries,0);
});
test('schema persists tracking start independently of first interaction',async()=>{const sql=[];await initializeCommunityStatisticsSchema({query:async q=>sql.push(q)});assert.ok(sql.some(q=>q.includes('INSERT IGNORE')&&q.includes('tracking_since')));});
test('raffle totals normalize names, remove markers, exclude future entries and bonus tickets',()=>{
 const report=buildCommunityStatistics({now:100,windows:[{type:'biweekly',salesStart:50,salesEnd:110}],banking:[{displayName:'Alice',type:'biweekly',time:60,purchasedTickets:3,totalTickets:9,amount:3001},{displayName:'alice',type:'biweekly',time:70,purchasedTickets:2,amount:2003},{displayName:'Future',type:'biweekly',time:101,purchasedTickets:99,amount:99000},{displayName:'Old',type:'monthly',time:1,purchasedTickets:1,amount:1000}]});
 const tickets=report.highlights.find(x=>x.id==='tickets-biweekly');
 assert.deepEqual(tickets.rows.map(r=>[r.name,r.value]),[['Alice',5]]);
 assert.equal(tickets.periodKey,'raffle:biweekly:110','a new raffle starts a new movement baseline');
 assert.equal(report.highlights.find(x=>x.id==='raffle-spending').rows[0].value,5000);
});
test('valid bot writes deduplicate interaction ID and discard private metadata',async()=>{
 const handlers={};const calls=[];const socket={on:(e,h)=>handlers[e]=h,guildSyncAuthenticated:true,guildSyncAuthType:'discord-bot',guildSyncBot:{guild_id:'456'}};
 registerCommunityStatisticsSocket(socket,{db:{execute:async(...args)=>calls.push(args)}});
 let result;await handlers['guildsync:record-discord-interaction']({guildId:'456',interactionId:'123',userId:'789',displayName:'Test',type:'button',name:'secret:token',arguments:'private'},r=>result=r);
 assert.equal(result.ok,true);assert.match(calls[0][0],/INSERT IGNORE/);assert.equal(calls[0][1].at(-1),'button');assert.ok(!JSON.stringify(calls).includes('private'));
 await handlers['guildsync:record-discord-interaction']({guildId:'999',interactionId:'123',userId:'789',type:'slash'},r=>result=r);assert.equal(result.ok,false);assert.equal(calls.length,1);
});
test('report envelope includes persisted coverage start for approved viewer even with no interactions',async()=>{
 const handlers={};const socket={on:(e,h)=>handlers[e]=h,guildSyncAuthenticated:true,guildSyncUser:{role:'viewer'}};
 registerCommunityStatisticsSocket(socket,{db:{execute:async sql=>[sql.includes('metadata_value')?[{metadata_value:'2026-10-24T00:00:00Z'}]:[]]},loadBanking:async()=>[],now:()=>100});
 let result;await handlers['guildsync:request-community-statistics']({},r=>result=r);assert.equal(result.ok,true);assert.equal(result.report.trackingSince,'2026-10-24T00:00:00Z');assert.ok(result.report.notes.length);
});
test('tenure does not claim uninterrupted membership when a later departure is recorded',()=>{
 const report=buildCommunityStatistics({now:1000,roster:[{account_name:'A',in_roster:1}],rosterEvents:[{account_name:'A',event_type:'joined',event_timestamp:100},{account_name:'A',event_type:'left',event_timestamp:200}]});
 assert.deepEqual(report.highlights.find(x=>x.id==='longest-member').rows,[]);
});
test('membership cards show only source-labelled joins at the end without changing counts',()=>{
 const report=buildCommunityStatistics({rosterEvents:[{account_name:'A',event_type:'joined'},{account_name:'A',event_type:'joined'},{account_name:'A',event_type:'left'},{account_name:'A',event_type:'kicked'}],discordHistory:[{discord_id:'1',username:'Discord member',event_type:'joined_server',source:'live_event'},{discord_id:'1',event_type:'left_server',source:'live_event'}]});
 assert.deepEqual(report.highlights.slice(-2).map(h=>h.id),['guild-joins','discord-joins']);
 assert.equal(report.highlights.filter(h=>['guild-joins','discord-joins'].includes(h.id)).length,2);
 assert.ok(!report.highlights.some(h=>['guild-leaves','discord-leaves'].includes(h.id)));
 const [guild,discord]=report.highlights.slice(-2);
 assert.match(guild.title,/ESO guild/);assert.match(discord.title,/Discord server/);
 assert.equal(guild.unit,'joins');assert.equal(discord.unit,'joins');
 assert.equal(guild.rows[0].value,2);assert.equal(discord.rows[0].value,1);
});
test('report selections only use columns from actual startup table definitions',async()=>{
 const {readFile}=await import('node:fs/promises');
 const schema=await readFile(new URL('./guildsync-database-actions.js',import.meta.url),'utf8');
 const ownSchema=await readFile(new URL('./community-statistics.js',import.meta.url),'utf8');
 const tables=new Map();
 for(const name of ['guildsync_roster_members','guildsync_roster_events','discord_members','discord_member_history','guildsync_discord_interactions','guildsync_discord_activity','guildsync_community_statistics_metadata','guildsync_trader_entries','guildsync_member_links']){
  const start=(schema+'\n'+ownSchema).indexOf('CREATE TABLE IF NOT EXISTS '+name+' (');
  assert.ok(start>=0,'Missing CREATE '+name);
  const definition=(schema+'\n'+ownSchema).slice(start).match(/\(([\s\S]*?)\)\s*(?:CHARACTER|`)/)[1];
  const columns=new Set([...definition.matchAll(/(?:^|[\n,])\s*(\w+)\s+(?:VARCHAR|BIGINT|INT|TINYINT|TIMESTAMP|DATETIME|BOOLEAN|TEXT)/gi)].map(m=>m[1]));
  tables.set(name,columns);
 }
 const handlers={};const socket={on:(e,h)=>handlers[e]=h,guildSyncAuthenticated:true,guildSyncUser:{role:'viewer'}};
 registerCommunityStatisticsSocket(socket,{db:{execute:async sql=>{
  const match=sql.trim().match(/^SELECT\s+([\s\S]+?)\s+FROM\s+(\w+)/i);assert.ok(match,sql);
  const columns=tables.get(match[2]);assert.ok(columns,'Unknown table '+match[2]);
  for(const expression of match[1].split(',')){
   const name=expression.trim().match(/^(?:(?:MAX|UNIX_TIMESTAMP)\()?([a-z_]+)/i)?.[1];if(name==='COUNT')continue;
   assert.ok(columns.has(name),match[2]+' missing '+name);
  }
  return [[]];
 }},loadBanking:async()=>[],now:()=>100});
 let result;await handlers['guildsync:request-community-statistics']({},r=>result=r);assert.equal(result.ok,true);
});
test('activity report groups action types, reads separate coverage start, and does not query commands',async()=>{
 const handlers={};const sqls=[];const socket={on:(e,h)=>handlers[e]=h,guildSyncAuthenticated:true,guildSyncUser:{role:'viewer'}};
 registerCommunityStatisticsSocket(socket,{db:{execute:async sql=>{sqls.push(sql);return [sql.includes('GROUP BY discord_id, activity_type')?[{discord_id:'123',username:'Actor',activity_type:'post',activity_count:4,activity_timestamp:Math.floor(Date.now()/1000)}]:[]];}},loadBanking:async()=>[]});
 let result;await handlers['guildsync:request-community-statistics']({},r=>result=r);
 assert.ok(sqls.some(sql=>sql.includes("metadata_key = 'discord_activity_since'")));
 assert.ok(!sqls.some(sql=>sql.includes('guildsync_discord_interactions')));
 assert.equal(result.report.highlights.find(h=>h.id==='discord-posts').rows[0].value,4);
});

test('revoked approved socket is refused by current-approval hook before report queries',async()=>{
 const handlers={};let response;
 const socket={guildSyncAuthenticated:true,guildSyncAuthType:'GuildSync user',guildSyncUser:{role:'viewer',discord_user_id:'123'},on:(name,handler)=>handlers[name]=handler};
 registerCommunityStatisticsSocket(socket,{db:{execute:()=>assert.fail('must not query report')},loadBanking:()=>[],authorizeViewer:async()=>false});
 await handlers['guildsync:request-community-statistics']({},value=>response=value);assert.equal(response.ok,false);
});

test('Discord activity uses inclusive rolling 30 days and expires without new activity',()=>{
 const now=4000000, cutoff=now-30*86400;
 const activity=[{discord_id:'1',username:'Boundary',activity_type:'post',activity_count:2,activity_timestamp:cutoff},{discord_id:'2',username:'Old',activity_type:'post',activity_count:20,activity_timestamp:cutoff-1},{discord_id:'3',username:'Future',activity_type:'reaction',activity_count:30,activity_timestamp:now+1},{discord_id:'1',username:'Boundary',activity_type:'reaction',activity_count:1,activity_timestamp:now}];
 const report=buildCommunityStatistics({now,activity});
 assert.deepEqual(report.highlights.find(h=>h.id==='discord-busiest').rows.map(r=>[r.name,r.value]),[['Boundary',3]]);
 assert.equal(report.overview.find(r=>r.label==='Discord activity (last 30 days)').value,3);
 assert.match(report.highlights.find(h=>h.id==='discord-posts').description,/30 days/);
 assert.equal(buildCommunityStatistics({now:now+30*86400+2,activity}).highlights.find(h=>h.id==='discord-busiest').rows.length,0);
});

test('activity rankings use the current server nickname and fall back to the recorded name',()=>{
 const now=Math.floor(Date.now()/1000);
 const report=buildCommunityStatistics({now,discordMembers:[{discord_id:'1',username:'greenbean',global_name:'GreenBean',server_nickname:'GreenBeanYuk(she/her)'},{discord_id:'2',username:'renamed',global_name:'Renamed',server_nickname:''}],activity:[
  {discord_id:'1',username:'GreenBean',activity_type:'reaction',activity_count:5,activity_timestamp:now},
  {discord_id:'2',username:'Old name',activity_type:'reaction',activity_count:3,activity_timestamp:now},
  {discord_id:'3',username:'Gone member',activity_type:'reaction',activity_count:1,activity_timestamp:now}
 ]});
 assert.deepEqual(report.highlights.find(h=>h.id==='discord-reactions').rows.map(r=>r.name),['GreenBeanYuk(she/her)','Renamed','Gone member']);
});
test('Discord join rankings use the current server nickname and fall back to the recorded username',()=>{
 const report=buildCommunityStatistics({discordMembers:[{discord_id:'1',username:'greenbean',global_name:'GreenBean',server_nickname:'GreenBeanYuk(she/her)'},{discord_id:'2',username:'orchid',global_name:'Orchid!',server_nickname:''}],discordHistory:[
  {discord_id:'1',username:'Old reach',event_type:'joined_server',source:'live_event'},
  {discord_id:'2',username:'orchid',event_type:'joined_server',source:'live_event'},
  {discord_id:'3',username:'Former member',event_type:'joined_server',source:'live_event'}
 ]});
 const rows=report.highlights.find(h=>h.id==='discord-joins').rows;
 assert.deepEqual(Object.fromEntries(rows.map(r=>[r.name,r.value])),{'GreenBeanYuk(she/her)':1,'Orchid!':1,'Former member':1});
});
test('activity SQL bounds original event timestamps without deleting history',async()=>{
 const handlers={},calls=[];const now=4000000;
 const socket={on:(e,h)=>handlers[e]=h,guildSyncAuthenticated:true,guildSyncUser:{role:'viewer'}};
 registerCommunityStatisticsSocket(socket,{db:{execute:async(...args)=>{calls.push(args);return [[]];}},loadBanking:async()=>[],now:()=>now});
 let result;await handlers['guildsync:request-community-statistics']({},r=>result=r);
 assert.equal(result.ok,true);const query=calls.find(([sql])=>sql.includes('FROM guildsync_discord_activity'));
 assert.match(query[0],/recorded_at >= FROM_UNIXTIME\(\?\)/);assert.match(query[0],/recorded_at <= FROM_UNIXTIME\(\?\)/);assert.deepEqual(query[1],[now-30*86400,now]);
  assert.ok(!calls.some(([sql])=>/DELETE|UPDATE/i.test(sql)));
});

test('one trader fetch covers the 30-day item window and the current 50/50 raffle',async()=>{
 const handlers={},calls=[];let time=2000000;
 const socket={on:(e,h)=>handlers[e]=h,guildSyncAuthenticated:true,guildSyncUser:{role:'viewer'}};
 registerCommunityStatisticsSocket(socket,{db:{execute:async(...args)=>{calls.push(args);return args[1]?.[0]==='eso_guild_id'?[[{value:'761817'}]]:[[]];}},loadBanking:async()=>[],now:()=>time});
 let result;await handlers['guildsync:request-community-statistics']({},r=>result=r);
 const query=()=>calls.filter(([sql])=>sql.includes('FROM guildsync_trader_entries')).at(-1);
 // A 50/50 raffle can span four to six weeks and the item card looks back 30 days, so
 // the fetch reaches back to whichever starts first.
 const expectedStart=Math.min(time-30*86400,buyerRaffleWindow(time).salesStart);
 assert.deepEqual(query()[1].slice(0,2),[expectedStart,time]);
 assert.equal(query()[1].at(-1),'761817','the fetch is scoped to the bound guild');
 assert.ok(query()[1][0]<=buyerRaffleWindow(time).salesStart,'the raffle start is always fetched');
 assert.match(query()[0],/buyer/);
 assert.ok(!calls.some(([sql])=>sql.includes('event_timestamp >=')),'the per-card windows are applied in the builder');
 time+=86400;await handlers['guildsync:request-community-statistics']({},r=>result=r);
 assert.deepEqual(query()[1].slice(0,2),[Math.min(time-30*86400,buyerRaffleWindow(time).salesStart),time]);
});


test('the bonus card reports current-raffle bonus tickets and participation',()=>{
 const end=30000000,start=end-336*3600;
 const banking=[
  {displayName:'Alice',type:'biweekly',time:end-300*3600,purchasedTickets:10,amount:5001},
  {displayName:'Bob',type:'biweekly',time:end-200*3600,purchasedTickets:10,amount:5001},
  {displayName:'Manual',type:'biweekly',time:end-100*3600,purchasedTickets:50,amount:5001,dataSource:'ManualBiweeklyTicket'}
 ];
 const tiers=[{hours:120,percent:20},{hours:120,percent:10},{hours:72,percent:5},{hours:24,percent:0}];
 const report=buildCommunityStatistics({now:end-100,windows:[{type:'biweekly',salesStart:start,salesEnd:end}],banking,
  bonusPolicies:[{type:'biweekly',effectiveFrom:0,enabled:true,tiers}]});
 const card=report.highlights.find(h=>h.id==='raffle-bonus');
 assert.equal(card.title,'Bonus Tickets Awarded (current raffles)');
 assert.equal(card.unit,'bonus tickets');
 assert.deepEqual(card.rows.map(r=>[r.name,r.value]),[['Bi-Weekly',3]]);
 assert.match(card.rows[0].detail,/2 of 2 buyers earned bonus tickets/);
 assert.equal(card.rows[0].enabled,true);
 assert.equal(card.periodKey,'raffles:biweekly:30000000');
 const overview=Object.fromEntries(report.overview.map(item=>[item.label,item.value]));
 assert.equal(overview['Bi-Weekly tickets sold (incl. bonus)'],73);
});

test('the bonus card marks a current raffle whose bonus tickets are turned off',()=>{
 const end=30000000,start=end-336*3600;
 const banking=[{displayName:'Alice',type:'biweekly',time:end-300*3600,purchasedTickets:10,amount:5001}];
 const tiers=[{hours:120,percent:20},{hours:120,percent:10},{hours:72,percent:5},{hours:24,percent:0}];
 const report=buildCommunityStatistics({now:end-100,windows:[{type:'biweekly',salesStart:start,salesEnd:end}],banking,
  bonusPolicies:[{type:'biweekly',effectiveFrom:0,enabled:false,tiers}]});
 const row=report.highlights.find(h=>h.id==='raffle-bonus').rows[0];
 assert.equal(row.enabled,false);
 assert.equal(row.value,0);
 const overview=Object.fromEntries(report.overview.map(item=>[item.label,item.value]));
 assert.equal(overview['Bi-Weekly tickets sold'],10);
 assert.ok(!('Bi-Weekly bonus tickets' in overview));
});

test('the overview counts guild members linked to a Discord account',()=>{
 const roster=['@Alice','Bob','Carol','Dana'].map(account_name=>({account_name,in_roster:1}));
 const report=buildCommunityStatistics({roster,memberLinks:[
  {eso_account_name:'alice',discord_user_id:'1',link_status:'linked'},
  {eso_account_name:'Carol',discord_user_id:'2',link_status:'linked'},
  {eso_account_name:'Bob',discord_user_id:'3',link_status:'candidate'},
  {eso_account_name:'Zed',discord_user_id:'4',link_status:'linked'}
 ]});
 const overview=Object.fromEntries(report.overview.map(item=>[item.label,item.value]));
 assert.equal(overview['Guild members linked to Discord'],2);
 assert.equal(overview['Guild members on Discord'],'50%');
});

test('without a roster the overview leaves out the Discord coverage lines',()=>{
 const report=buildCommunityStatistics({memberLinks:[{eso_account_name:'Alice',discord_user_id:'1',link_status:'linked'}]});
 const labels=report.overview.map(item=>item.label);
 assert.ok(!labels.some(label=>label.startsWith('Guild members linked')||label.startsWith('Guild members on Discord')));
});

test('the trader fetch is limited to this installation ESO guild',async()=>{
 const handlers={},calls=[];
 const socket={on:(e,h)=>handlers[e]=h,guildSyncAuthenticated:true,guildSyncUser:{role:'viewer'}};
 const db={execute:async(sql,args)=>{calls.push([sql,args]);return args?.at(-1)==='eso_guild_id'?[[{value:'761817'}]]:[[]];}};
 registerCommunityStatisticsSocket(socket,{db,loadBanking:async()=>[],now:()=>2000000});
 await new Promise(resolve=>handlers['guildsync:request-community-statistics']({},resolve));
 const query=calls.find(([sql])=>sql.includes('FROM guildsync_trader_entries'));
 assert.ok(query[0].includes('AND guild_id = ?'));
 assert.equal(query[1].at(-1),'761817');
});

test('a demoted socket loses trader gold on its next refresh',async()=>{
 const handlers={};let role='user';
 const socket={on:(e,h)=>handlers[e]=h,guildSyncAuthenticated:true,guildSyncUser:{role:'user',discord_user_id:'1'}};
 registerCommunityStatisticsSocket(socket,{db:{execute:async()=>[[]]},loadBanking:async()=>[],authorizeViewer:async()=>role,now:()=>2000000});
 const ask=()=>new Promise(resolve=>handlers['guildsync:request-community-statistics']({},resolve));
 const card=result=>result.report.highlights.find(h=>h.id==='trader-sales');
 assert.equal(card(await ask()).hideValue,undefined,'the stored user role keeps gold');
 role='viewer';
 assert.equal(card(await ask()).hideValue,true,'the freshly-read viewer role withholds it');
 role=false;
 assert.equal((await ask()).ok,false,'a revoked approval is refused');
});

test('the Discord bot reads the viewer-safe report and never receives gold',async()=>{
 const handlers={};const now=2000000;
 const socket={on:(e,h)=>handlers[e]=h,guildSyncAuthenticated:true,guildSyncAuthType:'discord-bot',guildSyncBot:{guild_id:'761817'}};
 const db={execute:async(sql)=>sql.includes('FROM guildsync_trader_entries')
  ?[[{seller:'Alice',buyer:'Bob',quantity:1,price:500,net:400,event_timestamp:now-100}]]
  :[[]]};
 registerCommunityStatisticsSocket(socket,{db,loadBanking:async()=>[],now:()=>now});
 let result;await handlers['guildsync:request-community-statistics']({timeZone:'America/New_York'},value=>result=value);
 assert.equal(result.ok,true);
 const trader=result.report.highlights.filter(h=>h.id.startsWith('trader-'));
 assert.equal(trader.length,5);
 // Both item cards are quantity-only; the three gold cards must withhold their amounts.
 const itemCards=new Set(['trader-items','trader-top-items']);
 const goldCards=trader.filter(h=>!itemCards.has(h.id));
 assert.equal(goldCards.length,3);
 assert.ok(goldCards.every(h=>h.hideValue===true),'the bot never receives amounts');
 assert.ok(goldCards.every(h=>h.rows.every(row=>!('value' in row))));
});

test('two refreshes inside one snapshot window reuse the trader rows',async()=>{
 const handlers={},calls=[];let time=2000000;
 const socket={on:(e,h)=>handlers[e]=h,guildSyncAuthenticated:true,guildSyncUser:{role:'viewer'}};
 const db={execute:async(sql,args)=>{calls.push([sql,args]);return args?.at(-1)==='eso_guild_id'?[[{value:'761817'}]]:[[]];}};
 registerCommunityStatisticsSocket(socket,{db,loadBanking:async()=>[],now:()=>time});
 const ask=()=>new Promise(resolve=>handlers['guildsync:request-community-statistics']({},resolve));
 await ask();time+=60;await ask();
 assert.equal(calls.filter(([sql])=>sql.includes('FROM guildsync_trader_entries')).length,1);
 time+=300;await ask();
 assert.equal(calls.filter(([sql])=>sql.includes('FROM guildsync_trader_entries')).length,2);
});

test('the trader cards fail closed when the guild binding cannot be read',async()=>{
 const ask=async db=>{
  const handlers={},calls=[];
  const socket={on:(e,h)=>handlers[e]=h,guildSyncAuthenticated:true,guildSyncUser:{role:'admin'}};
  registerCommunityStatisticsSocket(socket,{db:{execute:async(sql,args)=>{calls.push(sql);return db(sql,args);}},loadBanking:async()=>[],now:()=>2000000});
  let result;await handlers['guildsync:request-community-statistics']({},value=>result=value);
  return {result,calls};
 };
 const broken=await ask(async sql=>{if(sql.includes('eso_guild_id'))throw new Error('settings table unavailable');return [[]];});
 assert.equal(broken.result.ok,true,'the rest of the report still loads');
 assert.equal(broken.result.report.traderScoped,false);
 assert.ok(!broken.calls.some(sql=>sql.includes('FROM guildsync_trader_entries')),'an unreadable binding reads no sales');
 const brokenCards=broken.result.report.highlights.filter(h=>h.id.startsWith('trader-'));
 assert.ok(brokenCards.every(h=>h.rows.length===0));
 assert.ok(broken.result.report.highlights.find(h=>h.id==='trader-sales').description.includes('not bound to one ESO guild'));
 // A database with no binding at all, or a malformed one, behaves the same way.
 for(const value of [undefined,'','abc','0']){
  const unbound=await ask(async sql=>sql.includes('eso_guild_id')?[value===undefined?[]:[{value}]]:[[]]);
  assert.equal(unbound.result.report.traderScoped,false);
  assert.ok(!unbound.calls.some(sql=>sql.includes('FROM guildsync_trader_entries')));
 }
});
