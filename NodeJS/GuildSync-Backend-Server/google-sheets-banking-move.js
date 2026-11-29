import {buildMoveReviewRequests} from './sheets-move-review.js';
import {googleContext, sheetsRequest, coordinateSpreadsheetOperation, entryLayout, exportLog} from './google-sheets-banking-sync.js';
import {formatBonusLabel} from './bonus-format.js';

const rangeName = (tab, cells) => `'${tab.replace(/'/g, "''")}'!${cells}`;
const isFormula = value => typeof value === 'string' && value.startsWith('=');
const empty = value => value == null || String(value).trim() === '';
const valueCell = value => ({userEnteredValue: typeof value === 'number' ? {numberValue:value} : {stringValue:String(value)}});

async function raffleDrawDay(entry) {
  const {getAssociateTicketReportRaffleWindow} = await import('./guildsync-database-actions.js');
  const period = getAssociateTicketReportRaffleWindow(entry);
  if (!period) throw Error('Replacement entry has no valid raffle period.');
  const parts = new Intl.DateTimeFormat('en-US', {timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(period.raffleTime * 1000));
  const value = key => parts.find(part => part.type === key).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}
function displayedDay(value) {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(String(value || '').trim());
  if (!match) return null;
  const year = Number(match[3]) + (match[3].length === 2 ? 2000 : 0), month = Number(match[1]), day = Number(match[2]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month && date.getUTCDate() === day ? date.toISOString().slice(0,10) : null;
}

async function inputNotes(request,token,url,section,log) {
  const last = section.layout.donation ? section.layout.gold : 'H';
  const data = await request(token,url+'?includeGridData=true&ranges='+encodeURIComponent(rangeName(section.tab,`${section.layout.id}${section.layout.first}:${last}${section.layout.last}`))+'&fields=sheets(data(startRow,startColumn,rowData(values(note))))',{},log);
  const notes=[];
  for(const sheet of data.sheets||[])for(const block of sheet.data||[]) {
    (block.rowData||[]).forEach((row,index)=>{
      const at=(block.startRow||0)+index-section.layout.first+1;
      if(at<0)return;
      notes[at]||=[];
      (row.values||[]).forEach((cell,col)=>{notes[at][(block.startColumn||0)+col-section.layout.index]=cell.note||'';});
    });
  }
  return notes;
}

// Remove and insert only managed inputs in one atomic Google batch. Never delete
// rows, reset ranges, hide columns, or touch formula column G/result cells.
export async function syncBankingMoveToGoogleSheets(move, {loadEntries, log = exportLog,
  context = googleContext, request = sheetsRequest, coordinate = coordinateSpreadsheetOperation,
  raffleDay = raffleDrawDay} = {}) {
  return coordinate(async () => {
    // Load inside the same coordinator as uploads and rollover, so a second Move
    // cannot resurrect an intermediate replacement from a stale worker snapshot.
    const entries = await loadEntries();
    const replacement = entries.find(entry => String(entry.eventId) === String(move.movedEventId));
    if (!replacement) throw Error('Spreadsheet move replacement record is missing.');
    const {settings, token, url} = await context(move.spreadsheetId);
    const info = await request(token, url + '?fields=sheets(properties,conditionalFormats)', {}, log);
    const sections = [];
    for (const type of ['biweekly','monthly']) {
      const tab = type === 'biweekly' ? settings.biweeklyTab : settings.fiftyFiftyTab;
      const sheet = info.sheets?.find(item => item.properties.title === tab)?.properties;
      if (!sheet) throw Error('Worksheet not found: ' + tab);
      for (const ticketAmount of [1,0]) {
        const layout = entryLayout({type,ticketAmount});
        if (sheet.gridProperties.rowCount < layout.last || sheet.gridProperties.columnCount < (layout.donation ? layout.index + 3 : 8)) throw Error('Worksheet grid is too small for move: ' + tab);
        const last = layout.donation ? layout.gold : 'H';
        const data = await request(token, url + '/values/' + encodeURIComponent(rangeName(tab, `${layout.id}${layout.first}:${last}${layout.last}`)) + '?valueRenderOption=FORMULA', {}, log);
        sections.push({type,tab,sheet,layout,rows:data.values || []});
      }
    }
    const requests = [];
    // Move values and their notes upward inside the managed input range only.
    // Physical rows, formula column G, results, borders and formats never move.
    for (const section of sections) {
      const offsets = [0,1,2,...(section.layout.donation ? [] : [4])];
      const removed = section.rows.map((row,index) => String(row[0] ?? '') === String(move.originalEventId) ? index : -1).filter(index => index >= 0);
      if (!removed.length) continue;
      const notes = section.notes = await inputNotes(request,token,url,section,log);
      const write = (index, offset, value, note = '') => {
        const col = section.layout.index + offset;
        const cell = empty(value) ? {} : valueCell(value);
        cell.note = note;
        requests.push({updateCells:{range:{sheetId:section.sheet.sheetId,startRowIndex:section.layout.first+index-1,endRowIndex:section.layout.first+index,startColumnIndex:col,endColumnIndex:col+1},rows:[{values:[cell]}],fields:'userEnteredValue,note'}});
        section.rows[index] ||= [];
        notes[index] ||= [];
        section.rows[index][offset] = value;
        notes[index][offset] = note;
      };
      for (const index of removed) for (const offset of offsets) {
        if (!isFormula(section.rows[index][offset])) write(index,offset,'');
      }
      const safe = index => {
        const row = section.rows[index] || [];
        if (offsets.some(offset => isFormula(row[offset]))) return false;
        // Unidentified manual input or a standalone note is not ours to move.
        return !empty(row[0]) || offsets.every(offset => empty(row[offset]) && empty(notes[index]?.[offset]));
      };
      const handled = new Set();
      for (const first of removed) {
        if (handled.has(first) || !safe(first)) continue;
        let end = first;
        while (end + 1 < section.layout.last - section.layout.first + 1 && safe(end + 1)) end++;
        const survivors = [];
        for (let i=first;i<=end;i++) {
          handled.add(i);
          if (!empty(section.rows[i]?.[0])) survivors.push({values:[...(section.rows[i] || [])],notes:[...(notes[i] || [])]});
        }
        for (let i=first;i<=end;i++) {
          const row = survivors[i-first];
          for (const offset of offsets) {
            const value = row?.values[offset] ?? '', note = row?.notes[offset] ?? '';
            if ((section.rows[i]?.[offset] ?? '') !== value || (notes[i]?.[offset] ?? '') !== note) write(i,offset,value,note);
          }
        }
      }
    }
    let deferred = false;
    let reviewSheetId;
    if (['biweekly','monthly'].includes(replacement.type)) {
      const layout = entryLayout(replacement);
      const destination = sections.find(section => section.type === replacement.type && section.layout.donation === layout.donation);
      reviewSheetId = destination.sheet.sheetId;
      const data = await request(token, url + '/values/' + encodeURIComponent(rangeName(destination.tab, replacement.type === 'biweekly' ? 'R7' : 'P7')) + '?valueRenderOption=FORMATTED_VALUE', {}, log);
      deferred = displayedDay(data.values?.[0]?.[0]) !== await raffleDay(replacement);
      const alreadyPresent = destination.rows.some(row => String(row[0] ?? '') === String(move.movedEventId));
      if (!deferred && !alreadyPresent) {
        const notes = destination.notes || await inputNotes(request,token,url,destination,log);
        const index = Array.from({length:layout.last-layout.first+1},(_,i)=>i).find(i => {
          const row = destination.rows[i] || [];
          return [0,1,2,...(layout.donation ? [] : [4])].every(offset => empty(row[offset]) && empty(notes[i]?.[offset]));
        });
        if (index === undefined) throw Error('No empty destination row for spreadsheet move; original remains in place.');
        const rowIndex = layout.first + index - 1;
        let name = String(replacement.displayName || '');
        if (/^manual/i.test(String(replacement.dataSource || '')) && replacement.note) name += ` (${replacement.note})`;
        const amount = Number(replacement.amount) || 0, marker = Math.abs(Math.trunc(amount)) % 10;
        const gold = (marker === 1 || marker === 3) && amount > marker ? amount - marker : amount;
        requests.push({updateCells:{start:{sheetId:destination.sheet.sheetId,rowIndex,columnIndex:layout.index},rows:[{values:[valueCell(move.movedEventId),valueCell(name),valueCell(gold)]}],fields:'userEnteredValue'}});
        if (!layout.donation) {
          const bonus = /^manual/i.test(String(replacement.dataSource || '')) ? 0 : Math.max(0,Math.floor(Number(replacement.bonusTickets)||0));
          const cell = replacement.bonusEnabled === true ? {...valueCell(bonus),note:formatBonusLabel({percent:Number(replacement.bonusPercent)||0,tickets:bonus,total:Number(replacement.totalTickets)||0})} : {};
          requests.push({updateCells:{range:{sheetId:destination.sheet.sheetId,startRowIndex:rowIndex,endRowIndex:rowIndex+1,startColumnIndex:7,endColumnIndex:8},rows:[{values:[cell]}],fields:'userEnteredValue,note'}});
        }
      }
    }
    requests.push(...buildMoveReviewRequests(info,{originalEventId:move.originalEventId,replacement,sheetId:reviewSheetId,active:!deferred}));
    if (requests.length) await request(token, url + ':batchUpdate', {method:'POST',body:JSON.stringify({requests})}, log);
    await log(`Spreadsheet move ${move.originalEventId} -> ${move.movedEventId}: ${deferred ? 'destination period not displayed; queued for retry' : 'reconciled'}.`);
    return {enabled:true,deferred};
  });
}
