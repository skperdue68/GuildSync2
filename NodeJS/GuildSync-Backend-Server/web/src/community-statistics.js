const escape=value=>String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const list=value=>Array.isArray(value)?value:[];
const number=value=>typeof value==='number'&&Number.isFinite(value)?value.toLocaleString():String(value ?? '—');
const date=value=>{const parsed=new Date(value);return value&&!Number.isNaN(parsed.getTime())?parsed.toLocaleString(undefined,{timeZoneName:'short'}):'';};


const localDetail=value=>String(value ?? '').replace(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\b/g,stamp=>date(stamp)||stamp);
const requestTimeZone=()=>{try{return Intl.DateTimeFormat().resolvedOptions().timeZone||'';}catch{return '';}};
const metricUnit=(item,row)=>{
 const membership={ 'guild-joins':'joins','discord-joins':'joins','guild-leaves':'departures','discord-leaves':'departures' };
 if(item.id==='discord-busiest')return Number(row.value)===1?'post or reaction':'posts + reactions';
 const unit=membership[item.id]||item.unit;
 const singular={days:'day',joins:'join',departures:'departure',posts:'post',reactions:'reaction',items:'item','bonus tickets':'bonus ticket'};
 return Number(row.value)===1?(singular[unit]||unit):unit;
};

export function renderCommunityStatistics(report){
 if(!report)return '<p>Open this section to load community highlights.</p>';
 const overview=list(report.overview),highlights=list(report.highlights);
 // A raffle that does not award bonus tickets keeps its row out of the panel, and the card
 // disappears when no current raffle awards them. A report from an older backend carries no
 // marker, so its rows still render.
 const rowsOf=item=>item?.id==='raffle-bonus'?list(item.rows).filter(row=>row.enabled!==false):list(item.rows);
 const visibleHighlights=highlights.filter(item=>item?.id!=='raffle-bonus'||rowsOf(item).length);
 return `${overview.length?`<dl class="community-overview">${overview.map(item=>`<div><dt>${escape(item.label)}</dt><dd>${escape(number(item.value))}</dd></div>`).join('')}</dl>`:''}
 ${!overview.length&&!highlights.length?'<p>No community statistics are available yet.</p>':''}
 <div class="community-highlights">${visibleHighlights.map(item=>`<section class="community-highlight"><h4>${escape(item.title)}</h4><p>${escape(item.description)}</p>${rowsOf(item).length?`<ol>${rowsOf(item).slice(0,5).map(row=>`<li><div><span>${escape(row.name || 'Unknown member')}</span>${row.detail?`<small>${escape(localDetail(row.detail))}</small>`:''}</div>${item.hideValue?'':`<strong>${escape(number(row.value))}${item.unit?` <small>${escape(metricUnit(item,row))}</small>`:''}</strong>`}</li>`).join('')}</ol>`:`<p class="community-empty">${escape(item.emptyText || 'No records yet.')}</p>`}</section>`).join('')}</div>
 <div class="community-coverage"><p>Posts are new messages; reactions are emoji added to messages. A departure is a leave or kick. These counts are separate from button clicks or bot command use. Dates and times use your local time zone.</p>${date(report.generatedAt)?`<p>Updated ${escape(date(report.generatedAt))}</p>`:''}${list(report.notes).length?`<ul>${report.notes.map(note=>`<li>${escape(note)}</li>`).join('')}</ul>`:''}</div>`;
}

export function createCommunityStatisticsPanel({request,getSessionKey=()=>'default'}){
 let report=null,loading=false,error='',sessionKey=getSessionKey(),generation=0;
 const ensureSession=()=>{const key=getSessionKey();if(key!==sessionKey){sessionKey=key;generation++;report=null;loading=false;error='';}return key;};
 const wired=new WeakSet();
 const message=()=>loading?'Loading community highlights…':error;
 const render=()=>{ensureSession();return `<article class="report-option-card community-statistics-card" data-community-card><div class="report-option-copy">
 <h3><button type="button" class="report-section-toggle" data-report-toggle="community" data-community-toggle aria-expanded="false" aria-controls="communityStatisticsContent">Community Highlights <span aria-hidden="true">▾</span></button></h3>
 <div id="communityStatisticsContent" class="report-section-content" inert><div class="report-section-inner">
 <div class="community-toolbar"><p>Guild milestones, raffle regulars, and Discord activity. Read-only for all approved roles.</p><button type="button" class="refresh-discord-button" data-community-refresh ${loading?'disabled':''}>Refresh</button></div>
 <p class="community-status" role="status" aria-live="polite" data-community-status>${escape(message())}</p>
 <div data-community-results aria-busy="${loading}">${renderCommunityStatistics(report)}</div>
 </div></div></div></article>`;};
 const update=root=>{
  const card=root?.querySelector('[data-community-card]');if(!card)return;
  const scroll=card.closest('.reports-scroll-area'),top=scroll?.scrollTop,left=scroll?.scrollLeft;
  const results=card.querySelector('[data-community-results]');results.innerHTML=renderCommunityStatistics(report);results.setAttribute?.('aria-busy',String(loading));
  card.querySelector('[data-community-status]').textContent=message();card.querySelector('[data-community-refresh]').disabled=loading;
  if(scroll){scroll.scrollTop=top;scroll.scrollLeft=left;}
 };
 const load=async(root)=>{
  if(!ensureSession()||loading)return;
  const requestGeneration=generation;loading=true;error='';update(root);
  try{
   const response=await request('guildsync:request-community-statistics',{timeZone:requestTimeZone()});
   ensureSession();if(requestGeneration!==generation)return;
   if(!response?.ok||!response.report)throw new Error(response?.message || 'Could not load community highlights. Please refresh to retry.');
   report=response.report;
  }catch(cause){ensureSession();if(requestGeneration===generation)error=cause?.message || 'Could not load community highlights. Please refresh to retry.';}
  finally{ensureSession();if(requestGeneration===generation){loading=false;update(root);}}
 };
 const wire=(root=document)=>{
  ensureSession();
  const card=root.querySelector('[data-community-card]');if(!card||wired.has(card))return;wired.add(card);
  const toggle=card.querySelector('[data-community-toggle]');
  const isOpen=()=>toggle.getAttribute('aria-expanded')==='true';
  toggle.addEventListener('click',()=>{if(isOpen())return load(root);});
  card.querySelector('[data-community-refresh]').addEventListener('click',()=>load(root));
  // Accordion state can also be restored when returning to the Admin tab.
  if(isOpen())return load(root);
 };
 return {render,wire,load};
}
