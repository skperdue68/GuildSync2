import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMoveReviewRequests,removeMoveReviewRequests} from './sheets-move-review.js';
const entry={eventId:'new',type:'biweekly',ticketAmount:10,bonusTickets:2,totalTickets:12};
const own=id=>({booleanRule:{condition:{type:'CUSTOM_FORMULA',values:[{userEnteredValue:`=AND(TRUE,N("GuildSync move review:${id}")=0)`}]},format:{backgroundColor:{red:1}}}});
const unrelated={booleanRule:{condition:{type:'CUSTOM_FORMULA',values:[{userEnteredValue:'=G5>5'}]},format:{textFormat:{bold:true}}}};
test('removes exact owned old and replacement rules in descending order across sheets, preserving unrelated rules',()=>{
 const info={sheets:[{properties:{sheetId:1},conditionalFormats:[unrelated,own('old'),own('new'),own('old-extra')]},{properties:{sheetId:2},conditionalFormats:[own('old'),unrelated]}]};
 const before=structuredClone(info);
 const requests=buildMoveReviewRequests(info,{originalEventId:'old',replacement:entry,sheetId:2});
 assert.deepEqual(info,before);
 assert.deepEqual(requests.slice(0,-1),[{deleteConditionalFormatRule:{sheetId:1,index:2}},{deleteConditionalFormatRule:{sheetId:1,index:1}},{deleteConditionalFormatRule:{sheetId:2,index:0}}]);
 const add=requests.at(-1).addConditionalFormatRule;
 assert.equal(add.index,0);assert.deepEqual(add.rule.ranges,[{sheetId:2,startRowIndex:4,endRowIndex:254,startColumnIndex:4,endColumnIndex:6}]);
 assert.deepEqual(Object.keys(add.rule.booleanRule.format),['backgroundColor']);
 assert.match(add.rule.booleanRule.condition.values[0].userEnteredValue,/ABS\(N\(\$G5\)\+N\(\$H5\)-12\)>1E-6/);
});
test('quotes in event IDs and ownership markers are escaped as spreadsheet strings',()=>{
 const replacement={...entry,eventId:'new"quoted'};
 const requests=buildMoveReviewRequests({sheets:[{properties:{sheetId:2},conditionalFormats:[own('old"quoted')]}]},{originalEventId:'old"quoted',replacement,sheetId:2});
 // An unescaped marker is unrelated; only the exact correctly escaped token belongs to us.
 assert.equal(requests.length,1);
 const formula=requests[0].addConditionalFormatRule.rule.booleanRule.condition.values[0].userEnteredValue;
 assert.ok(formula.includes('TO_TEXT($D5)="new""quoted"'));assert.ok(formula.includes('N("GuildSync move review:new""quoted")=0'));assert.ok(formula.includes('IFERROR('));
});
test('expected counts prefer finite total then nonnegative base and bonus, excluding manual bonus',()=>{
 for(const [replacement,expected] of [
  [{...entry,totalTickets:7},7], [{...entry,totalTickets:NaN},12],
  [{...entry,totalTickets:undefined,dataSource:'Manual Officer'},10],
  [{...entry,totalTickets:undefined,ticketAmount:3,bonusTickets:-2},3],
  [{...entry,totalTickets:-5},0],
 ]){
  const formula=buildMoveReviewRequests({}, {replacement,sheetId:2})[0].addConditionalFormatRule.rule.booleanRule.condition.values[0].userEnteredValue;
  assert.ok(formula.includes(`N($H5)-${expected})`),formula);
 }
});
test('Other, donation, inactive and missing destination only remove owned rules',()=>{
 for(const options of [{replacement:{...entry,type:'other'},sheetId:2},{replacement:{...entry,ticketAmount:0},sheetId:2},{replacement:entry,sheetId:2,active:false},{replacement:entry}]){
  const requests=buildMoveReviewRequests({sheets:[{properties:{sheetId:1},conditionalFormats:[own('old'),unrelated]}]},{originalEventId:'old',...options});
  assert.deepEqual(requests,[{deleteConditionalFormatRule:{sheetId:1,index:0}}]);
 }
});
test('escaped owned marker is removed while a similar marker and non-formula conditions survive',()=>{
 const escaped=own('old""quoted');
 const similar=own('old""quoted-extra');
 const nonFormula=structuredClone(escaped);nonFormula.booleanRule.condition.type='TEXT_CONTAINS';
 const info={sheets:[{properties:{sheetId:4},conditionalFormats:[escaped,similar,nonFormula]}]};
 const requests=buildMoveReviewRequests(info,{originalEventId:'old"quoted',active:false});
 assert.deepEqual(requests,[{deleteConditionalFormatRule:{sheetId:4,index:0}}]);
});

test('archive cleanup removes all exact owned markers with escaped IDs across sheets, preserving unrelated rules and input metadata',()=>{
 const notOwned=[
  unrelated,
  {booleanRule:{condition:{type:'TEXT_CONTAINS',values:[{userEnteredValue:'N("GuildSync move review:id")'}]}}},
  {booleanRule:{condition:{type:'CUSTOM_FORMULA',values:[{userEnteredValue:'=N("Other GuildSync move review:id")=0'}]}}},
  {booleanRule:{condition:{type:'CUSTOM_FORMULA',values:[{userEnteredValue:'=MYN("GuildSync move review:id")=0'}]}}},
  {booleanRule:{condition:{type:'CUSTOM_FORMULA',values:[{userEnteredValue:'="N(""GuildSync move review:id"")"'}]}}},
  own('unescaped"id')
 ];
 const info={sheets:[{properties:{sheetId:7},conditionalFormats:[own('one'),...notOwned,own('escaped""id')]},{properties:{sheetId:0},conditionalFormats:[unrelated,own('arbitrary'),own('')]},{properties:{sheetId:8}}]};
 const before=structuredClone(info);
 assert.deepEqual(removeMoveReviewRequests(info),[
  {deleteConditionalFormatRule:{sheetId:7,index:7}},
  {deleteConditionalFormatRule:{sheetId:7,index:0}},
  {deleteConditionalFormatRule:{sheetId:0,index:2}},
  {deleteConditionalFormatRule:{sheetId:0,index:1}}
 ]);
 assert.deepEqual(info,before);assert.deepEqual(removeMoveReviewRequests({}),[]);
});
