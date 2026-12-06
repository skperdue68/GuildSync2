import test from 'node:test';
import assert from 'node:assert/strict';
import { searchLogResetRequests, searchLogRestoreRequests } from './raffle-sheet-layout.js';

test('search log reset clears both blocks and leaves the header plus one bordered blank row', () => {
  const requests = searchLogResetRequests(7, 'biweekly');
  const clear = requests.find(request => request.updateCells?.range?.startRowIndex === 73);
  assert.deepEqual(clear.updateCells.range, { sheetId: 7, startRowIndex: 73, endRowIndex: 273, startColumnIndex: 14, endColumnIndex: 19 });
  assert.equal(clear.updateCells.fields, 'userEnteredValue');
  const clearBorders = requests.find(request => request.updateBorders?.range?.startRowIndex === 72);
  assert.deepEqual(clearBorders.updateBorders.range, { sheetId: 7, startRowIndex: 72, endRowIndex: 273, startColumnIndex: 14, endColumnIndex: 19 });
  assert.equal(clearBorders.updateBorders.left.style, 'NONE');
  const headers = requests.filter(request => request.updateCells?.start);
  assert.deepEqual(headers[0].updateCells.start, { sheetId: 7, rowIndex: 72, columnIndex: 14 });
  assert.deepEqual(headers[0].updateCells.rows[0].values.map(cell => cell.userEnteredValue.stringValue), ['#', '']);
  assert.deepEqual(headers[1].updateCells.start, { sheetId: 7, rowIndex: 72, columnIndex: 16 });
  assert.deepEqual(headers[1].updateCells.rows[0].values.map(cell => cell.userEnteredValue.stringValue), ['Raffle Roll', 'Name', 'Result']);
  assert.equal(headers[1].updateCells.rows[0].values[0].userEnteredFormat.textFormat.bold, true);
  const countFormat = requests.find(request => request.repeatCell);
  assert.deepEqual(countFormat.repeatCell.range, { sheetId: 7, startRowIndex: 73, endRowIndex: 273, startColumnIndex: 14, endColumnIndex: 15 });
  assert.equal(countFormat.repeatCell.cell.userEnteredFormat.horizontalAlignment, 'LEFT');
  const boxes = requests.filter(request => request.updateBorders?.range?.startRowIndex === 72 && request.updateBorders.range.endRowIndex === 74);
  assert.equal(boxes.length, 1);
  assert.deepEqual(boxes.map(box => [box.updateBorders.range.startColumnIndex, box.updateBorders.range.endColumnIndex]), [[14, 19]]);
  assert.equal(boxes[0].updateBorders.top.style, 'SOLID_MEDIUM');
  assert.equal(boxes[0].updateBorders.innerVertical.style, 'SOLID_MEDIUM');
  assert.equal(boxes[0].updateBorders.innerHorizontal.style, 'NONE');
  assert.equal(requests.length, 6);
});

test('search log restore keeps a medium box around every saved entry and caps at the last row', () => {
  const requests = searchLogRestoreRequests(8, 'monthly', [
    { address: 'M48', value: '1)' }, { address: 'O48', value: 978 }, { address: 'P48', value: 'Evainefaye' },
    { address: 'Q48', value: 'Winner' }, { address: 'O50', value: 2082 },
    { address: 'P25', value: 'Monthly winner' }, { address: 'M28', value: 'Sender' }
  ]);
  const boxes = requests.filter(request => request.updateBorders?.range?.startRowIndex === 46 && request.updateBorders.range.endRowIndex === 50);
  assert.equal(boxes.length, 1);
  assert.deepEqual(boxes.map(box => [box.updateBorders.range.startColumnIndex, box.updateBorders.range.endColumnIndex]), [[12, 17]]);
  const headers = requests.filter(request => request.updateCells?.start);
  assert.deepEqual(headers.map(header => header.updateCells.start.columnIndex), [12, 14]);
  assert.equal(requests.filter(request => request.repeatCell)[0].repeatCell.range.endColumnIndex, 13);
  assert.equal(requests.filter(request => request.repeatCell)[0].repeatCell.cell.userEnteredFormat.horizontalAlignment, 'LEFT');
  assert.ok(searchLogRestoreRequests(8, 'monthly', []).some(request => request.updateBorders?.range?.endRowIndex === 48));
  assert.ok(searchLogRestoreRequests(8, 'monthly', [{ address: 'Q247', value: 'Winner' }]).some(request => request.updateBorders?.range?.endRowIndex === 247));
});
