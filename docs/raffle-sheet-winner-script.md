# Raffle sheet winner selection and reroll

The canonical spreadsheet-bound script is [RaffleSheet.gs](../scripts/google-apps-script/RaffleSheet.gs), with [RaffleWinnerDialog.html](../scripts/google-apps-script/RaffleWinnerDialog.html) for the shared Bi-Weekly and 50/50 confirmation dialog. It is based on the complete officer-supplied working script, including the separate 200-entry roll logs. These files belong in the raffle workbook's Apps Script project, not the Node.js backend.

## Install or update

1. In the raffle workbook, open **Extensions → Apps Script**. Keep a backup of the current code.
2. Replace the existing winner-selection script with the complete contents of `RaffleSheet.gs`. You may keep its existing Apps Script filename or rename it `RaffleSheet`. Remove the old winner `onEdit(e)` definition rather than pasting a second copy alongside it. The new authorized entry point is `handleRaffleSheetEdit`.
3. Add an **HTML** file named exactly `RaffleWinnerDialog` and paste in `RaffleWinnerDialog.html`. Both files are required.
4. Save the project. Choose **one designated trigger owner** with edit access to the workbook. That owner selects **installRaffleSheetTrigger** in the Apps Script function dropdown, clicks **Run**, and grants Google's requested permissions. The helper installs one authorized spreadsheet edit trigger and replaces this owner's previous winner triggers (`onEdit` or `handleRaffleSheetEdit`) for this workbook. It preserves unrelated archive and sheet-change-notification triggers. Other officers should **not** run the installer too. If another account previously installed an old winner edit trigger, its owner must remove it from their triggers list to avoid duplicate execution; Google only exposes the current account's triggers to the helper.
5. No web-app deployment is required for this spreadsheet-bound dialog. Test on a copy of the workbook before using it for a real draw. Trigger the handler by editing the sheet; running `handleRaffleSheetEdit` manually without an edit event does nothing.

The authorized trigger is required because custom modal dialogs use the container UI authorization scope, which a simple unauthorised `onEdit` cannot request. See Google's [UI reference](https://developers.google.com/apps-script/reference/base/ui#showModalDialog(Object,String)), [simple-trigger restrictions](https://developers.google.com/apps-script/guides/triggers#restrictions), and [installable-trigger guide](https://developers.google.com/apps-script/guides/triggers/installable). The installation helper executes only when deliberately run from the editor; adding these files to the repository does not change a live workbook.

The supplied layout uses exact tab names **Bi-Weekly Raffle** and **50/50**. Bi-Weekly input is **R28**, its lookup formula is **R29**, winners occupy **Q33:Q52**, and the prize check reads column **R**. The script does not overwrite those prize/lookup formulas. The separate 50/50 flow reads **P31/P32** and writes its winner to **P25**.

## Confirmation on both raffle sheets

A valid search opens a dialog for a **potential** winner. Before the response, the script does not add the candidate to the winner cells or roll log, and it does not change rounding notes. Green **OK** is first and has default keyboard focus/Enter submission; red **REROLL** is second.

- **OK:** writes the plain winner name and one `Winner` roll-log result. Bi-Weekly still uses its guarded five-second clear of R28 and does not refocus it when prize funds are exhausted. A new search interrupts the old clear. On 50/50, OK writes P25; the lookup input P31 remains until another search or reset, matching its existing lookup behavior.
- **REROLL:** writes one `Reroll (winner declined)` outcome, without adding a winner. It clears/selects R28 on Bi-Weekly or P31 on 50/50 for another ticket number. It does not select a new ticket automatically or alter other winners/prize formulas.
- **Close the dialog:** leaves the winner list and roll log unchanged. No decision has been recorded.

Once a 50/50 winner is confirmed in P25, another valid search shows **PRIZE MONEY EXHAUSTED** and cannot replace that winner. A reset is required before drawing a new 50/50 raffle. Invalid tickets on either sheet log `No such ticket` with `----` in the Name column. Existing Bi-Weekly duplicate-winner, no-funds and full-list guards remain.

Winner names remain plain names, without a rolled-number suffix. The separate roll logs retain their supplied layout, headers, border formatting, 200-row capacity, oldest-line eviction and renumbering. The `1)`, `2)`, etc. count column is right-aligned on both append and full-log paths. A successful dialog choice records just its selected outcome, rather than a provisional Winner followed by a decline.

## Reset fields

The shared backend reset routine now clears **Bi-Weekly R28**, **50/50 P25 and P31**, and the merged “raffle winnings sent out by” entry whose value anchor is **M28**. It preserves the M27 label, R29/P32 lookup formulas, and prize formulas. The user corrected the initial P27 reference to P25/P31; P27 is not added to the reset clear list.

These changes apply through the backend reset/load/rollover routines that share `raffle-sheet-layout.js`. **Deploy the updated backend as well as installing the script/dialog** to get the new reset clears. Replacing Apps Script alone does not change the running backend's reset behavior. Clearing a search invalidates an unresolved candidate so an old dialog cannot commit after reset.

## Recovery and stale-dialog protection

Each dialog uses a document-scoped token bound to workbook, sheet, candidate row, prior winner, search and draw date. A slot token prevents an older prompt from committing over a newer candidate. The choice is saved before sheet writes, and a callback retry must complete that same choice. Repeated callbacks do not record a second result. Locks serialize script changes and are released before displaying UI or waiting for the delayed clear.

The audit writer saves a small per-sheet write intent and before/after hashes before changing notes or values. Its token is kept in a result-cell note, not in the displayed columns. If a write fails or its response is uncertain, the next attempt finishes that write without adding the same outcome again or shifting a full log twice. If manual changes conflict with the stored intent, it stops rather than overwriting history. Moving a full log also moves its decision-token notes.

A changed search, prior-winner cell, slot token or draw date rejects an unresolved candidate. Confirmation tokens expire after 24 hours; cleanup never deletes confirmed winners. Finish/close existing dialogs before installing this update: prompts created by the earlier script version cannot be submitted to the new callback.

## Check before a real draw

On a workbook copy, verify that neither winner nor audit is written while either dialog is open. Check OK and REROLL on each sheet, rejection of a second 50/50 prize, `----` for invalid tickets, duplicate/unfunded/full Bi-Weekly guards, and a fresh R28 edit during delayed clear. After deploying the backend, check reset clears R28/P25/P31/M28 while keeping labels/formulas intact. Repository tests simulate Apps Script services; actual Google Sheets edit/dialog verification is still required after installation.
