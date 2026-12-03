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

// The auction tabs end with a footer row that repeats the tab's own total. It is
// never a lot, so it is dropped on import and hidden from rows already stored.
const AUCTION_TOTAL_ROW=/^auction\s+totals?$/i;
const auctionLots=rows=>list(rows).filter(lot=>!AUCTION_TOTAL_ROW.test(String(lot?.title ?? lot?.lot ?? '').trim()));
// A fixed layout with explicit widths puts every column in the same place in
// every week's table, so stacked auctions and events line up when all are open.
const columns=widths=>`<colgroup>${widths.map(width=>`<col style="width:${width}%">`).join('')}</colgroup>`;
const AUCTION_COLUMNS=[34,17,20,15,14];
const FFTG_COLUMNS=[22,12,16,18,32];

function auctionEvent(event){
 const lots=auctionLots(event.rows);
 return `<li class="fundraising-event"><details data-fundraising-event="${escape('auction:'+(event.eventKey||event.date||''))}">
  <summary><span class="fundraising-date">${escape(dateLabel(event.date))}</span><span class="fundraising-total">${escape(totalLabel(event.totalGold))}</span><span class="fundraising-count">${escape(count(lots.length,'lot'))}</span></summary>
  ${lots.length?`<div class="fundraising-table-wrap"><table class="fundraising-table fundraising-table-fixed">${columns(AUCTION_COLUMNS)}<thead><tr><th>Lot</th><th>Donated by</th><th>Winner</th><th>Bid</th><th>Paid</th></tr></thead><tbody>${lots.map(lot=>`<tr><td>${escape(lot.title||lot.lot||'—')}</td><td>${escape(lot.donatedBy||'—')}</td><td>${escape(lot.winner||'No winner')}</td><td>${escape(gold(lot.bid))}</td><td>${escape(lot.paid||'—')}</td></tr>`).join('')}</tbody></table></div>`:'<p class="community-empty">No lots are recorded on this auction\'s tab.</p>'}
 </details></li>`;
}

function fftgEvent(event){
 const players=list(event.rows);
 return `<li class="fundraising-event"><details data-fundraising-event="${escape('fftg:'+(event.eventKey||event.date||''))}">
  <summary><span class="fundraising-date">${escape(dateLabel(event.date))}</span><span class="fundraising-total">${escape(totalLabel(event.totalGold))}</span><span class="fundraising-count">${escape(count(players.length,'angler'))}</span></summary>
  ${event.pricePerFish?`<p class="fundraising-price">Fish priced at ${escape(event.pricePerFish)} each.</p>`:''}
  ${players.length?`<div class="fundraising-table-wrap"><table class="fundraising-table fundraising-table-fixed">${columns(FFTG_COLUMNS)}<thead><tr><th>Angler</th><th>Fish</th><th>Donation</th><th>Fish sales</th><th>Other items</th></tr></thead><tbody>${players.map(player=>`<tr><td>${escape(player.name||'Unknown angler')}</td><td>${escape(gold(player.totalFish))}</td><td>${escape(gold(player.donation))}</td><td>${escape(gold(player.salesTotal))}</td><td>${player.bottles&&hasValue(player.bottles.count)?`${escape(gold(player.bottles.count))} × ${escape(gold(player.bottles.price))} = ${escape(gold(player.bottles.value))}`:'—'}</td></tr>`).join('')}</tbody></table></div>`:'<p class="community-empty">No anglers are recorded on this event\'s tab.</p>'}
 </details></li>`;
}

function source(title,note,events,renderEvent,empty,panel,coverage){
 return `<section class="fundraising-source" ${panel}><h4>${escape(title)}</h4><p class="fundraising-note">${escape(note)}</p>${coverage}
  ${events.length?`<ul class="fundraising-events">${events.map(renderEvent).join('')}</ul>`:`<p class="community-empty">${escape(empty)}</p>`}</section>`;
}

const soldAt=row=>[row.date?dateLabel(row.date):'',row.time||''].filter(Boolean).join(' ');

function traderWeek(week){
 const rows=list(week.rows);
 return `<li class="fundraising-event"><details data-fundraising-event="${escape('trader:'+(week.key||week.startDate||''))}">
  <summary><span class="fundraising-date">${escape(dateLabel(week.startDate))} – ${escape(dateLabel(week.endDate))}</span><span class="fundraising-total">${escape(totalLabel(week.gold))}</span><span class="fundraising-count">${escape(count(week.sales,'sale'))}</span></summary>
  ${rows.length?`<div class="fundraising-table-wrap"><table class="fundraising-table"><thead><tr><th>Sold</th><th>Seller</th><th>Buyer</th><th>Item</th><th>Qty</th><th>Price</th><th>Tax</th></tr></thead><tbody>${rows.map(row=>`<tr><td>${escape(soldAt(row))}</td><td>${escape(row.seller||'—')}</td><td>${escape(row.buyer||'—')}</td><td>${escape(row.item||'—')}</td><td>${escape(gold(row.quantity))}</td><td>${escape(gold(row.price))}</td><td>${escape(gold(row.tax))}</td></tr>`).join('')}</tbody></table></div>${rows.length<Number(week.sales||0)?`<p class="fundraising-note">Showing the ${escape(count(rows.length,'most recent sale'))} of ${escape(count(week.sales,'sale'))}.</p>`:''}`:'<p class="community-empty">No sale detail is stored for this week.</p>'}
 </details></li>`;
}

function rafflePeriod(item){
 const rows=list(item.rows);
 return `<li class="fundraising-event"><details data-fundraising-event="${escape('raffle:'+(item.key||item.date||''))}">
  <summary><span class="fundraising-date">${escape(dateLabel(item.date))}</span><span class="fundraising-total">${escape(totalLabel(item.gold))}</span><span class="fundraising-count">${escape(item.inProgress?'in progress':count(item.deposits??rows.length,'deposit'))}</span></summary>
  ${rows.length?`<div class="fundraising-table-wrap"><table class="fundraising-table"><thead><tr><th>Deposited</th><th>Deposited by</th><th>Gold</th><th>Tickets</th></tr></thead><tbody>${rows.map(row=>`<tr><td>${escape(soldAt(row))}</td><td>${escape(row.account||'—')}</td><td>${escape(gold(row.gold))}</td><td>${escape(gold(row.tickets))}</td></tr>`).join('')}</tbody></table></div>${rows.length<Number(item.deposits||0)?`<p class="fundraising-note">Showing the ${escape(count(rows.length,'most recent deposit'))} of ${escape(count(item.deposits,'deposit'))}.</p>`:''}`:'<p class="community-empty">No ticket deposits are recorded for this raffle.</p>'}
 </details></li>`;
}

function independentStream(title,note,items,renderItem,empty,error,panel,coverage){
 return `<section class="fundraising-source" ${panel}><h4>${escape(title)}</h4><p class="fundraising-note">${escape(note)}</p>${coverage}
  ${error?`<p class="community-empty">${escape(error)}</p>`:items.length?`<ul class="fundraising-events">${items.map(renderItem).join('')}</ul>`:`<p class="community-empty">${escape(empty)}</p>`}</section>`;
}

const FUNDRAISING_TABS=[['total','Total'],['auction','Auction'],['fftg','FFTG'],['trader','Trader taxes'],['raffle','Raffle']];
// The totals are the tab strip: Total plots all four streams together, and each
// stream's own total shows its dated breakdown instead of stacking them all.
const fundraisingPanel=(key,selected)=>`role="tabpanel" id="fundraising-panel-${key}" aria-labelledby="fundraising-tab-${key}" data-fundraising-panel="${key}"${key===selected?'':' hidden'}`;

// The Total panel is a chart of every dated record. Auctions and FFTG are in the
// millions while trader taxes and raffles are in the thousands, so a single axis
// would flatten the small streams: each axis takes two series, and the bar view
// gives the small streams their own strip.
const CHART_WIDTH=960,CHART_HEIGHT=340,CHART_LEFT=64,CHART_RIGHT=70,CHART_TOP=16,CHART_BOTTOM=38;
const CHART_SERIES=[
 {key:'auction',label:'Auction',color:'#60A5FA',axis:'left'},
 {key:'fftg',label:'FFTG',color:'#34D399',axis:'left'},
 {key:'trader',label:'Trader taxes',color:'#FBBF24',axis:'right'},
 {key:'raffle',label:'Raffle',color:'#F472B6',axis:'right'}
];
const CHART_RANGES=[['4w','4 weeks'],['12w','12 weeks'],['6m','6 months'],['all','All'],['custom','Custom…']];
const CHART_VIEWS=[['line','Line'],['pie','Pie'],['bars','Bars']];
// The window ends at the newest record rather than today, so a stalled workbook
// still shows its last twelve weeks instead of an empty frame.
const CHART_WINDOWS={'4w':28,'12w':84,'6m':183};
const chartDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value??''))?String(value):'';
const chartAxisDate=value=>dateLabel(value).replace(/,?\s*\d{4}$/,'');
const chartAmount=value=>{
 const amount=Number(value);
 if(!Number.isFinite(amount))return '';
 return amount>=1000000?`${(amount/1000000).toFixed(amount%1000000?1:0)}M`:amount>=1000?`${Math.round(amount/1000)}k`:`${Math.round(amount)}`;
};
// A five-interval axis whose labels land on readable steps: 0, 500k, 1M, …
// rather than 0, 625k, 1.3M, 1.9M, 2.5M.
const axisMax=value=>{
 if(!(value>0))return 0;
 const rough=value/5;
 const power=10**Math.floor(Math.log10(rough));
 const step=[1,2,2.5,5,10].map(multiplier=>multiplier*power).find(candidate=>candidate>=rough)||10*power;
 return step*5;
};

function chartStreams(report){
 const byKey={
  auction:list(report.sources?.auction?.events).map(event=>({date:chartDate(event.date),value:Number(event.totalGold)})),
  fftg:list(report.sources?.fftg?.events).map(event=>({date:chartDate(event.date),value:Number(event.totalGold)})),
  trader:list(report.traderTax?.weeks).map(week=>({date:chartDate(week.startDate),value:Number(week.gold)})),
  raffle:list(report.raffle?.raffles).map(item=>({date:chartDate(item.date),value:Number(item.gold)}))
 };
 return CHART_SERIES.map(series=>({
  ...series,
  points:(byKey[series.key]||[]).filter(point=>point.date&&Number.isFinite(point.value)&&point.value>0)
   .sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0)
 }));
}

// A custom range with one end left blank stays open on that side.
function chartFrame(streams,chart){
 const dates=streams.flatMap(series=>series.points.map(point=>point.date)).sort();
 if(!dates.length)return {streams,label:''};
 const newest=dates[dates.length-1];
 let from='',to='',label='';
 if(chart.range==='custom'){
  from=chartDate(chart.start);to=chartDate(chart.end);
  label=from||to?`${from?dateLabel(from):'the earliest record'} – ${to?dateLabel(to):'the latest record'}`:'Custom range';
 }else if(CHART_WINDOWS[chart.range]){
  from=new Date(Date.parse(`${newest}T00:00:00Z`)-(CHART_WINDOWS[chart.range]-1)*86400000).toISOString().slice(0,10);
  to=newest;
  label=CHART_RANGES.find(([key])=>key===chart.range)?.[1]||'';
 }else label='All recorded dates';
 const keep=point=>(!from||point.date>=from)&&(!to||point.date<=to);
 return {streams:streams.map(series=>({...series,points:series.points.filter(keep)})),label};
}

function chartControls(chart,frame){
 const chip=(kind,key,label)=>`<button type="button" class="fundraising-chart-chip" data-fundraising-${kind}="${key}" aria-pressed="${key===chart[kind]}">${escape(label)}</button>`;
 return `<div class="fundraising-chart-controls">
  <div class="fundraising-chart-group" role="group" aria-label="Time frame"><span class="fundraising-chart-label">Time frame</span>${CHART_RANGES.map(([key,label])=>chip('range',key,label)).join('')}</div>
  <div class="fundraising-chart-group" role="group" aria-label="View"><span class="fundraising-chart-label">View</span>${CHART_VIEWS.map(([key,label])=>chip('view',key,label)).join('')}</div>
  ${chart.range==='custom'?`<div class="fundraising-chart-group"><label class="fundraising-chart-label" for="fundraisingChartStart">From</label><input type="date" id="fundraisingChartStart" data-fundraising-range-start value="${escape(chart.start)}"><label class="fundraising-chart-label" for="fundraisingChartEnd">To</label><input type="date" id="fundraisingChartEnd" data-fundraising-range-end value="${escape(chart.end)}"></div>`:''}
  ${frame.label?`<p class="fundraising-chart-range">Showing ${escape(frame.label)}</p>`:''}
 </div>`;
}

const chartEmpty='<p class="community-empty">No dated revenue is recorded in this time frame.</p>';

function lineReport(frame){
 const streams=frame.streams;
 if(!streams.some(series=>series.points.length))return chartEmpty;
 const timeOf=date=>Date.parse(`${date}T00:00:00Z`);
 const times=streams.flatMap(series=>series.points.map(point=>timeOf(point.date))).filter(Number.isFinite);
 const minTime=Math.min(...times),maxTime=Math.max(...times);
 const span=maxTime-minTime||86400000;
 const plotWidth=CHART_WIDTH-CHART_LEFT-CHART_RIGHT,plotHeight=CHART_HEIGHT-CHART_TOP-CHART_BOTTOM;
 const xFor=date=>CHART_LEFT+plotWidth*((timeOf(date)-minTime)/span);
 const peak=axis=>Math.max(0,...streams.filter(series=>series.axis===axis).flatMap(series=>series.points.map(point=>point.value)));
 const maxLeft=axisMax(peak('left')),maxRight=axisMax(peak('right'));
 const yFor=(value,axis)=>{
  const max=axis==='left'?maxLeft:maxRight;
  return CHART_TOP+plotHeight*(1-(max?value/max:0));
 };
 const grid=[0,1,2,3,4,5].map(step=>{
  const y=CHART_TOP+plotHeight*step/5;
  // A frame holding only trader taxes or raffles has no left-axis range; one 0 at
  // the baseline reads better than six zero labels.
  const label=maxLeft?chartAmount(maxLeft*(1-step/5)):step===5?'0':'';
  return `<line x1="${CHART_LEFT}" y1="${y.toFixed(1)}" x2="${CHART_WIDTH-CHART_RIGHT}" y2="${y.toFixed(1)}" stroke="rgba(148,163,184,.18)" stroke-width="1"/>${label?`<text x="${CHART_LEFT-10}" y="${(y+4).toFixed(1)}" text-anchor="end" fill="#94A3B8" font-size="11">${escape(label)}</text>`:''}`;
 }).join('');
 const rightAxis=maxRight?[0,1,2,3,4,5].map(step=>{
  const y=CHART_TOP+plotHeight*step/5;
  return `<text x="${CHART_WIDTH-CHART_RIGHT+10}" y="${(y+4).toFixed(1)}" text-anchor="start" fill="#94A3B8" font-size="11">${escape(chartAmount(maxRight*(1-step/5)))}</text>`;
 }).join(''):'';
 // A short frame lands several ticks on the same day, so each date is labelled
 // once even though its gridline is still drawn.
 const labelled=new Set();
 const ticks=[0,1,2,3,4].map(step=>{
  const x=CHART_LEFT+plotWidth*step/4;
  const date=new Date(minTime+span*step/4).toISOString().slice(0,10);
  const text=chartAxisDate(date);
  const line=`<line x1="${x.toFixed(1)}" y1="${CHART_TOP}" x2="${x.toFixed(1)}" y2="${CHART_TOP+plotHeight}" stroke="rgba(148,163,184,.07)" stroke-width="1"/>`;
  if(labelled.has(text))return line;
  labelled.add(text);
  return `${line}<text x="${x.toFixed(1)}" y="${CHART_HEIGHT-16}" text-anchor="middle" fill="#94A3B8" font-size="11">${escape(text)}</text>`;
 }).join('');
 const lines=streams.map(series=>{
  if(!series.points.length)return '';
  const path=series.points.map((point,index)=>`${index?'L':'M'}${xFor(point.date).toFixed(1)},${yFor(point.value,series.axis).toFixed(1)}`).join(' ');
  // A 3px dot is a hard target, so an invisible 11px circle behind it carries the
  // tooltip; the visible dot ignores the pointer, so it looks exactly as before.
  const dots=series.points.map(point=>{
   const cx=xFor(point.date).toFixed(1),cy=yFor(point.value,series.axis).toFixed(1);
   const label=escape(`${series.label} · ${dateLabel(point.date)} — ${gold(point.value)} gold`);
   return `<circle cx="${cx}" cy="${cy}" r="11" fill="transparent" data-fundraising-hit><title>${label}</title></circle><circle cx="${cx}" cy="${cy}" r="3" fill="#0B1424" stroke="${series.color}" stroke-width="2" data-fundraising-dot pointer-events="none"/>`;
  }).join('');
  return `<path data-fundraising-series="${series.key}" d="${path}" fill="none" stroke="${series.color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>${dots}`;
 }).join('');
 const legend=streams.map(series=>`<li><span class="fundraising-chart-swatch" style="background:${series.color}"></span>${escape(series.label)} <small>${series.axis==='left'?'left':'right'}</small></li>`).join('');
 return `<p class="fundraising-note">Every dated record from the four streams in the chosen time frame, oldest on the left. Auction and FFTG use the left axis; trader taxes and raffles are about a hundred times smaller, so they use the right axis.</p>
 <ul class="fundraising-chart-legend">${legend}</ul>
 <div class="fundraising-chart-frame"><svg viewBox="0 0 ${CHART_WIDTH} ${CHART_HEIGHT}" role="img" aria-label="${escape(`Guild revenue by date: ${streams.map(series=>series.label).join(', ')}`)}">${grid}${rightAxis}${ticks}${lines}</svg></div>
 <p class="fundraising-chart-caption">Dots mark each auction, FFTG event, trader week and raffle draw; hover a dot for its exact gold. Dates are calendar dates in UTC.</p>`;
}

function pieReport(frame){
 const totals=frame.streams.map(series=>({...series,gold:series.points.reduce((sum,point)=>sum+point.value,0)}));
 const total=totals.reduce((sum,slice)=>sum+slice.gold,0);
 if(!total)return chartEmpty;
 const centreX=140,centreY=132,outer=100,inner=58;
 const point=(radius,angle)=>`${(centreX+radius*Math.cos(angle)).toFixed(2)},${(centreY+radius*Math.sin(angle)).toFixed(2)}`;
 let angle=-Math.PI/2,paths='';
 for(const slice of totals){
  if(!slice.gold)continue;
  const sweep=slice.gold/total*Math.PI*2;
  // A sliver still needs a hairline, or a 0.1% source disappears entirely.
  const visible=Math.max(sweep,0.003),end=angle+visible,large=visible>Math.PI?1:0;
  paths+=`<path d="M${point(outer,angle)} A${outer},${outer} 0 ${large} 1 ${point(outer,end)} L${point(inner,end)} A${inner},${inner} 0 ${large} 0 ${point(inner,angle)} Z" fill="${slice.color}" stroke="#0B1424" stroke-width="1"><title>${escape(`${slice.label} — ${gold(slice.gold)} gold (${(slice.gold/total*100).toFixed(2)}%)`)}</title></path>`;
  angle+=sweep;
 }
 const shares=totals.map(slice=>`<li><span class="fundraising-chart-swatch" style="background:${slice.color}"></span><span>${escape(slice.label)}</span><span class="pct">${(slice.gold/total*100).toFixed(2)}%</span><span class="gold">${escape(gold(slice.gold))}</span></li>`).join('');
 return `<p class="fundraising-note">How the selected time frame's revenue splits across the four sources. Trader taxes and raffles are thin slivers next to the workbooks, so the legend carries the exact gold and percentage.</p>
 <div class="fundraising-chart-split"><div class="fundraising-chart-frame"><svg viewBox="0 0 380 264" role="img" aria-label="Pie chart of revenue share by source">${paths}<text x="${centreX}" y="${centreY-2}" text-anchor="middle" fill="#F8FAFC" font-size="18" font-weight="700">${escape(chartAmount(total))}</text><text x="${centreX}" y="${centreY+18}" text-anchor="middle" fill="#94A3B8" font-size="11">${escape(frame.label||'All dates')}</text></svg></div><ul class="fundraising-chart-shares">${shares}</ul></div>`;
}

function barReport(frame){
 const byMonth=new Map();
 for(const series of frame.streams){
  for(const point of series.points){
   const key=point.date.slice(0,7);
   const bucket=byMonth.get(key)||{};
   bucket[series.key]=(bucket[series.key]||0)+point.value;
   byMonth.set(key,bucket);
  }
 }
 if(!byMonth.size)return chartEmpty;
 const months=[...byMonth.entries()].sort((a,b)=>a[0]<b[0]?-1:1).map(([key,values])=>({
  key,
  label:new Date(`${key}-01T00:00:00Z`).toLocaleDateString(undefined,{timeZone:'UTC',month:'short',year:'2-digit'}),
  values
 }));
 const totalOf=(month,keys)=>keys.reduce((sum,key)=>sum+(month.values[key]||0),0);
 const bigKeys=['auction','fftg'],smallKeys=['trader','raffle'];
 const maxBig=axisMax(Math.max(...months.map(month=>totalOf(month,bigKeys))));
 const maxSmall=axisMax(Math.max(...months.map(month=>totalOf(month,smallKeys))));
 const W=960,L=64,R=20,T=14,BIG_BOTTOM=212,STRIP_TOP=268,STRIP_BOTTOM=330,H=360;
 const plotWidth=W-L-R,bigHeight=BIG_BOTTOM-T,stripHeight=STRIP_BOTTOM-STRIP_TOP;
 const slot=plotWidth/months.length,barWidth=Math.min(84,slot*0.55);
 const barX=index=>L+slot*index+(slot-barWidth)/2;
 const colour=key=>CHART_SERIES.find(series=>series.key===key)?.color||'#94A3B8';
 const seriesLabel=key=>CHART_SERIES.find(series=>series.key===key)?.label||key;
 let grid='';
 for(let step=0;step<=5;step++){
  const y=T+bigHeight*step/5;
  grid+=`<line x1="${L}" y1="${y.toFixed(1)}" x2="${W-R}" y2="${y.toFixed(1)}" stroke="rgba(148,163,184,.18)" stroke-width="1"/><text x="${L-10}" y="${(y+4).toFixed(1)}" text-anchor="end" fill="#94A3B8" font-size="11">${escape(chartAmount(maxBig*(1-step/5)))}</text>`;
 }
 grid+=`<text x="${L-10}" y="${STRIP_TOP+10}" text-anchor="end" fill="#94A3B8" font-size="10">${escape(chartAmount(maxSmall))}</text><text x="${L-10}" y="${STRIP_BOTTOM+4}" text-anchor="end" fill="#94A3B8" font-size="10">0</text>`;
 let bars='';
 months.forEach((month,index)=>{
  const x=barX(index).toFixed(1);
  let base=BIG_BOTTOM;
  for(const key of bigKeys){
   const value=month.values[key]||0;
   if(!value)continue;
   const height=bigHeight*(value/maxBig);
   bars+=`<rect x="${x}" y="${(base-height).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${height.toFixed(1)}" fill="${colour(key)}" opacity=".92"><title>${escape(`${month.label} · ${seriesLabel(key)} — ${gold(value)} gold`)}</title></rect>`;
   base-=height;
  }
  bars+=`<text x="${(barX(index)+barWidth/2).toFixed(1)}" y="${(base-7).toFixed(1)}" text-anchor="middle" fill="#F8FAFC" font-size="11" font-weight="600"><title>${escape(`${month.label} total (Auction + FFTG) — ${gold(totalOf(month,bigKeys))} gold`)}</title>${escape(chartAmount(totalOf(month,bigKeys)))}</text>`;
  let stripBase=STRIP_BOTTOM;
  for(const key of smallKeys){
   const value=month.values[key]||0;
   if(!value)continue;
   const visible=Math.max(stripHeight*(value/maxSmall),1);
   bars+=`<rect x="${x}" y="${(stripBase-visible).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${visible.toFixed(1)}" fill="${colour(key)}" opacity=".92"><title>${escape(`${month.label} · ${seriesLabel(key)} — ${gold(value)} gold`)}</title></rect>`;
   stripBase-=visible;
  }
  if(months.length<=8||index%2===0)bars+=`<text x="${(barX(index)+barWidth/2).toFixed(1)}" y="${H-14}" text-anchor="middle" fill="#94A3B8" font-size="11">${escape(month.label)}</text>`;
 });
 const legend=CHART_SERIES.map(series=>`<li><span class="fundraising-chart-swatch" style="background:${series.color}"></span>${escape(series.label)}</li>`).join('');
 return `<p class="fundraising-note">Each month is one stacked bar for Auction and FFTG, the whole bar being that month's total. Trader taxes and Raffle are too small for that scale, so they have the strip underneath on their own axis. Months outside the time frame are dropped.</p>
 <ul class="fundraising-chart-legend">${legend}</ul>
 <div class="fundraising-chart-frame"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escape(`Guild revenue by month and source for ${frame.label||'all dates'}`)}">${grid}${bars}<text x="${L}" y="${STRIP_TOP-8}" fill="#94A3B8" font-size="10">Trader taxes + Raffle (own scale)</text></svg></div>
 <p class="fundraising-chart-caption">The strip below the bars is measured on its own axis; the monthly totals above the bars count Auction and FFTG only. Hover a bar for its exact gold.</p>`;
}

function revenueChart(report,chart){
 const options={
  range:CHART_RANGES.some(([key])=>key===chart?.range)?chart.range:'12w',
  view:CHART_VIEWS.some(([key])=>key===chart?.view)?chart.view:'line',
  start:chartDate(chart?.start),
  end:chartDate(chart?.end)
 };
 const frame=chartFrame(chartStreams(report),options);
 const heading=options.view==='pie'?'Share of the selected time frame':options.view==='bars'?'Revenue by month and source':'All four streams by date';
 const body=options.view==='pie'?pieReport(frame):options.view==='bars'?barReport(frame):lineReport(frame);
 return `<h4>${escape(heading)}</h4>${chartControls(options,frame)}${body}`;
}

export function renderGuildFundraising(report,activeTab='total',chart){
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
 const selected=FUNDRAISING_TABS.some(([key])=>key===activeTab)?activeTab:'total';
 // Each stream names where it came from. Only the two workbooks are read from
 // Google Sheets; trader taxes and raffles are the guild's own stored records, so
 // they show their newest entry instead of a sheet read they never had.
 const coverage=text=>`<p class="fundraising-coverage">${text}</p>`;
 const sheetsCoverage=coverage(stamp(report.lastSyncAt)
  ?`Read from Google Sheets ${escape(stamp(report.lastSyncAt))}.`
  :'These figures have not been read from Google Sheets yet.');
 const traderCoverage=coverage(stamp(traderTax.latestAt)
  ?`From GuildSync's own trader records; latest sale ${escape(stamp(traderTax.latestAt))}.`
  :"From GuildSync's own trader records; no sale is stored yet.");
 const raffleCoverage=coverage(stamp(raffle.latestAt)
  ?`From GuildSync's own banking records; latest deposit ${escape(stamp(raffle.latestAt))}.`
  :"From GuildSync's own banking records; no deposit is stored yet.");
 const tab=(key,label,value,note)=>`<div class="fundraising-tab" role="tab" data-fundraising-tab="${key}" id="fundraising-tab-${key}" aria-controls="fundraising-panel-${key}" aria-selected="${key===selected}" tabindex="${key===selected?0:-1}"><dt>${escape(label)}</dt><dd>${escape(value)}</dd><small>${escape(note)}</small></div>`;
 return `<dl class="community-overview" role="tablist" aria-label="Fundraising streams">
  ${tab('total','Total',gold((Number(auction.totalGold)||0)+(Number(fftg.totalGold)||0)+(Number(traderTax.totalGold)||0)+(Number(raffle.totalGold)||0)),'all four sources')}
  ${tab('auction','Auction',gold(auction.totalGold),count(auctionEvents.length,'auction'))}
  ${tab('fftg','FFTG',gold(fftg.totalGold),count(fftgEvents.length,'event'))}
  ${tab('trader','Trader taxes',gold(traderTax.totalGold),count(weeks.length,'week'))}
  ${tab('raffle','Raffle',gold(raffle.totalGold),count(completed.length,'raffle'))}
 </dl>
 <div class="fundraising-sources">
  <section class="fundraising-source" ${fundraisingPanel('total',selected)}>${revenueChart(report,chart)}</section>
  ${source('Auction','Gold raised by each guild auction. The total comes from the sheet\'s Totals tab; open an auction for its lots.',auctionEvents,auctionEvent,'No auctions are recorded yet.',fundraisingPanel('auction',selected),sheetsCoverage)}
  ${source('Fishing For The Guild','Gold raised by each FFTG event. The total comes from the sheet\'s first tab; open an event for the anglers.',fftgEvents,fftgEvent,'No Fishing For The Guild events are recorded yet.',fundraisingPanel('fftg',selected),sheetsCoverage)}
  ${independentStream('Trader taxes','Tax the guild kept on trader sales, by trader week. A trader week runs from Tuesday 15:00 Eastern to the following Tuesday 14:59:59.',weeks,traderWeek,'No taxed trader sales are recorded yet.',traderTax.error,fundraisingPanel('trader',selected),traderCoverage)}
  ${independentStream('Raffle','Gold collected by both raffles in each fourteen-day period, listed by its draw date: the bi-weekly draw plus any 50/50 deposits made in the same span. The raffle still selling tickets is marked in progress; once sales close its total is final.',raffles,rafflePeriod,'No raffles are recorded yet.',raffle.error,fundraisingPanel('raffle',selected),raffleCoverage)}
 </div>
 ${report.lastSyncError?`<div class="community-coverage"><p>The last read failed: ${escape(report.lastSyncError)}</p></div>`:''}`;
}

const defaultChart=()=>({range:'12w',view:'line',start:'',end:''});

export function createGuildFundraisingPanel({request,getSessionKey=()=>'default',canEdit=()=>false}){
 let report=null,loading=false,refreshing=false,fullRead=false,error='',warning='',activeTab='total',chart=defaultChart(),sessionKey=getSessionKey(),generation=0;
 const wired=new WeakSet();
 const ensureSession=()=>{const key=getSessionKey();if(key!==sessionKey){sessionKey=key;generation++;report=null;loading=false;fullRead=false;error='';warning='';activeTab='total';chart=defaultChart();}return key;};
 // The report carries the server time it was assembled, so the panel can always
 // show how fresh it is — including after an automatic in-place update.
 const updated=()=>stamp(report?.generatedAt)?`Updated ${stamp(report.generatedAt)}.`:'';
 const message=()=>loading?(fullRead?'Re-reading every tab of both Google Sheets workbooks… this can take a few minutes.':refreshing?'Refreshing the Totals tab and each workbook\'s newest detail tab…':'Loading guild fundraising…'):[error||warning,updated()].filter(Boolean).join(' ');
 const render=()=>{ensureSession();return `<article class="report-option-card fundraising-card" data-fundraising-card><div class="report-option-copy">
  <h3><button type="button" class="report-section-toggle" data-report-toggle="fundraising" data-fundraising-toggle aria-expanded="false" aria-controls="fundraisingContent">Guild Fundraising <span aria-hidden="true">▾</span></button></h3>
  <div id="fundraisingContent" class="report-section-content" inert><div class="report-section-inner">
  <div class="community-toolbar"><p>Revenue by date from auctions, Fishing For The Guild, trader taxes and raffles. Read-only for all approved roles.</p><button type="button" class="refresh-discord-button" data-fundraising-refresh title="Reads the Totals tab and each workbook's newest auction or FFTG tab, then reloads this report." ${loading?'disabled':''}>Refresh latest</button>${canEdit()?`<button type="button" class="refresh-discord-button" data-fundraising-full-refresh title="Re-reads every tab in both workbooks, including old auctions and events, so an edited or missed week is rebuilt." ${loading?'disabled':''}>Re-read everything</button>`:''}</div>
  <p class="fundraising-refresh-help">Refresh latest reads the Totals tab and each workbook's newest auction or FFTG tab — the one that changes week to week.${canEdit()?' Re-read everything reads every tab instead, so edits to older weeks are picked up too; it takes longer.':''}</p>
  <p class="community-status" role="status" aria-live="polite" data-fundraising-status>${escape(message())}</p>
  <div data-fundraising-results aria-busy="${loading}">${renderGuildFundraising(report,activeTab,chart)}</div>
  </div></div></div></article>`;};
 const update=root=>{
  const card=root?.querySelector('[data-fundraising-card]');if(!card)return;
  const scroll=card.closest('.reports-scroll-area'),top=scroll?.scrollTop,left=scroll?.scrollLeft;
  const results=card.querySelector('[data-fundraising-results]');
  // An in-place update must not collapse the weeks the reader has open, or every
  // data change would look like a jump: remember them by key and reopen after.
  const openEvents=new Set([...results.querySelectorAll('details[open]')].map(node=>node.getAttribute('data-fundraising-event')).filter(Boolean));
  results.innerHTML=renderGuildFundraising(report,activeTab,chart);
  if(openEvents.size)results.querySelectorAll('details[data-fundraising-event]').forEach(node=>{if(openEvents.has(node.getAttribute('data-fundraising-event')))node.open=true;});
  results.setAttribute?.('aria-busy',String(loading));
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
  // Every stream is already in the payload, so choosing a tab, a time frame or a
  // view only re-renders; the choices survive a refresh because update() uses the
  // panel's own state.
  const results=card.querySelector('[data-fundraising-results]');
  const keys=FUNDRAISING_TABS.map(([key])=>key);
  const select=key=>{if(!keys.includes(key)||key===activeTab)return;activeTab=key;update(root);results.querySelector(`[data-fundraising-tab="${key}"]`)?.focus?.();};
  const setChart=changes=>{chart={...chart,...changes};update(root);};
  results.addEventListener('click',event=>{
   const tab=event.target.closest?.('[data-fundraising-tab]');
   if(tab){select(tab.getAttribute('data-fundraising-tab'));return;}
   const range=event.target.closest?.('[data-fundraising-range]');
   if(range){setChart({range:range.getAttribute('data-fundraising-range')});return;}
   const view=event.target.closest?.('[data-fundraising-view]');
   if(view)setChart({view:view.getAttribute('data-fundraising-view')});
  });
  results.addEventListener('change',event=>{
   if(event.target.matches?.('[data-fundraising-range-start]'))setChart({start:event.target.value});
   else if(event.target.matches?.('[data-fundraising-range-end]'))setChart({end:event.target.value});
  });
  results.addEventListener('keydown',event=>{
   const tab=event.target.closest?.('[data-fundraising-tab]');if(!tab)return;
   const index=keys.indexOf(tab.getAttribute('data-fundraising-tab'));
   if(event.key==='ArrowRight'||event.key==='ArrowLeft'){event.preventDefault();select(keys[(index+(event.key==='ArrowRight'?1:keys.length-1))%keys.length]);}
   else if(event.key==='Home'||event.key==='End'){event.preventDefault();select(keys[event.key==='Home'?0:keys.length-1]);}
   else if(event.key==='Enter'||event.key===' '){event.preventDefault();select(keys[index]);}
  });
  if(isOpen())return load(root);
 };
 // The backend emits guildsync:fundraising-updated whenever it records banking,
 // trader or workbook data. Refetch quietly: no spinner, no scroll jump, and the
 // weeks the reader has open stay open.
 let quieting=false,quietTimer=null;
 const refreshInPlace=async(root=document)=>{
  const card=root.querySelector?.('[data-fundraising-card]');
  if(!card||loading||quieting||!report)return;
  if(card.querySelector('[data-fundraising-toggle]')?.getAttribute('aria-expanded')!=='true')return;
  const requestGeneration=generation;quieting=true;
  try{
   const response=await request('guildsync:request-fundraising',{refresh:false,full:false});
   ensureSession();
   if(requestGeneration!==generation||loading||!response?.ok)return;
   // The refetch worked, so a failure from an earlier manual refresh is no longer
   // what the panel is showing.
   report=response.report||report;warning=String(response.warning||'');error='';
   update(root);
  }catch{/* the last good report stays on screen */}
  finally{quieting=false;}
 };
 // A burst of writes (a banking upload touches several things at once) should cost
 // one refetch, not one per event.
 const scheduleRefresh=(root=document)=>{if(quietTimer)clearTimeout(quietTimer);quietTimer=setTimeout(()=>{quietTimer=null;void refreshInPlace(root);},600);};
 return {render,wire,load,refreshInPlace,scheduleRefresh};
}
