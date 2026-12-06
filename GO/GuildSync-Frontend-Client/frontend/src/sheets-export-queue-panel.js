const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
const stamp = seconds => {
  const value = Number(seconds);
  return Number.isFinite(value) && value > 0 ? new Date(value * 1000).toLocaleString() : '';
};
const count = value => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toLocaleString() : '—';
};

export function createSheetsExportQueuePanel({request,canAdmin=()=>false}) {
  let generation = 0;
  let rows = [];
  let loading = false;
  let busy = false;
  let message = '';
  let messageError = false;
  const wired = new WeakSet();
  const summary = () => rows.length ? `${rows.length} purchase${rows.length === 1 ? '' : 's'} waiting` : 'Nothing waiting';
  const status = () => loading ? 'Loading the spreadsheet export queue…' : message;
  const table = () => rows.length ? `<div class="sheets-export-table-shell"><table class="sheets-export-table"><caption class="sheets-export-caption">Pending Google Sheets purchases</caption>
    <thead><tr><th scope="col">Member</th><th scope="col">Purchased</th><th scope="col">Gold</th><th scope="col">Tickets</th><th scope="col">Attempts</th><th scope="col">Next retry</th><th scope="col">Last error</th><th scope="col">Actions</th></tr></thead>
    <tbody>${rows.map(row => `<tr>
      <td data-label="Member">${escape(row.accountName || 'Unknown member')}<small class="sheets-export-id">Transaction ${escape(row.eventId)}</small></td>
      <td data-label="Purchased">${escape(stamp(row.purchasedAt) || 'Unknown')}</td>
      <td data-label="Gold">${escape(count(row.amount))}</td>
      <td data-label="Tickets">${escape(row.tickets === null ? '—' : count(row.tickets))}</td>
      <td data-label="Attempts">${escape(count(row.attempts))}</td>
      <td data-label="Next retry">${escape(stamp(row.nextAttemptAt) || 'Next scan')}</td>
      <td data-label="Last error" class="sheets-export-error">${escape(row.lastError || 'Waiting for the sheet to reach this purchase')}</td>
      <td data-label="Actions"><div class="sheets-export-actions">
        <button type="button" class="refresh-discord-button sheets-export-process" data-sheets-export-action="retry" data-sheets-export-event="${escape(row.eventId)}" data-sheets-export-spreadsheet="${escape(row.spreadsheetId)}" ${busy ? 'disabled' : ''}>PROCESS</button>
        <button type="button" class="refresh-discord-button sheets-export-cancel" data-sheets-export-action="stop" data-sheets-export-event="${escape(row.eventId)}" data-sheets-export-spreadsheet="${escape(row.spreadsheetId)}" ${busy ? 'disabled' : ''}>CANCEL</button>
      </div></td>
    </tr>`).join('')}</tbody>
  </table></div>` : '<p class="discord-reminder-empty">Nothing is waiting to be exported.</p>';

  const render = () => {
    if(!canAdmin()) return '';
    return `<article class="report-option-card discord-reminder-card" data-sheets-export-card>
      <div class="report-option-copy">
        <h3><button type="button" class="report-section-toggle" data-report-toggle="sheets-export" data-sheets-export-toggle aria-expanded="false" aria-controls="sheetsExportQueueContent">Google Sheets export queue <span aria-hidden="true">▾</span></button></h3>
        <div id="sheetsExportQueueContent" class="report-section-content" inert>
          <div class="report-section-inner sheets-export-inner">
            <p class="discord-reminder-lede">Purchases GuildSync has not written to the live spreadsheet yet, ordered by transaction ID from oldest to newest. They stay in GuildSync and in the database, and GuildSync retries them automatically. <strong>CANCEL</strong> keeps a purchase in GuildSync only and stops trying to write it to Google Sheets; <strong>PROCESS</strong> asks for it again on the next scan.</p>
            <div class="community-toolbar"><p data-sheets-export-summary>${escape(summary())}</p><button type="button" class="refresh-discord-button" data-sheets-export-refresh ${loading || busy ? 'disabled' : ''}>Refresh</button></div>
            <p class="discord-reminder-status${messageError ? ' discord-data-error' : ''}" role="status" aria-live="polite" data-sheets-export-status>${escape(status())}</p>
            <div data-sheets-export-results>${table()}</div>
          </div>
        </div>
      </div>
    </article>`;
  };

  const update = root => {
    const card = root?.querySelector?.('[data-sheets-export-card]');
    if(!card) return;
    // Replacing rows can temporarily shrink the page and clamp ancestor scroll
    // offsets. Preserve the current view on every update, including failures.
    const positions=[];
    for(let node=card.parentElement;node;node=node.parentElement){
      if(Number.isFinite(node.scrollTop))positions.push({node,top:node.scrollTop,left:node.scrollLeft});
    }
    const results = card.querySelector('[data-sheets-export-results]');
    if(results) results.innerHTML = table();
    const label = card.querySelector('[data-sheets-export-summary]');
    if(label) label.textContent = summary();
    const line = card.querySelector('[data-sheets-export-status]');
    if(line) line.textContent = status();
    const refresh = card.querySelector('[data-sheets-export-refresh]');
    if(refresh) refresh.disabled = loading || busy;
    for(const {node,top,left} of positions){node.scrollTop=top;node.scrollLeft=left;}
  };

  const accept = response => {
    if(!response?.ok) throw Error(response?.message || 'The spreadsheet export queue could not be updated.');
    const unique=new Map();
    for(const row of Array.isArray(response.exports)?response.exports:[]){
      const eventId=String(row.eventId??'').trim();
      if(eventId&&!unique.has(eventId))unique.set(eventId,{...row,eventId});
    }
    rows=[...unique.values()].sort((a,b)=>a.eventId.localeCompare(b.eventId,'en',{numeric:true}));
  };

  const load = async (root = document) => {
    if(!canAdmin() || loading || busy) return;
    const current = generation;loading = true;message = '';messageError = false;update(root);
    try{const response = await request('guildsync:request-sheets-export-queue', {});if(current === generation)accept(response);}
    catch(error){if(current === generation){messageError = true;message = error.message;}}
    finally{if(current === generation){loading = false;update(root);}}
  };

  const act = async (root, row, action) => {
    if(!canAdmin() || loading || busy) return;
    const current = generation;busy = true;message = '';messageError = false;update(root);
    try{
      const response = await request('guildsync:sheets-export-queue-action', {action, eventId: row.eventId, spreadsheetId: row.spreadsheetId});
      if(current !== generation)return;
      accept(response);
      message = action === 'stop' ? `Cancelled the export of transaction ${row.eventId}. It stays in GuildSync and in the database.` : `Transaction ${row.eventId} will be processed on the next scan.`;
    }catch(error){if(current === generation){messageError = true;message = error.message;}}
    finally{if(current === generation){busy = false;update(root);}}
  };

  const wire = (root = document) => {
    if(!canAdmin()) return;
    const card = root?.querySelector?.('[data-sheets-export-card]');
    if(!card || wired.has(card)) return;
    wired.add(card);
    const toggle = card.querySelector('[data-sheets-export-toggle]');
    card.querySelector('[data-sheets-export-refresh]')?.addEventListener('click', () => void load(root));
    toggle?.addEventListener('click', () => {if(toggle.getAttribute('aria-expanded') === 'true') void load(root);});
    card.addEventListener('click', event => {
      const button = event.target?.closest?.('[data-sheets-export-action]');
      if(!button) return;
      const row = rows.find(item => item.eventId === button.dataset.sheetsExportEvent && item.spreadsheetId === button.dataset.sheetsExportSpreadsheet);
      if(row) void act(root, row, button.dataset.sheetsExportAction);
    });
    // The card only exists for administrators, so an already-open section can load itself.
    if(toggle?.getAttribute('aria-expanded') === 'true') void load(root);
  };

  return {render, wire, load, clear(){generation++;rows = [];loading = false;busy = false;message = '';messageError = false;}};
}
