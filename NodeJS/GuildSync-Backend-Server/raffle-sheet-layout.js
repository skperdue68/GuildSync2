const MARKER = 'guildsync_last_rollover';

// The ticket-search log sits below each raffle table. Bi-Weekly keeps the 1),
// 2) roll count in O and the roll, lookup result and result in Q:R:S from the
// row 73 header; 50/50 uses M and O:P:Q from the row 47 header. Column P on
// Bi-Weekly and N on 50/50 stay empty between the count and the table, so each
// side gets its own medium box. Up to 200 rolls are stored; a reset leaves the
// header plus one blank bordered row.
export const SEARCH_LOG_LAYOUT = {
  biweekly: { headerRowIndex: 72, firstEntryRowIndex: 73, endRowIndex: 273, countColumnIndex: 14, columnIndex: 16 },
  monthly: { headerRowIndex: 46, firstEntryRowIndex: 47, endRowIndex: 247, countColumnIndex: 12, columnIndex: 14 }
};
const SEARCH_LOG_COUNT_HEADER = '#';
const SEARCH_LOG_HEADERS = ['Raffle Roll', 'Name', 'Result'];
const SEARCH_LOG_HEADER_FORMAT = {
  backgroundColorStyle: { rgbColor: { red: 0.2, green: 0.3216, blue: 0.4235 } },
  textFormat: { bold: true, foregroundColorStyle: { rgbColor: { red: 1, green: 1, blue: 1 } } },
  horizontalAlignment: 'CENTER',
  verticalAlignment: 'MIDDLE'
};
const SEARCH_LOG_HEADER_FIELDS = 'userEnteredValue,userEnteredFormat.backgroundColorStyle,userEnteredFormat.textFormat,userEnteredFormat.horizontalAlignment,userEnteredFormat.verticalAlignment';
const NO_BORDER = { style: 'NONE' };
const MEDIUM_BORDER = { style: 'SOLID_MEDIUM' };

function searchLogHeaderRequests(sheetId, type) {
  const layout = SEARCH_LOG_LAYOUT[type];
  const cell = text => ({ userEnteredValue: { stringValue: text }, userEnteredFormat: SEARCH_LOG_HEADER_FORMAT });
  return [
    // The blank column between the count and the table shares the header band.
    { updateCells: { start: { sheetId, rowIndex: layout.headerRowIndex, columnIndex: layout.countColumnIndex },
      rows: [{ values: [cell(SEARCH_LOG_COUNT_HEADER), cell('')] }], fields: SEARCH_LOG_HEADER_FIELDS } },
    { updateCells: { start: { sheetId, rowIndex: layout.headerRowIndex, columnIndex: layout.columnIndex },
      rows: [{ values: SEARCH_LOG_HEADERS.map(text => cell(text)) }], fields: SEARCH_LOG_HEADER_FIELDS } }
  ];
}

// "1)" roll numbers are written by the sheet script; keep them bold and left aligned.
function searchLogCountFormatRequest(sheetId, type) {
  const layout = SEARCH_LOG_LAYOUT[type];
  return { repeatCell: {
    range: { sheetId, startRowIndex: layout.firstEntryRowIndex, endRowIndex: layout.endRowIndex,
      startColumnIndex: layout.countColumnIndex, endColumnIndex: layout.countColumnIndex + 1 },
    cell: { userEnteredFormat: { textFormat: { bold: true }, horizontalAlignment: 'LEFT' } },
    fields: 'userEnteredFormat.textFormat.bold,userEnteredFormat.horizontalAlignment'
  } };
}

// One medium box around the whole log, with the medium divider between columns
// and none between rows.
export function searchLogBorderRequests(sheetId, type, lastEntryRowIndex = -1) {
  const layout = SEARCH_LOG_LAYOUT[type];
  const endRowIndex = Math.min(layout.endRowIndex, Math.max(layout.firstEntryRowIndex + 1, lastEntryRowIndex + 1));
  return [{ updateBorders: {
    range: { sheetId, startRowIndex: layout.headerRowIndex, endRowIndex,
      startColumnIndex: layout.countColumnIndex, endColumnIndex: layout.columnIndex + 3 },
    top: MEDIUM_BORDER, bottom: MEDIUM_BORDER, left: MEDIUM_BORDER, right: MEDIUM_BORDER,
    innerVertical: MEDIUM_BORDER, innerHorizontal: NO_BORDER
  } }];
}

// Clearing the whole log's borders first drops the line under an older, taller
// list; the following updateBorders redraws the boxes around the rows in use.
function searchLogClearBordersRequest(sheetId, type) {
  const layout = SEARCH_LOG_LAYOUT[type];
  return { updateBorders: {
    range: { sheetId, startRowIndex: layout.headerRowIndex, endRowIndex: layout.endRowIndex,
      startColumnIndex: layout.countColumnIndex, endColumnIndex: layout.columnIndex + 3 },
    top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER, innerVertical: NO_BORDER, innerHorizontal: NO_BORDER
  } };
}

export function searchLogResetRequests(sheetId, type) {
  const layout = SEARCH_LOG_LAYOUT[type];
  return [
    { updateCells: { range: { sheetId, startRowIndex: layout.firstEntryRowIndex, endRowIndex: layout.endRowIndex,
      startColumnIndex: layout.countColumnIndex, endColumnIndex: layout.columnIndex + 3 }, fields: 'userEnteredValue' } },
    searchLogClearBordersRequest(sheetId, type),
    ...searchLogHeaderRequests(sheetId, type),
    searchLogCountFormatRequest(sheetId, type),
    ...searchLogBorderRequests(sheetId, type)
  ];
}

// Restored entries are written by resultRequests(); this redraws the header and
// extends the boxes to the last saved entry.
export function searchLogRestoreRequests(sheetId, type, cells = []) {
  const layout = SEARCH_LOG_LAYOUT[type];
  const entry = new RegExp('^[' + (type === 'biweekly' ? 'OQRS' : 'MOPQ') + ']([0-9]+)$');
  let lastEntryRowIndex = -1;
  for (const cell of cells) {
    const match = entry.exec(String(cell?.address || ''));
    if (!match) continue;
    const rowIndex = Number(match[1]) - 1;
    if (rowIndex >= layout.firstEntryRowIndex && rowIndex < layout.endRowIndex) {
      lastEntryRowIndex = Math.max(lastEntryRowIndex, rowIndex);
    }
  }
  return [
    searchLogClearBordersRequest(sheetId, type),
    ...searchLogHeaderRequests(sheetId, type),
    searchLogCountFormatRequest(sheetId, type),
    ...searchLogBorderRequests(sheetId, type, lastEntryRowIndex)
  ];
}

export function resetRequests(sheetId, type, key, oldMetadata = []) {
  const range = (r1, r2, c1, c2) => ({ sheetId, startRowIndex: r1, endRowIndex: r2, startColumnIndex: c1, endColumnIndex: c2 });
  const requests = [
    { updateCells: { range: range(4, 254, 3, 6), fields: 'userEnteredValue' } },
    { updateCells: { range: range(4, 254, 7, 8), fields: 'userEnteredValue,note' } },
    ...(type === 'biweekly' ? [{ updateCells: { range: range(4, 254, 9, 11), fields: 'userEnteredValue,userEnteredFormat.backgroundColor,userEnteredFormat.backgroundColorStyle,userEnteredFormat.textFormat,userEnteredFormat.numberFormat,userEnteredFormat.horizontalAlignment,userEnteredFormat.verticalAlignment,userEnteredFormat.wrapStrategy,userEnteredFormat.textDirection,userEnteredFormat.textRotation,userEnteredFormat.padding,userEnteredFormat.hyperlinkDisplayType' } }] : []),
    { updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: 6, endIndex: 8 }, properties: { hiddenByUser: true }, fields: 'hiddenByUser' } },
    { updateCells: { range: type === 'biweekly' ? range(61, 70, 15, 18) : range(35, 44, 13, 16), fields: 'userEnteredValue' } },
    ...(type === 'biweekly'
      ? [
          { updateCells: { range: range(2, 4, 17, 18), fields: 'userEnteredValue' } },
          { updateCells: { range: range(27, 28, 17, 18), fields: 'userEnteredValue' } }, // R28 search, not its R29 formula.
          { updateCells: { range: range(32, 52, 16, 17), fields: 'userEnteredValue' } }
        ]
      : [
          { updateCells: { range: range(2, 4, 15, 16), fields: 'userEnteredValue' } },
          { updateCells: { range: range(24, 25, 15, 16), fields: 'userEnteredValue' } },
          { updateCells: { range: range(27, 28, 12, 13), fields: 'userEnteredValue' } }, // M28 is the merged sent-by field's value anchor.
          { updateCells: { range: range(30, 31, 15, 16), fields: 'userEnteredValue' } } // P31 search, not its P32 formula.
        ]),
    ...oldMetadata.map(metadata => ({ deleteDeveloperMetadata: { dataFilter: { developerMetadataLookup: { metadataId: metadata.metadataId } } } })),
    { createDeveloperMetadata: { developerMetadata: { metadataKey: MARKER, metadataValue: key, visibility: 'DOCUMENT', location: { sheetId } } } }
  ];
  return requests;
}

export function drawDateRequest(sheetId, type, drawTime) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(drawTime * 1000));
  const value = kind => Number(parts.find(part => part.type === kind).value);
  const serial = Date.UTC(value('year'), value('month') - 1, value('day')) / 86400000 + 25569;
  const column = type === 'biweekly' ? 17 : 15;
  return { updateCells: { range: { sheetId, startRowIndex: 6, endRowIndex: 7, startColumnIndex: column, endColumnIndex: column + 1 },
    rows: [{ values: [{ userEnteredValue: { numberValue: serial }, userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'mm/dd/yy' } } }] }],
    fields: 'userEnteredValue,userEnteredFormat.numberFormat' } };
}
