export const GUILD_CHAT_URL = 'https://mafia.perdues.me/';
export const GUILD_CHAT_EMBED_URL = `${GUILD_CHAT_URL}?embedded=1`;
export const GUILD_CHAT_ORIGIN = new URL(GUILD_CHAT_URL).origin;

// The archive page and this panel talk over postMessage. The archive only ever
// learns whether selection mode is on and which two rows were picked; the
// transcript itself is read and posted by the desktop.
export const SELECTION_MODE_MESSAGE = 'guildsync:guild-chat-selection-mode';
export const SELECTION_MESSAGE = 'guildsync:guild-chat-selection';
export const SELECTION_READY_MESSAGE = 'guildsync:guild-chat-ready';
export const SELECTION_CANCEL_MESSAGE = 'guildsync:guild-chat-cancel';

const externalIcon = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14 3h7v7M21 3 10 14M10 3H3v18h18v-7"/></svg>';
const PREVIEW_LINES = 8;

function pad(value) {
  return String(value).padStart(2, '0');
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[ch]);
}

// mm/dd/yyyy hh:ii:ss in the reader's own time zone, the same shape the archive
// uses, so a pasted transcript reads like the page it came from.
export function formatTranscriptTime(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value <= 0) return '';
  const date = new Date(value * 1000);
  return `${pad(date.getMonth() + 1)}/${pad(date.getDate())}/${date.getFullYear()} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function formatTranscript(messages) {
  return (Array.isArray(messages) ? messages : [])
    .map(message => `[${formatTranscriptTime(message.message_timestamp)}] ${message.sender || 'unknown'}: ${message.message_text || ''}`)
    .join('\n');
}

export function transcriptHeader({count = 0, start = 0, end = 0} = {}) {
  const noun = Number(count) === 1 ? 'message' : 'messages';
  return `${Number(count).toLocaleString()} guild chat ${noun} · ${formatTranscriptTime(start)} → ${formatTranscriptTime(end)}`;
}

export function transcriptFilename(start, end) {
  const stamp = seconds => {
    const date = new Date((Number(seconds) || 0) * 1000);
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  };
  return `guild-chat-${stamp(start)}-to-${stamp(end)}.txt`;
}

export function createGuildChatPanel({
  web = false,
  openExternal,
  onError = () => {},
  onNotice = () => {},
  requestRange,
  requestChannels,
  sendTranscript
} = {}) {
  const wired = new WeakSet();
  let listening = false;
  let root = null;
  let frameWindow = null;
  let active = false;
  let selecting = false;
  let selection = {start: null, end: null};
  let loading = false;
  let transcript = '';
  let transcriptCount = 0;
  let truncated = false;
  let dialogOpen = false;
  let channels = [];
  let selectedChannelId = '';
  let selectedThreadId = '';
  let channelsLoading = false;
  let sending = false;
  let autoIntro = '';

  const find = selector => root?.querySelector?.(selector) || null;

  function bind(selector, event, handler) {
    const node = find(selector);
    if (!node || wired.has(node)) return;
    wired.add(node);
    node.addEventListener(event, handler);
  }

  function render() {
    const external = web
      ? `<a class="refresh-discord-button guild-chat-external-button" href="${GUILD_CHAT_URL}" target="_blank" rel="noopener noreferrer">${externalIcon}Open in new tab</a>`
      : `<button class="refresh-discord-button guild-chat-external-button" type="button" data-guild-chat-external>${externalIcon}Open in browser</button>`;
    const select = web
      ? ''
      : '<button class="guild-chat-select-button" type="button" data-guild-chat-select data-active="false">Select range</button>';

    return `<section class="guildsync-tab-panel guild-chat-panel" data-active-tab="guild-chat" aria-label="Guild Chat">
      <div class="guild-chat-toolbar"><h2>Guild Chat</h2><div class="guild-chat-toolbar-actions">${select}${external}</div></div>
      ${web ? '' : `<div class="guild-chat-selection-hint" data-guild-chat-hint hidden>
        <span><strong>Selection mode.</strong> Click the first message, then the last message. The lines between them are included.</span>
        <button type="button" data-guild-chat-cancel>Cancel</button>
      </div>`}
      <iframe class="guild-chat-frame" data-guild-chat-frame src="${GUILD_CHAT_EMBED_URL}" title="Alphabet Mafia guild chat archive" allow="clipboard-write" referrerpolicy="strict-origin-when-cross-origin"></iframe>
      ${web ? '' : `<div class="guild-chat-tray" data-guild-chat-tray hidden>
        <div class="guild-chat-tray-summary">
          <strong data-guild-chat-tray-count></strong>
          <span data-guild-chat-tray-range></span>
        </div>
        <div class="guild-chat-tray-actions">
          <button class="guild-chat-tray-button" type="button" data-guild-chat-save>Save as text</button>
          <button class="guild-chat-tray-button guild-chat-tray-primary" type="button" data-guild-chat-send>Send to Discord</button>
          <button class="guild-chat-tray-button guild-chat-tray-ghost" type="button" data-guild-chat-clear>Clear</button>
        </div>
      </div>
      <div class="guild-chat-dialog-backdrop" data-guild-chat-dialog hidden>
        <div class="guild-chat-dialog" role="dialog" aria-modal="true" aria-labelledby="guild-chat-dialog-title">
          <h3 id="guild-chat-dialog-title" data-guild-chat-dialog-title>Send to Discord</h3>
          <p>They will be posted as plain text. The archive keeps its own copy; this does not delete anything.</p>
          <div class="guild-chat-dialog-field">
            <label for="guild-chat-channel">Channel</label>
            <select id="guild-chat-channel" class="guild-chat-dialog-select" data-guild-chat-channel></select>
          </div>
          <div class="guild-chat-dialog-field" data-guild-chat-thread-field hidden>
            <label for="guild-chat-thread">Thread</label>
            <select id="guild-chat-thread" class="guild-chat-dialog-select" data-guild-chat-thread></select>
          </div>
          <div class="guild-chat-dialog-field">
            <label for="guild-chat-intro">Your message</label>
            <textarea id="guild-chat-intro" class="guild-chat-dialog-intro" data-guild-chat-intro rows="2" maxlength="1500" placeholder="This posts above the transcript."></textarea>
          </div>
          <div class="guild-chat-dialog-field">
            <label>Preview</label>
            <div class="guild-chat-dialog-preview" data-guild-chat-preview></div>
          </div>
          <div class="guild-chat-dialog-note" data-guild-chat-dialog-note></div>
          <div class="guild-chat-dialog-actions">
            <button class="guild-chat-dialog-button guild-chat-dialog-danger" type="button" data-guild-chat-dialog-close>Cancel</button>
            <button class="guild-chat-dialog-button guild-chat-dialog-primary" type="button" data-guild-chat-dialog-send>Send to Discord</button>
          </div>
        </div>
      </div>`}
    </section>`;
  }

  function postMode() {
    const target = frameWindow || find('[data-guild-chat-frame]')?.contentWindow;
    if (!target?.postMessage) return;
    target.postMessage({type: SELECTION_MODE_MESSAGE, enabled: selecting}, GUILD_CHAT_ORIGIN);
  }

  function updateHint() {
    const hint = find('[data-guild-chat-hint]');
    if (hint) hint.hidden = !selecting;
    const button = find('[data-guild-chat-select]');
    if (button) {
      button.dataset.active = selecting ? 'true' : 'false';
      button.textContent = selecting ? 'Selecting…' : 'Select range';
    }
  }

  function updateTray() {
    const tray = find('[data-guild-chat-tray]');
    if (!tray) return;

    const ready = Boolean(selection.start && selection.end);
    tray.hidden = !selecting || !ready;
    if (!ready) return;

    const count = find('[data-guild-chat-tray-count]');
    if (count) {
      count.textContent = loading
        ? 'Loading the selected lines…'
        : `${transcriptCount.toLocaleString()} message${transcriptCount === 1 ? '' : 's'} selected`;
    }

    const range = find('[data-guild-chat-tray-range]');
    if (range) {
      const span = `${formatTranscriptTime(selection.start.time)} → ${formatTranscriptTime(selection.end.time)}`;
      const senders = `${selection.start.sender || 'unknown'} to ${selection.end.sender || 'unknown'}`;
      range.textContent = `${span} · ${senders}${truncated ? ' · the range was cut to the newest lines' : ''}`;
    }

    const busy = loading || transcriptCount === 0;
    for (const selector of ['[data-guild-chat-save]', '[data-guild-chat-send]']) {
      const button = find(selector);
      if (button) button.disabled = busy;
    }
  }

  function updateDialog() {
    const dialog = find('[data-guild-chat-dialog]');
    if (!dialog) return;
    dialog.hidden = !dialogOpen;
    if (!dialogOpen) return;

    const title = find('[data-guild-chat-dialog-title]');
    if (title) title.textContent = `Send ${transcriptCount.toLocaleString()} message${transcriptCount === 1 ? '' : 's'} to Discord`;

    const select = find('[data-guild-chat-channel]');
    const channelIds = channels.map(channel => String(channel.id));
    if (channelsLoading || channelIds.length === 0) selectedChannelId = '';
    else if (!channelIds.includes(selectedChannelId)) selectedChannelId = channelIds[0];

    if (select) {
      const options = channelsLoading
        ? '<option value="">Loading channels…</option>'
        : channels.length === 0
          ? '<option value="">No channel available</option>'
          : channels.map(channel => `<option value="${escapeHtml(channel.id)}">#${escapeHtml(channel.name)}</option>`).join('');
      if (select.innerHTML !== options) select.innerHTML = options;
      select.value = selectedChannelId;
    }

    const current = channels.find(channel => String(channel.id) === selectedChannelId) || null;
    const threads = Array.isArray(current?.threads) ? current.threads : [];
    if (!threads.some(thread => String(thread.id) === selectedThreadId)) selectedThreadId = '';

    const threadField = find('[data-guild-chat-thread-field]');
    if (threadField) threadField.hidden = channelsLoading || !current || threads.length === 0;

    const threadSelect = find('[data-guild-chat-thread]');
    if (threadSelect) {
      const threadOptions = current && threads.length > 0
        ? `<option value="">#${escapeHtml(current.name)} (no thread)</option>` +
          threads.map(thread => `<option value="${escapeHtml(thread.id)}">${escapeHtml(thread.name)}</option>`).join('')
        : '';
      if (threadSelect.innerHTML !== threadOptions) threadSelect.innerHTML = threadOptions;
      threadSelect.value = selectedThreadId;
    }

    const intro = find('[data-guild-chat-intro]');
    if (intro && selection.start && selection.end) {
      if (!intro.value) {
        autoIntro = transcriptHeader({count: transcriptCount, start: selection.start.time, end: selection.end.time});
        intro.value = autoIntro;
      }
    }

    const preview = find('[data-guild-chat-preview]');
    if (preview) {
      const lines = transcript ? transcript.split('\n') : [];
      const shown = lines.slice(0, PREVIEW_LINES).join('\n');
      const rest = lines.length - Math.min(lines.length, PREVIEW_LINES);
      preview.textContent = rest > 0 ? `${shown}\n… ${rest} more line${rest === 1 ? '' : 's'}` : shown;
    }

    const note = find('[data-guild-chat-dialog-note]');
    if (note) {
      note.textContent = truncated
        ? 'This range was cut to the newest lines. Long selections are split into Discord messages at the end of a chat message, under Discord\'s 2,000-character limit.'
        : 'Long selections are split into Discord messages at the end of a chat message, under Discord\'s 2,000-character limit.';
    }

    const send = find('[data-guild-chat-dialog-send]');
    if (send) {
      send.disabled = sending || channelsLoading || !current || transcriptCount === 0;
      send.textContent = sending ? 'Sending…' : 'Send to Discord';
    }
  }

  async function loadRange() {
    if (typeof requestRange !== 'function' || !selection.start || !selection.end) return;

    loading = true;
    updateTray();

    try {
      const response = await requestRange({start: selection.start.time, end: selection.end.time});
      if (!response?.ok) throw new Error(response?.message || 'Could not load the selected range.');
      const messages = Array.isArray(response.messages) ? response.messages : [];
      transcript = formatTranscript(messages);
      transcriptCount = messages.length;
      truncated = Boolean(response.truncated);
      const header = transcriptHeader({count: transcriptCount, start: selection.start.time, end: selection.end.time});
      const intro = find('[data-guild-chat-intro]');
      if (intro && (!intro.value || intro.value === autoIntro)) intro.value = header;
      autoIntro = header;
    } catch (error) {
      transcript = '';
      transcriptCount = 0;
      truncated = false;
      onError(error);
    } finally {
      loading = false;
      updateTray();
    }
  }

  function applySelection(start, end) {
    if (!selecting) return;

    const clean = value => {
      const time = Number(value?.time);
      if (!Number.isFinite(time) || time <= 0) return null;
      return {
        id: String(value?.id ?? ''),
        time,
        sender: String(value?.sender ?? ''),
        text: String(value?.text ?? '')
      };
    };

    let first = clean(start);
    let last = clean(end);
    if (first && last && first.time > last.time) [first, last] = [last, first];

    selection = {start: first, end: last};
    transcript = '';
    transcriptCount = 0;
    truncated = false;
    updateTray();

    if (first && last) void loadRange();
  }

  function setSelecting(enabled) {
    const next = Boolean(enabled) && !web;
    if (next === selecting) {
      updateHint();
      return;
    }

    selecting = next;
    if (!selecting) {
      selection = {start: null, end: null};
      transcript = '';
      transcriptCount = 0;
      truncated = false;
      dialogOpen = false;
      selectedChannelId = '';
      selectedThreadId = '';
      autoIntro = '';
    }

    updateHint();
    updateTray();
    updateDialog();
    postMode();
  }

  async function loadChannels() {
    if (typeof requestChannels !== 'function') return;

    channelsLoading = true;
    updateDialog();

    try {
      const response = await requestChannels();
      if (!response?.ok) throw new Error(response?.message || 'Could not load Discord channels.');
      channels = Array.isArray(response.channels) ? response.channels : [];
    } catch (error) {
      channels = [];
      onError(error);
    } finally {
      channelsLoading = false;
      updateDialog();
    }
  }

  function openDialog() {
    if (!selection.start || !selection.end || transcriptCount === 0) return;
    dialogOpen = true;
    selectedChannelId = '';
    selectedThreadId = '';
    updateDialog();
    void loadChannels();
  }

  function closeDialog() {
    dialogOpen = false;
    selectedChannelId = '';
    selectedThreadId = '';
    updateDialog();
  }

  function saveText() {
    if (!transcript || !selection.start || !selection.end) return;

    const doc = root?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc?.createElement || typeof Blob !== 'function' || typeof URL !== 'function' || typeof URL.createObjectURL !== 'function') {
      onError(new Error('This window cannot save a text file.'));
      return;
    }

    const blob = new Blob([transcript], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const link = doc.createElement('a');
    link.href = url;
    link.download = transcriptFilename(selection.start.time, selection.end.time);
    doc.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotice(`Saved ${transcriptCount.toLocaleString()} message${transcriptCount === 1 ? '' : 's'} as text.`);
  }

  async function send() {
    if (typeof sendTranscript !== 'function' || sending) return;

    const channelId = String(find('[data-guild-chat-channel]')?.value || '').trim();
    const threadId = String(find('[data-guild-chat-thread]')?.value || '').trim();
    const targetId = threadId || channelId;
    const intro = String(find('[data-guild-chat-intro]')?.value || '').trim();

    if (!targetId) {
      onError(new Error('Choose a Discord channel or thread.'));
      return;
    }

    sending = true;
    updateDialog();

    try {
      const response = await sendTranscript({channelId: targetId, intro, transcript});
      if (!response?.ok) throw new Error(response?.message || 'Could not send the transcript to Discord.');
      onNotice(response.message || 'Transcript sent to Discord.');
      closeDialog();
      setSelecting(false);
    } catch (error) {
      onError(error);
    } finally {
      sending = false;
      updateDialog();
    }
  }

  function listen() {
    if (listening) return;

    const view = root?.defaultView || (typeof window !== 'undefined' ? window : null);
    if (!view?.addEventListener) return;
    listening = true;

    view.addEventListener('message', event => {
      if (event.origin !== GUILD_CHAT_ORIGIN) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === SELECTION_READY_MESSAGE) {
        postMode();
        return;
      }

      if (data.type === SELECTION_CANCEL_MESSAGE) {
        setSelecting(false);
        return;
      }

      if (data.type === SELECTION_MESSAGE) applySelection(data.start, data.end);
    });
  }

  function wire(element) {
    root = element || root;

    bind('[data-guild-chat-external]', 'click', async () => {
      try { await openExternal(GUILD_CHAT_URL); }
      catch (error) { onError(error); }
    });
    bind('[data-guild-chat-select]', 'click', () => setSelecting(!selecting));
    bind('[data-guild-chat-cancel]', 'click', () => setSelecting(false));
    bind('[data-guild-chat-clear]', 'click', () => setSelecting(false));
    bind('[data-guild-chat-save]', 'click', saveText);
    bind('[data-guild-chat-send]', 'click', openDialog);
    bind('[data-guild-chat-dialog-close]', 'click', closeDialog);
    bind('[data-guild-chat-dialog-send]', 'click', send);
    bind('[data-guild-chat-channel]', 'change', () => {
      selectedChannelId = String(find('[data-guild-chat-channel]')?.value || '').trim();
      selectedThreadId = '';
      updateDialog();
    });
    bind('[data-guild-chat-thread]', 'change', () => {
      selectedThreadId = String(find('[data-guild-chat-thread]')?.value || '').trim();
      updateDialog();
    });

    const frame = find('[data-guild-chat-frame]');
    if (frame) {
      frameWindow = frame.contentWindow || frameWindow;
      if (!wired.has(frame)) {
        wired.add(frame);
        frame.addEventListener('load', () => {
          frameWindow = frame.contentWindow || frameWindow;
          postMode();
        });
      }
    }

    listen();
    updateHint();
    updateTray();
    updateDialog();
  }

  // Leaving the tab stops selection mode, so the archive is not left in a state
  // the reader cannot see the controls for.
  function setActive(value) {
    active = Boolean(value);
    if (!active && selecting) setSelecting(false);
  }

  return {render, wire, setActive, isSelecting: () => selecting};
}
