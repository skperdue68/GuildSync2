// Canonical copy of the officer-supplied raffle script, with safe Bi-Weekly reroll support.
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

function logTicketSearch(sheet, number, name, result) {
  if (!number) return;
  const layout = ROLL_LOG_LAYOUT[String(sheet.getName()).trim()];
  if (!layout) return;

  rollLogHeader(sheet, layout);

  const counts = sheet.getRange(layout.firstRow, layout.countColumn, ROLL_LOG_ROWS, 1).getDisplayValues();
  let used = 0;
  while (used < ROLL_LOG_ROWS && String(counts[used][0]).trim() !== "") used++;

  const trimmed = String(number).trim();
  const roll = Number(trimmed);
  const rollValue = trimmed !== "" && isFinite(roll) ? roll : trimmed;
  const loggedName = name ? String(name) : "";
  const loggedResult = result ? String(result) : "";

  if (used < ROLL_LOG_ROWS) {
    const row = layout.firstRow + used;
    // Commit a complete audit entry in one values write, before formatting.
    sheet.getRange(row, layout.countColumn, 1, ROLL_LOG_HEADERS.length)
      .setValues([[(used + 1) + ")", "", rollValue, loggedName, loggedResult]]);
    sheet.getRange(row, layout.countColumn)
      .setFontWeight("bold").setHorizontalAlignment("left");
    sheet.getRange(row, layout.rollColumn).setHorizontalAlignment("right");
    sheet.getRange(row, layout.nameColumn).setHorizontalAlignment("left");
    sheet.getRange(row, layout.resultColumn).setHorizontalAlignment("left");
  } else {
    // Full: drop the oldest line, add the newest at the bottom, renumber.
    const entries = sheet.getRange(layout.firstRow, layout.rollColumn, ROLL_LOG_ROWS, 3).getValues();
    const rows = entries.slice(1);
    rows.push([rollValue, loggedName, loggedResult]);
    sheet.getRange(layout.firstRow, layout.countColumn, rows.length, 1)
      .setValues(rows.map(function (row, index) { return [(index + 1) + ")"]; }))
      .setFontWeight("bold").setHorizontalAlignment("left");
    sheet.getRange(layout.firstRow, layout.rollColumn, rows.length, 3).setValues(rows);
    sheet.getRange(layout.firstRow, layout.rollColumn, rows.length, 1).setHorizontalAlignment("right");
    sheet.getRange(layout.firstRow, layout.nameColumn, rows.length, 1).setHorizontalAlignment("left");
  }

  const logged = Math.min(used + 1, ROLL_LOG_ROWS);
  sheet.getRange(layout.headerRow, layout.countColumn, logged + 1, ROLL_LOG_HEADERS.length)
    .setBorder(true, true, true, true, true, false, null, ROLL_LOG_BORDER_STYLE);
}

function handleRaffleEdit_(e) {
  const range = e.range;
  const sheet = range.getSheet();
  const sheetName = sheet.getName();
  const editedCell = range.getA1Notation();
  const cache = CacheService.getScriptCache();
  const clearKey = raffleClearKey_(sheet);

  // The number the officer searched, read before anything clears the cell.
  const searchedNumber = String(range.getValue()).trim();

  // ==========================================
  // ANTI-CLEAR GUARD: Interrupt if user edits R28 again
  // ==========================================
  if (sheetName === "Bi-Weekly Raffle" && editedCell === "R28") {
    if (cache.get(clearKey) !== null) {
      cache.remove(clearKey);
    }
  }

  // ==========================================
  // FLOW 1: BI-WEEKLY RAFFLE (Append to List)
  // ==========================================
  if (sheetName === "Bi-Weekly Raffle" && editedCell === "R28") {
    const targetFormulaCell = "R29";
    const startRow = 33;
    const endRow = 52;
    const columnTarget = 17; // Writes to Column Q
    const cellR28 = sheet.getRange("R28");

    let formulaValue = sheet.getRange(targetFormulaCell).getValue().toString().trim();

    if (!formulaValue || formulaValue === "No Ticket Number Searched") {
      return;
    }

    if (formulaValue === "No Such Ticket") {
      logTicketSearch(sheet, searchedNumber, "", "No such ticket");
      return;
    }

    let cleanName = formulaValue.replace(/^\d+\)\s*/, "");
    let nameParts = cleanName.split(/\s+\d+/);
    if (nameParts.length > 0) {
      cleanName = nameParts[0];
    }

    cleanName = cleanName.replace(/bonus/g, "").trim();
    cleanName = cleanName.split(" ")[0];

    if (!cleanName) return;

    const rangeTarget = sheet.getRange(startRow, columnTarget, (endRow - startRow + 1), 1);
    const existingValues = rangeTarget.getValues();
    const lowerCleanName = cleanName.toLowerCase();

    let duplicateFound = false;
    let firstEmptyIndex = -1;

    for (let r = 0; r < existingValues.length; r++) {
      const existingName = existingValues[r][0].toString().trim();

      if (!existingName) {
        if (firstEmptyIndex === -1) {
          firstEmptyIndex = r;
        }
        continue;
      }

      if (existingName.toLowerCase().indexOf(lowerCleanName) !== -1 || lowerCleanName.indexOf(existingName.toLowerCase()) !== -1) {
        duplicateFound = true;
        break;
      }
    }

    if (duplicateFound) {
      logTicketSearch(sheet, searchedNumber, cleanName, "Reroll");
      return {title:"🔴 REROLL!!", message:`"${cleanName}" has already won!`, sheet:sheet, search:searchedNumber, clear:true};
    }

    if (firstEmptyIndex !== -1) {
      const targetRow = startRow + firstEmptyIndex;

      // Check Column R (Column 18) of the row we are ABOUT to copy to
      const currentTargetRowVal = sheet.getRange(targetRow, 18).getValue().toString().trim();

      if (!currentTargetRowVal) {
        logTicketSearch(sheet, searchedNumber, cleanName, "No funds");
        return {title:"❌ DRAW CANCELED", message:"There are no funds available for this draw!", sheet:sheet, search:searchedNumber, clear:true};
      }

      // Funds exist, so proceed with copying the winner
      sheet.getRange(targetRow, columnTarget).setValue(cleanName);
      logTicketSearch(sheet, searchedNumber, cleanName, "Winner");

      updateRaffleRoundingNotes_(sheet);

      // Check the NEXT row's Column R to see if funds will run out for the upcoming draw
      const nextWinnerRow = targetRow + 1;
      const nextRowVal = sheet.getRange(nextWinnerRow, 18).getValue().toString().trim();

      let fundsExhausted = false;

      if (!nextRowVal) {
        fundsExhausted = true;
      }

      // Only focus the cell if funds are NOT exhausted
      if (!fundsExhausted) {
        sheet.setActiveSelection(cellR28);
        SpreadsheetApp.flush();
      }

      // A custom dialog is asynchronous: save the exact draw identity before
      // releasing the lock, then show UI from the authorized edit handler.
      const pending = {
        token: Utilities.getUuid(), spreadsheetId:e.source.getId(), sheetId:sheet.getSheetId(),
        targetRow:targetRow, name:cleanName, search:searchedNumber,
        drawDate:sheet.getRange("R7").getDisplayValue(), fundsExhausted:fundsExhausted,
        createdAt:Date.now()
      };
      try {
        savePendingRaffleWinner_(pending);
      } catch (error) {
        // Do not leave a newly recorded winner without a usable confirmation.
        sheet.getRange(targetRow, columnTarget).clearContent();
        updateRaffleRoundingNotes_(sheet);
        logTicketSearch(sheet,searchedNumber,cleanName,"Draw canceled (confirmation unavailable)");
        throw error;
      }
      return {pending:pending};

    } else {
      logTicketSearch(sheet, searchedNumber, cleanName, "List full");
      return {title:"⚠️ LIST FULL!", message:"No empty slots left in rows 33-52."};
    }
  }

  // ==========================================
  // FLOW 2: 50/50 SHEET (Direct Overwrite)
  // ==========================================
  else if (sheetName === "50/50" && editedCell === "P31") {
    let formulaValue = sheet.getRange("P32").getValue().toString().trim();

    if (!formulaValue || formulaValue === "No Ticket Number Searched") {
      return;
    }

    if (formulaValue === "No Such Ticket") {
      logTicketSearch(sheet, searchedNumber, "", "No such ticket");
      return;
    }

    let cleanName = formulaValue.replace(/^\d+\)\s*/, "");
    let nameParts = cleanName.split(/\s+\d+/);
    if (nameParts.length > 0) {
      cleanName = nameParts[0];
    }
    cleanName = cleanName.replace(/bonus/g, "").trim();
    cleanName = cleanName.split(" ")[0];

    if (!cleanName) return;

    sheet.getRange("P25").setValue(cleanName);
    logTicketSearch(sheet, searchedNumber, cleanName, "Winner");
    return {title:`🟢 WINNER!! - ${cleanName}`, message:`"${cleanName}" has been copied to the winner!`};
  }
}
// Installable, authorized edit entry point. Do not also define a simple onEdit:
// HTML modal dialogs require container UI authorization.
function handleRaffleSheetEdit(e) {
  if (!e || !e.range || !e.source || e.range.getNumRows() !== 1 || e.range.getNumColumns() !== 1) return;
  const name = e.range.getSheet().getName(), cell = e.range.getA1Notation();
  if (!((name === "Bi-Weekly Raffle" && cell === "R28") || (name === "50/50" && cell === "P31"))) return;
  const notice = withRaffleLock_(function () { return handleRaffleEdit_(e); });
  if (!notice) return;
  if (notice.pending) {
    const template = HtmlService.createTemplateFromFile("RaffleWinnerDialog");
    template.payloadJSON = JSON.stringify({token:notice.pending.token, name:notice.pending.name,
      fundsExhausted:notice.pending.fundsExhausted}).replace(/</g,"\\u003c").replace(/>/g,"\\u003e");
    SpreadsheetApp.getUi().showModalDialog(template.evaluate().setWidth(420).setHeight(290),
      "🟢 WINNER!! - " + notice.pending.name);
    return;
  }
  const ui = SpreadsheetApp.getUi();
  ui.alert(notice.title,notice.message,ui.ButtonSet.OK);
  if (notice.clear) withRaffleLock_(function () { clearRaffleSearch_(notice.sheet,notice.search,true); });
}

// Run once from the Apps Script editor as the chosen trigger owner, and grant
// Google's requested permissions. Re-running replaces only this winner handler
// and its legacy onEdit trigger, never archive/change-notification triggers.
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

function raffleClearKey_(sheet) { return "raffle_clear_R28_" + sheet.getSheetId(); }
function pendingRaffleKey_(token) { return "raffle_pending_winner_" + token; }
function raffleWinnerSlotKey_(pending) { return "raffle_winner_slot_" + pending.sheetId + "_" + pending.targetRow; }

function savePendingRaffleWinner_(pending) {
  const properties = PropertiesService.getDocumentProperties();
  const all = properties.getProperties();
  // Closing a dialog keeps its recorded winner. Expire old confirmation tokens,
  // never the winner cells themselves, so orphaned dialogs do not fill storage.
  Object.keys(all).forEach(function (key) {
    if (key.indexOf("raffle_pending_winner_") !== 0) return;
    try {
      if (Date.now() - JSON.parse(all[key]).createdAt > 86400000) properties.deleteProperty(key);
    } catch (error) { properties.deleteProperty(key); }
  });
  properties.setProperty(pendingRaffleKey_(pending.token),JSON.stringify(pending));
  properties.setProperty(raffleWinnerSlotKey_(pending),pending.token);
}

function logRaffleDeclineOnce_(sheet,pending) {
  const layout = ROLL_LOG_LAYOUT[sheet.getName()];
  const entries = sheet.getRange(layout.firstRow,layout.rollColumn,ROLL_LOG_ROWS,3).getValues();
  const search = String(pending.search).trim(), numeric = Number(search);
  const loggedRoll = search !== "" && isFinite(numeric) ? String(numeric) : search;
  // A formatting/network error can occur after the complete audit values write.
  // Inspect the latest matching draw before appending, avoiding a duplicate on
  // recovery. A newer draw in this winner slot has its own token and is rejected.
  for (let i = entries.length - 1; i >= 0; i--) {
    if (String(entries[i][0]) !== loggedRoll || String(entries[i][1]) !== pending.name) continue;
    if (entries[i][2] === "Reroll (winner declined)") return;
    if (entries[i][2] === "Winner") break;
  }
  logTicketSearch(sheet,pending.search,pending.name,"Reroll (winner declined)");
}

// Keep the supplied T/U rounding-note behavior in one place, including after an
// undo. R/S/T formulas and prize amounts are never cleared or rewritten.
function updateRaffleRoundingNotes_(sheet) {
  SpreadsheetApp.flush();
  sheet.getRange("U31:U50").clearContent();
  const values = sheet.getRange("T31:T50").getValues();
  for (let i = values.length - 1; i >= 0; i--) {
    if (values[i][0] === "" || values[i][0] === null) continue;
    const value = Number(values[i][0]);
    if (!isNaN(value) && value < 200000) sheet.getRange(31+i,21).setValue("(rounded up to 200k)");
    break;
  }
}

function clearRaffleSearch_(sheet,search,focus) {
  const input = sheet.getRange("R28");
  // A second officer/new edit may already be searching for a different number.
  if (String(input.getValue()).trim() !== String(search)) return false;
  input.clearContent();
  if (focus) sheet.setActiveSelection(input);
  return true;
}

// Called only by the spreadsheet-bound HTML dialog. The client supplies an
// opaque token and choice, never a sheet/range/name that could clear other data.
function resolveRaffleWinner(token,action) {
  if (typeof token !== "string" || !token || (action !== "ok" && action !== "reroll")) throw new Error("Invalid winner confirmation.");
  const resolved = withRaffleLock_(function () {
    const properties = PropertiesService.getDocumentProperties();
    const raw = properties.getProperty(pendingRaffleKey_(token));
    if (!raw) return null; // Already handled: repeated clicks/retries do nothing.
    const pending = JSON.parse(raw);
    const book = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = book.getSheets().filter(function (item) { return item.getSheetId() === pending.sheetId; })[0];
    if (pending.spreadsheetId !== book.getId() || !sheet || sheet.getName() !== "Bi-Weekly Raffle" ||
        pending.targetRow < 33 || pending.targetRow > 52 || Date.now()-pending.createdAt > 86400000 ||
        sheet.getRange("R7").getDisplayValue() !== pending.drawDate) {
      throw new Error("This confirmation belongs to a different raffle or has expired. No winner was changed.");
    }
    if (properties.getProperty(raffleWinnerSlotKey_(pending)) !== token) {
      throw new Error("This winner slot has changed to a newer draw. No winner was changed.");
    }
    const winner = sheet.getRange(pending.targetRow,17);
    const value = String(winner.getValue()).trim();
    if (value !== pending.name && !(action === "reroll" && pending.rerollStarted && value === "")) {
      throw new Error("The winner cell has changed. No winner was changed.");
    }
    if (pending.rerollStarted && action !== "reroll") throw new Error("Reroll already started. Choose REROLL to finish recovering it.");
    const cache = CacheService.getScriptCache();
    if (action === "reroll") {
      // Persist the intent before clearing. If a later Sheets call fails, this
      // exact token may resume its own empty cell, but never a newer assignment.
      pending.rerollStarted = true;
      properties.setProperty(pendingRaffleKey_(token),JSON.stringify(pending));
      if (value !== "") winner.clearContent();
      updateRaffleRoundingNotes_(sheet);
      logRaffleDeclineOnce_(sheet,pending);
      cache.remove(raffleClearKey_(sheet));
      clearRaffleSearch_(sheet,pending.search,true);
    } else {
      cache.put(raffleClearKey_(sheet),token,20);
    }
    properties.deleteProperty(pendingRaffleKey_(token));
    properties.deleteProperty(raffleWinnerSlotKey_(pending));
    return {pending:pending,sheet:sheet};
  });
  if (!resolved) return {ok:true,alreadyResolved:true,focus:false};
  const pending = resolved.pending, sheet = resolved.sheet;
  if (action === "ok") {
    // Preserve the supplied five-second anti-clear guard, outside the lock so a
    // fresh edit can invalidate it instead of having its input cleared later.
    Utilities.sleep(5000);
    withRaffleLock_(function () {
      const cache = CacheService.getScriptCache(), key = raffleClearKey_(sheet);
      if (cache.get(key) !== token) return;
      if (sheet.getRange("R7").getDisplayValue() === pending.drawDate &&
          String(sheet.getRange(pending.targetRow,17).getValue()).trim() === pending.name) {
        clearRaffleSearch_(sheet,pending.search,!pending.fundsExhausted);
      }
      cache.remove(key);
    });
  }
  return {ok:true,focus:action === "reroll" || !pending.fundsExhausted};
}
