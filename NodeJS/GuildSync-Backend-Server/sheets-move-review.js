const markerPrefix = 'GuildSync move review:';
const quoted = value => '"' + String(value).replace(/"/g, '""') + '"';
const marker = id => `N(${quoted(markerPrefix + String(id))})`;
const finiteCount = value => value != null && String(value).trim() !== '' && Number.isFinite(Number(value));
const nonnegative = value => finiteCount(value) ? Math.max(0, Number(value)) : 0;

function ownedMarkers(rule) {
 const condition=rule.booleanRule?.condition;
 if(condition?.type!=='CUSTOM_FORMULA')return [];
 const markers=[];
 for(const value of condition.values||[]){
  // Consume string literals separately so marker text inside a quoted formula
  // string cannot claim ownership. Doubled quotes belong to the marker's ID.
  const tokens=/"(?:[^"]|"")*"|(?<![A-Za-z0-9_])N\("((?:[^"]|"")*)"\)/g;
  for(const match of String(value.userEnteredValue||'').matchAll(tokens)){
   if(match[1]===undefined)continue;
   const text=match[1].replace(/""/g,'"');
   if(text.startsWith(markerPrefix))markers.push(text);
  }
 }
 return markers;
}

function removeRules(info,accept) {
 const requests=[];
 for(const sheet of info?.sheets||[]){
  const rules=sheet.conditionalFormats||[];
  for(let index=rules.length-1;index>=0;index--){
   if(ownedMarkers(rules[index]).some(accept))requests.push({deleteConditionalFormatRule:{sheetId:sheet.properties.sheetId,index}});
  }
 }
 return requests;
}

// Archive copies retain the sheet's own formatting and unrelated rules.
export function removeMoveReviewRequests(info) {
 return removeRules(info,()=>true);
}

// An event ID condition follows its record when inputs are compacted. The rule
// stays installed when counts match so later spreadsheet formula edits can flag it.
export function buildMoveReviewRequests(info,{originalEventId,replacement,sheetId,active=true}={}) {
 const tokens=new Set([originalEventId,replacement?.eventId].filter(id=>id!=null).map(id=>markerPrefix+String(id)));
 const requests=removeRules(info,text=>tokens.has(text));
 if(!active||sheetId==null||replacement?.eventId==null||!['biweekly','monthly'].includes(replacement.type)||!(Number(replacement.ticketAmount)>0))return requests;
 const expected=finiteCount(replacement.totalTickets)?nonnegative(replacement.totalTickets):
  nonnegative(replacement.ticketAmount)+(/^manual/i.test(String(replacement.dataSource||''))?0:nonnegative(replacement.bonusTickets));
 const formula=`=AND(TO_TEXT($D5)=${quoted(replacement.eventId)},IFERROR(ABS(N($G5)+N($H5)-${expected})>1E-6,TRUE),${marker(replacement.eventId)}=0)`;
 requests.push({addConditionalFormatRule:{index:0,rule:{
  ranges:[{sheetId,startRowIndex:4,endRowIndex:254,startColumnIndex:4,endColumnIndex:6}],
  booleanRule:{condition:{type:'CUSTOM_FORMULA',values:[{userEnteredValue:formula}]},format:{backgroundColor:{red:1,green:0.94,blue:0.75}}}
 }}});
 return requests;
}
