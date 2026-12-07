import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';

const TAB_IDS = ['discord-members', 'eso-members', 'guild-chat', 'more', 'settings', 'admin'];

for (const path of ['./main.js', '../../../../NodeJS/GuildSync-Backend-Server/web/src/main.js']) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');

  function fn(name) {
    const start = source.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
    assert.ok(start >= 0, `${path} is missing ${name}`);
    const tail = source.slice(start);
    const end = tail.slice(1).search(/^(?:async )?function /m);
    return end < 0 ? tail : tail.slice(0, end + 1);
  }

  const gateFunctions = [
    fn('renderGuildSyncTabContent'),
    fn('renderAuthenticatedUsersOnlyGate'),
    fn('renderDiscordLoginButton')
  ].join('\n');

  function buildContext({signedIn, activeTab}) {
    const calls = [];
    const data = (name) => () => {
      calls.push(name);
      return `<${name}-data>`;
    };
    const ctx = vm.createContext({
      desktopSupport: {blocked: false},
      GUILDSYNC_TABS: TAB_IDS.map((id) => ({id, label: id})),
      getVisibleGuildSyncTabs: () => TAB_IDS.map((id) => ({id, label: id})),
      activeGuildSyncTab: activeTab,
      isAuthenticatedSession: () => signedIn,
      escapeHtml: (value) => String(value ?? ''),
      escapeAttribute: (value) => String(value ?? ''),
      renderGuildSyncTabOverlays: () => '<overlays>',
      guildChatPanel: {render: data('guild-chat-panel')},
      renderDiscordMemberDataPanel: data('discord-member-panel'),
      renderEsoRosterPanel: data('eso-roster-panel'),
      renderBankDepositsPanel: data('bank-deposits-panel'),
      renderReportsPanel: data('reports-panel'),
      renderAdminPanel: data('admin-panel')
    });
    vm.runInContext(gateFunctions, ctx);
    return {ctx, calls};
  }

  test(`${path}: a signed-out session renders only the gate in every tab`, () => {
    for (const tab of TAB_IDS) {
      const {ctx, calls} = buildContext({signedIn: false, activeTab: tab});
      const html = ctx.renderGuildSyncTabContent();
      const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

      assert.match(html, /class="guildsync-tab-panel guildsync-auth-gate"/, `${tab} is missing the gate panel`);
      assert.match(html, /class="guildsync-auth-gate-note">Authenticated Users Only</);
      assert.match(html, /id="guildSyncAuthGateLoginButton"/);
      assert.match(html, /class="discord-login-button"/, 'the gate must reuse the header login button');
      assert.equal(text, 'Authenticated Users Only Login with Discord', `${tab} rendered content besides the gate`);
      assert.doesNotMatch(html, /-data>|<overlays>/);
      assert.deepEqual(calls, [], `${tab} rendered data for a signed-out session`);
    }
  });

  test(`${path}: a signed-in session renders the active tab data without the gate`, () => {
    const {ctx, calls} = buildContext({signedIn: true, activeTab: 'discord-members'});
    const html = ctx.renderGuildSyncTabContent();

    assert.equal(html, '<discord-member-panel-data><overlays>');
    assert.deepEqual(calls, ['discord-member-panel']);
    assert.doesNotMatch(html, /guildsync-auth-gate/);
    assert.doesNotMatch(html, /Authenticated Users Only/);
  });
}
