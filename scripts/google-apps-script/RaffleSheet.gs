// Canonical copy of the officer-supplied raffle script, with confirmed winners and reroll support for both raffles.
// Install this together with RaffleWinnerDialog.html; see docs/raffle-sheet-winner-script.md.
// ==========================================
// ROLL LOG
// Bi-Weekly: O = "1)" count, P empty, Q = raffle roll, R = lookup result
//            name, S = result. Header in row 73, entries from row 74.
// 50/50:     M = "1)" count, N empty, O = raffle roll, P = lookup result
//            name, Q = result. Header in row 47, entries from row 48.
// One medium box wraps the header and every logged row. When the block is
// full the oldest line scrolls off the top and the count is renumbered so it
// always reads 1), 2), 3) ... The backend clears and redraws this block on
// reset and restores up to ROLL_LOG_ROWS saved lines on load.
// ==========================================
const ROLL_LOG_LAYOUT = {
  "Bi-Weekly Raffle": { headerRow: 73, firstRow: 74, countColumn: 15, rollColumn: 17, nameColumn: 18, resultColumn: 19 },
  "50/50": { headerRow: 47, firstRow: 48, countColumn: 13, rollColumn: 15, nameColumn: 16, resultColumn: 17 }
};
const ROLL_LOG_ROWS = 200;
const ROLL_LOG_HEADERS = ["#", "", "Raffle Roll", "Name", "Result"];
const ROLL_LOG_HEADER_BACKGROUND = "#33526C";
const ROLL_LOG_HEADER_TEXT_COLOR = "#FFFFFF";
const ROLL_LOG_BORDER_STYLE = SpreadsheetApp.BorderStyle.SOLID_MEDIUM;

function rollLogHeader(sheet, layout) {
  const header = sheet.getRange(layout.headerRow, layout.countColumn, 1, ROLL_LOG_HEADERS.length);
  const current = header.getDisplayValues()[0].map(function (value) { return String(value || ""); });
  if (ROLL_LOG_HEADERS.every(function (text, index) { return current[index] === text; })) return;
  header.setValues([ROLL_LOG_HEADERS])
    .setBackground(ROLL_LOG_HEADER_BACKGROUND)
    .setFontColor(ROLL_LOG_HEADER_TEXT_COLOR)
    .setFontWeight("bold")
    .setHorizontalAlignment("center")
    .setVerticalAlignment("middle");
}

// A decision token is kept in a cell note, not in the displayed log columns.
// It identifies this exact prompt when a callback is retried after formatting fails.
function logTicketSearch(sheet, number, name, result, decisionToken) {
  if (!number) return;
  const layout = ROLL_LOG_LAYOUT[sheet.getName()];
  if (!layout) return;
  rollLogHeader(sheet, layout);
  finishRaffleAuditWrite_(sheet,layout);
  const block = sheet.getRange(layout.firstRow, layout.countColumn, ROLL_LOG_ROWS, 5);
  const entries = block.getValues(), notes = block.getNotes();
  const text = String(number).trim(), numeric = Number(text);
  const roll = text !== "" && isFinite(numeric) ? numeric : text;
  const marker = decisionToken ? "GuildSync raffle decision: " + decisionToken : "";
  let used = 0;
  while (used < ROLL_LOG_ROWS && String(entries[used][0]).trim() !== "") used++;
  const found = marker ? notes.findIndex(function (row, index) {
    return row[4] === marker && String(entries[index][2]) === String(roll) &&
      entries[index][3] === String(name || "") && entries[index][4] === String(result || "");
  }) : -1;
  if (found === -1) {
    const token = decisionToken || Utilities.getUuid();
    const record = ["", "", roll, String(name || ""), String(result || "")];
    const after = raffleAuditValues_(entries,used,record);
    // This small intent is durable before notes or values change. Recovery checks
    // both before/after hashes, so an uncertain write cannot append/shift twice.
    PropertiesService.getDocumentProperties().setProperty(raffleAuditKey_(sheet),JSON.stringify({
      token:token,used:used,record:record,before:raffleAuditHash_(entries),after:raffleAuditHash_(after),
      date:sheet.getRange(raffleLayout_(sheet).date).getDisplayValue()
    }));
    finishRaffleAuditWrite_(sheet,layout);
    used = Math.min(used+1,ROLL_LOG_ROWS);
  }
  // Both append and full-log renumbering use right-aligned count numbers.
  sheet.getRange(layout.firstRow, layout.countColumn, used, 1).setFontWeight("bold").setHorizontalAlignment("right");
  sheet.getRange(layout.firstRow, layout.rollColumn, used, 1).setHorizontalAlignment("right");
  sheet.getRange(layout.firstRow, layout.nameColumn, used, 1).setHorizontalAlignment("left");
  sheet.getRange(layout.firstRow, layout.resultColumn, used, 1).setHorizontalAlignment("left");
  sheet.getRange(layout.headerRow, layout.countColumn, used + 1, 5)
    .setBorder(true, true, true, true, true, false, null, ROLL_LOG_BORDER_STYLE);
}

function raffleAuditKey_(sheet) { return "raffle_audit_write_" + sheet.getSheetId(); }
function raffleAuditHash_(values) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(values),Utilities.Charset.UTF_8)
    .map(function (byte) { return ("0"+((byte+256)%256).toString(16)).slice(-2); }).join("");
}
function raffleAuditValues_(entries,used,record) {
  const values = entries.map(function (row) { return row.slice(); });
  if (used < ROLL_LOG_ROWS) { values[used] = record.slice(); values[used][0] = (used+1) + ")"; }
  else {
    values.shift();values.push(record.slice());
    values.forEach(function (row,index) { row[0] = (index+1) + ")"; });
  }
  return values;
}
function finishRaffleAuditWrite_(sheet,layout) {
  const properties = PropertiesService.getDocumentProperties(), key = raffleAuditKey_(sheet), raw = properties.getProperty(key);
  if (!raw) return;
  const intent = JSON.parse(raw);
  if (sheet.getRange(raffleLayout_(sheet).date).getDisplayValue() !== intent.date) {
    properties.deleteProperty(key);return; // Never replay an old raffle's audit into a new one.
  }
  const block = sheet.getRange(layout.firstRow,layout.countColumn,ROLL_LOG_ROWS,5);
  const values = block.getValues(), notes = block.getNotes(), hash = raffleAuditHash_(values);
  if (hash !== intent.before && hash !== intent.after) throw new Error("The roll log changed during an unfinished audit write. No history was overwritten.");
  const index = Math.min(intent.used,ROLL_LOG_ROWS-1), marker = "GuildSync raffle decision: " + intent.token;
  if (notes[index][4] !== marker) {
    if (hash !== intent.before) throw new Error("The audit notes changed. No history was overwritten.");
    const nextNotes = notes.map(function (row) { return row.slice(); });
    if (intent.used === ROLL_LOG_ROWS) {nextNotes.shift();nextNotes.push(["","","","",marker]);}
    else nextNotes[index] = ["","","","",marker];
    block.setNotes(nextNotes); // Mark the intended row before its values write.
  }
  if (hash !== intent.after) block.setValues(raffleAuditValues_(values,intent.used,intent.record));
  properties.deleteProperty(key);
}

const RAFFLE_DRAW_LAYOUT = {
  "Bi-Weekly Raffle": {type:"biweekly", input:"R28", lookup:"R29", date:"R7", first:33, last:52, column:17},
  "50/50": {type:"monthly", input:"P31", lookup:"P32", date:"P7", first:25, last:25, column:16}
};
function raffleLayout_(sheet) { return RAFFLE_DRAW_LAYOUT[sheet.getName()]; }
function cleanRaffleName_(value) {
  return value.replace(/^\d+\)\s*/, "").split(/\s+\d+/)[0].replace(/bonus/g, "").trim().split(" ")[0];
}
function raffleHasWinner_(sheet,layout,name,exceptRow) {
  const lower = name.toLowerCase();
  return sheet.getRange(layout.first,layout.column,layout.last-layout.first+1,1).getValues().some(function (row,index) {
    if (layout.first + index === exceptRow) return false;
    const existing = String(row[0]).trim().toLowerCase();
    return existing && (existing.indexOf(lower) !== -1 || lower.indexOf(existing) !== -1);
  });
}
function handleRaffleEdit_(e) {
  const sheet = e.range.getSheet(), layout = raffleLayout_(sheet);
  const search = String(e.range.getValue()).trim();
  CacheService.getScriptCache().remove(raffleClearKey_(sheet));
  SpreadsheetApp.flush();
  const value = String(sheet.getRange(layout.lookup).getValue()).trim();
  if (!value || value === "No Ticket Number Searched") return;
  if (value === "No Such Ticket") {
    logTicketSearch(sheet,search,"----","No such ticket");
    return;
  }
  const name = cleanRaffleName_(value);
  if (!name) return;
  let targetRow = layout.first;
  if (layout.type === "biweekly") {
    if (raffleHasWinner_(sheet,layout,name)) {
      logTicketSearch(sheet,search,name,"Reroll");
      return {title:"🔴 REROLL!!",message:'"'+name+'" has already won!',sheet:sheet,search:search,clear:true};
    }
    const winners = sheet.getRange(layout.first,layout.column,layout.last-layout.first+1,1).getValues();
    const empty = winners.findIndex(function (row) { return String(row[0]).trim() === ""; });
    if (empty < 0) {
      logTicketSearch(sheet,search,name,"List full");
      return {title:"⚠️ LIST FULL!",message:"No empty slots left in rows 33-52."};
    }
    targetRow += empty;
    if (String(sheet.getRange(targetRow,18).getValue()).trim() === "") {
      logTicketSearch(sheet,search,name,"No funds");
      return {title:"❌ DRAW CANCELED",message:"There are no funds available for this draw!",sheet:sheet,search:search,clear:true};
    }
  } else if (String(sheet.getRange("P25").getValue()).trim() !== "") {
    logTicketSearch(sheet,search,name,"No funds");
    return {title:"❌ PRIZE MONEY EXHAUSTED",message:"The 50/50 prize money is exhausted. This raffle already has a confirmed winner.",sheet:sheet,search:search,clear:true};
  }
  // A candidate is only document-scoped state. No winner, audit or rounding-note
  // write occurs until the officer chooses OK or REROLL.
  const pending = {version:2,token:Utilities.getUuid(),spreadsheetId:e.source.getId(),sheetId:sheet.getSheetId(),
    targetRow:targetRow,name:name,search:search,drawDate:sheet.getRange(layout.date).getDisplayValue(),
    previousWinner:String(sheet.getRange(targetRow,layout.column).getValue()).trim(),createdAt:Date.now(),
    fundsExhausted:layout.type === "monthly" || String(sheet.getRange(targetRow+1,18).getValue()).trim() === ""};
  savePendingRaffleWinner_(pending);
  return {pending:pending};
}

// Installable, authorized edit handler; do not also define a simple onEdit.
function handleRaffleSheetEdit(e) {
  if (!e || !e.range || !e.source || e.range.getNumRows() !== 1 || e.range.getNumColumns() !== 1) return;
  const layout = raffleLayout_(e.range.getSheet());
  if (!layout || e.range.getA1Notation() !== layout.input) return;
  const notice = withRaffleLock_(function () { return handleRaffleEdit_(e); });
  if (!notice) return;
  if (notice.pending) {
    const template = HtmlService.createTemplateFromFile("RaffleWinnerDialog");
    template.payloadJSON = JSON.stringify({token:notice.pending.token,name:notice.pending.name,
      fundsExhausted:notice.pending.fundsExhausted}).replace(/</g,"\\u003c").replace(/>/g,"\\u003e");
    SpreadsheetApp.getUi().showModalDialog(template.evaluate().setWidth(420).setHeight(290),"POTENTIAL WINNER - " + notice.pending.name);
    return;
  }
  const ui = SpreadsheetApp.getUi();
  ui.alert(notice.title,notice.message,ui.ButtonSet.OK);
  if (notice.clear) withRaffleLock_(function () { clearRaffleSearch_(notice.sheet,notice.search,true); });
}

function installRaffleSheetTrigger() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  HtmlService.createTemplateFromFile("RaffleWinnerDialog"); // Fail setup if the required HTML file is missing.
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getEventType() === ScriptApp.EventType.ON_EDIT && trigger.getTriggerSourceId() === book.getId() &&
        (trigger.getHandlerFunction() === "handleRaffleSheetEdit" || trigger.getHandlerFunction() === "onEdit")) {
      ScriptApp.deleteTrigger(trigger);
    }
  });
  ScriptApp.newTrigger("handleRaffleSheetEdit").forSpreadsheet(book).onEdit().create();
  const ui = SpreadsheetApp.getUi();
  ui.alert("Raffle winner trigger ready", "Installed one authorized winner edit trigger. Only one designated owner should install this trigger.", ui.ButtonSet.OK);
}


function withRaffleLock_(operation) {
  const lock = LockService.getDocumentLock();
  if (!lock || !lock.tryLock(5000)) throw new Error("Another raffle operation is running. Please try again.");
  try { return operation(); } finally { lock.releaseLock(); }
}
function raffleClearKey_(sheet) { return "raffle_clear_input_" + sheet.getSheetId(); }
function pendingRaffleKey_(token) { return "raffle_pending_winner_" + token; }
function raffleWinnerSlotKey_(pending) { return "raffle_winner_slot_" + pending.sheetId + "_" + pending.targetRow; }
function savePendingRaffleWinner_(pending) {
  const properties = PropertiesService.getDocumentProperties(), all = properties.getProperties();
  Object.keys(all).forEach(function (key) {
    if (key.indexOf("raffle_pending_winner_") !== 0) return;
    try { if (Date.now()-JSON.parse(all[key]).createdAt > 86400000) properties.deleteProperty(key); }
    catch (error) { properties.deleteProperty(key); }
  });
  properties.setProperty(pendingRaffleKey_(pending.token),JSON.stringify(pending));
  properties.setProperty(raffleWinnerSlotKey_(pending),pending.token);
}
function updateRaffleRoundingNotes_(sheet) {
  SpreadsheetApp.flush();
  sheet.getRange("U31:U50").clearContent();
  const values = sheet.getRange("T31:T50").getValues();
  for (let i = values.length-1; i >= 0; i--) {
    if (values[i][0] === "" || values[i][0] === null) continue;
    const value = Number(values[i][0]);
    if (!isNaN(value) && value < 200000) sheet.getRange(31+i,21).setValue("(rounded up to 200k)");
    break;
  }
}
function clearRaffleSearch_(sheet,search,focus) {
  const input = sheet.getRange(raffleLayout_(sheet).input);
  if (String(input.getValue()).trim() !== String(search)) return false;
  input.clearContent();
  if (focus) sheet.setActiveSelection(input);
  return true;
}

// A choice is durable before sheet writes. A retry must finish that same choice,
// and the token's log-cell note prevents duplicating its already-written outcome.
function resolveRaffleWinner(token,action) {
  if (typeof token !== "string" || !token || (action !== "ok" && action !== "reroll")) throw new Error("Invalid winner confirmation.");
  const resolved = withRaffleLock_(function () {
    const properties = PropertiesService.getDocumentProperties(), key = pendingRaffleKey_(token);
    const raw = properties.getProperty(key);
    if (!raw) return null;
    const pending = JSON.parse(raw), book = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = book.getSheets().filter(function (item) { return item.getSheetId() === pending.sheetId; })[0];
    const layout = sheet && raffleLayout_(sheet);
    if (pending.version !== 2 || pending.spreadsheetId !== book.getId() || !layout ||
        pending.targetRow < layout.first || pending.targetRow > layout.last || Date.now()-pending.createdAt > 86400000 ||
        sheet.getRange(layout.date).getDisplayValue() !== pending.drawDate) {
      throw new Error("This confirmation belongs to a different raffle or older script, or has expired. No winner was changed.");
    }
    if (properties.getProperty(raffleWinnerSlotKey_(pending)) !== token) throw new Error("This candidate has changed to a newer draw.");
    if (pending.choice && pending.choice !== action) throw new Error("This choice has already started. Retry the same button to finish it.");
    const winner = sheet.getRange(pending.targetRow,layout.column), value = String(winner.getValue()).trim();
    if (value !== pending.previousWinner && !(pending.choice === "ok" && value === pending.name)) throw new Error("The winner cell has changed. No winner was changed.");
    if (!pending.inputCleared && String(sheet.getRange(layout.input).getValue()).trim() !== pending.search) {
      throw new Error("The ticket search has changed or was reset. Enter the ticket again.");
    }
    if (action === "ok" && !pending.choice) {
      if (layout.type === "monthly" && value !== "") throw new Error("The 50/50 prize money is exhausted; this raffle already has a winner.");
      if (layout.type === "biweekly" && (raffleHasWinner_(sheet,layout,pending.name,pending.targetRow) ||
          String(sheet.getRange(pending.targetRow,18).getValue()).trim() === "")) throw new Error("The winners or available prize funds changed. Choose REROLL and search again.");
    }
    pending.choice = action;
    properties.setProperty(key,JSON.stringify(pending));
    if (action === "ok") {
      if (value !== pending.name) winner.setValue(pending.name);
      if (layout.type === "biweekly") updateRaffleRoundingNotes_(sheet);
      logTicketSearch(sheet,pending.search,pending.name,"Winner",token);
      if (layout.type === "biweekly") CacheService.getScriptCache().put(raffleClearKey_(sheet),token,20);
    } else {
      logTicketSearch(sheet,pending.search,pending.name,"Reroll (winner declined)",token);
      CacheService.getScriptCache().remove(raffleClearKey_(sheet));
      pending.inputCleared = true;
      properties.setProperty(key,JSON.stringify(pending));
      clearRaffleSearch_(sheet,pending.search,true);
    }
    properties.deleteProperty(key);
    properties.deleteProperty(raffleWinnerSlotKey_(pending));
    return {pending:pending,sheet:sheet,layout:layout};
  });
  if (!resolved) return {ok:true,alreadyResolved:true,focus:false};
  const pending = resolved.pending, sheet = resolved.sheet, layout = resolved.layout;
  if (action === "ok" && layout.type === "biweekly") {
    Utilities.sleep(5000);
    withRaffleLock_(function () {
      const cache = CacheService.getScriptCache(), key = raffleClearKey_(sheet);
      if (cache.get(key) !== token) return;
      if (sheet.getRange(layout.date).getDisplayValue() === pending.drawDate &&
          String(sheet.getRange(pending.targetRow,layout.column).getValue()).trim() === pending.name) {
        clearRaffleSearch_(sheet,pending.search,!pending.fundsExhausted);
      }
      cache.remove(key);
    });
  }
  return {ok:true,focus:action === "reroll" || (layout.type === "biweekly" && !pending.fundsExhausted)};
}
