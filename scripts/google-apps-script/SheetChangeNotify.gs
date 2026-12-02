/* Google Apps Script for the GuildSync auction and Fishing For The Guild
 * workbooks. It posts the edited worksheet to GuildSync, which waits for a
 * quiet period and then reads the changed tabs.
 *
 * Setup, once per workbook:
 *   1. Extensions -> Apps Script, paste this file into Code.gs.
 *   2. Project Settings -> Script Properties:
 *        NOTIFY_URL     https://<your-guildsync-host>/api/google-sheets/changed
 *        NOTIFY_SECRET  the value of GUILDSYNC_SHEETS_NOTIFY_SECRET on the backend
 *   3. Run installSheetChangeTrigger once and approve the permissions.
 *
 * The trigger is an installable edit trigger: a simple onEdit function runs
 * without the authorization UrlFetchApp needs, so it cannot call GuildSync.
 */

function installSheetChangeTrigger() {
  const spreadsheet = SpreadsheetApp.getActive();
  ScriptApp.getProjectTriggers().forEach(trigger => {
    if (trigger.getHandlerFunction() === 'reportSheetChange') ScriptApp.deleteTrigger(trigger);
  });
  ScriptApp.newTrigger('reportSheetChange').forSpreadsheet(spreadsheet).onEdit().create();
  console.log('GuildSync: sheet change trigger installed on ' + spreadsheet.getName());
}

function reportSheetChange(e) {
  try {
    const properties = PropertiesService.getScriptProperties();
    const url = (properties.getProperty('NOTIFY_URL') || '').trim();
    const secret = (properties.getProperty('NOTIFY_SECRET') || '').trim();
    if (!url || !secret) {
      console.error('GuildSync: NOTIFY_URL and NOTIFY_SECRET must be set in Script Properties.');
      return;
    }
    // e.range covers cell edits; a structural change (a new tab) has no range.
    const sheet = e && e.range ? e.range.getSheet() : SpreadsheetApp.getActiveSheet();
    const response = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      headers: {'X-GuildSync-Secret': secret},
      payload: JSON.stringify({
        spreadsheetId: SpreadsheetApp.getActive().getId(),
        sheet: sheet.getName()
      }),
      muteHttpExceptions: true
    });
    const code = response.getResponseCode();
    if (code !== 200) console.error('GuildSync: notification failed (' + code + '): ' + response.getContentText().slice(0, 300));
  } catch (error) {
    // An edit must never fail because the notification did. The weekly refresh
    // and the Reports page Refresh button still pick the change up.
    console.error('GuildSync: notification failed: ' + String(error && error.message || error).slice(0, 300));
  }
}
