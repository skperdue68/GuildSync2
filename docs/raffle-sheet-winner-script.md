# Raffle sheet winner selection and reroll

The canonical spreadsheet-bound script is [RaffleSheet.gs](../scripts/google-apps-script/RaffleSheet.gs), with [RaffleWinnerDialog.html](../scripts/google-apps-script/RaffleWinnerDialog.html) for the Bi-Weekly confirmation dialog. It is based on the complete officer-supplied working script, including the separate 200-entry roll logs. These files belong in the raffle workbook's Apps Script project, not the Node.js backend.

## Install or update

1. In the raffle workbook, open **Extensions → Apps Script**. Keep a backup of the current code.
2. Replace the existing winner-selection script with the complete contents of `RaffleSheet.gs`. You may keep its existing Apps Script filename or rename it `RaffleSheet`. Remove the old winner `onEdit(e)` definition rather than pasting a second copy alongside it. The new authorized entry point is `handleRaffleSheetEdit`.
3. Add an **HTML** file named exactly `RaffleWinnerDialog` and paste in `RaffleWinnerDialog.html`. Both files are required.
4. Save the project. Choose **one designated trigger owner** with edit access to the workbook. That owner selects **installRaffleSheetTrigger** in the Apps Script function dropdown, clicks **Run**, and grants Google's requested permissions. The helper installs one authorized spreadsheet edit trigger and replaces this owner's previous winner triggers (`onEdit` or `handleRaffleSheetEdit`) for this workbook. It preserves unrelated archive and sheet-change-notification triggers. Other officers should **not** run the installer too. If another account previously installed an old winner edit trigger, its owner must remove it from their triggers list to avoid duplicate execution; Google only exposes the current account's triggers to the helper.
5. No web-app deployment is required for this spreadsheet-bound dialog. Test on a copy of the workbook before using it for a real draw. Trigger the handler by editing the sheet; running `handleRaffleSheetEdit` manually without an edit event does nothing.

The authorized trigger is required because custom modal dialogs use the container UI authorization scope, which a simple unauthorised `onEdit` cannot request. See Google's [UI reference](https://developers.google.com/apps-script/reference/base/ui#showModalDialog(Object,String)), [simple-trigger restrictions](https://developers.google.com/apps-script/guides/triggers#restrictions), and [installable-trigger guide](https://developers.google.com/apps-script/guides/triggers/installable). The installation helper executes only when deliberately run from the editor; adding these files to the repository does not change a live workbook.

The supplied layout uses exact tab names **Bi-Weekly Raffle** and **50/50**. Bi-Weekly input is **R28**, its lookup formula is **R29**, winners occupy **Q33:Q52**, and the prize check reads column **R**. The script does not overwrite those prize/lookup formulas. The separate 50/50 flow reads **P31/P32** and writes its winner to **P25**.

## Bi-Weekly confirmation

The script records a funded, nonduplicate winner and shows a dialog. The first button is green **OK**, with initial keyboard focus and the default form submission. The second button is red **REROLL**.

- **OK:** keeps the winner, preserves the existing five-second delayed clear of R28, and does not refocus R28 when funds are exhausted. A new edit interrupts the old clear so a newer search is not erased. The dialog displays a brief waiting message during that existing delay.
- **REROLL:** removes only the winner recorded by that dialog, recalculates the existing U-column rounding note, logs `Reroll (winner declined)`, clears R28 and selects it for another ticket number. It does not choose a new ticket automatically. This works even when the dialog warned that the funds were exhausted. Other winners, tickets, deposits and prize formulas remain intact.
- Closing the dialog with its window close control leaves the recorded winner in place. It does not perform a reroll. Use **OK** to finish the normal input clear.

Winner names remain plain names. Ticket numbers stay in the separate roll log; no roll suffix is appended to winner names. The 50/50 flow retains its original direct-overwrite and OK-alert behavior.

Reroll appends a decline entry to the roll log rather than erasing the earlier draw history. The supplied layout, headers, border formatting, 200-row capacity, oldest-line eviction and count renumbering remain in place.

## Protection against stale dialogs

Each dialog uses a document-scoped opaque token bound to its workbook, sheet, winner row, winner name and draw date. The callback checks that the stored winner/date still match before undoing anything. A separate slot token prevents an old dialog from removing a newer draw, even if the winner name is the same. Repeated callbacks do not remove or log the same winner twice. A document lock serializes script mutations and is released before displaying a dialog or waiting for the delayed clear.

If a sheet operation fails after the winner was cleared, that same reroll token can resume the remaining note/log/input work. It checks the latest matching roll-log result before appending so a formatting failure does not produce a duplicate decline entry. A partially started reroll must be finished with **REROLL**, rather than switched back to **OK**.

If another officer has already entered a different search in R28, resolving an older dialog leaves that newer input alone. Old confirmation tokens expire after 24 hours; token cleanup never deletes recorded winners. If the winner cell or draw date has changed, the dialog reports the mismatch and leaves the winner data unchanged.

## Check before a real draw

On a workbook copy, verify a normal **OK**, a **REROLL** on the last funded prize, a duplicate winner, an unfunded draw, and a fresh R28 edit during the delayed clear. Confirm R29 and R33:R52 still contain their formulas, other winner rows remain unchanged, and both roll-log sections still work. Repository tests simulate the Apps Script services; an actual Google Sheets dialog/edit test is still needed after installation.
