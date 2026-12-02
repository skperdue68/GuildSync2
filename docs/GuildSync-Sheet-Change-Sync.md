# Reading the fundraising workbooks after an edit

GuildSync normally reads the auction and Fishing For The Guild workbooks on their
weekly slot, or when an admin presses **Refresh** / **Re-read everything** on the
Guild Fundraising report. This optional feature lets each workbook tell GuildSync
about an edit, so the report catches up on its own after officers finish working.

Flow:

1. Somebody edits a cell in one of the two workbooks.
2. That workbook's Apps Script (`scripts/google-apps-script/SheetChangeNotify.gs`)
   posts the workbook ID and worksheet name to `POST /api/google-sheets/changed`.
3. GuildSync does not read Google yet. It starts, or restarts, a wait for that
   workbook and remembers the worksheet. Edits to two different worksheets of the
   same workbook are read together when the wait ends; edits to the two workbooks
   have separate waits.
4. When the wait expires, GuildSync reads the Totals tab plus exactly the
   worksheets that were reported. Every other stored auction or event is left as
   it is.

## Setup

### 1. Give the backend a shared secret

Add one line to the backend `.env` and restart it:

```
GUILDSYNC_SHEETS_NOTIFY_SECRET=<a long random string>
```

Leaving it blank keeps the endpoint present but answering `503`: no workbook can
trigger a read until the secret is set. Generate a value, for example, with
`openssl rand -hex 32`. This is deployment configuration, not an Administrator
Configuration setting, so it is not shown in the app.

### 2. Add the Apps Script to each workbook

Do this once in the auction workbook and once in the FFTG workbook:

1. Open the workbook, then **Extensions → Apps Script**.
2. Replace `Code.gs` with
   [`scripts/google-apps-script/SheetChangeNotify.gs`](../scripts/google-apps-script/SheetChangeNotify.gs).
3. **Project Settings → Script Properties** and add:
   - `NOTIFY_URL` — `https://<your-guildsync-host>/api/google-sheets/changed`
   - `NOTIFY_SECRET` — the same value as `GUILDSYNC_SHEETS_NOTIFY_SECRET`
4. In the editor choose the function `installSheetChangeTrigger` and **Run**,
   approving the permission prompt. This installs one installable edit trigger on
   that workbook; running it again replaces the old trigger instead of adding a
   second one.

The trigger must be installable, not a simple `onEdit`: a simple trigger runs
without the authorization that `UrlFetchApp` needs, so it cannot reach GuildSync.
Apps Script only calls the backend over HTTPS, so a local-only backend (for
example `http://127.0.0.1:3001`) cannot receive these notifications; the weekly
refresh and the report's Refresh button still work there.

### 3. Choose how long to wait

In **Reports & Admin → Administrator Configuration → Guild fundraising**:

| Setting | Default | Meaning |
| --- | --- | --- |
| Minutes to wait after a sheet edit | 15 | Quiet period before the changed worksheets are read. Every further edit restarts it. 1–1440. |

The value is read each time a notification arrives, so a change applies to the
next edit without restarting the backend.

## Endpoint

`POST /api/google-sheets/changed`, JSON body:

```json
{"spreadsheetId": "1DCmcT5d6CyBjYZIhO16xV-q4IDESWQBqxzCkAgClwVE", "sheet": "10.30.26"}
```

Send the secret in the `X-GuildSync-Secret` header (the Apps Script does this).
Responses:

| Status | Meaning |
| --- | --- |
| 200 | Scheduled. Returns `source` (`auction` or `fftg`), `dueAt` and every worksheet waiting for that workbook. |
| 400 | `spreadsheetId` or `sheet` missing. |
| 401 | Secret missing or wrong. |
| 404 | The workbook is not `GUILDSYNC_FUNDRAISING_AUCTION_SHEET_ID` or `GUILDSYNC_FUNDRAISING_FFTG_SHEET_ID`. |
| 503 | `GUILDSYNC_SHEETS_NOTIFY_SECRET` is not set on the backend. |

A manual check from a machine that can reach the backend:

```bash
curl -sS -X POST https://<host>/api/google-sheets/changed \
  -H 'content-type: application/json' \
  -H 'X-GuildSync-Secret: <secret>' \
  -d '{"spreadsheetId":"<auction workbook id>","sheet":"Totals"}'
```

The reply lists the worksheets waiting for that workbook. Each accepted POST is
logged as it arrives, so `journalctl` shows the edit immediately:
`Sheet change notification: auction worksheet "10.30.26" received; 1 worksheet
waiting, read due …`. When the wait ends the log shows
`Guild fundraising <source>: reading N changed worksheet(s): …`, then the usual
`N event(s) from N detail tab(s)` line. A wrong secret (401), a missing field
(400) and an unset secret (503) are not logged; an unconfigured workbook (404) and
a read failure are.

## Things worth knowing

- The wait lives in the backend process. A restart forgets pending notifications,
  but the startup read still refreshes both workbooks, and the weekly slots and
  the report's Refresh button are unchanged.
- A notification only narrows the read. The Totals tab is always read, because it
  is one small request and it carries each event's total.
- Every read compares the stored events' worksheet names with the workbook's
  current worksheets. An event whose worksheet is gone — deleted or renamed — is
  logged and its detail rows are dropped, so a deleted auction stops counting
  towards the total. This does not depend on a notification: deleting a worksheet
  sends none, and the next edit, refresh or weekly slot catches it. An event the
  Totals tab still carries keeps its figure.
- Deleting a row inside an edited worksheet removes it too: that worksheet's
  stored detail is replaced whole on the next read, so a removed lot, angler or
  deposit does not survive in the database.
- The endpoint rejects every other spreadsheet ID, so the secret alone cannot make
  GuildSync read arbitrary workbooks.
- Nothing is written back to either workbook; the Apps Script only sends the
  workbook ID and worksheet name.
