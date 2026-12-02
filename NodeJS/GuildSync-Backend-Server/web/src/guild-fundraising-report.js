const escape=value=>String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const list=value=>Array.isArray(value)?value:[];
// A missing cell arrives as null or '', which Number() would turn into 0.
const hasValue=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value));
const gold=value=>hasValue(value)?Number(value).toLocaleString():'—';
const totalLabel=value=>hasValue(value)?`${Number(value).toLocaleString()} gold`:'No total recorded';
const count=(value,singular,plural=`${singular}s`)=>{const n=Number(value)||0;return `${n.toLocaleString()} ${n===1?singular:plural}`;};
// Event dates are calendar dates, so they are formatted in UTC; rendering them in the
// viewer's zone would show the day before for anyone west of Greenwich.
const dateLabel=value=>{
 const match=String(value??'').match(/^(\d{4})-(\d{2})-(\d{2})$/);
 if(!match)return String(value??'');
 const parsed=new Date(Date.UTC(Number(match[1]),Number(match[2])-1,Number(match[3])));
 return Number.isNaN(parsed.getTime())?String(value):parsed.toLocaleDateString(undefined,{timeZone:'UTC',year:'numeric',month:'short',day:'numeric'});
};
const stamp=value=>{
 if(!value)return '';
 const parsed=new Date(value);
 return Number.isNaN(parsed.getTime())?String(value):parsed.toLocaleString(undefined,{timeZoneName:'short'});
};

function auctionEvent(event){
 const lots=list(event.rows);
 return `<li class="fundraising-event"><details>
  <summary><span class="fundraising-date">${escape(dateLabel(event.date))}</span><span class="fundraising-total">${escape(totalLabel(event.totalGold))}</span><span class="fundraising-count">${escape(count(lots.length,'lot'))}</span></summary>
  ${lots.length?`<div class="fundraising-table-wrap"><table class="fundraising-table"><thead><tr><th>Lot</th><th>Donated by</th><th>Winner</th><th>Bid</th><th>Paid</th></tr></thead><tbody>${lots.map(lot=>`<tr><td>${escape(lot.title||lot.lot||'—')}</td><td>${escape(lot.donatedBy||'—')}</td><td>${escape(lot.winner||'No winner')}</td><td>${escape(gold(lot.bid))}</td><td>${escape(lot.paid||'—')}</td></tr>`).join('')}</tbody></table></div>`:'<p class="community-empty">No lots are recorded on this auction\'s tab.</p>'}
 </details></li>`;
}

function fftgEvent(event){
 const players=list(event.rows);
 return `<li class="fundraising-event"><details>
  <summary><span class="fundraising-date">${escape(dateLabel(event.date))}</span><span class="fundraising-total">${escape(totalLabel(event.totalGold))}</span><span class="fundraising-count">${escape(count(players.length,'angler'))}</span></summary>
  ${event.pricePerFish?`<p class="fundraising-price">Fish priced at ${escape(event.pricePerFish)} each.</p>`:''}
  ${players.length?`<div class="fundraising-table-wrap"><table class="fundraising-table"><thead><tr><th>Angler</th><th>Fish</th><th>Donation</th><th>Fish sales</th></tr></thead><tbody>${players.map(player=>`<tr><td>${escape(player.name||'Unknown angler')}</td><td>${escape(gold(player.totalFish))}</td><td>${escape(gold(player.donation))}</td><td>${escape(gold(player.salesTotal))}</td></tr>`).join('')}</tbody></table></div>`:'<p class="community-empty">No anglers are recorded on this event\'s tab.</p>'}
 </details></li>`;
}

function source(title,note,events,renderEvent,empty){
 return `<section class="fundraising-source"><h4>${escape(title)}</h4><p class="fundraising-note">${escape(note)}</p>
  ${events.length?`<ul class="fundraising-events">${events.map(renderEvent).join('')}</ul>`:`<p class="community-empty">${escape(empty)}</p>`}</section>`;
}

function periodRow(label,value,note){
 return `<li class="fundraising-event fundraising-period"><span class="fundraising-date">${escape(label)}</span>${note?`<span class="fundraising-count">${escape(note)}</span>`:''}<span class="fundraising-total">${escape(totalLabel(value))}</span></li>`;
}

function independentStream(title,note,items,renderItem,empty,error){
 return `<section class="fundraising-source"><h4>${escape(title)}</h4><p class="fundraising-note">${escape(note)}</p>
  ${error?`<p class="community-empty">${escape(error)}</p>`:items.length?`<ul class="fundraising-events">${items.map(renderItem).join('')}</ul>`:`<p class="community-empty">${escape(empty)}</p>`}</section>`;
}

export function renderGuildFundraising(report){
 if(!report)return '<p>Open this section to load guild fundraising.</p>';
 const auction=report.sources?.auction||{events:[],totalGold:0};
 const fftg=report.sources?.fftg||{events:[],totalGold:0};
 const traderTax=report.traderTax||{weeks:[],totalGold:0};
 const raffle=report.raffle||{raffles:[],totalGold:0};
 const auctionEvents=list(auction.events);
 const fftgEvents=list(fftg.events);
 const weeks=list(traderTax.weeks);
 const raffles=list(raffle.raffles);
 const completed=raffles.filter(item=>!item.inProgress);
 return `<dl class="community-overview">
  <div><dt>Auction</dt><dd>${escape(gold(auction.totalGold))}</dd><small>${escape(count(auctionEvents.length,'auction'))}</small></div>
  <div><dt>FFTG</dt><dd>${escape(gold(fftg.totalGold))}</dd><small>${escape(count(fftgEvents.length,'event'))}</small></div>
  <div><dt>Trader taxes</dt><dd>${escape(gold(traderTax.totalGold))}</dd><small>${escape(count(weeks.length,'week'))}</small></div>
  <div><dt>Raffle</dt><dd>${escape(gold(raffle.totalGold))}</dd><small>${escape(count(completed.length,'raffle'))}</small></div>
 </dl>
 <div class="fundraising-sources">
  ${source('Auction','Gold raised by each guild auction. The total comes from the sheet\'s Totals tab; open an auction for its lots.',auctionEvents,auctionEvent,'No auctions are recorded yet.')}
  ${source('Fishing For The Guild','Gold raised by each FFTG event. The total comes from the sheet\'s first tab; open an event for the anglers.',fftgEvents,fftgEvent,'No Fishing For The Guild events are recorded yet.')}
  ${independentStream('Trader taxes','Tax the guild kept on trader sales, by trader week. A trader week runs from Tuesday 15:00 Eastern to the following Tuesday 14:59:59.',weeks,week=>periodRow(`${dateLabel(week.startDate)} – ${dateLabel(week.endDate)}`,week.gold,count(week.sales,'sale')),'No taxed trader sales are recorded yet.',traderTax.error)}
  ${independentStream('Raffle','Gold collected by each biweekly raffle, listed by its draw date. The raffle still selling tickets is marked in progress; once sales close its total is final.',raffles,item=>periodRow(dateLabel(item.date),item.gold,item.inProgress?'in progress':''),'No biweekly raffles are recorded yet.',raffle.error)}
 </div>
 <div class="community-coverage">${stamp(report.lastSyncAt)?`<p>Read from Google Sheets ${escape(stamp(report.lastSyncAt))}.</p>`:'<p>These figures have not been read from Google Sheets yet.</p>'}${report.lastSyncError?`<p>The last read failed: ${escape(report.lastSyncError)}</p>`:''}</div>`;
}

export function createGuildFundraisingPanel({request,getSessionKey=()=>'default',canEdit=()=>false}){
 let report=null,loading=false,refreshing=false,fullRead=false,error='',warning='',sessionKey=getSessionKey(),generation=0;
 const wired=new WeakSet();
 const ensureSession=()=>{const key=getSessionKey();if(key!==sessionKey){sessionKey=key;generation++;report=null;loading=false;fullRead=false;error='';warning='';}return key;};
 const message=()=>loading?(fullRead?'Re-reading every tab of both Google Sheets workbooks… this can take a few minutes.':refreshing?'Reading both Google Sheets workbooks… this can take up to a minute.':'Loading guild fundraising…'):(error||warning);
 const render=()=>{ensureSession();return `<article class="report-option-card fundraising-card" data-fundraising-card><div class="report-option-copy">
  <h3><button type="button" class="report-section-toggle" data-report-toggle="fundraising" data-fundraising-toggle aria-expanded="false" aria-controls="fundraisingContent">Guild Fundraising <span aria-hidden="true">▾</span></button></h3>
  <div id="fundraisingContent" class="report-section-content" inert><div class="report-section-inner">
  <div class="community-toolbar"><p>Revenue by date from auctions, Fishing For The Guild, trader taxes and raffles. Read-only for all approved roles.</p><button type="button" class="refresh-discord-button" data-fundraising-refresh ${loading?'disabled':''}>Refresh</button>${canEdit()?`<button type="button" class="refresh-discord-button" data-fundraising-full-refresh ${loading?'disabled':''}>Re-read everything</button>`:''}</div>
  <p class="community-status" role="status" aria-live="polite" data-fundraising-status>${escape(message())}</p>
  <div data-fundraising-results aria-busy="${loading}">${renderGuildFundraising(report)}</div>
  </div></div></div></article>`;};
 const update=root=>{
  const card=root?.querySelector('[data-fundraising-card]');if(!card)return;
  const scroll=card.closest('.reports-scroll-area'),top=scroll?.scrollTop,left=scroll?.scrollLeft;
  const results=card.querySelector('[data-fundraising-results]');results.innerHTML=renderGuildFundraising(report);results.setAttribute?.('aria-busy',String(loading));
  card.querySelector('[data-fundraising-status]').textContent=message();card.querySelector('[data-fundraising-refresh]').disabled=loading;const fullButton=card.querySelector('[data-fundraising-full-refresh]');if(fullButton)fullButton.disabled=loading;
  if(scroll){scroll.scrollTop=top;scroll.scrollLeft=left;}
 };
 const load=async(root,{refresh=false,full=false}={})=>{
  if(!ensureSession()||loading)return;
  const requestGeneration=generation;loading=true;refreshing=refresh;fullRead=full;error='';warning='';update(root);
  try{
   const response=await request('guildsync:request-fundraising',{refresh,full});
   ensureSession();if(requestGeneration!==generation)return;
   if(!response?.ok)throw new Error(response?.message || 'Could not load guild fundraising. Please refresh to retry.');
   report=response.report||null;warning=String(response.warning||'');
  }catch(cause){ensureSession();if(requestGeneration===generation)error=cause?.message || 'Could not load guild fundraising. Please refresh to retry.';}
  finally{ensureSession();if(requestGeneration===generation){loading=false;refreshing=false;fullRead=false;update(root);}}
 };
 const wire=(root=document)=>{
  ensureSession();
  const card=root.querySelector('[data-fundraising-card]');if(!card||wired.has(card))return;wired.add(card);
  const toggle=card.querySelector('[data-fundraising-toggle]');
  const isOpen=()=>toggle.getAttribute('aria-expanded')==='true';
  toggle.addEventListener('click',()=>{if(isOpen())return load(root);});
  card.querySelector('[data-fundraising-refresh]').addEventListener('click',()=>load(root,{refresh:true}));card.querySelector('[data-fundraising-full-refresh]')?.addEventListener('click',()=>load(root,{refresh:true,full:true}));
  if(isOpen())return load(root);
 };
 return {render,wire,load};
}
