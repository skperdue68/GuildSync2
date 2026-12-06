import test from 'node:test';
import assert from 'node:assert/strict';
import {createSheetsExportQueuePanel} from './sheets-export-queue-panel.js';

const row = {
  spreadsheetId: 'sheet-1', eventId: '705259099', status: 'pending', uploadedBy: 'GuildSync automatic recovery',
  attempts: 3, nextAttemptAt: 1790000000, lastError: '', completedAt: '',
  accountName: '@Tobin', amount: 200000, tickets: 200, purchasedAt: 1794061800
};
const reply = exports => ({ok: true, exports});
const settle = () => new Promise(resolve => setTimeout(resolve, 10));

function fakeCard({open = false} = {}) {
  const handlers = {};
  const nodes = {
    '[data-sheets-export-results]': {innerHTML: ''},
    '[data-sheets-export-summary]': {textContent: ''},
    '[data-sheets-export-status]': {textContent: ''},
    '[data-sheets-export-refresh]': {disabled: false, addEventListener() {}},
    '[data-sheets-export-toggle]': {getAttribute: () => String(open), addEventListener() {}}
  };
  const card = {querySelector: selector => nodes[selector] ?? null, addEventListener: (type, handler) => { handlers[type] = handler; }, nodes, handlers};
  return card;
}

test('only administrators see the export queue card', () => {
  const admin = createSheetsExportQueuePanel({request: async () => reply([]), canAdmin: () => true});
  const html = admin.render();
  assert.match(html, /Google Sheets export queue/);
  assert.match(html, /Nothing is waiting to be exported\./);
  assert.match(html, /data-report-toggle="sheets-export"/);
  const viewer = createSheetsExportQueuePanel({request: async () => reply([]), canAdmin: () => false});
  assert.equal(viewer.render(), '');
});

test('loading lists waiting purchases with both administrator actions', async () => {
  const requests = [];
  const card = fakeCard();
  const panel = createSheetsExportQueuePanel({
    request: async (event, payload) => { requests.push({event, payload}); return reply([row]); },
    canAdmin: () => true
  });
  panel.wire({querySelector: () => card});
  await panel.load({querySelector: () => card});
  assert.deepEqual(requests, [{event: 'guildsync:request-sheets-export-queue', payload: {}}]);
  assert.match(card.nodes['[data-sheets-export-results]'].innerHTML, /@Tobin/);
  assert.match(card.nodes['[data-sheets-export-results]'].innerHTML, /data-sheets-export-action="stop"/);
  assert.match(card.nodes['[data-sheets-export-results]'].innerHTML, /data-sheets-export-action="retry"/);
  assert.match(card.nodes['[data-sheets-export-summary]'].textContent, /1 purchase waiting/);
  assert.equal(card.nodes['[data-sheets-export-status]'].textContent, '');
});

test('an action button posts the row and reports the result', async () => {
  const requests = [];
  const card = fakeCard();
  const panel = createSheetsExportQueuePanel({
    request: async (event, payload) => { requests.push({event, payload}); return event.includes('action') ? reply([]) : reply([row]); },
    canAdmin: () => true
  });
  panel.wire({querySelector: () => card});
  await panel.load({querySelector: () => card});
  card.handlers.click({target: {closest: () => ({dataset: {sheetsExportAction: 'stop', sheetsExportEvent: '705259099', sheetsExportSpreadsheet: 'sheet-1'}})}});
  await settle();
  assert.deepEqual(requests[1], {event: 'guildsync:sheets-export-queue-action', payload: {action: 'stop', eventId: '705259099', spreadsheetId: 'sheet-1'}});
  assert.match(card.nodes['[data-sheets-export-status]'].textContent, /Cancelled the export of transaction 705259099/);
  assert.match(card.nodes['[data-sheets-export-results]'].innerHTML, /Nothing is waiting to be exported\./);
});

test('a refused request shows the backend message instead of a queue', async () => {
  const card = fakeCard();
  const panel = createSheetsExportQueuePanel({
    request: async () => ({ok: false, message: 'Admin access is required to manage the spreadsheet export queue.'}),
    canAdmin: () => true
  });
  panel.wire({querySelector: () => card});
  await panel.load({querySelector: () => card});
  assert.equal(card.nodes['[data-sheets-export-status]'].textContent, 'Admin access is required to manage the spreadsheet export queue.');
});

test('member names are escaped before they reach the table', async () => {
  const card = fakeCard();
  const panel = createSheetsExportQueuePanel({request: async () => reply([{...row, accountName: '<img src=x onerror=alert(1)>'}]), canAdmin: () => true});
  panel.wire({querySelector: () => card});
  await panel.load({querySelector: () => card});
  assert.match(card.nodes['[data-sheets-export-results]'].innerHTML, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(card.nodes['[data-sheets-export-results]'].innerHTML, /<img src=x/);
});

test('the queue deduplicates transaction IDs and sorts numerically instead of by retry time', async () => {
  const card = fakeCard();
  const exports = ['100', '9', '10', '9', '9007199254740993', '9007199254740992'].map(eventId => ({...row,eventId,accountName:`Member-${eventId}`}));
  const panel = createSheetsExportQueuePanel({request:async()=>reply(exports),canAdmin:()=>true});
  await panel.load({querySelector:()=>card});
  const html=card.nodes['[data-sheets-export-results]'].innerHTML;
  assert.deepEqual([...html.matchAll(/Transaction (\d+)</g)].map(match=>match[1]),['9','10','100','9007199254740992','9007199254740993']);
  assert.match(card.nodes['[data-sheets-export-summary]'].textContent,/5 purchases waiting/);
  assert.match(html,/>PROCESS<\/button>/);
  assert.match(html,/>CANCEL<\/button>/);
});

for(const action of ['retry','stop']) test(`${action} preserves the Admin scroll position through pending and settled updates`,async()=>{
  const card=fakeCard();
  const scroll={scrollTop:760,scrollLeft:0,parentElement:null};
  card.parentElement=scroll;
  let html='';
  Object.defineProperty(card.nodes['[data-sheets-export-results]'],'innerHTML',{
    get:()=>html,set:value=>{html=value;scroll.scrollTop=0;}
  });
  const panel=createSheetsExportQueuePanel({request:async event=>reply(event.includes('action')&&action==='stop'?[]:[row]),canAdmin:()=>true});
  const root={querySelector:()=>card};
  panel.wire(root);await panel.load(root);
  scroll.scrollTop=760;
  card.handlers.click({target:{closest:()=>({dataset:{sheetsExportAction:action,sheetsExportEvent:row.eventId,sheetsExportSpreadsheet:row.spreadsheetId}})}});
  assert.equal(scroll.scrollTop,760,'pending update jumped');
  await settle();
  assert.equal(scroll.scrollTop,760,'settled update jumped');
});
