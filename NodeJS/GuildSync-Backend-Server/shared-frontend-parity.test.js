import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

// The desktop client and the web client are separate frontends that share most
// of their code. Only main.js is expected to differ, and only in the places
// where the runtime differs: the desktop owns local ESO file watching, autostart
// and the Wails bridge, while the web client owns the SavedVariables drop zone
// and download links. Guild Chat is the clearest example: both clients render the
// same panel from guild-chat-panel.js, but the desktop opens the chat in the
// system browser while the web client embeds it in an iframe inside the page.
const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..');
const desktopDir = path.join(repo, 'GO', 'GuildSync-Frontend-Client', 'frontend', 'src');
const webDir = path.join(repo, 'NodeJS', 'GuildSync-Backend-Server', 'web', 'src');

const normalise = (text) => text.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').trim();
const readNormalised = (file) => normalise(readFileSync(file, 'utf8'));

// Modules that exist on one side only, with the reason the other side has no use
// for them.
const ONE_SIDED_DESKTOP_MODULES = new Map([
  ['receipt-tray.js', 'native desktop tray badge state; browsers have no system tray'],
  ['chat-upload.js', 'desktop uploads the local GuildSyncChat export; the web client has no local files'],
  ['desktop-support.js', 'the blocked-desktop screen for an out-of-date desktop build'],
  ['manual-browser.js', 'resolves bundled Wails manual pages to the configured HTTP help server for the system browser'],
  ['help-source.js', 'reads the administrator-chosen help source for the desktop manual; the web client always serves its own /manual pages'],
  ['profile-menu-shell.js', 'desktop profile menu chrome wired to the Wails window'],
  ['shortcut-capture.js', 'captures the desktop global mute shortcut'],
  ['voice-hotkey.js', 'Wails global hotkey controller for voice mute']
]);
const ONE_SIDED_WEB_MODULES = new Map([
  ['web-api.js', 'browser transport that replaces the Wails bindings'],
  ['web-events.js', 'browser event plumbing that replaces the Wails event bridge']
]);

// Modules that must stay identical in both clients.
const SHARED_MODULES = readdirSync(desktopDir)
  .filter((file) => file.endsWith('.js') && file !== 'main.js')
  .filter((file) => !ONE_SIDED_DESKTOP_MODULES.has(file));

// Functions inside main.js that must not drift. Everything the member-link,
// presence and profile presentation layers use lives here, so a fix applied to
// one client cannot be forgotten in the other.
const SHARED_FUNCTION_PATTERNS = [
  /^renderMemberLink/,
  /^memberLink/,
  /^guildSyncPresence/,
  /^profileStartAtLogin/,
  /^refreshStartAtLogin/,
  /^saveStartAtLogin/,
  /^canManageGuildSyncLinks$/,
  /^formatMemberLinkMethodForDisplay$/
];

function collectFunctions(source) {
  const pattern = /^(?:export )?(?:async )?function ([A-Za-z0-9_$]+)\s*\(/gm;
  const starts = [];
  let match;
  while ((match = pattern.exec(source))) starts.push({name: match[1], start: match.index});
  const functions = new Map();
  starts.forEach((entry, index) => {
    const end = index + 1 < starts.length ? starts[index + 1].start : source.length;
    functions.set(entry.name, normalise(source.slice(entry.start, end)));
  });
  return functions;
}

test('every shared frontend module is identical in the desktop and web clients', () => {
  const missing = SHARED_MODULES.filter(
    (file) => !readdirSync(webDir).includes(file) && !ONE_SIDED_WEB_MODULES.has(file)
  );
  assert.deepEqual(missing, [], `modules missing from the web client: ${missing.join(', ')}`);
  const drifted = SHARED_MODULES.filter(
    (file) => readNormalised(path.join(desktopDir, file)) !== readNormalised(path.join(webDir, file))
  );
  assert.deepEqual(
    drifted,
    [],
    `these shared modules drifted between the two clients: ${drifted.join(', ')}. ` +
      'Edit both copies (they are meant to be identical) or list the file as one-sided with a reason.'
  );
});

test('one-sided modules are declared with a reason on both sides', () => {
  const desktopOnly = readdirSync(desktopDir)
    .filter((file) => file.endsWith('.js') && !readdirSync(webDir).includes(file))
    .sort();
  assert.deepEqual(desktopOnly, [...ONE_SIDED_DESKTOP_MODULES.keys()].sort());
  const webOnly = readdirSync(webDir)
    .filter((file) => file.endsWith('.js') && !readdirSync(desktopDir).includes(file))
    .sort();
  assert.deepEqual(webOnly, [...ONE_SIDED_WEB_MODULES.keys()].sort());
});

test('the shared presentation functions in main.js stay in step', () => {
  const desktop = collectFunctions(readNormalised(path.join(desktopDir, 'main.js')));
  const web = collectFunctions(readNormalised(path.join(webDir, 'main.js')));
  const shared = [...desktop.keys()].filter((name) => web.has(name));
  const watched = shared.filter((name) => SHARED_FUNCTION_PATTERNS.some((pattern) => pattern.test(name)));
  assert.ok(watched.length >= 8, `expected the member-link/presence helpers to be shared, saw ${watched.length}`);
  const drifted = watched.filter((name) => desktop.get(name) !== web.get(name));
  assert.deepEqual(drifted, [], `these main.js functions drifted: ${drifted.join(', ')}`);
});

test('guild chat is the documented main.js difference: iframe on the web, browser on the desktop', () => {
  const desktop = readNormalised(path.join(desktopDir, 'main.js'));
  const web = readNormalised(path.join(webDir, 'main.js'));
  assert.match(
    desktop,
    /createGuildChatPanel\(\{openExternal: BrowserOpenURL/,
    'the desktop client opens Guild Chat in the system browser'
  );
  assert.match(
    web,
    /createGuildChatPanel\(\{web: true\}\)/,
    'the web client asks the shared panel for its in-page mode instead of opening a browser'
  );
  // The panel itself is shared byte for byte, so the iframe lives behind that
  // web flag rather than in a second copy of the panel.
  const panel = readNormalised(path.join(desktopDir, 'guild-chat-panel.js'));
  assert.match(panel, /iframe/i, 'the shared panel should own the embedded chat frame');
});

test('the report action buttons keep one shared icon rule and no per-button duplicate', () => {
  for (const file of [
    path.join(desktopDir, 'style.css'),
    path.join(webDir, 'style.css')
  ]) {
    const css = normalise(readFileSync(file, 'utf8'));
    assert.ok(
      css.includes('.member-link-report-action svg,'),
      `${path.relative(repo, file)} lost the shared action icon rule`
    );
    assert.ok(
      !/\.member-link-report-trash\s+\.member-link-unlink-icon/.test(css),
      `${path.relative(repo, file)} reintroduced the superseded trash-button icon rule`
    );
  }
});

// The stylesheets are shared the same way the modules are. The desktop sheet owns
// the rules for UI only the desktop has (the profile-menu start-at-login row and
// the embedded user manual); every other rule has to be identical, so a mobile or
// layout fix applied to one client cannot quietly miss the other. A rule that
// exists on one side only is listed below with the reason, and a listed rule that
// starts existing in both sheets fails the test so the list cannot rot.
const RULE_SEPARATOR = '\u0001';
const normaliseCss = (text) => text.replace(/\s+/g, ' ').replace(/\s*([:;,>+~])\s*/g, '$1').trim();
const styleAllowlist = (entries) =>
  new Map(entries.map(([selector, reason]) => [normaliseCss(selector), reason]));

const ONE_SIDED_DESKTOP_STYLES = styleAllowlist([
  ['.profile-start-at-login-row', 'the desktop profile menu has a start-at-login row; browsers have no autostart'],
  ['.profile-start-at-login-row[hidden]', 'hides that desktop-only row when the platform cannot autostart'],
  ['.profile-start-at-login-row input', 'the checkbox inside the desktop-only start-at-login row'],
  ['.roster-history-overlay.user-manual-overlay', 'the desktop manual opens in an in-app dialog above the other overlays'],
  ['.user-manual-dialog', 'desktop user manual dialog; the web client links to the manual instead'],
  ['.user-manual-dialog > .roster-history-header', 'header layout for the desktop-only user manual dialog'],
  ['.user-manual-frame', 'embedded manual page inside the desktop user manual dialog'],
  ['.user-manual-actions', 'manual dialog action row (open in browser, close)'],
  ['.user-manual-browser-status', 'reports the system-browser hand-off in the desktop manual dialog'],
  ['.help-launcher', 'the header help button that opens the desktop manual dialog; the web client reaches help from its Manual tab'],
  ['.help-launcher:hover', 'hover state for the desktop-only header help button'],
  ['.help-launcher:focus-visible', 'keyboard focus ring for the desktop-only header help button'],
  ['.help-launcher img', 'the icon inside the desktop-only header help button']
]);
const ONE_SIDED_WEB_STYLES = styleAllowlist([]);

function collectStyleRules(file) {
  const source = readFileSync(file, 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[^]*?\*\//g, '');
  const rules = new Map();
  const add = (context, selector, body) => {
    const key = `${normaliseCss(context)}${RULE_SEPARATOR}${normaliseCss(selector)}`;
    const entry = rules.get(key) || {selector: normaliseCss(selector), context: normaliseCss(context), bodies: []};
    entry.bodies.push(normaliseCss(body).replace(/;$/, ''));
    rules.set(key, entry);
  };
  const walk = (text, context) => {
    let index = 0;
    while (index < text.length) {
      while (index < text.length && /\s/.test(text[index])) index += 1;
      if (index >= text.length) break;
      const open = text.indexOf('{', index);
      if (open < 0) break;
      const prelude = text.slice(index, open).trim();
      let depth = 0;
      let close = -1;
      for (let scan = open; scan < text.length; scan += 1) {
        if (text[scan] === '{') depth += 1;
        else if (text[scan] === '}' && --depth === 0) { close = scan; break; }
      }
      assert.ok(close > open, `unbalanced braces after ${JSON.stringify(prelude.slice(0, 80))}`);
      const body = text.slice(open + 1, close);
      // Conditional groups are walked so their rules keep the media/supports
      // condition with them; @keyframes and @font-face are opaque blocks.
      if (/^@(media|supports|container|layer)\b/.test(prelude)) walk(body, `${context} ${prelude}`);
      else add(context, prelude, body);
      index = close + 1;
    }
  };
  walk(source, '');
  return rules;
}

const describeRule = (entry) => (entry.context ? `${entry.selector} (in ${entry.context})` : entry.selector);

test('every selector the two stylesheets share is identical', () => {
  const desktop = collectStyleRules(path.join(desktopDir, 'style.css'));
  const web = collectStyleRules(path.join(webDir, 'style.css'));
  const shared = [...desktop.keys()].filter((key) => web.has(key));
  assert.ok(shared.length > 1000, `expected a large shared stylesheet, compared ${shared.length} rules`);
  const drifted = shared.filter(
    (key) => desktop.get(key).bodies.join('\n') !== web.get(key).bodies.join('\n')
  );
  assert.deepEqual(
    drifted.map((key) => describeRule(desktop.get(key))),
    [],
    'these selectors drifted between the two stylesheets; edit both copies, or declare the rule one-sided with a reason'
  );
});

test('every one-sided stylesheet rule is declared with a reason', () => {
  const desktop = collectStyleRules(path.join(desktopDir, 'style.css'));
  const web = collectStyleRules(path.join(webDir, 'style.css'));
  const desktopOnly = [...desktop.keys()].filter((key) => !web.has(key));
  const webOnly = [...web.keys()].filter((key) => !desktop.has(key));
  const undeclaredDesktop = desktopOnly
    .filter((key) => !ONE_SIDED_DESKTOP_STYLES.has(desktop.get(key).selector))
    .map((key) => describeRule(desktop.get(key)));
  const undeclaredWeb = webOnly
    .filter((key) => !ONE_SIDED_WEB_STYLES.has(web.get(key).selector))
    .map((key) => describeRule(web.get(key)));
  assert.deepEqual(
    undeclaredDesktop,
    [],
    'desktop-only style rules need an entry in ONE_SIDED_DESKTOP_STYLES with a reason'
  );
  assert.deepEqual(
    undeclaredWeb,
    [],
    'web-only style rules need an entry in ONE_SIDED_WEB_STYLES with a reason'
  );
  const staleDesktop = [...ONE_SIDED_DESKTOP_STYLES.keys()].filter(
    (selector) => !desktopOnly.some((key) => desktop.get(key).selector === selector)
  );
  const staleWeb = [...ONE_SIDED_WEB_STYLES.keys()].filter(
    (selector) => !webOnly.some((key) => web.get(key).selector === selector)
  );
  assert.deepEqual(makeStale(staleDesktop), [], 'these selectors are listed as desktop-only but also exist in the web stylesheet; remove the entry');
  assert.deepEqual(makeStale(staleWeb), [], 'these selectors are listed as web-only but also exist in the desktop stylesheet; remove the entry');
});

function makeStale(selectors) {
  return selectors.map((selector) => `${selector} (${ONE_SIDED_DESKTOP_STYLES.get(selector) || ONE_SIDED_WEB_STYLES.get(selector)})`);
}
