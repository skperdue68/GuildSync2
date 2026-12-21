import {smartChatMsgPublicationReply} from './smartchatmsg-publication.js';
import {createSmartChatMsgAccess} from './smartchatmsg-access.js';
import {pendingReceiptCount, createReceiptTrayPublisher} from './receipt-tray.js';
import {manualBrowserURL} from './manual-browser.js';
import {loadOnlineManualURL} from './help-source.js';
import {wireGuildToolsLauncher, decorateProfileMenu, resetGuildToolsLauncher} from './guild-tools.js';
const profileOpenSections = new Set();
import {createGuildChatPanel} from './guild-chat-panel.js';
import {discordDisplayName,renderDiscordNames,createMemberHistoryFallback,getMemberLinkMatchStrength,observeMemberLinkSummary} from './member-discovery.js';
import './discord-reminders.css';
import {createDiscordReminderControls} from './discord-reminders.js';
import './sheets-export-queue.css';
import {createSheetsExportQueuePanel} from './sheets-export-queue-panel.js';
import './eso-account-rename.css';
import {createEsoAccountRename} from './eso-account-rename.js';
import {createDesktopSupport} from './desktop-support.js';
import './desktop-support.css';
import {matchApplicationsToJoins,renderJoinApplication} from './application-history.js';
import './application-history.css';
import {
  biweeklySalesEndAtOrAfter as scheduledBiweeklySalesEndAtOrAfter,
  monthlySalesEndAtOrAfter as scheduledMonthlySalesEndAtOrAfter,
  previousMonthlySalesEnd as scheduledPreviousMonthlySalesEnd,
  nextMonthlySalesEnd as scheduledNextMonthlySalesEnd,
  shiftRaffleSalesEnd as scheduledShiftRaffleSalesEnd,
  isLastRaffleInEasternMonth as scheduledIsLastRaffleInEasternMonth
} from './raffle-schedule.js';
import {createVoiceHotkeyController} from './voice-hotkey.js';
import {canEditGuildSyncRole,canIngestGuildSyncRole,canManageGuildSyncLinksRole,canPerformGuildSyncEvent} from './role-permissions.js';
import {renderRoleViewControls} from './role-view-controls.js'; // Retained for restoration; see docs/admin-user-switch.md.
import {renderUserSwitchControls,canUseUserSwitch} from './user-switch-controls.js';
import {createUserAdministrationPanel,pendingBadge} from './user-administration.js';
import './user-administration.css';
import {reconcileDataRows,syncDataHTML,syncDataText} from './live-data-view.js';
import {createConfigurationPanel,createAccordionState,wireReportAccordions} from './admin-configuration.js';
import {createCommunityStatisticsPanel} from './community-statistics.js';
import {createSystemDiagnosticsPanel,canViewSystemDiagnostics} from './system-diagnostics.js';
import './system-diagnostics.css';
import './desktop-diagnostics.css';
import {createGuildFundraisingPanel} from './guild-fundraising-report.js';
import './style.css';
import './member-history-shortcuts.css';
import {renderMemberHistoryButton, createMemberHistoryActions} from './member-history-shortcuts.js';
import splashImage from './assets/splash.png';
import appIcon from './assets/icon.png';
import guildSyncLogo from './assets/GuildSync-Graphic.png';
import helpIcon from './assets/help-icon.webp';
import { io } from 'socket.io-client';

import {
  ShowMainWindow,
  SaveWindowState,
  MaximizeWindow,
  MinimizeWindow,
  CloseWindow,
  StartDiscordLogin,
  GetGuildSyncSession,
  LogoutGuildSync,
  StartGuildSyncFileWatcher,
  StopGuildSyncFileWatcher,
  GetGuildSyncFileWatcherStatus,
  SetGuildSyncSavedVarsWatchFileEnabled,
  GetSavedVarsDirSetting,
  SetSavedVarsDirSetting,
  GetESORunningStatus,
  CollectGuildSyncBankingData,
  CommitGuildSyncBankingData,
  WriteDepositMailToGuildSyncBanking,
  CollectDepositMailAckFromGuildSyncBanking,
  CleanupDepositMailAckFromGuildSyncBanking,
  FlushPendingDepositMailAckCleanup,
  FlushPendingDiscordReminderAckCleanup,
  CollectGuildSyncRosterData,
  CommitGuildSyncRosterData,
  CollectGuildSyncApplicationsData,
  CommitGuildSyncApplicationsData,
  CollectGuildSyncTraderData,
  CommitGuildSyncTraderData,
  CollectGuildSyncChatData,
  CommitGuildSyncChatData,
  GetDesktopDiagnostics,
  SetDesktopDiagnosticReporting,
  CreateDesktopDiagnosticReport,
  MarkDesktopDiagnosticReport,
  ExportDesktopDiagnostics,
  RecordDesktopDiagnosticConnection,
  RecordDesktopDiagnosticAuth,
  RecordDesktopDiagnosticSync,
  RecordDesktopDiagnosticEvent
} from '../bindings/GuildSync/app.js';

import * as AppBridge from '../bindings/GuildSync/app.js';
const publishReceiptTrayCount = createReceiptTrayPublisher(count => typeof AppBridge?.SetPendingReceiptCount === 'function' ? AppBridge.SetPendingReceiptCount(count) : Promise.resolve());
import {Browser, Dialogs, Events} from '@wailsio/runtime';
import {createEventsOn} from './desktop-events.mjs';
import {uploadGuildChatAndMaybeClear} from './chat-upload.js';
const EventsOn = createEventsOn(Events);
const BrowserOpenURL = url => Browser.OpenURL(url);

const GUILDSYNC_APP_VERSION = '2.3.8';
const VERSION_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const PENDING_BANKING_UPLOADS_STORAGE_KEY = 'guildsync-pending-banking-uploads';
const PENDING_TRADER_UPLOADS_STORAGE_KEY = 'guildsync-pending-trader-uploads';
const PENDING_DEPOSIT_MAIL_STORAGE_KEY = 'guildsync-pending-deposit-mail';
const ESO_STATUS_POLL_INTERVAL_MS = 5000;
const DEPOSIT_MAIL_AVAILABILITY_POLL_INTERVAL_MS = 30 * 1000;
const ROSTER_REFRESH_POLL_INTERVAL_MS = 30 * 60 * 1000;
const PENDING_ROSTER_UPLOADS_STORAGE_KEY = 'guildsync-pending-roster-uploads';
const PENDING_APPLICATIONS_UPLOADS_STORAGE_KEY = 'guildsync-pending-applications-uploads';

const TRANSIENT_MESSAGE_TTL_MS = 60 * 1000;
const MESSAGE_VISIBLE_MS = 7000;
const MESSAGE_FADE_MS = 1400;
const LONG_MESSAGE_INITIAL_WAIT_MS = 2400;
const LONG_MESSAGE_REPEAT_WAIT_MS = 4000;
const LONG_MESSAGE_SCROLL_PIXELS_PER_SECOND = 38;

const app = document.querySelector('#app');

let saveTimer = null;
let resizeObserver = null;
let resizeHandlerAttached = false;
let profileMenuOpen = false;
let sessionGeneration = 0;
let userSwitchOptions = [];
let savedVarsDirAccountValue = '';
let userSettingsDialogOpen = false;
let userSettingsSaving = false;
let userSettingsError = '';
let userSettingsInfo = null;
let userSettingsForm = { savedVarsDir: '' };
let desktopDiagnosticsInfo = null;
let desktopDiagnosticsLoading = false;
let desktopDiagnosticsError = '';
let desktopDiagnosticsNotice = '';
let desktopDiagnosticsLogsOpen = false;
let desktopDiagnosticsSaving = false;
let desktopDiagnosticsSubmitting = false;
let desktopDiagnosticsAutoTimer = null;
let userSwitchBusy = false;
let userSwitchTransition = false;
let desktopVersionAccepted = false;
let desktopVersionHandshakeTimer = null;
const desktopSupport=createDesktopSupport({onBlocked:stopUnsupportedDesktop});
const userAdministrationPanel=createUserAdministrationPanel({request:(event,payload)=>emitSocketWithAck(event,payload,30000),getUser:()=>guildSyncSession.user,onCount:updateUserAdministrationBadge});
let versionCheckTimer = null;
let bankingUploadQueueProcessing = false;
let rosterUploadQueueProcessing = false;
let applicationsUploadQueueProcessing = false;
let traderUploadQueueProcessing = false;
let chatUploadRunning = false;
let guildSyncFileWatcherStatus = null;
let esoRunningStatus = { running: false, message: '' };
let esoStatusPollTimer = null;
let depositMailAvailabilityPollTimer = null;
let depositMailCheckoutRunning = false;
let depositMailPendingWriteRunning = false;
let depositMailPendingWriteAutoTimer = null;
let depositMailAckCleanupFlushRunning = false;
let discordReminderAckCleanupFlushRunning = false;

let systemMessages = new Map();
let systemMessageTimers = new Map();

let activeSystemMessageID = '';
let systemMessageDisplayActive = false;
let systemMessageIsTransitioning = false;
let systemMessageTimeouts = [];

let guildSyncSession = {
  logged_in: false,
  allowed: false,
  status_message: ''
};

// Signed-in people on the server (self excluded when rendered) and whether the
// last ESO state we told the server about is still current.
let guildSyncPresence = { users: [], total: 0, eso_running: 0 };
let reportedEsoPresence = null;

let desktopClientUpdateInfo = {
  updateRequired: false,
  latestVersion: '',
  downloadUrl: '',
  fileName: '',
  platformLabel: ''
};

let socket = null;
const voiceHotkey = createVoiceHotkeyController({
  bridge: AppBridge,
  eventsOn: EventsOn, getSocket: () => socket, authenticated: () => isAuthenticatedSession() && !userSwitchTransition && !guildSyncSession.user?.user_switch?.active,
  changed: () => {
    if (!profileMenuOpen) return;
    const menu = document.querySelector('#discordProfileMenu');
    const mount = menu?.querySelector('#voiceHotkeyMount');
    if (!mount) return;
    const scrollTop = menu.scrollTop;
    mount.innerHTML = voiceHotkey.renderVoice();
    voiceHotkey.wire(menu);
    menu.scrollTop = scrollTop;
  }
});
window.addEventListener('pagehide', () => voiceHotkey.stop());

const memberHistoryActions = createMemberHistoryActions({openRoster:openRosterMemberHistory, openDiscord:openDiscordMemberHistory});
const discordReminderControls=createDiscordReminderControls({
  request:payload=>emitSocketWithAck('guildsync:discord-reminders',payload),
  bridge:AppBridge,canEdit:canEditGuildSyncData,changed:()=>refreshRosterDataFromBackend()
});
let discordHistoryLoadGeneration = 0;
let rosterHistorySearchGeneration = 0;
let discordMembers = [];
let discordRoles = [];
let discordLastRefreshValue = null;
let discordDataLoading = false;
let discordRefreshRequestRunning = false;
let discordDataError = '';
let discordSearchText = '';
let discordSelectedRoleNames = new Set();
let discordSelectedLinkStatuses = new Set();
let discordSortColumn = 'display_name';
let discordSortDirection = 'asc';
let discordSearchSelectionStart = null;
let discordSearchSelectionEnd = null;

let rosterMembers = [];
let rosterLastRefreshValue = null;
let rosterDataLoading = false;
// The freshness stamp the backend holds, used to decide whether the roster header
// needs a Refresh button at all.
let rosterServerRefreshValue = null;
let rosterRefreshPollTimer = null;
let rosterAutoRefreshAttempted = false;
let rosterSearchText = '';
let rosterSearchSelectionStart = null;
let rosterSearchSelectionEnd = null;
let rosterSelectedRankNames = new Set();
let rosterSelectedLinkStatuses = new Set();
let rosterSortColumn = '';
let rosterSortDirection = '';
let rosterSearchActiveIndex = -1;
let rosterHistoryDialogOpen = false;
let rosterHistorySearchText = '';
let rosterHistoryMatches = [];
let rosterHistorySelectedAccount = '';
let rosterHistoryApplications = [];
let rosterHistoryApplicationsLoaded = false;
let rosterHistoryLoadGeneration = 0;
let rosterHistoryEvents = [];
let rosterHistoryLoading = false;
let rosterHistoryError = '';
let rosterHistorySearchTimer = null;
let rosterHistoryActiveMatchIndex = -1;
let rosterNotesDialogOpen = false;
let rosterNotesDialogAccountName = '';
let rosterNotesDialogNotes = [];
let rosterNotesLoadGeneration = 0;
let rosterNotesDialogLoading = false;
let rosterNotesDialogSaving = false;
let rosterNotesDialogError = '';
let rosterNotesDialogNewNote = '';
let discordHistoryDialogOpen = false;
let discordHistorySearchText = '';
let discordHistoryMatches = [];
let discordHistorySelectedID = '';
let discordHistorySelectedName = '';
let discordHistoryEvents = [];
let discordHistoryLoading = false;
let discordHistoryError = '';
let discordHistorySearchTimer = null;
let discordHistorySearchGeneration = 0;
const DISCORD_HISTORY_SEARCH_DEBOUNCE_MS = 650;
let discordHistoryActiveMatchIndex = -1;
let associateTicketReportDialogOpen = false;
let associateTicketReportRows = [];
let associateTicketReportLoading = false;
let associateTicketReportError = '';
let discordRankAuditReportDialogOpen = false;
let discordRankAuditReportRows = [];
let discordRankAuditReportLoading = false;
let discordRankAuditReportError = '';
let discordLastSeenReportDialogOpen = false;
let discordLastSeenReportRows = [];
let discordLastSeenReportLoading = false;
let discordLastSeenReportError = '';
let discordLastSeenReportSearchTerm = '';
let discordLastSeenReportLinkStatusFilter = '';
let discordLastSeenReportSortColumn = '';
let discordLastSeenReportSortDirection = '';
let memberLinks = [];
// The change history is a small side panel of the member link report. State lives in
// the module so the report's re-render keeps it open while events load.
let memberLinkHistory = { pair: null, events: [], loading: false, error: '' };
// "Why?" for one ESO account: the matcher's own scores, rendered next to the report.
let memberLinkDiagnostics = { pair: null, data: null, loading: false, error: '' };
let memberLinksLoading = false;
let memberLinksError = '';
let memberLinksReportDialogOpen = false;
let memberLinksReportSearchTerm = '';
let memberLinksReportActionFilter = '';
let memberLinksReportStatusFilter = '';
let memberLinksReportMethodFilter = '';
let memberLinksReportSelectedRowIndex = -1;
let memberLinksReportScrollTop = 0;
let memberLinkDialogOpen = false;
let memberLinkDialogContext = null;
let memberLinkDialogOptions = [];
let memberLinkDialogLoading = false;
let memberLinkDialogError = '';
let memberLinkDialogSearchTerm = '';
let memberLinkDialogSelectedOptionIndex = -1;
let membershipDMPreferences = {};
let membershipDMPreferenceSummary = null;
let membershipDMPreferenceLoadPromise = null;
let guildSyncConfirmDialogOpen = false;
let guildSyncConfirmDialog = null;
let guildSyncConfirmResolve = null;

const MEMBER_LINK_STATUS_FILTERS = [
  { id: 'linked', label: 'Linked' },
  { id: 'fuzzy', label: 'Fuzzy / Candidate' },
  { id: 'manual', label: 'Manual' },
  { id: 'unavailable', label: 'Link Unavailable' },
  { id: 'unlinked', label: 'Unlinked' },
];

let bankingEntries = [];
let raffleBonusSettings = null;
let raffleBonusDraft = null;
let bonusResetToDefaults = false;
const reportsAccordion=createAccordionState();
const communityStatisticsPanel=createCommunityStatisticsPanel({request:(event,payload)=>emitSocketWithAck(event,payload,30000),getSessionKey:()=>isAuthenticatedSession()?`${guildSyncSession.token}:${guildSyncSession.user?.discord_user_id}:${sessionGeneration}`:''});
const guildFundraisingPanel=createGuildFundraisingPanel({request:(event,payload)=>emitSocketWithAck(event,payload,180000),getSessionKey:()=>isAuthenticatedSession()?`${guildSyncSession.token}:${guildSyncSession.user?.discord_user_id}:${sessionGeneration}`:'',canEdit:()=>guildSyncSession?.user?.role === 'admin'});
const adminConfigurationPanel=createConfigurationPanel({canEdit:()=>guildSyncSession?.user?.role === 'admin'});
const sheetsExportQueuePanel=createSheetsExportQueuePanel({request:(event,payload)=>emitSocketWithAck(event,payload,30000),canAdmin:()=>guildSyncSession?.user?.role === 'admin'});
const systemDiagnosticsPanel=createSystemDiagnosticsPanel({
  request:(event,payload)=>emitSocketWithAck(event,payload,60000),
  getSessionKey:()=>isAuthenticatedSession()?`${guildSyncSession.token}:${guildSyncSession.user?.discord_user_id}:${sessionGeneration}`:'',
  canAccess:()=>canViewSystemDiagnostics(guildSyncSession?.user),
  onChange:()=>renderGuildSyncTabLayout()
});
let raffleBonusRaffles = [];
let selectedBonusRaffle = '';
let raffleBonusSettingsRequested = false;
let raffleBonusSettingsError = '';
let bankingActiveSection = 'biweekly';
let bankingLastRefreshValue = null;
let bankingDataLoading = false;
let bankingExportGridOpen = false;
let bankingExportSection = 'biweekly';
let bankingMoveDialogOpen = false;
let bankingMoveSubmitting = false;
let bankingMoveError = '';
let bankingMoveEntry = null;
let bankingMoveForm = { targetType: 'other', note: '', tickets: '' };
let bankingHistoryDialogOpen = false;
let bankingHistorySearchText = '';
let bankingHistoryMatches = [];
let bankingHistoryRecords = [];
let bankingHistorySelectedAccount = '';
let bankingHistoryLoading = false;
let bankingHistoryError = '';
let bankingHistorySearchTimer = null;
let bankingHistoryActiveMatchIndex = -1;
let manualBiweeklyTicketDialogOpen = false;
let manualBiweeklyTicketSubmitting = false;
let manualBiweeklyTicketError = '';
let manualBiweeklyTicketForm = { accountName: '', note: '', ticketType: 'biweekly', goldValue: '', tickets: '' };
let manualBiweeklyTicketAccountSearchText = '';
let manualBiweeklyTicketActiveMatchIndex = -1;
let manualBiweeklyTicketAccountDropdownOpen = false;
let bankingRafflePeriodOffsets = {
  biweekly: 0,
  monthly: 0
};

const BANKING_RAFFLE_AFTER_SALES_SECONDS = 60 * 60;

const GUILDSYNC_TABS = [
  { id: 'discord-members', label: 'Discord Member Data', shortLabel: 'Discord', icon: 'discord' },
  { id: 'eso-members', label: 'Guild Roster', shortLabel: 'Roster', icon: 'swords' },
  { id: 'guild-chat', label: 'Guild Chat', shortLabel: 'Guild Chat', icon: 'chat' },
  { id: 'more', label: 'Bank Deposits / Raffle Tickets', shortLabel: 'Banking', icon: 'bank' },
  { id: 'settings', label: 'Reports', shortLabel: 'Reports', icon: 'reports' },
  { id: 'admin', label: 'Admin', shortLabel: 'Admin', icon: 'gear' }
];

// Server-supplied rank gates. Visible is the default when an older server does
// not send them; the session response sets them before the first render, and the
// backend re-sends them whenever an administrator or roster change alters them.
const GUILD_VISIBILITY_DEFAULTS = { guild_chat: true, banking_other: true };
let guildVisibility = { ...GUILD_VISIBILITY_DEFAULTS };

const guildChatPanel = createGuildChatPanel({openExternal: BrowserOpenURL, onError: error => addSystemMessage('guild-chat-browser-error', `Guild Chat: ${formatError(error)}`), onNotice: message => addSystemMessage('guild-chat-notice', message),
  requestRange: range => emitSocketWithAck('guildsync:request-guild-chat-range', range, 30000),
  requestChannels: () => emitSocketWithAck('guildsync:request-guild-chat-channels', {}, 30000),
  sendTranscript: payload => emitSocketWithAck('guildsync:send-guild-chat-transcript', payload, 90000)});
let activeGuildSyncTab = GUILDSYNC_TABS[0].id;
let bankingHistoryGeneration = 0;
let stopMemberLinkSummaryObserver = null;
const memberHistoryFallback = createMemberHistoryFallback({
  context: getMemberHistoryFallbackContext,
  request: (kind, query) => emitSocketWithAck(kind === 'discord' ? 'guildsync:request-discord-member-history' : 'guildsync:request-roster-rank-history', { query }, 30000),
  open: openMemberHistoryFallback
});
const pendingTabDataRefreshes = new Set();

function showSplash() {
  app.innerHTML = `
    <main class="splash-screen">
      <img src="${splashImage}" alt="GuildSync Splash" class="splash-image" />
    </main>
  `;

  setTimeout(async () => {
    await ShowMainWindow();
    await loadExistingSession();
    showMainWindow();
    connectSocket();
    await syncGuildSyncFileWatcherWithAuthState();
  }, 5000);
}

async function loadExistingSession() {
  try {
    guildSyncSession = await GetGuildSyncSession();
    if (guildSyncSession?.guild_visibility) applyGuildVisibility(guildSyncSession.guild_visibility);
  } catch (error) {
    guildSyncSession = {
      logged_in: false,
      allowed: false,
      status_message: ''
    };

    addSystemMessage('session-error', formatError(error), {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
  }
}

function showMainWindow() {
  if (desktopSupport.blocked) return showUnsupportedDesktopScreen();
  app.innerHTML = `
    <main class="main-window">
      <header class="title-bar">
        <div class="title-bar-drag-region">
          <img src="${appIcon}" alt="" class="title-icon" />
          <span class="app-title">GuildSync</span>
        </div>

        <div class="window-buttons">
          <button id="minimizeButton" class="window-button" title="Minimize">−</button>
          <button id="maximizeButton" class="window-button" title="Maximize">□</button>
          <button id="closeButton" class="window-button close-button" title="Close">×</button>
        </div>
      </header>

      <section class="main-surface">
        <div class="compact-app-header">
          <div class="compact-brand">
            <img src="${guildSyncLogo}" alt="GuildSync" class="compact-brand-logo" />
            <div class="compact-brand-text">
              <div class="compact-brand-title">GuildSync</div>
              <div class="compact-brand-version">Version ${escapeHtml(GUILDSYNC_APP_VERSION)}</div>
            </div>
            <button id="headerHelpButton" class="help-launcher" type="button" title="GuildSync help" aria-label="Open the GuildSync user manual"><img src="${helpIcon}" alt="" /></button>
          </div>
          <div class="compact-header-actions">
            <div id="desktopUpdateArea" class="desktop-update-area"></div>
            <div id="discordArea" class="discord-area"></div>
          </div>
        </div>

        <nav class="guildsync-tabs" aria-label="GuildSync sections">
          ${renderGuildSyncTabs()}
        </nav>

        <section id="guildSyncTabContent" class="guildsync-tab-content web-upload-banner-dismissed" aria-live="polite">
          ${renderGuildSyncTabContent()}
        </section>

        <footer class="status-bar">
          <div id="statusMessageViewport" class="status-message-viewport" aria-live="polite">
            <div id="statusMessageTrack" class="status-message-track"></div>
          </div>
          <div id="guildSyncPresence" class="guildsync-presence" hidden>
            <span class="guildsync-presence-pip" aria-hidden="true"></span>
            <span id="guildSyncPresenceLabel" class="guildsync-presence-label"></span>
            <div id="guildSyncPresenceTooltip" class="guildsync-presence-tooltip" role="tooltip"></div>
          </div>
          <div class="status-spacer"></div>
          <div class="status-connection-wrap" aria-live="polite">
            <span id="esoRunningLabel" class="status-connection-label eso-running-label">ESO Status Unknown</span>
            <span id="statusConnectionLabel" class="status-connection-label">Server Unavailable</span>
            <div id="statusDot" class="status-dot" title="Websocket not connected"></div>
          </div>
        </footer>
      </section>
    </main>
  `;

  document
    .querySelector('#minimizeButton')
    .addEventListener('click', async () => {
      await MinimizeWindow();
    });

  document
    .querySelector('#closeButton')
    .addEventListener('click', async () => {
      await SaveWindowState();
      await CloseWindow();
    });

  document
    .querySelector('#maximizeButton')
    .addEventListener('click', async () => {
      await MaximizeWindow();
    });

  document.querySelector('#headerHelpButton')?.addEventListener('click', () => openUserManual());

  renderDiscordArea();
  renderDesktopUpdateArea();
  wireGuildSyncTabs();
  refreshGuildSyncPresence();
  wireGuildChatPanel();
  wireDiscordMemberDataPanel();
  wireEsoRosterPanel();
  wireBankDepositsPanel();
  wireReportPanels();
  wireManualBiweeklyTicketDialog();
  wireMemberLinkDialog();
  wireAssociateTicketReportDialog();
  wireDiscordRankAuditReportDialog();
  wireDiscordLastSeenReportDialog();
  wireMemberLinksReportDialog();
  wireDiscordHistoryDialog();
  wireGuildSyncConfirmDialog();
  updateStatusDot();
  requestSystemMessageDisplayUpdate();

  if (!resizeHandlerAttached) {
    window.addEventListener('resize', () => {
      debounceSaveWindowState();
      recalculateCurrentSystemMessage();
    });

    startWindowResizeObserver();

    resizeHandlerAttached = true;
  }
}


function getVisibleGuildSyncTabs() {
  return GUILDSYNC_TABS.filter(tab => tab.id !== 'guild-chat' || guildVisibility.guild_chat !== false);
}

function isBankingOtherVisible() {
  return guildVisibility.banking_other !== false;
}

function applyGuildVisibility(payload = {}) {
  const next = {
    guild_chat: payload.guild_chat !== false,
    banking_other: payload.banking_other !== false
  };
  const changed = next.guild_chat !== guildVisibility.guild_chat || next.banking_other !== guildVisibility.banking_other;
  guildVisibility = next;
  if (!changed) return;
  const visibleTabs = getVisibleGuildSyncTabs();
  if (!visibleTabs.some(tab => tab.id === activeGuildSyncTab)) {
    activeGuildSyncTab = visibleTabs[0]?.id || GUILDSYNC_TABS[0].id;
  }
  if (!isBankingOtherVisible()) {
    if (bankingActiveSection === 'other') bankingActiveSection = 'biweekly';
    if (bankingExportSection === 'other') bankingExportSection = 'biweekly';
  }
  renderGuildSyncTabLayout();
}

function renderGuildSyncTabs() {
  return getVisibleGuildSyncTabs()
    .map((tab) => {
      const isActive = tab.id === activeGuildSyncTab;

      const showMailAttention = shouldShowBankingMailTabAttention(tab.id, isActive);
      const attentionCount = showMailAttention ? getBankingMailAttentionCount() : 0;
      const attentionTitle = showMailAttention
        ? `Deposit mail needs attention: ${attentionCount} item${attentionCount === 1 ? '' : 's'} ready to check out.`
        : '';

      return `
        <button
          class="guildsync-tab${isActive ? ' active' : ''}${showMailAttention ? ' banking-mail-attention' : ''}"
          type="button"
          data-tab-id="${escapeAttribute(tab.id)}"
          aria-selected="${isActive ? 'true' : 'false'}"
          aria-label="${escapeAttribute(tab.label)}"
          ${attentionTitle ? `title="${escapeAttribute(attentionTitle)}"` : ''}
        >
          <span class="guildsync-tab-icon" aria-hidden="true">${getGuildSyncTabIcon(tab.icon)}</span>
          <span class="guildsync-tab-label"><span class="guildsync-tab-label-wide">${escapeHtml(tab.label)}</span><span class="guildsync-tab-label-compact" aria-hidden="true">${escapeHtml(tab.shortLabel || tab.label)}</span></span>
          ${showMailAttention ? `<span class="guildsync-tab-mail-badge" aria-label="${escapeAttribute(attentionTitle)}">${attentionCount > 99 ? '99+' : escapeHtml(String(attentionCount))}</span>` : ''}
        </button>
      `;
    })
    .join('');
}

function getBankingMailAttentionCount() {
  if (!canEditGuildSyncData()) {
    return 0;
  }

  // Attention is for records still available to check out, not mail already queued or written.
  return getUnsentDepositMailCount();
}

function shouldShowBankingMailTabAttention(tabId, isActive) {
  if (tabId !== 'more' || isActive) {
    return false;
  }

  return getBankingMailAttentionCount() > 0;
}

function getGuildSyncTabIcon(icon) {
  if (icon === 'discord') {
    return `
      <svg class="guildsync-tab-svg" viewBox="0 0 127.14 96.36" xmlns="http://www.w3.org/2000/svg">
        <path fill="currentColor" d="M107.7,8.07A105.15,105.15,0,0,0,81.47,0a72.06,72.06,0,0,0-3.36,6.83A97.68,97.68,0,0,0,49,6.83,72.37,72.37,0,0,0,45.64,0,105.89,105.89,0,0,0,19.39,8.09C2.79,33.35-1.71,57.98.54,82.26A105.73,105.73,0,0,0,32.71,96.36a77.7,77.7,0,0,0,6.89-11.26,68.42,68.42,0,0,1-10.85-5.18c.91-.66,1.8-1.34,2.66-2A75.57,75.57,0,0,0,95.73,78c.87.71,1.76,1.39,2.66,2a68.68,68.68,0,0,1-10.87,5.19,77,77,0,0,0,6.89,11.25A105.25,105.25,0,0,0,126.6,82.25C129.24,54.09,122.09,29.69,107.7,8.07ZM42.45,65.69C35.93,65.69,30.6,59.77,30.6,52.49s5.23-13.2,11.85-13.2S54.3,45.21,54.3,52.49,49.06,65.69,42.45,65.69Zm42.24,0c-6.52,0-11.85-5.92-11.85-13.2s5.24-13.2,11.85-13.2S96.54,45.21,96.54,52.49,91.3,65.69,84.69,65.69Z"/>
      </svg>
    `;
  }

  if (icon === 'chat') return '<svg class="guildsync-tab-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-3 3v-11.5A8.5 8.5 0 0 1 9.5 3h3a8.5 8.5 0 0 1 8.5 8.5Z"/></svg>';

  if (icon === 'swords') {
    return '⚔';
  }

  if (icon === 'gear') {
    return '⚙';
  }

  if (icon === 'reports') {
    return '<svg class="guildsync-tab-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 20V4"/><path d="M4 20h17"/><rect x="7.5" y="12" width="3.2" height="5" rx=".6"/><rect x="13" y="8.5" width="3.2" height="8.5" rx=".6"/><rect x="18.3" y="5" width="3.2" height="12" rx=".6"/></svg>';
  }

  if (icon === 'bank') {
    return `
      <svg class="guildsync-tab-svg" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path fill="currentColor" d="M12 2.25 3.2 6.6a1 1 0 0 0 .44 1.9h16.72a1 1 0 0 0 .44-1.9L12 2.25Zm-5.75 7.5a.75.75 0 0 0-.75.75v6.75H4.75a.75.75 0 0 0 0 1.5h14.5a.75.75 0 0 0 0-1.5h-.75V10.5a.75.75 0 0 0-1.5 0v6.75h-2.25V10.5a.75.75 0 0 0-1.5 0v6.75h-2.5V10.5a.75.75 0 0 0-1.5 0v6.75H7V10.5a.75.75 0 0 0-.75-.75ZM4 20.25a.75.75 0 0 0 0 1.5h16a.75.75 0 0 0 0-1.5H4Z"/>
      </svg>
    `;
  }

  return '…';
}

function renderGuildSyncTabContent() {
  if (desktopSupport.blocked) return '';
  // No guild data is rendered until the session is signed in and authorized.
  if (!isAuthenticatedSession()) {
    return renderAuthenticatedUsersOnlyGate();
  }
  const visibleTabs = getVisibleGuildSyncTabs();
  const activeTab = visibleTabs.find((tab) => tab.id === activeGuildSyncTab) || visibleTabs[0] || GUILDSYNC_TABS[0];
  let content = '';

  if (activeTab.id === 'discord-members') {
    content = renderDiscordMemberDataPanel();
  } else if (activeTab.id === 'eso-members') {
    content = renderEsoRosterPanel();
  } else if (activeTab.id === 'guild-chat') {
    content = guildChatPanel.render();
  } else if (activeTab.id === 'more') {
    content = renderBankDepositsPanel();
  } else if (activeTab.id === 'settings') {
    content = renderReportsPanel();
  } else if (activeTab.id === 'admin') {
    content = renderAdminPanel();
  } else {
    content = `
      <div class="guildsync-tab-panel" data-active-tab="${escapeAttribute(activeTab.id)}">
        <div class="guildsync-tab-panel-placeholder">
          ${escapeHtml(activeTab.label)} content will appear here.
        </div>
      </div>
    `;
  }

  const overlays = renderGuildSyncTabOverlays();
  return activeTab.id === 'guild-chat'
    ? `${content}<div class="guild-chat-overlays">${overlays}</div>`
    : `${content}${overlays}`;
}

function renderAuthenticatedUsersOnlyGate() {
  return `
    <div class="guildsync-tab-panel guildsync-auth-gate" data-active-tab="${escapeAttribute(activeGuildSyncTab)}">
      <div class="guildsync-auth-gate-body">
        <p class="guildsync-auth-gate-note">Authenticated Users Only</p>
        ${renderDiscordLoginButton('guildSyncAuthGateLoginButton')}
      </div>
    </div>
  `;
}

function wireGuildChatPanel() {
  const content = document.querySelector('#guildSyncTabContent');
  const chatActive = activeGuildSyncTab === 'guild-chat';
  content?.classList?.toggle('guild-chat-active', chatActive);
  content?.closest?.('.main-surface')?.classList.toggle('guild-chat-active', chatActive);
  guildChatPanel.setActive(chatActive);
  guildChatPanel.wire(document);
}

function renderGuildSyncTabOverlays() {
  return `
    ${manualBiweeklyTicketDialogOpen ? renderManualBiweeklyTicketDialog() : ''}
    ${bankingMoveDialogOpen ? renderBankingMoveDialog() : ''}
    ${userSettingsDialogOpen ? renderUserSettingsDialog() : ''}
    ${bankingHistoryDialogOpen ? renderBankingHistoryDialog() : ''}
    ${memberLinkDialogOpen ? renderMemberLinkDialog() : ''}
    ${associateTicketReportDialogOpen ? renderAssociateTicketReportDialog() : ''}
    ${discordRankAuditReportDialogOpen ? renderDiscordRankAuditReportDialog() : ''}
    ${discordLastSeenReportDialogOpen ? renderDiscordLastSeenReportDialog() : ''}
    ${memberLinksReportDialogOpen ? renderMemberLinksReportDialog() : ''}
    ${guildSyncConfirmDialogOpen ? renderGuildSyncConfirmDialog() : ''}
  `;
}

function isBlockingModalOpen({ ignoreHistory = false } = {}) {
  return userAdministrationPanel.isOpen || guildSyncConfirmDialogOpen
    || (!ignoreHistory && rosterHistoryDialogOpen)
    || (!ignoreHistory && discordHistoryDialogOpen)
    || manualBiweeklyTicketDialogOpen
    || bankingMoveDialogOpen
    || userSettingsDialogOpen
    || (!ignoreHistory && bankingHistoryDialogOpen)
    || memberLinkDialogOpen
    || rosterNotesDialogOpen
    || associateTicketReportDialogOpen
    || discordRankAuditReportDialogOpen
    || discordLastSeenReportDialogOpen
    || memberLinksReportDialogOpen
    || bankingExportGridOpen;
}

function closeTopOpenModal() {
  // Confirmation dialogs are intentionally modal-locking: Escape and overlay clicks do not close them.
  // The user must choose Cancel or the confirmation action.
  if (guildSyncConfirmDialogOpen) {
    return false;
  }
  if (memberLinksReportDialogOpen) {
    closeMemberLinksReportDialog();
    return true;
  }
  if (discordLastSeenReportDialogOpen) {
    closeDiscordLastSeenReportDialog();
    return true;
  }
  if (discordRankAuditReportDialogOpen) {
    closeDiscordRankAuditReportDialog();
    return true;
  }
  if (associateTicketReportDialogOpen) {
    closeAssociateTicketReportDialog();
    return true;
  }
  if (memberLinkDialogOpen) {
    closeMemberLinkDialog();
    return true;
  }
  if (rosterNotesDialogOpen) {
    closeRosterNotesDialog();
    return true;
  }
  if (bankingMoveDialogOpen) {
    closeBankingMoveDialog();
    return true;
  }
  if (bankingHistoryDialogOpen) {
    closeBankingHistoryDialog();
    renderGuildSyncTabLayout();
    return true;
  }
  if (manualBiweeklyTicketDialogOpen) {
    manualBiweeklyTicketDialogOpen = false;
    renderGuildSyncTabLayout();
    return true;
  }
  if (rosterHistoryDialogOpen) {
    rosterHistoryDialogOpen = false;
    esoAccountRename.reset();
    renderGuildSyncTabLayout();
    return true;
  }
  if (discordHistoryDialogOpen) {
    discordHistoryLoadGeneration++;
    discordHistoryDialogOpen = false;
    renderGuildSyncTabLayout();
    return true;
  }
  if (bankingExportGridOpen) {
    bankingExportGridOpen = false;
    renderGuildSyncTabLayout();
    return true;
  }
  return false;
}

function handleGlobalModalEscape(event) {
  if (event.key !== 'Escape') return;
  if (closeTopOpenModal()) {
    event.preventDefault();
    event.stopPropagation();
  }
}

if (!window.guildSyncGlobalModalEscapeAttached) {
  window.addEventListener('keydown', handleGlobalModalEscape, true);
  window.addEventListener('resize', updateHistoryNavigation);
  window.guildSyncGlobalModalEscapeAttached = true;
}


function openGuildSyncConfirmDialog(options = {}) {
  return new Promise((resolve) => {
    if (guildSyncConfirmResolve) {
      guildSyncConfirmResolve(false);
    }

    guildSyncConfirmDialogOpen = true;
    guildSyncConfirmDialog = {
      title: options.title || 'Confirm Action',
      message: options.message || 'Are you sure?',
      detail: options.detail || '',
      confirmLabel: options.confirmLabel || 'Confirm',
      cancelLabel: options.cancelLabel || 'Cancel',
      confirmClass: options.confirmClass || 'danger',
    };
    guildSyncConfirmResolve = resolve;
    renderGuildSyncTabLayout();
  });
}

function closeGuildSyncConfirmDialog(result = false) {
  const resolver = guildSyncConfirmResolve;
  guildSyncConfirmResolve = null;
  guildSyncConfirmDialogOpen = false;
  guildSyncConfirmDialog = null;

  if (resolver) {
    resolver(result === true);
  }

  renderGuildSyncTabLayout();
}

function renderGuildSyncConfirmDialog() {
  const dialog = guildSyncConfirmDialog || {};

  return `
    <div class="roster-history-overlay guildsync-confirm-overlay" role="dialog" aria-modal="true" aria-labelledby="guildSyncConfirmTitle">
      <div class="roster-history-dialog guildsync-confirm-dialog">
        <div class="roster-history-header guildsync-confirm-header">
          <div>
            <h3 id="guildSyncConfirmTitle">${escapeHtml(dialog.title || 'Confirm Action')}</h3>
            ${dialog.detail ? `<p>${escapeHtml(dialog.detail)}</p>` : ''}
          </div>
        </div>
        <div class="guildsync-confirm-body">
          ${escapeHtml(dialog.message || 'Are you sure?')}
        </div>
        <div class="guildsync-confirm-actions">
          <button id="cancelGuildSyncConfirmButton" class="guildsync-confirm-button guildsync-confirm-cancel" type="button">${escapeHtml(dialog.cancelLabel || 'Cancel')}</button>
          <button id="acceptGuildSyncConfirmButton" class="guildsync-confirm-button guildsync-confirm-accept ${escapeAttribute(dialog.confirmClass || 'danger')}" type="button">${escapeHtml(dialog.confirmLabel || 'Confirm')}</button>
        </div>
      </div>
    </div>
  `;
}

function handleGuildSyncConfirmButtonEvent(event) {
  const cancelButton = event.target.closest?.('#cancelGuildSyncConfirmButton');
  const acceptButton = event.target.closest?.('#acceptGuildSyncConfirmButton');

  if (!cancelButton && !acceptButton) return;

  event.preventDefault();
  event.stopPropagation();

  if (cancelButton) {
    closeGuildSyncConfirmDialog(false);
    return;
  }

  if (acceptButton) {
    closeGuildSyncConfirmDialog(true);
  }
}

if (!window.guildSyncConfirmDelegatedHandlersAttached) {
  document.addEventListener('click', handleGuildSyncConfirmButtonEvent, true);
  document.addEventListener('pointerup', handleGuildSyncConfirmButtonEvent, true);
  window.guildSyncConfirmDelegatedHandlersAttached = true;
}

function wireGuildSyncConfirmDialog() {
  if (!guildSyncConfirmDialogOpen) return;

  const cancelButton = document.querySelector('#cancelGuildSyncConfirmButton');
  const acceptButton = document.querySelector('#acceptGuildSyncConfirmButton');

  if (cancelButton) {
    cancelButton.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      closeGuildSyncConfirmDialog(false);
    };
  }

  if (acceptButton) {
    acceptButton.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      closeGuildSyncConfirmDialog(true);
    };
  }

  const overlay = document.querySelector('.guildsync-confirm-overlay');
  if (overlay) {
    overlay.onclick = (event) => {
      // Do not close this confirmation by clicking outside it.
      if (event.target === overlay) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
  }
}

function refreshActiveTabData(tab = activeGuildSyncTab) {
  if (!socket?.connected) return;
  const loading = tab === 'discord-members' ? discordDataLoading
    : tab === 'eso-members' ? rosterDataLoading : tab === 'more' ? bankingDataLoading : false;
  if (loading) { pendingTabDataRefreshes.add(tab); return; }
  pendingTabDataRefreshes.delete(tab);
  // Reports reloads Community Highlights on every tab click, even when collapsed.
  if (tab === 'settings') communityStatisticsPanel.load(document);
  if (tab === 'admin') systemDiagnosticsPanel.refreshActive();
  if (tab === 'discord-members') refreshDiscordData({ silent: true });
  if (tab === 'eso-members') {
    rosterAutoRefreshAttempted = true;
    refreshRosterDataFromBackend({ silent: true });
  }
  if (tab === 'more') refreshBankingDataFromBackend({ silent: true });
}

function refreshPendingTabData(tab) {
  if (pendingTabDataRefreshes.has(tab)) refreshActiveTabData(tab);
}

function navigateGuildSyncTab(nextTab) {
  if (!getVisibleGuildSyncTabs().some(tab => tab.id === nextTab) || isBlockingModalOpen({ ignoreHistory: true })) return;
  const hadHistory = rosterHistoryDialogOpen || discordHistoryDialogOpen || bankingHistoryDialogOpen;
  memberHistoryFallback.cancel();
  if (hadHistory) closeHistoryDialogsForNavigation();
  const changed = nextTab !== activeGuildSyncTab;
  activeGuildSyncTab = nextTab;
  // Live health and log streams only run while the administration tab is open.
  systemDiagnosticsPanel.setActive(nextTab === 'admin');
  refreshActiveTabData();
  if (changed || hadHistory) renderGuildSyncTabLayout();
}

function closeHistoryDialogsForNavigation() {
  clearTimeout(rosterHistorySearchTimer);
  clearTimeout(discordHistorySearchTimer);
  clearTimeout(bankingHistorySearchTimer);
  rosterHistorySearchGeneration++;
  rosterHistoryLoadGeneration++;
  discordHistorySearchGeneration++;
  discordHistoryLoadGeneration++;
  bankingHistoryGeneration++;
  rosterHistoryDialogOpen = discordHistoryDialogOpen = bankingHistoryDialogOpen = false;
  rosterHistoryLoading = discordHistoryLoading = bankingHistoryLoading = false;
  esoAccountRename.reset();
}

function updateHistoryNavigation() {
  const nav = document.querySelector('.guildsync-tabs');
  const historyOpen = rosterHistoryDialogOpen || discordHistoryDialogOpen || bankingHistoryDialogOpen;
  if (isBlockingModalOpen()) memberHistoryFallback.cancel();
  nav?.classList.toggle('guildsync-history-navigation', historyOpen && !isBlockingModalOpen({ ignoreHistory: true }));
  if (nav && historyOpen) {
    const rect = nav.getBoundingClientRect();
    const atBottom = rect.top > window.innerHeight / 2;
    document.documentElement.style.setProperty('--member-history-navigation-top', `${atBottom ? 0 : Math.max(0, rect.bottom + 8)}px`);
    document.documentElement.style.setProperty('--member-history-navigation-bottom', `${atBottom ? Math.max(0, window.innerHeight - rect.top + 8) : 0}px`);
  }
}

function getMemberHistoryFallbackContext(kind) {
  const discord = kind === 'discord';
  const tab = discord ? 'discord-members' : 'eso-members';
  return {
    query: String(discord ? discordSearchText : rosterSearchText).trim(),
    tab: activeGuildSyncTab,
    session: `${sessionGeneration}:${socket?.id || ''}`,
    loading: discord ? discordDataLoading : rosterDataLoading,
    eligible: activeGuildSyncTab === tab && Boolean(socket?.connected) && isAuthenticatedSession()

      && !isBlockingModalOpen() && (discord ? getFilteredDiscordMembers() : getFilteredRosterMembers()).length === 0
  };
}

function openMemberHistoryFallback(kind, {query, matches}) {
  memberHistoryFallback.cancel();
  if (kind === 'discord') {
    discordHistorySearchGeneration++;
    discordHistoryLoadGeneration++;
    discordHistorySearchText = query;
    discordHistoryMatches = normalizeDiscordHistoryMatches(matches);
    discordHistoryActiveMatchIndex = 0;
    discordHistorySelectedID = discordHistorySelectedName = '';
    discordHistoryEvents = [];
    discordHistoryError = '';
    discordHistoryLoading = false;
    discordHistoryDialogOpen = true;
  } else {
    rosterHistorySearchGeneration++;
    rosterHistoryLoadGeneration++;
    rosterHistorySearchText = query;
    rosterHistoryMatches = normalizeRosterHistoryMatches(matches);
    rosterHistoryActiveMatchIndex = 0;
    rosterHistorySelectedAccount = '';
    rosterHistoryApplications = [];
    rosterHistoryApplicationsLoaded = false;
    rosterHistoryEvents = [];
    rosterHistoryError = '';
    rosterHistoryLoading = false;
    rosterHistoryDialogOpen = true;
  }
  renderGuildSyncTabLayout();
  focusInputById(kind === 'discord' ? 'discordHistorySearchInput' : 'rosterHistorySearchInput');
}

function wireGuildSyncTabs() {
  updateHistoryNavigation();
  document.querySelectorAll('.guildsync-tab').forEach(tabButton => {
    tabButton.addEventListener('click', () => navigateGuildSyncTab(tabButton.dataset.tabId));
  });
  document
    .querySelector('#guildSyncAuthGateLoginButton')
    ?.addEventListener('click', startDiscordLogin);
}

function captureMemberLinksReportScrollPosition() {
  const shell = document.querySelector('.member-links-table-shell');
  if (shell) {
    memberLinksReportScrollTop = shell.scrollTop;
  }
}

function restoreMemberLinksReportScrollPosition() {
  if (!memberLinksReportDialogOpen) {
    return;
  }

  requestAnimationFrame(() => {
    const shell = document.querySelector('.member-links-table-shell');
    if (shell) {
      shell.scrollTop = memberLinksReportScrollTop || 0;
    }
  });
}

function captureGuildSyncScrollPosition(content) {
  const view = { x: window.scrollX, y: window.scrollY };
  const ancestors = [];
  for (let element = content; element; element = element.parentElement) {
    ancestors.push({ element, top: element.scrollTop, left: element.scrollLeft });
  }
  const elements = content ? Array.from(content.querySelectorAll('*')) : [];
  const sameContainer = (a, b) => a.id ? a.id === b.id : a.tagName === b.tagName && a.className === b.className;
  const positions = elements.filter(element => element.scrollTop || element.scrollLeft).map(element => ({
    identity: { id: element.id, tagName: element.tagName, className: element.className },
    occurrence: elements.filter(other => sameContainer(element, other)).indexOf(element),
    top: element.scrollTop, left: element.scrollLeft
  }));
  return () => {
    const current = content ? Array.from(content.querySelectorAll('*')) : [];
    for (const { identity, occurrence, top, left } of positions) {
      const element = current.filter(other => sameContainer(identity, other))[occurrence];
      if (element) { element.scrollTop = top; element.scrollLeft = left; }
    }
    for (const { element, top, left } of ancestors) { element.scrollTop = top; element.scrollLeft = left; }
    window.scrollTo({ left: view.x, top: view.y, behavior: 'instant' });
  };
}

function renderGuildSyncTabLayout(options = {}) {
  if (desktopSupport.blocked) return showUnsupportedDesktopScreen();
  if (memberLinksReportDialogOpen) {
    captureMemberLinksReportScrollPosition();
  }

  const tabBar = document.querySelector('.guildsync-tabs');
  const content = document.querySelector('#guildSyncTabContent');
  const restoreScrollPosition = captureGuildSyncScrollPosition(content);

  if (tabBar) {
    tabBar.innerHTML = renderGuildSyncTabs();
  }

  if (content) {
    const chatActive = activeGuildSyncTab === 'guild-chat';
    // Keep the live iframe connected during routine updates; replacing it resets filters and scroll.
    if (chatActive && content.querySelector('.guild-chat-panel')) {
      const overlays = content.querySelector('.guild-chat-overlays');
      if (overlays) overlays.innerHTML = renderGuildSyncTabOverlays();
    } else {
      content.innerHTML = renderGuildSyncTabContent();
    }
  }

  wireGuildSyncTabs();
  refreshGuildSyncPresence();
  wireGuildChatPanel();
  wireDiscordMemberDataPanel();
  wireEsoRosterPanel();
  wireBankDepositsPanel();
  wireReportPanels();
  wireManualBiweeklyTicketDialog();
  wireMemberLinkDialog();
  wireAssociateTicketReportDialog();
  wireDiscordRankAuditReportDialog();
  wireDiscordLastSeenReportDialog();
  wireMemberLinksReportDialog();
  wireDiscordHistoryDialog();
  wireUserSettingsDialog();

  restoreScrollPosition();

  if (options.restoreDiscordSearchFocus) {
    restoreDiscordSearchFocus();
  }

  if (options.restoreRosterSearchFocus) {
    restoreRosterSearchFocus();
  }

  if (activeGuildSyncTab === 'discord-members' && socket?.connected && discordMembers.length === 0 && !discordDataLoading) {
    refreshDiscordData({ silent: true });
  }

  if (
    activeGuildSyncTab === 'eso-members' &&
    socket?.connected &&
    rosterMembers.length === 0 &&
    !rosterDataLoading &&
    !rosterAutoRefreshAttempted
  ) {
    rosterAutoRefreshAttempted = true;
    refreshRosterDataFromBackend({ silent: true });
  }

  if ((activeGuildSyncTab === 'more' && bankingEntries.length === 0 ||
    activeGuildSyncTab === 'admin' && !raffleBonusSettings && !raffleBonusSettingsRequested) &&
    !userSwitchTransition && socket?.connected && desktopVersionAccepted && !bankingDataLoading) {
    if (activeGuildSyncTab === 'admin') raffleBonusSettingsRequested = true;
    refreshBankingDataFromBackend({ silent: true });
  }

  if (
    (activeGuildSyncTab === 'discord-members' || activeGuildSyncTab === 'eso-members' || activeGuildSyncTab === 'settings') &&
    socket?.connected &&
    memberLinks.length === 0 &&
    !memberLinksLoading
  ) {
    refreshMemberLinks({ silent: true });
  }
}

function renderDiscordMemberDataPanel() {
  const filteredMembers = getFilteredDiscordMembers();
  const allRoleNames = getAllDiscordRoleNames();
  const selectedRoleNames = Array.from(discordSelectedRoleNames);
  const selectedLinkStatuses = Array.from(discordSelectedLinkStatuses);

  return `
    <div class="guildsync-tab-panel discord-member-panel" data-active-tab="discord-members">
      <div class="discord-data-header">
        <div>
          <h2 class="discord-data-title">Discord Member Data</h2>
          <p class="discord-data-subtitle">Manage and view Discord member information.</p>
        </div>
        <div class="discord-history-header-action" style="flex: 1; display: flex; justify-content: center; align-items: center;">
          <button id="openDiscordHistoryButton" class="refresh-discord-button" type="button">Lookup Member History</button>
        </div>
        <div class="discord-data-actions">
          <span id="discordLastRefreshText" class="discord-last-refresh">Last Refresh: ${escapeHtml(formatDiscordRefreshDate(discordLastRefreshValue))}</span>
          <button id="refreshDiscordDataButton" class="refresh-discord-button" type="button" ${discordDataLoading || discordRefreshRequestRunning ? 'disabled' : ''}>
            <span class="refresh-discord-icon" aria-hidden="true">↻</span>
            <span>${discordRefreshRequestRunning ? 'Refreshing...' : 'Refresh Discord Data'}</span>
          </button>
        </div>
      </div>

      <div class="discord-data-body">
        <div class="discord-filter-row">
          <label class="discord-search-wrap" for="discordMemberSearch">
            <span class="discord-search-icon" aria-hidden="true">⌕</span>
            <input id="discordMemberSearch" class="discord-search-input" type="search" placeholder="Search username, global name, or server nickname..." value="${escapeAttribute(discordSearchText)}" />
          </label>

          <div class="discord-role-filter-wrap">
            <label class="discord-filter-label inline-filter-label" for="discordRoleFilter">Roles</label>
            <select id="discordRoleFilter" class="discord-role-select">
              <option value="">Add role filter...</option>
              ${allRoleNames
      .filter((roleName) => !discordSelectedRoleNames.has(roleName))
      .map((roleName) => `<option value="${escapeAttribute(roleName)}">${escapeHtml(roleName)}</option>`)
      .join('')}
            </select>
            <div class="discord-selected-roles">
              ${selectedRoleNames.length === 0
      ? '<span class="discord-no-role-filter">All roles</span>'
      : selectedRoleNames
        .map((roleName) => renderRoleFilterChip(roleName))
        .join('')}
            </div>
          </div>

          <button id="clearDiscordFiltersButton" class="clear-discord-filters-button" type="button">Clear Filters</button>
          <div class="discord-results-count">${filteredMembers.length} result${filteredMembers.length === 1 ? '' : 's'}</div>
        </div>

        <div class="discord-filter-row discord-link-filter-row">
          <div class="discord-role-filter-wrap member-link-filter-wrap">
            <label class="discord-filter-label inline-filter-label" for="discordLinkStatusFilter">Link Status</label>
            <select id="discordLinkStatusFilter" class="discord-role-select">
              <option value="">Add link status...</option>
              ${MEMBER_LINK_STATUS_FILTERS
      .filter((item) => !discordSelectedLinkStatuses.has(item.id))
      .map((item) => `<option value="${escapeAttribute(item.id)}">${escapeHtml(item.label)}</option>`)
      .join('')}
            </select>
            <div class="discord-selected-roles">
              ${selectedLinkStatuses.length === 0
      ? '<span class="discord-no-role-filter">All link statuses</span>'
      : selectedLinkStatuses
        .map((status) => renderMemberLinkStatusFilterChip('discord', status))
        .join('')}
            </div>
          </div>

        </div>

        <div class="discord-member-table-shell">
          <table class="discord-member-table member-history-table discord-members-current-table">
            <thead>
              <tr>
                ${renderDiscordSortableHeader('display_name', 'Display Name')}
                ${renderDiscordSortableHeader('username', 'Username')}
                ${renderDiscordSortableHeader('global_name', 'Global Name')}
                ${renderDiscordSortableHeader('server_nickname', 'Server Nickname')}
                ${renderDiscordSortableHeader('roles', 'Roles')}
                <th class="member-history-header">History</th>
                <th class="member-link-action-header">Linked</th>
              </tr>
            </thead>
            <tbody>
              ${filteredMembers.length > 0
      ? filteredMembers.map((member) => renderDiscordMemberRow(member)).join('')
      : renderEmptyDiscordMemberRow()}
            </tbody>
          </table>
        </div>
      </div>
      ${discordHistoryDialogOpen ? renderDiscordHistoryDialog() : ''}
    </div>
  `;
}



// Roster imports are pushed to every client, so the header refresh button is only
// useful after a missed broadcast: show it when the stored roster is newer than the
// snapshot on screen, and hide it again once that snapshot is loaded.
function rosterRefreshIsAvailable() {
  if (!rosterServerRefreshValue) return false;
  if (!rosterLastRefreshValue) return true;
  return Date.parse(rosterServerRefreshValue) > Date.parse(rosterLastRefreshValue);
}

// Polling asks for the timestamp only, so a quiet roster costs one tiny round trip
// every half hour instead of re-sending every member.
async function checkRosterRefreshFreshness() {
  if (!socket?.connected || !isAuthenticatedSession()) return;
  try {
    const response = await emitSocketWithAck('guildsync:request-roster-data', { version_only: true }, 15000);
    if (!response?.ok) return;
    const next = response.last_refresh || null;
    if (next === rosterServerRefreshValue) return;
    rosterServerRefreshValue = next;
    updateRosterDataView();
  } catch {}
}

function startRosterRefreshPolling() {
  stopRosterRefreshPolling();
  rosterServerRefreshValue = null;
  void checkRosterRefreshFreshness();
  rosterRefreshPollTimer = window.setInterval(checkRosterRefreshFreshness, ROSTER_REFRESH_POLL_INTERVAL_MS);
}

function stopRosterRefreshPolling() {
  if (rosterRefreshPollTimer) {
    clearInterval(rosterRefreshPollTimer);
    rosterRefreshPollTimer = null;
  }
}

function renderEsoRosterPanel() {
  const filteredMembers = getFilteredRosterMembers();
  const allRankNames = getAllRosterRankNames();
  const selectedRankNames = Array.from(rosterSelectedRankNames);
  const selectedLinkStatuses = Array.from(rosterSelectedLinkStatuses);

  return `
    <div class="guildsync-tab-panel eso-roster-panel" data-active-tab="eso-members">
      <div class="discord-data-header">
        <div>
          <h2 class="discord-data-title">Guild Roster</h2>
          <p class="discord-data-subtitle">Current ESO roster imported from GuildSyncRoster.</p>
        </div>
        <div class="discord-history-header-action" style="flex: 1; display: flex; justify-content: center; align-items: center;">
          <button id="openRosterHistoryButton" class="refresh-discord-button" type="button">Lookup Roster History</button>
        </div>
        <div class="discord-data-actions">
          <span class="discord-last-refresh">Last Refresh: ${escapeHtml(formatRosterRefreshDate(rosterLastRefreshValue))}</span>
          ${rosterRefreshIsAvailable() ? `<button id="refreshRosterDataButton" class="refresh-discord-button" type="button" ${rosterDataLoading ? 'disabled' : ''}>
            <span class="refresh-discord-icon" aria-hidden="true">↻</span>
            <span>${rosterDataLoading ? 'Refreshing...' : 'Refresh Roster Data'}</span>
          </button>` : ''}
        </div>
      </div>

      <div class="discord-data-body eso-roster-body">
        <div class="discord-filter-row eso-roster-filter-row">
          <label class="discord-search-wrap" for="rosterMemberSearch">
            <span class="discord-search-icon" aria-hidden="true">⌕</span>
            <input id="rosterMemberSearch" class="discord-search-input" type="search" placeholder="Search account, rank, or joined date..." value="${escapeAttribute(rosterSearchText)}" />
          </label>

          <div class="discord-role-filter-wrap">
            <label class="discord-filter-label inline-filter-label" for="rosterRankFilter">Rank</label>
            <select id="rosterRankFilter" class="discord-role-select">
              <option value="">Add rank filter...</option>
              ${allRankNames
      .filter((rankName) => !rosterSelectedRankNames.has(rankName))
      .map((rankName) => `<option value="${escapeAttribute(rankName)}">${escapeHtml(rankName)}</option>`)
      .join('')}
            </select>
            <div class="discord-selected-roles">
              ${selectedRankNames.length === 0
      ? '<span class="discord-no-role-filter">All ranks</span>'
      : selectedRankNames
        .map((rankName) => renderRosterRankFilterChip(rankName))
        .join('')}
            </div>
          </div>

          <button id="clearRosterFiltersButton" class="clear-discord-filters-button" type="button">Clear Filters</button>
          <div class="discord-results-count">${filteredMembers.length} result${filteredMembers.length === 1 ? '' : 's'}</div>
        </div>

        <div class="discord-filter-row discord-link-filter-row">
          <div class="discord-role-filter-wrap member-link-filter-wrap">
            <label class="discord-filter-label inline-filter-label" for="rosterLinkStatusFilter">Link Status</label>
            <select id="rosterLinkStatusFilter" class="discord-role-select">
              <option value="">Add link status...</option>
              ${MEMBER_LINK_STATUS_FILTERS
      .filter((item) => !rosterSelectedLinkStatuses.has(item.id))
      .map((item) => `<option value="${escapeAttribute(item.id)}">${escapeHtml(item.label)}</option>`)
      .join('')}
            </select>
            <div class="discord-selected-roles">
              ${selectedLinkStatuses.length === 0
      ? '<span class="discord-no-role-filter">All link statuses</span>'
      : selectedLinkStatuses
        .map((status) => renderMemberLinkStatusFilterChip('roster', status))
        .join('')}
            </div>
          </div>
        </div>

        <div class="discord-member-table-shell eso-roster-table-shell">
          <table class="discord-member-table eso-roster-table member-history-table">
            <thead>
              <tr>
                ${renderRosterSortableHeader('account_name', 'Account Name')}
                ${renderRosterSortableHeader('rank', 'Rank')}
                ${renderRosterSortableHeader('joined', 'Joined')}
                ${renderRosterSortableHeader('notes', 'Notes', 'roster-notes-header')}
                <th class="member-history-header">History</th>
                ${renderRosterSortableHeader('linked', 'Discord Account Linked', 'member-link-action-header')}
              </tr>
            </thead>
            <tbody>
              ${filteredMembers.length > 0 ? filteredMembers.map((member, index) => renderEsoRosterRow(member, index)).join('') : renderEmptyEsoRosterRow()}
            </tbody>
          </table>
        </div>
      </div>
      ${rosterHistoryDialogOpen ? renderRosterHistoryDialog() : ''}
      ${rosterNotesDialogOpen ? renderRosterNotesDialog() : ''}
    </div>
  `;
}

function renderEsoRosterRow(member, index = -1) {
  const rowColor = getEsoRosterRankColor(member.rank || '');
  const rowStyle = rowColor ? ` style="color: ${rowColor};"` : '';

  const activeClass = index === rosterSearchActiveIndex ? ' roster-search-active-row' : '';

  return `
    <tr class="eso-roster-row${activeClass}"${rowStyle} data-roster-row-index="${escapeAttribute(String(index))}" data-eso-account-name="${escapeAttribute(member.account_name || '')}">
      <td>${escapeHtml(member.account_name || '')}</td>
      <td>${renderEsoRosterRank(member.rank || '')}</td>
      <td>${escapeHtml(formatRosterJoinedDate(member.joined))}</td>
      <td class="roster-notes-cell">${renderRosterNotesButton(member)}</td>
      <td class="member-history-cell">${renderMemberHistoryButton({kind:'roster',id:member.account_name,name:member.account_name})}</td>
      <td class="member-link-action-cell">${renderMemberLinkStatusButton({ mode: 'eso-to-discord', esoAccountName: member.account_name })}</td>
    </tr>
  `;
}

function renderRosterNotesButton(member) {
  const accountName = String(member?.account_name || '').trim();
  const noteCount = Number(member?.note_count || 0);
  const hasNotes = noteCount > 0;
  const title = hasNotes
    ? `${noteCount} roster note${noteCount === 1 ? '' : 's'} for ${accountName}`
    : `No roster notes for ${accountName}`;

  return `
    <button
      class="roster-notes-button${hasNotes ? ' has-notes' : ''}"
      type="button"
      data-open-roster-notes="${escapeAttribute(accountName)}"
      title="${escapeAttribute(title)}"
      aria-label="${escapeAttribute(title)}"
    >
      <svg class="roster-notes-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4.5 5.25c0-.69.56-1.25 1.25-1.25h5.1c.89 0 1.72.34 2.35.95A3.28 3.28 0 0 1 15.55 4h2.7c.69 0 1.25.56 1.25 1.25v13.5c0 .69-.56 1.25-1.25 1.25h-4.6c-.75 0-1.45.29-1.98.82a.95.95 0 0 1-1.34 0A2.8 2.8 0 0 0 8.35 20h-2.6c-.69 0-1.25-.56-1.25-1.25V5.25Zm7.25 1.6A1.28 1.28 0 0 0 10.85 6H6.5v12h1.85c1.14 0 2.24.35 3.15 1V7.1c0-.09.01-.17.25-.25Zm1.75 12.15a6.32 6.32 0 0 1 3.15-1h.85V6h-1.95c-.73 0-1.4.29-1.9.8l-.15.15V19Z"/></svg>
      ${hasNotes ? `<span class="roster-notes-count" aria-hidden="true">${noteCount}</span>` : ''}
    </button>
  `;
}

function renderRosterNotesDialog() {
  const accountName = rosterNotesDialogAccountName || '';
  const canAddNote = canEditGuildSyncData();

  return `
    <div class="roster-history-overlay roster-notes-overlay" role="dialog" aria-modal="true" aria-labelledby="rosterNotesTitle">
      <div class="roster-history-dialog roster-notes-dialog">
        <div class="roster-history-header">
          <div>
            <h3 id="rosterNotesTitle">Roster Notes</h3>
            <p>${escapeHtml(accountName)}</p>
          </div>
          <button id="closeRosterNotesButton" class="roster-history-close" type="button" aria-label="Close roster notes">×</button>
        </div>
        <div class="roster-notes-body">
          ${rosterNotesDialogError ? `<div class="discord-data-error">${escapeHtml(rosterNotesDialogError)}</div>` : ''}
          <div class="roster-notes-table-shell">
            <table class="discord-member-table roster-notes-table">
              <thead>
                <tr>
                  <th>Date/Time</th>
                  <th>Officer</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                ${renderRosterNotesRows()}
              </tbody>
            </table>
          </div>
          ${canAddNote ? renderRosterNotesForm() : '<div class="roster-history-muted">A User or Admin role is required to add notes.</div>'}
        </div>
      </div>
    </div>
  `;
}

function renderRosterNotesRows() {
  if (rosterNotesDialogLoading) {
    return '<tr><td class="bank-empty-row" colspan="3">Loading notes...</td></tr>';
  }

  if (!Array.isArray(rosterNotesDialogNotes) || rosterNotesDialogNotes.length === 0) {
    return '<tr><td class="bank-empty-row" colspan="3">No notes recorded for this member.</td></tr>';
  }

  return rosterNotesDialogNotes
    .map((note) => `
      <tr>
        <td class="roster-notes-when-cell">${escapeHtml(formatRosterNoteTimestamp(note.timestamp))}</td>
        <td class="roster-notes-officer-cell">${escapeHtml(note.officer || '')}</td>
        <td class="roster-notes-note-cell">${escapeHtml(note.note || '')}</td>
      </tr>
    `)
    .join('');
}

function renderRosterNotesForm() {
  return `
    <div class="roster-notes-form">
      <label for="rosterNotesNewNote">Add Note</label>
      <textarea
        id="rosterNotesNewNote"
        class="roster-notes-textarea"
        rows="4"
        placeholder="Enter a new roster note..."
        ${rosterNotesDialogSaving ? 'disabled' : ''}
      >${escapeHtml(rosterNotesDialogNewNote)}</textarea>
      <button id="saveRosterNoteButton" class="refresh-discord-button" type="button" ${rosterNotesDialogSaving ? 'disabled' : ''}>
        ${rosterNotesDialogSaving ? 'Saving...' : 'Save Note'}
      </button>
    </div>
  `;
}

function formatRosterNoteTimestamp(value) {
  const timestamp = Number(value || 0);
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return '';
  }

  return new Date(timestamp * 1000).toLocaleString();
}

function renderEmptyEsoRosterRow() {
  const message = rosterDataLoading
    ? 'Loading Guild Roster data...'
    : 'No Guild Roster members found.';

  return `
    <tr>
      <td class="bank-empty-row" colspan="6">${escapeHtml(message)}</td>
    </tr>
  `;
}

function getEsoRosterRankColor(rankName) {
  const cleanRankName = String(rankName || '').trim();
  const matchingDiscordRole = findRoleByRosterRankName(rankName);
  return discordRoleColorToHex(matchingDiscordRole?.role_color);
}

function renderEsoRosterRank(rankName) {
  const cleanRankName = String(rankName || '').trim();

  return `<span class="eso-roster-rank-text">${escapeHtml(cleanRankName)}</span>`;
}

function renderRosterHistoryRank(rankName) {
  const cleanRankName = String(rankName || '').trim();

  if (!cleanRankName || cleanRankName.toLowerCase() === 'unknown') {
    return '';
  }

  return renderEsoRosterRank(cleanRankName);
}

function getFilteredRosterMembers() {
  const searchText = rosterSearchText.trim().replace(/^@/,'').toLowerCase();

  const filteredMembers = rosterMembers.filter((member) => {
    const rankName = String(member.rank || '').trim();

    if (rosterSelectedRankNames.size > 0 && !rosterSelectedRankNames.has(rankName)) {
      return false;
    }

    if (!memberLinkFilterSetMatches(rosterSelectedLinkStatuses, getRosterMemberLinkFilterStatus(member))) {
      return false;
    }

    if (!searchText) {
      return true;
    }

    const joinedDate = formatRosterJoinedDate(member.joined);
    const joinedDateTime = formatRosterHistoryTimestamp(member.joined);
    const linkStatus = getRosterMemberLinkFilterStatus(member);
    const linkSummary = getRosterMemberLinkTooltip(member.account_name || '');
    const haystack = [
      member.account_name,
      ...(member.aliases||[]),
      rankName,
      joinedDate,
      joinedDateTime,
      member.joined,
      linkStatus,
      linkSummary
    ].map((value) => String(value || '').toLowerCase()).join(' ');

    return haystack.includes(searchText);
  });

  return sortRosterMembers(filteredMembers);
}

function sortRosterMembers(members) {
  if (!rosterSortColumn || !rosterSortDirection) {
    return members;
  }

  const directionMultiplier = rosterSortDirection === 'desc' ? -1 : 1;

  return [...members].sort((a, b) => {
    const valueA = getRosterSortValue(a, rosterSortColumn);
    const valueB = getRosterSortValue(b, rosterSortColumn);
    const comparison = valueA.localeCompare(valueB, undefined, {
      sensitivity: 'base',
      numeric: true
    });

    if (comparison !== 0) {
      return comparison * directionMultiplier;
    }

    return String(a.account_name || '').localeCompare(String(b.account_name || ''), undefined, {
      sensitivity: 'base',
      numeric: true
    });
  });
}

function getRosterSortValue(member, column) {
  if (column === 'rank') {
    return String(member.rank || '');
  }

  if (column === 'joined') {
    const timestamp = Number(member.joined || 0);
    return Number.isFinite(timestamp) && timestamp > 0
      ? String(timestamp).padStart(16, '0')
      : '';
  }

  if (column === 'notes') {
    return String(Number(member.note_count || 0)).padStart(8, '0');
  }

  if (column === 'linked') {
    const status = getRosterMemberLinkFilterStatus(member);
    const statusOrder = {
      linked: '1',
      manual: '1',
      fuzzy: '2',
      unlinked: '3',
      blocked: '4'
    };

    return `${statusOrder[status] || '9'} ${status} ${getRosterMemberLinkTooltip(member.account_name || '')}`;
  }

  return String(member.account_name || '');
}

function setRosterSort(column) {
  const allowedColumns = new Set(['account_name', 'rank', 'joined', 'notes', 'linked']);
  const nextColumn = allowedColumns.has(column) ? column : 'account_name';

  if (rosterSortColumn !== nextColumn) {
    rosterSortColumn = nextColumn;
    rosterSortDirection = 'asc';
  } else if (rosterSortDirection === 'asc') {
    rosterSortDirection = 'desc';
  } else if (rosterSortDirection === 'desc') {
    rosterSortColumn = '';
    rosterSortDirection = '';
  } else {
    rosterSortColumn = nextColumn;
    rosterSortDirection = 'asc';
  }

  rosterSearchActiveIndex = -1;
  renderGuildSyncTabLayout();
}

function renderRosterSortableHeader(column, label, extraClass = '') {
  const isActive = rosterSortColumn === column && Boolean(rosterSortDirection);
  const directionText = isActive
    ? rosterSortDirection === 'asc'
      ? 'ascending'
      : 'descending'
    : 'none';
  const arrow = isActive
    ? rosterSortDirection === 'asc'
      ? '▲'
      : '▼'
    : '↕';

  return `
    <th class="${escapeAttribute(extraClass)}" aria-sort="${escapeAttribute(directionText)}">
      <button
        class="discord-sort-header roster-sort-header${isActive ? ' active' : ''}"
        type="button"
        data-roster-sort-column="${escapeAttribute(column)}"
        title="Sort ${escapeAttribute(label)}${isActive && rosterSortDirection === 'asc' ? ' descending' : isActive && rosterSortDirection === 'desc' ? ' not sorted' : ' ascending'}"
      >
        <span>${escapeHtml(label)}</span>
        <span class="discord-sort-arrow" aria-hidden="true">${arrow}</span>
      </button>
    </th>
  `;
}

// Guild ranks lead the filter highest first: Kingpin through Gangster, then any
// other rank the roster reports so an unexpected name stays selectable.
function getRosterRankFilterOrder(rankName) {
  const order = ['kingpin', 'consigliere', 'caporegime', 'capo', 'soldier', 'associate', 'gangster'];
  const aliases = { caporegieme: 'caporegime', consiglieri: 'consigliere' };
  const key = String(rankName || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  const singular = aliases[key] || key.replace(/s$/, '');
  const index = order.indexOf(aliases[singular] || singular);
  return index === -1 ? order.length : index;
}

function getAllRosterRankNames() {
  return Array.from(new Set([
    'Gangster',
    ...rosterMembers
      .map((member) => String(member.rank || '').trim())
      .filter(Boolean)
  ])).sort((left, right) => getRosterRankFilterOrder(left) - getRosterRankFilterOrder(right)
    || left.localeCompare(right));
}

function renderRosterRankFilterChip(rankName) {
  const role = findRoleByRosterRankName(rankName);
  const hexColor = discordRoleColorToHex(role?.role_color);
  const textColor = getReadableTextColor(hexColor);
  const roleStyle = buildFilledRoleStyle(hexColor, textColor);

  return `
    <button
      class="discord-role-filter-chip"
      type="button"
      data-remove-roster-rank-filter="${escapeAttribute(rankName)}"
      style="${roleStyle}"
      title="Remove ${escapeAttribute(rankName)} filter"
    >
      <span>${escapeHtml(rankName)}</span>
      <span aria-hidden="true">×</span>
    </button>
  `;
}

function getMemberLinkStatusFilterLabel(status) {
  const found = MEMBER_LINK_STATUS_FILTERS.find((item) => item.id === status);
  return found ? found.label : status;
}

function renderMemberLinkStatusFilterChip(scope, status) {
  const cleanScope = scope === 'roster' ? 'roster' : 'discord';
  const label = getMemberLinkStatusFilterLabel(status);

  return `
    <button
      class="discord-role-filter-chip member-link-status-filter-chip"
      type="button"
      data-remove-${cleanScope}-link-status-filter="${escapeAttribute(status)}"
      title="Remove ${escapeAttribute(label)} link filter"
    >
      <span>${escapeHtml(label)}</span>
      <span aria-hidden="true">×</span>
    </button>
  `;
}

function getMemberLinkRelationshipFilterStatus(linksOrLink) {
  const links = Array.isArray(linksOrLink)
    ? linksOrLink.filter(Boolean)
    : linksOrLink
      ? [linksOrLink]
      : [];

  if (links.length === 0) {
    return 'unlinked';
  }

  if (links.some((link) => String(link.link_status || '').trim().toLowerCase() === 'linked' && String(link.link_method || '').trim().toLowerCase() === 'manual')) {
    return 'manual';
  }

  if (links.some((link) => String(link.link_status || '').trim().toLowerCase() === 'linked')) {
    return 'linked';
  }

  if (links.some((link) => String(link.link_status || '').trim().toLowerCase() === 'candidate')) {
    return 'fuzzy';
  }

  return 'unlinked';
}

function memberLinkIsUnavailable(context) {
  return Boolean(getMemberLinkMembershipPreference(context)) || getMemberLinkReminderOptOut(context);
}

function getDiscordMemberLinkFilterStatus(member) {
  if (memberLinkIsUnavailable({ mode: 'discord-to-eso', discordUserId: member?.discord_id })) return 'unavailable';
  return getMemberLinkRelationshipFilterStatus(getMemberLinksByDiscordUserId(member?.discord_id));
}

function getRosterMemberLinkFilterStatus(member) {
  if (memberLinkIsUnavailable({ mode: 'eso-to-discord', esoAccountName: member?.account_name })) return 'unavailable';
  return getMemberLinkRelationshipFilterStatus(getMemberLinksByEsoAccount(member?.account_name));
}

function getRosterMemberLinkTooltip(esoAccountName) {
  const links = getMemberLinksByEsoAccount(esoAccountName);
  const data = getMemberLinkButtonData({ mode: 'eso-to-discord', esoAccountName });
  const linkedNames = links
    .filter((link) => String(link.link_status || '').trim().toLowerCase() === 'linked')
    .map((link) => link.discord_server_nickname || link.discord_display_name || link.discord_username || link.discord_user_id || '')
    .filter(Boolean);
  const candidateNames = links
    .filter((link) => String(link.link_status || '').trim().toLowerCase() === 'candidate')
    .map((link) => link.discord_server_nickname || link.discord_display_name || link.discord_username || link.discord_user_id || '')
    .filter(Boolean);

  return [
    data.label,
    data.title,
    linkedNames.join(' '),
    candidateNames.join(' ')
  ].filter(Boolean).join(' ');
}

function memberLinkFilterSetMatches(filterSet, currentStatus) {
  if (!filterSet || filterSet.size === 0) return true;
  if (filterSet.has(currentStatus)) return true;
  return currentStatus === 'manual' && filterSet.has('linked');
}

function renderDiscordHistoryDialog() {
  return `
    <div class="roster-history-overlay member-history-navigation-overlay" role="dialog" aria-labelledby="discordHistoryTitle">
      <div class="roster-history-dialog roster-rank-history-dialog discord-member-history-dialog">
        <div class="roster-history-header">
          <div>
            <h3 id="discordHistoryTitle">Discord Member Historical Data</h3>
            <p>Search Discord member changes, including joins, leaves, name changes, nickname changes, and role changes.</p>
          </div>
          <button id="closeDiscordHistoryButton" class="roster-history-close modal-close-button" type="button" aria-label="Close">×</button>
        </div>

        <div class="roster-history-search-row">
          <input id="discordHistorySearchInput" class="discord-search-input roster-history-search-input" type="search" placeholder="Start typing a Discord username, display name, nickname, or ID..." value="${escapeAttribute(discordHistorySearchText)}" />
        </div>

        ${discordHistoryError ? `<div class="discord-data-error">${escapeHtml(discordHistoryError)}</div>` : ''}

        <div class="roster-history-content">
          <div class="roster-history-matches">
            <div class="roster-history-section-title">Matches</div>
            ${renderDiscordHistoryMatches()}
          </div>
          <div class="roster-history-events">
            <div class="roster-history-section-title">Discord Member History${discordHistorySelectedName ? `: ${escapeHtml(discordHistorySelectedName)}` : ''}</div>
            ${renderDiscordHistoryEvents()}
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderDiscordHistoryMatches() {
  if (discordHistoryLoading && discordHistoryMatches.length === 0) {
    return '<div class="roster-history-muted">Searching...</div>';
  }

  if (discordHistoryMatches.length === 0) {
    return '<div class="roster-history-muted">No matches yet.</div>';
  }

  return `
    <div class="roster-history-match-list">
      ${discordHistoryMatches.map((match, index) => `
        <button class="roster-history-match${index === discordHistoryActiveMatchIndex || match.discord_id === discordHistorySelectedID ? ' is-selected' : ''}" type="button" data-discord-history-id="${escapeAttribute(match.discord_id)}" data-discord-history-name="${escapeAttribute(getDiscordHistoryDisplayName(match))}">
          <span>${escapeHtml(getDiscordHistoryDisplayName(match))}</span>
          <strong>${escapeHtml(String(match.event_count || 0))} event${Number(match.event_count || 0) === 1 ? '' : 's'}</strong>
          ${index === discordHistoryActiveMatchIndex ? '<small>Enter</small>' : ''}
        </button>
      `).join('')}
    </div>
  `;
}

function renderDiscordHistoryEvents() {
  if (!discordHistorySelectedID) {
    return '<div class="roster-history-muted">Choose a matching Discord member to see history.</div>';
  }

  if (discordHistoryLoading && discordHistoryEvents.length === 0) {
    return '<div class="roster-history-muted">Loading history...</div>';
  }

  if (discordHistoryEvents.length === 0) {
    return '<div class="roster-history-muted">No Discord member history found for this member.</div>';
  }

  return `
    <div class="roster-history-event-table-shell">
      <table class="discord-member-table roster-history-event-table roster-rank-history-event-table discord-member-history-event-table">
        <thead>
          <tr>
            <th class="roster-history-when-column">When</th>
            <th>Event</th>
            <th>Old</th>
            <th>New</th>
            <th>Initiator</th>
          </tr>
        </thead>
        <tbody>
          ${discordHistoryEvents.map((event) => `
            <tr>
              <td class="roster-history-when-cell">${escapeHtml(formatRosterHistoryTimestamp(event.event_timestamp || event.event_datetime || event.timestamp))}</td>
              <td>${escapeHtml(formatDiscordHistoryEventType(event.event_type))}</td>
              <td>${escapeHtml(event.old_value || '')}</td>
              <td>${escapeHtml(event.new_value || '')}</td>
              <td>${escapeHtml(event.initiator || '')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function getDiscordHistoryDisplayName(match = {}) {
  return String(match.server_nickname || match.global_name || match.username || match.discord_id || '').trim();
}

const DISCORD_HISTORY_EVENT_LABELS = {
  membership_dm_sent: 'Membership DM sent',
  membership_dm_response: 'Membership DM response',
  membership_dm_failed: 'Membership DM not delivered',
  membership_dm_uncertain: 'Membership DM delivery uncertain',
  membership_dm_preference: 'Membership DM preference'
};

function formatDiscordHistoryEventType(value) {
  const key = String(value || '');
  if (DISCORD_HISTORY_EVENT_LABELS[key]) {
    return DISCORD_HISTORY_EVENT_LABELS[key];
  }

  return key
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

const esoAccountRename = createEsoAccountRename({
  context: () => ({accountName:rosterHistorySelectedAccount, allowed:rosterHistoryDialogOpen && canEditGuildSyncData(), key:`${sessionGeneration}:${rosterHistorySelectedAccount}`}),
  request: (event, payload) => emitSocketWithAck(event, payload, 30000),
  render: () => renderGuildSyncTabLayout(),
  renamed: async accountName => {
    await loadRosterStreamHistory(accountName);
    await Promise.allSettled([refreshRosterDataFromBackend(), refreshMemberLinks(), refreshBankingDataFromBackend()]);
  }
});

function renderRosterHistoryDialog() {
  return `
    <div class="roster-history-overlay member-history-navigation-overlay" role="dialog" aria-labelledby="rosterHistoryTitle">
      <div class="roster-history-dialog roster-rank-history-dialog">
        <div class="roster-history-header">
          <div>
            <h3 id="rosterHistoryTitle">Roster Rank Historical Data</h3>
            <p>Search prior rank records, including members no longer on the current roster.</p>
          </div>
          <div class="roster-history-header-actions">
            ${esoAccountRename.triggerHtml()}
            <button id="closeRosterHistoryButton" class="roster-history-close modal-close-button" type="button" aria-label="Close">×</button>
          </div>
        </div>

        <div class="roster-history-search-row">
          <input id="rosterHistorySearchInput" class="discord-search-input roster-history-search-input" type="search" placeholder="Start typing part of an account name..." value="${escapeAttribute(rosterHistorySearchText)}" />
        </div>

        ${rosterHistoryError ? `<div class="discord-data-error">${escapeHtml(rosterHistoryError)}</div>` : ''}

        <div class="roster-history-content">
          <div class="roster-history-matches">
            <div class="roster-history-section-title">Matches</div>
            ${renderRosterHistoryMatches()}
          </div>
          <div class="roster-history-events">
            <div class="roster-history-section-title">Guild Roster History${rosterHistorySelectedAccount ? `: ${escapeHtml(rosterHistorySelectedAccount)}` : ''}</div>
            ${esoAccountRename.html()}
            ${renderRosterHistoryEvents()}
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderRosterHistoryMatches() {
  if (rosterHistoryLoading && rosterHistoryMatches.length === 0) {
    return '<div class="roster-history-muted">Searching...</div>';
  }

  if (rosterHistoryMatches.length === 0) {
    return '<div class="roster-history-muted">No matches yet.</div>';
  }

  return `
    <div class="roster-history-match-list">
      ${rosterHistoryMatches.map((match, index) => `
        <button class="roster-history-match${index === rosterHistoryActiveMatchIndex || match.account_name === rosterHistorySelectedAccount ? ' is-selected' : ''}" type="button" data-roster-history-account="${escapeAttribute(match.account_name)}">
          <span>${escapeHtml(match.account_name)}</span>
          <strong>${escapeHtml(match.rank || '')}</strong>
          ${index === rosterHistoryActiveMatchIndex ? '<small>Enter</small>' : ''}
        </button>
      `).join('')}
    </div>
  `;
}

function renderRosterHistoryEvents() {
  const applicationMatches = matchApplicationsToJoins(rosterHistoryEvents, rosterHistoryApplications);
  if (!rosterHistorySelectedAccount) {
    return '<div class="roster-history-muted">Choose a matching account to see Guild Roster History.</div>';
  }

  if (rosterHistoryLoading && rosterHistoryEvents.length === 0) {
    return '<div class="roster-history-muted">Loading history...</div>';
  }

  if (rosterHistoryEvents.length === 0) {
    return '<div class="roster-history-muted">No Guild Roster History found for this account.</div>';
  }

  return `
    <div class="roster-history-event-table-shell">
      <table class="discord-member-table roster-history-event-table roster-rank-history-event-table">
        <thead>
          <tr>
            <th class="roster-history-when-column">When</th>
            <th>Event</th>
            <th>Rank</th>
            <th>Officer</th>
          </tr>
        </thead>
        <tbody>
          ${rosterHistoryEvents.map((event, index) => `
            <tr>
              <td class="roster-history-when-cell">${escapeHtml(formatRosterHistoryTimestamp(event.timestamp))}</td>
              <td>${escapeHtml(event.event_type || '')}${event.event_type === 'account renamed' && event.details ? `<small class="roster-history-rename-details">${escapeHtml(event.details)}</small>` : ''}${event.account_name_original && String(event.account_name_original).trim().replace(/^@/, '').toLowerCase() !== String(rosterHistorySelectedAccount).trim().replace(/^@/, '').toLowerCase() ? `<small class="roster-history-recorded-as">Recorded as ${escapeHtml(event.account_name_original)}</small>` : ''}</td>
              <td>${renderRosterHistoryRank(event.rank)}</td>
              <td>${escapeHtml(event.officer || '')}${event.officer_original && event.officer_original !== event.officer ? `<small class="roster-history-recorded-as">Recorded as ${escapeHtml(event.officer_original)}</small>` : ''}</td>
            </tr>
            ${event.event_type === 'joined' ? `<tr class="join-application-row"><td colspan="4">${renderJoinApplication(applicationMatches.get(index), rosterHistoryApplicationsLoaded)}</td></tr>` : ''}
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}


function renderReportsPanel() {
  return `
    <div class="guildsync-tab-panel reports-panel" data-active-tab="settings">
      <div class="discord-data-header reports-header">
        <div>
          <h2 class="discord-data-title">Reports</h2>
          <p class="discord-data-subtitle">Run GuildSync reports. Configuration and bonus settings live on the Admin tab.</p>
        </div>
      </div>

      <div class="reports-scroll-area">
        ${communityStatisticsPanel.render()}
        ${guildFundraisingPanel.render()}
        <section class="reports-list" aria-label="Available reports">
          <article class="report-option-card">
            <div class="report-option-copy">
              <h3>Associate Members Eligible for Promotion</h3>
              <p>Shows Associates who have been in the guild at least two weeks, have purchased at least one raffle ticket, and are linked to Discord. Also shows otherwise eligible Associates who still need a Discord link reviewed; Associates who told us they do not use Discord are left out of that list.</p>
            </div>
            <button id="runAssociateTicketReportButton" class="refresh-discord-button report-run-button" type="button" ${associateTicketReportLoading ? 'disabled' : ''}>
              ${associateTicketReportLoading ? 'Running...' : 'Run'}
            </button>
          </article>

          <article class="report-option-card">
            <div class="report-option-copy">
              <h3>Discord Rank Audit</h3>
              <p>Find Discord members whose rank role is above or below their linked ESO roster rank. Members without any linked ESO account are included automatically. A member whose linked ESO account has left the roster is marked as not playing ESO instead of being listed.</p>
            </div>
            <button id="runDiscordRankAuditReportButton" class="refresh-discord-button report-run-button" type="button" ${discordRankAuditReportLoading ? 'disabled' : ''}>
              ${discordRankAuditReportLoading ? 'Running...' : 'Run'}
            </button>
          </article>

          <article class="report-option-card">
            <div class="report-option-copy">
              <h3>Discord Last Seen</h3>
              <p>Shows Discord roster members with avatar, preferred server display name, and the most recent server activity time tracked by GuildSync.</p>
            </div>
            <button id="runDiscordLastSeenReportButton" class="refresh-discord-button report-run-button" type="button" ${discordLastSeenReportLoading ? 'disabled' : ''}>
              ${discordLastSeenReportLoading ? 'Loading...' : 'Run'}
            </button>
          </article>
        </section>

        <article class="report-option-card">
          <div class="report-option-copy">
            <h3>ESO / Discord Member Links</h3>
            <p>Review automatic ESO-to-Discord links, accept candidate matches, unlink blocked matches, or run the matcher again after roster or Discord refreshes.</p>
          </div>
          <button id="runMemberLinksReportButton" class="refresh-discord-button report-run-button" type="button" ${memberLinksLoading ? 'disabled' : ''}>
            ${memberLinksLoading ? 'Loading...' : 'Run'}
          </button>
        </article>
      </div>
    </div>
  `;
}

function renderAdminPanel() {
  const canDiagnostics = canViewSystemDiagnostics(guildSyncSession?.user);
  // Losing system-administrator access (role change, another account, or the
  // allowlist) returns the page to Administration immediately; the server
  // independently rejects any in-flight request and live subscription.
  if (!canDiagnostics && systemDiagnosticsPanel.section !== 'overview') {
    systemDiagnosticsPanel.setSection('overview', { load: false });
  }
  const section = systemDiagnosticsPanel.section;
  const title = section === 'health' ? 'System Health' : section === 'logs' ? 'System Logs' : section === 'settings' ? 'System Diagnostics Settings' : 'Admin';
  const subtitle = section === 'health'
    ? 'Operational status, versions and recent incidents for every GuildSync service.'
    : section === 'logs'
      ? 'Search, filter and export the centralized GuildSync service logs.'
      : section === 'settings'
        ? 'Configure centralized logging, health monitoring, retention and administrative cleanup.'
        : 'Raffle bonus settings, Discord reminders and administrator configuration.';
  return `
    <div class="guildsync-tab-panel reports-panel admin-panel" data-active-tab="admin">
      <div class="discord-data-header reports-header admin-reports-header">
        <div>
          <p class="admin-breadcrumb">Administration <span aria-hidden="true">›</span> <strong>${escapeHtml(title)}</strong></p>
          <h2 class="discord-data-title">${escapeHtml(title)}</h2>
          <p class="discord-data-subtitle">${escapeHtml(subtitle)}</p>
        </div>
      </div>

      <nav class="admin-destinations" aria-label="Administration destinations">
        ${renderAdminDestination('overview', 'Administration', 'Settings, reminders and configuration', section)}
        ${canDiagnostics ? renderAdminDestination('health', 'System Health', 'Operational status and incidents', section) : ''}
        ${canDiagnostics ? renderAdminDestination('logs', 'System Logs', 'Centralized log search and exports', section) : ''}
        ${canDiagnostics ? renderAdminDestination('settings', 'Diagnostics Settings', 'Logging, health monitoring and cleanup', section) : ''}
      </nav>

      <div class="reports-scroll-area">
        ${section === 'health' ? systemDiagnosticsPanel.renderHealth() : section === 'logs' ? systemDiagnosticsPanel.renderLogs() : section === 'settings' ? systemDiagnosticsPanel.renderSettings() : `
        ${renderRaffleBonusSettings()}
        ${discordReminderControls.render()}
        ${adminConfigurationPanel.render()}
        ${sheetsExportQueuePanel.render()}`}
      </div>
    </div>
  `;
}

function renderAdminDestination(id, label, description, active) {
  const current = id === active;
  return `<button type="button" class="admin-destination${current ? ' is-active' : ''}" data-admin-destination="${id}"${current ? ' aria-current="page"' : ''}>
    <span class="admin-destination-label">${escapeHtml(label)}</span>
    <span class="admin-destination-description">${escapeHtml(description)}</span>
  </button>`;
}



function wireReportPanels() {
  if (activeGuildSyncTab !== 'settings' && activeGuildSyncTab !== 'admin') {
    return;
  }

  // The old Admin DOM may still be visible while identity and connection change.
  // Do not start panel requests until this account's connection is usable.
  if (activeGuildSyncTab === 'admin' && (userSwitchTransition || !socket?.connected || !desktopVersionAccepted)) return;

  wireReportAccordions(reportsAccordion, { refresh: true });

  if (activeGuildSyncTab === 'admin') {
    adminConfigurationPanel.wire({request:(event,payload)=>emitSocketWithAck(event,payload,120000),rerender:renderGuildSyncTabLayout});
    discordReminderControls.wire({root:document.querySelector('.admin-panel'),rerender:renderGuildSyncTabLayout});
    sheetsExportQueuePanel.wire(document.querySelector('.admin-panel'));
    document.querySelectorAll('[data-admin-destination]').forEach(button => button.addEventListener('click', () => {
      if (button.dataset.adminDestination === systemDiagnosticsPanel.section) return;
      systemDiagnosticsPanel.setSection(button.dataset.adminDestination);
      renderGuildSyncTabLayout();
    }));
    systemDiagnosticsPanel.setActive(true);
    systemDiagnosticsPanel.wire({root:document.querySelector('.admin-panel'),rerender:renderGuildSyncTabLayout});
    wireRaffleBonusSettings();
    return;
  }

  communityStatisticsPanel.wire();
  guildFundraisingPanel.wire();
  document.querySelector('#runAssociateTicketReportButton')?.addEventListener('click', () => openAssociatePromotionReportDialog());
  document.querySelector('#runDiscordRankAuditReportButton')?.addEventListener('click', () => openDiscordRankAuditReportDialog());
  document.querySelector('#runDiscordLastSeenReportButton')?.addEventListener('click', () => openDiscordLastSeenReportDialog());
  document.querySelector('#runMemberLinksReportButton')?.addEventListener('click', () => openMemberLinksReportDialog());
}

function wireRaffleBonusSettings(root = document) {
  root.querySelector('#retryRaffleBonusSettings')?.addEventListener('click', () => {
    if (bankingDataLoading) return;
    raffleBonusSettingsError = '';raffleBonusSettingsRequested = false;
    renderGuildSyncTabLayout();
  });
  root.querySelector('#cancelBonusDefaults')?.addEventListener('click',()=>{bonusResetToDefaults=false;renderGuildSyncTabLayout();});
  root.querySelector('#resetBonusDefaults')?.addEventListener('click',()=>{bonusResetToDefaults=true;renderGuildSyncTabLayout();});
  root.querySelector('#raffleBonusSettingsForm')?.addEventListener('submit', saveRaffleBonusSettings);
  root.querySelector('#raffleBonusSettingsForm')?.addEventListener('input', (event) => {
    raffleBonusDraft = { raffle: selectedBonusRaffle, values: new Map(new FormData(event.currentTarget)) };
  });
  root.querySelector('#bonusRafflePicker')?.addEventListener('change', (event) => {
    selectedBonusRaffle = event.currentTarget.value;
    bonusResetToDefaults = false;
    raffleBonusDraft = null;
    renderGuildSyncTabLayout();
  });

}

function renderRaffleBonusSettings() {
  if (!raffleBonusSettings) return `<article class="report-option-card raffle-bonus-card"><div class="report-option-copy"><h3><button type="button" class="report-section-toggle" data-report-toggle="bonus" aria-expanded="false" aria-controls="raffleBonusContent">Raffle Bonus Tickets <span aria-hidden="true">▾</span></button></h3><div id="raffleBonusContent" class="report-section-content" inert><div class="report-section-inner"><p role="status">${raffleBonusSettingsError ? `Could not load raffle bonus settings: ${escapeHtml(raffleBonusSettingsError)}` : 'Loading raffle bonus settings...'}</p>${raffleBonusSettingsError ? '<button id="retryRaffleBonusSettings" class="refresh-discord-button" type="button">Retry</button>' : ''}</div></div></div></article>`;
  const draft = !bonusResetToDefaults && raffleBonusDraft?.raffle === selectedBonusRaffle ? raffleBonusDraft.values : null;
  const selected = raffleBonusRaffles.find((raffle) => `${raffle.type}:${raffle.salesEnd}` === selectedBonusRaffle);
  const selectedRules = bonusResetToDefaults && selected?.inheritedSettings ? selected.inheritedSettings : selected;
  const editing = selected ? {
    enabledByType: { ...raffleBonusSettings.enabledByType, [selected.type]: selectedRules.enabled },
    biweekly: selected.type === 'biweekly' ? selectedRules.tiers : raffleBonusSettings.biweekly,
    monthly: selected.type === 'monthly' ? selectedRules.tiers : raffleBonusSettings.monthly
  } : bonusResetToDefaults ? (raffleBonusSettings.envDefaults || raffleBonusSettings) : raffleBonusSettings;
  const canEdit = guildSyncSession?.user?.role === 'admin';
  const fields = (type, label) => `
    <fieldset class="raffle-bonus-tiers" ${canEdit && !bonusResetToDefaults ? '' : 'disabled'}>
      <legend>${label}</legend>
      <label><input name="${type}-enabled" type="checkbox" ${(draft ? draft.has(`${type}-enabled`) : (editing.enabledByType?.[type] ?? editing.enabled)) ? 'checked' : ''}> Enable bonus tickets</label>
      ${editing[type].map((tier, index) => `
        <div class="raffle-bonus-tier">
          <span>Period ${index + 1}${index === editing[type].length - 1 ? ' (final)' : ''}</span>
          <label>Hours <input name="${type}-${index}-hours" type="number" min="1" step="1" required value="${escapeAttribute(String(draft ? draft.get(`${type}-${index}-hours`) ?? tier.hours : tier.hours))}"></label>
          <label>Bonus % <input name="${type}-${index}-percent" type="number" min="0" max="100" step="0.1" required value="${escapeAttribute(String(draft ? draft.get(`${type}-${index}-percent`) ?? tier.percent : tier.percent))}"></label>
        </div>
      `).join('')}
    </fieldset>`;
  return `
    <article class="report-option-card raffle-bonus-card">
      <div class="report-option-copy">
        <h3><button type="button" class="report-section-toggle" data-report-toggle="bonus" aria-expanded="false" aria-controls="raffleBonusContent">Raffle Bonus Tickets <span aria-hidden="true">▾</span></button></h3>
        <div id="raffleBonusContent" class="report-section-content" inert><div class="report-section-inner">
        <p>Default settings carry forward. Select a raffle to edit only that raffle, including past raffles. Purchase time determines its hour period. Bonuses round down; the final tier must be 0%. Manual entries never receive additional bonuses. Changes apply only when you save.</p>
        <label>Bonus rules for
          <select id="bonusRafflePicker">
            <option value="">Default rules for upcoming raffles</option>
            ${raffleBonusRaffles.map((raffle) => `<option value="${escapeAttribute(`${raffle.type}:${raffle.salesEnd}`)}" ${selectedBonusRaffle === `${raffle.type}:${raffle.salesEnd}` ? 'selected' : ''}>${escapeHtml(raffle.label)}${raffle.enabled ? ' (Bonuses)' : ''}</option>`).join('')}
          </select>
        </label>
        <p data-bonus-settings-source>Source: ${escapeHtml(selected ? (selected.overridden ? 'Raffle override' : 'Saved raffle policy') : (raffleBonusSettings.source === '.env' ? 'Default' : (raffleBonusSettings.source || 'Default')))}</p>
        ${bonusResetToDefaults ? '<p role="status">Default Hours, Bonus %, and enabled settings are shown below. Click Save Bonus Settings to apply them, or Cancel default restoration to keep your previous settings.</p><button type="button" id="cancelBonusDefaults">Cancel default restoration</button>' : ''}
        <form id="raffleBonusSettingsForm">
          ${canEdit ? `<button type="button" id="resetBonusDefaults">Return to defaults</button><p>Restores Hours, Bonus %, and the enabled switch ${selected ? 'from this raffle’s inherited policy' : 'for both raffle types from their default rules'}. Changes apply only after Save Bonus Settings.</p>` : ''}
          ${selected ? fields(selected.type, selected.label) : fields('biweekly', 'Bi-Weekly Raffle') + fields('monthly', '50/50 Raffle')}
          ${canEdit ? '<button class="refresh-discord-button report-run-button" type="submit">Save Bonus Settings</button>' : '<p>Admin access is required to change these settings.</p>'}
        </form>
        </div></div>
      </div>
    </article>`;
}

async function saveRaffleBonusSettings(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const selected = raffleBonusRaffles.find((raffle) => `${raffle.type}:${raffle.salesEnd}` === selectedBonusRaffle);
  const tiers = (type) => (selected?.type === type ? selected.tiers : raffleBonusSettings[type]).map((_, index) => ({
    hours: Number(data.get(`${type}-${index}-hours`)),
    percent: Number(data.get(`${type}-${index}-percent`))
  }));
  const payload = selected
    ? { raffleType: selected.type, salesEnd: selected.salesEnd, enabled: data.has(`${selected.type}-enabled`), tiers: tiers(selected.type) }
    : { enabledByType: { biweekly: data.has('biweekly-enabled'), monthly: data.has('monthly-enabled') }, biweekly: tiers('biweekly'), monthly: tiers('monthly') };
  try {
    if(bonusResetToDefaults)payload.resetToDefaults=true;
    const response = await emitSocketWithAck('guildsync:save-raffle-bonus-settings', payload, 30000);
    if (!response?.ok) throw new Error(response?.message || 'Could not save raffle bonus settings.');
    raffleBonusSettings = response.bonusSettings;
    raffleBonusDraft = null;
    bonusResetToDefaults = false;
    await refreshBankingDataFromBackend({ silent: true });
    // A ladder shorter than the raffle is allowed, but early purchases earn nothing,
    // so the save message says how much of each raffle the bonuses actually cover.
    addSystemMessage('bonus-settings', `Raffle bonus settings saved.${response.warning ? ` ${response.warning}` : ''}`, { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
    renderGuildSyncTabLayout();
  } catch (error) {
    addSystemMessage('bonus-settings-error', formatError(error), { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
  }
}

function openAssociatePromotionReportDialog() {
  associateTicketReportDialogOpen = true;
  associateTicketReportError = '';
  renderGuildSyncTabLayout();
  runAssociateTicketReport();
}

function closeAssociateTicketReportDialog() {
  associateTicketReportDialogOpen = false;
  associateTicketReportError = '';
  renderGuildSyncTabLayout();
}

function renderAssociateTicketReportDialog() {
  const eligibleRows = getAssociatePromotionEligibleRows();
  const missingLinkRows = getAssociatePromotionMissingLinkRows();
  const totalRows = eligibleRows.length + missingLinkRows.length;

  return `
    <div class="roster-history-overlay report-results-overlay" role="dialog" aria-modal="true" aria-labelledby="associateTicketReportTitle">
      <div class="roster-history-dialog report-results-dialog associate-ticket-report-dialog">
        <div class="roster-history-header report-results-header">
          <div>
            <h3 id="associateTicketReportTitle">Associate Members Eligible for Promotion</h3>
            <p>Associates who meet tenure and ticket requirements, separated by Discord link status.</p>
          </div>
          <button id="closeAssociateTicketReportButton" class="roster-history-close modal-close-button" type="button" aria-label="Close">×</button>
        </div>

        <div class="report-results-toolbar">
          <button id="copyAssociateTicketReportGridButton" class="bank-export-copy-button" type="button" ${totalRows === 0 ? 'disabled' : ''}>Copy Grid</button>
          <button id="rerunAssociateTicketReportButton" class="refresh-discord-button" type="button" ${associateTicketReportLoading ? 'disabled' : ''}>${associateTicketReportLoading ? 'Running...' : 'Run Again'}</button>
          <span class="roster-history-muted">${escapeHtml(String(totalRows))} total row${totalRows === 1 ? '' : 's'}</span>
        </div>

        ${associateTicketReportError ? `<div class="discord-data-error">${escapeHtml(associateTicketReportError)}</div>` : ''}

        <div class="report-results-content">
          ${associateTicketReportLoading && totalRows === 0 ? '<div class="roster-history-muted">Running report...</div>' : ''}
          ${!associateTicketReportLoading && totalRows === 0 ? '<div class="roster-history-muted">No matching Associates found.</div>' : ''}
          ${totalRows > 0 ? renderAssociatePromotionReportSection('Eligible', 'Linked to Discord and eligible for promotion review.', eligibleRows, 'No linked eligible Associates found.') : ''}
          ${totalRows > 0 ? renderAssociatePromotionReportSection('Eligible if Linked', 'These Associates meet the tenure and purchased-ticket requirements but need Discord linking reviewed.', missingLinkRows, 'No otherwise eligible Associates are missing Discord links.') : ''}
        </div>
        <textarea id="associateTicketReportTsv" class="bank-export-tsv" readonly>${escapeHtml(getAssociateTicketReportTsv())}</textarea>
      </div>
    </div>
  `;
}

function getAssociatePromotionEligibleRows() {
  return associateTicketReportRows.filter((row) => String(row.report_group || row.eligibility_group || '').toLowerCase() === 'eligible');
}

function getAssociatePromotionMissingLinkRows() {
  // Associates who told us they do not use Discord are not waiting on a Discord
  // link, so they stay out of the link-review section.
  return associateTicketReportRows.filter((row) => String(row.report_group || row.eligibility_group || '').toLowerCase() !== 'eligible'
    && !row.discord_opt_out);
}

function renderAssociatePromotionReportSection(title, subtitle, rows, emptyText) {
  return `
    <section class="report-result-section">
      <div class="report-result-section-header">
        <div>
          <h4>${escapeHtml(title)}</h4>
          <p>${escapeHtml(subtitle)}</p>
        </div>
        <span>${escapeHtml(String(rows.length))} row${rows.length === 1 ? '' : 's'}</span>
      </div>
      ${rows.length > 0 ? renderAssociateTicketReportRows(rows) : `<div class="roster-history-muted report-section-empty">${escapeHtml(emptyText)}</div>`}
    </section>
  `;
}

function renderAssociateTicketReportRows(rows = associateTicketReportRows) {
  return `
    <div class="roster-history-event-table-shell report-result-table-shell associate-report-table-shell">
      <table class="discord-member-table roster-history-event-table report-result-table">
        <thead>
          <tr>
            <th>Account Name</th>
            <th>Rank</th>
            <th>Joined</th>
            <th>Purchased Tickets</th>
            <th>Earliest Deposit / Raffle</th>
            <th>Discord Link</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              <td>${escapeHtml(row.account_name || '')}</td>
              <td>${renderEsoRosterRank(row.rank || '')}</td>
              <td>${escapeHtml(formatRosterJoinedDate(row.joined))}</td>
              <td>${escapeHtml(formatTicketAmount(row.purchased_tickets || 0))}</td>
              <td class="associate-earliest-deposit-cell">${escapeHtml(formatAssociateReportEarliestDeposit(row))}</td>
              <td>${escapeHtml(formatAssociateReportDiscordLink(row))}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function formatAssociateReportEarliestDeposit(row) {
  const summary = String(row?.earliest_deposit_summary || '').trim();
  if (summary) return summary;

  const depositDate = String(row?.earliest_deposit_date || '').trim();
  const rafflePeriod = String(row?.earliest_deposit_raffle_period || '').trim();
  return [depositDate, rafflePeriod].filter(Boolean).join(' | ');
}

function formatAssociateReportDiscordLink(row) {
  const status = String(row.link_status || '').toLowerCase();
  if (status === 'linked') {
    return row.discord_server_nickname || row.discord_display_name || row.discord_username || row.discord_user_id || 'Linked';
  }
  return 'Needs Link Review';
}

function getAssociateTicketReportTsv() {
  const lines = [['Section', 'Account Name', 'Rank', 'Joined', 'Purchased Tickets', 'Earliest Deposit / Raffle', 'Discord Link']];
  for (const row of associateTicketReportRows) {
    if (String(row.report_group || row.eligibility_group || '').toLowerCase() !== 'eligible' && row.discord_opt_out) continue;
    const group = String(row.report_group || row.eligibility_group || '').toLowerCase() === 'eligible' ? 'Eligible' : 'Eligible if Linked';
    lines.push([
      group,
      row.account_name || '',
      row.rank || '',
      formatRosterJoinedDate(row.joined),
      formatTicketAmount(row.purchased_tickets || 0),
      formatAssociateReportEarliestDeposit(row),
      formatAssociateReportDiscordLink(row)
    ]);
  }
  return lines.map((row) => row.map(formatTsvCell).join('\t')).join('\n');
}

async function copyAssociateTicketReportGrid() {
  const tsv = getAssociateTicketReportTsv();

  const copied = await copyTextToClipboard(tsv);
  if (copied) {
    addSystemMessage('associate-report-copied', 'Associate Members Eligible for Promotion report copied to clipboard.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
    return;
  }

  const textArea = document.querySelector('#associateTicketReportTsv');
  if (textArea) {
    textArea.focus();
    textArea.select();
  }
  addSystemMessage('associate-report-copy-failed', 'Could not copy automatically. The grid text is selected for manual copy.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
}

function openDiscordRankAuditReportDialog() {
  discordRankAuditReportDialogOpen = true;
  discordRankAuditReportError = '';
  renderGuildSyncTabLayout();
  runDiscordRankAuditReport();
}

function closeDiscordRankAuditReportDialog() {
  discordRankAuditReportDialogOpen = false;
  discordRankAuditReportError = '';
  renderGuildSyncTabLayout();
}

function renderDiscordRankAuditReportDialog() {
  const totalRows = discordRankAuditReportRows.length;

  return `
    <div class="roster-history-overlay report-results-overlay" role="dialog" aria-modal="true" aria-labelledby="discordRankAuditReportTitle">
      <div class="roster-history-dialog report-results-dialog discord-rank-audit-report-dialog">
        <div class="roster-history-header report-results-header">
          <div>
            <h3 id="discordRankAuditReportTitle">Discord Rank Audit</h3>
            <p>Discord members with missing links or rank-role differences compared to linked ESO roster accounts.</p>
          </div>
          <button id="closeDiscordRankAuditReportButton" class="roster-history-close modal-close-button" type="button" aria-label="Close">×</button>
        </div>

        <div class="report-results-toolbar">
          <button id="copyDiscordRankAuditReportGridButton" class="bank-export-copy-button" type="button" ${totalRows === 0 ? 'disabled' : ''}>Copy Grid</button>
          <button id="rerunDiscordRankAuditReportButton" class="refresh-discord-button" type="button" ${discordRankAuditReportLoading ? 'disabled' : ''}>${discordRankAuditReportLoading ? 'Running...' : 'Run Again'}</button>
          <span class="roster-history-muted">${escapeHtml(String(totalRows))} total row${totalRows === 1 ? '' : 's'}</span>
        </div>

        ${discordRankAuditReportError ? `<div class="discord-data-error">${escapeHtml(discordRankAuditReportError)}</div>` : ''}

        <div class="report-results-content">
          ${discordRankAuditReportLoading && totalRows === 0 ? '<div class="roster-history-muted">Running report...</div>' : ''}
          ${!discordRankAuditReportLoading && totalRows === 0 ? '<div class="roster-history-muted">No Discord rank issues found.</div>' : ''}
          ${totalRows > 0 ? renderDiscordRankAuditReportRows(discordRankAuditReportRows) : ''}
        </div>
        <textarea id="discordRankAuditReportTsv" class="bank-export-tsv" readonly>${escapeHtml(getDiscordRankAuditReportTsv())}</textarea>
      </div>
    </div>
  `;
}

function renderDiscordRankAuditReportRows(rows = discordRankAuditReportRows) {
  return `
    <div class="roster-history-event-table-shell report-result-table-shell discord-rank-audit-table-shell">
      <table class="discord-member-table roster-history-event-table report-result-table discord-rank-audit-table">
        <colgroup>
          <col class="discord-rank-audit-member-col">
          <col class="discord-rank-audit-discord-col">
          <col class="discord-rank-audit-eso-account-col">
          <col class="discord-rank-audit-eso-rank-col">
          <col class="discord-rank-audit-issue-col">
        </colgroup>
        <thead>
          <tr>
            <th>Discord Member</th>
            <th>Discord Rank Role</th>
            <th>Linked ESO Account(s)</th>
            <th>ESO Rank</th>
            <th>Issue</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              <td data-label="Discord Member" class="discord-rank-audit-member-cell">${escapeHtml(formatDiscordRankAuditMember(row))}</td>
              <td data-label="Discord Rank Role" class="discord-rank-audit-discord-cell">${escapeHtml(row.discord_rank || 'No matching rank role')}</td>
              <td data-label="Linked ESO Account(s)" class="discord-rank-audit-eso-account-cell">${escapeHtml(row.eso_accounts || 'No linked ESO account')}</td>
              <td data-label="ESO Rank" class="discord-rank-audit-eso-rank-cell">${escapeHtml(row.eso_rank || 'None')}</td>
              <td data-label="Issue" class="discord-rank-audit-issue-cell">${escapeHtml(formatDiscordRankAuditIssue(row))}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function formatDiscordRankAuditMember(row) {
  // The confirmed link's own name wins when there is one, then the Discord member's
  // names in display order: server nickname, global display name, username.
  return row.linked_server_nickname || row.linked_display_name || row.linked_username
    || row.server_nickname || row.global_name || row.username || row.discord_id || '';
}

function formatDiscordRankAuditIssue(row) {
  const issueType = String(row.issue_type || '').toLowerCase();

  if (issueType === 'no_linked_eso_account') {
    return 'No linked ESO account';
  }

  if (issueType === 'linked_eso_not_on_roster') {
    return 'Linked ESO account is not currently on the roster';
  }

  if (issueType === 'discord_role_above_roster_rank') {
    return 'Discord rank role is above linked ESO roster rank';
  }

  if (issueType === 'discord_role_below_roster_rank') {
    return 'Discord rank role is below linked ESO roster rank';
  }

  return issueType || 'Review needed';
}

function getDiscordRankAuditReportTsv() {
  const lines = [['Discord Member', 'Username', 'Discord Rank Role', 'Discord Rank Roles Found', 'Linked ESO Account(s)', 'ESO Rank', 'Issue']];
  for (const row of discordRankAuditReportRows) {
    lines.push([
      formatDiscordRankAuditMember(row),
      row.username || '',
      row.discord_rank || 'No matching rank role',
      row.discord_rank_roles || '',
      row.eso_accounts || 'No linked ESO account',
      row.eso_rank || 'None',
      formatDiscordRankAuditIssue(row)
    ]);
  }
  return lines.map((row) => row.map(formatTsvCell).join('\t')).join('\n');
}

async function copyDiscordRankAuditReportGrid() {
  const tsv = getDiscordRankAuditReportTsv();

  const copied = await copyTextToClipboard(tsv);
  if (copied) {
    addSystemMessage('discord-rank-audit-report-copied', 'Discord Rank Audit report copied to clipboard.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
    return;
  }

  const textArea = document.querySelector('#discordRankAuditReportTsv');
  if (textArea) {
    textArea.focus();
    textArea.select();
  }
  addSystemMessage('discord-rank-audit-report-copy-failed', 'Could not copy automatically. The grid text is selected for manual copy.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
}

function openDiscordLastSeenReportDialog() {
  discordLastSeenReportDialogOpen = true;
  discordLastSeenReportError = '';
  discordLastSeenReportSearchTerm = '';
  renderGuildSyncTabLayout();
  runDiscordLastSeenReport();
  if (memberLinks.length === 0 && !memberLinksLoading) {
    refreshMemberLinks({ silent: true });
  }
}

function closeDiscordLastSeenReportDialog() {
  discordLastSeenReportDialogOpen = false;
  discordLastSeenReportError = '';
  discordLastSeenReportSearchTerm = '';
  discordLastSeenReportLinkStatusFilter = '';
  discordLastSeenReportSortColumn = '';
  discordLastSeenReportSortDirection = '';
  renderGuildSyncTabLayout();
}

function renderDiscordLastSeenReportDialog() {
  const rows = getSortedDiscordLastSeenReportRows();
  const totalRows = discordLastSeenReportRows.length;

  return `
    <div class="roster-history-overlay report-results-overlay discord-last-seen-report-overlay" role="dialog" aria-modal="true" aria-labelledby="discordLastSeenReportTitle">
      <div class="roster-history-dialog report-results-dialog discord-last-seen-report-dialog">
        <div class="roster-history-header report-results-header">
          <div>
            <h3 id="discordLastSeenReportTitle">Discord Last Seen</h3>
            <p>Last server-specific activity tracked by GuildSync. Times are shown in your local time zone.</p>
          </div>
          <button id="closeDiscordLastSeenReportButton" class="roster-history-close modal-close-button" type="button" aria-label="Close">×</button>
        </div>

        <div class="report-results-toolbar">
          <button id="copyDiscordLastSeenReportGridButton" class="bank-export-copy-button" type="button" ${totalRows === 0 ? 'disabled' : ''}>Copy Grid</button>
          <button id="rerunDiscordLastSeenReportButton" class="refresh-discord-button" type="button" ${discordLastSeenReportLoading ? 'disabled' : ''}>${discordLastSeenReportLoading ? 'Loading...' : 'Run Again'}</button>
          <span class="roster-history-muted">${escapeHtml(String(totalRows))} Discord member${totalRows === 1 ? '' : 's'}</span>
        </div>

        <div class="discord-last-seen-filter-row">
          <input
            id="discordLastSeenReportSearchInput"
            class="member-links-report-search-input discord-last-seen-search-input"
            type="search"
            autocomplete="off"
            spellcheck="false"
            placeholder="Search Discord member, username, last seen action, or date..."
            value="${escapeAttribute(discordLastSeenReportSearchTerm)}"
          />
          <label class="discord-last-seen-link-filter-label" for="discordLastSeenLinkStatusFilter">Link Status</label>
          <select id="discordLastSeenLinkStatusFilter" class="discord-last-seen-link-status-filter" aria-label="Filter Discord Last Seen by linked ESO account status">
            <option value="" ${discordLastSeenReportLinkStatusFilter === '' ? 'selected' : ''}>All link statuses</option>
            <option value="linked" ${discordLastSeenReportLinkStatusFilter === 'linked' ? 'selected' : ''}>Linked</option>
            <option value="candidate" ${discordLastSeenReportLinkStatusFilter === 'candidate' ? 'selected' : ''}>Fuzzy / Candidate</option>
            <option value="unlinked" ${discordLastSeenReportLinkStatusFilter === 'unlinked' ? 'selected' : ''}>Unlinked</option>
          </select>
        </div>

        ${discordLastSeenReportError ? `<div class="discord-data-error discord-last-seen-report-error">${escapeHtml(discordLastSeenReportError)}</div>` : ''}

        <div class="report-results-content discord-last-seen-report-content">
          ${discordLastSeenReportLoading && totalRows === 0 ? '<div class="roster-history-muted">Loading Discord roster last seen data...</div>' : ''}
          ${!discordLastSeenReportLoading && totalRows === 0 ? '<div class="roster-history-muted">No Discord members found.</div>' : ''}
          ${totalRows > 0 ? renderDiscordLastSeenReportRows(rows) : ''}
        </div>
        <textarea id="discordLastSeenReportTsv" class="bank-export-tsv" readonly>${escapeHtml(getDiscordLastSeenReportTsv(rows))}</textarea>
      </div>
    </div>
  `;
}

function renderDiscordLastSeenReportRows(rows = []) {
  return `
    <div class="roster-history-event-table-shell report-result-table-shell discord-last-seen-table-shell">
      <table class="discord-member-table roster-history-event-table report-result-table discord-last-seen-table">
        <thead>
          <tr>
            <th>${renderDiscordLastSeenSortButton('name', 'Discord Member')}</th>
            <th>${renderDiscordLastSeenSortButton('eso', 'Linked ESO Account')}</th>
            <th>${renderDiscordLastSeenSortButton('date', 'Last Seen')}</th>
            <th>${renderDiscordLastSeenSortButton('days', 'Days Since')}</th>
            <th>${renderDiscordLastSeenSortButton('action', 'Action')}</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((row) => `
            <tr class="discord-last-seen-row ${escapeAttribute(getDiscordLastSeenAgeClass(row.last_seen))}" data-discord-last-seen-row data-discord-last-seen-link-status="${escapeAttribute(getDiscordLastSeenEsoLinkData(row).status)}" data-discord-last-seen-search="${escapeAttribute(getDiscordLastSeenSearchText(row))}">
              <td>
                <div class="discord-member-cell discord-last-seen-member-cell">
                  ${renderDiscordLastSeenAvatar(row)}
                  <span>${escapeHtml(getDiscordLastSeenDisplayName(row))}</span>
                </div>
              </td>
              <td class="discord-last-seen-eso-cell">${renderDiscordLastSeenEsoLinkIndicator(row)}</td>
              <td>${escapeHtml(formatDiscordLastSeenDate(row.last_seen))}</td>
              <td>${escapeHtml(formatDiscordLastSeenAgeDays(row.last_seen))}</td>
              <td>${escapeHtml(formatDiscordLastSeenAction(row.last_seen_action))}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      <div id="discordLastSeenReportSearchEmpty" class="roster-history-muted" hidden>No Discord members match your search.</div>
    </div>
  `;
}

function renderDiscordLastSeenSortButton(column, label) {
  const isActive = discordLastSeenReportSortColumn === column;
  const arrow = isActive ? (discordLastSeenReportSortDirection === 'asc' ? '▲' : '▼') : '↕';
  const title = isActive ? `${label}: ${discordLastSeenReportSortDirection === 'asc' ? 'ascending' : 'descending'}` : `${label}: unsorted`;

  return `
    <button class="discord-sort-header discord-last-seen-sort-header${isActive ? ' active' : ''}" type="button" data-discord-last-seen-sort="${escapeAttribute(column)}" title="${escapeAttribute(title)}">
      <span>${escapeHtml(label)}</span>
      <span class="discord-sort-arrow" aria-hidden="true">${escapeHtml(arrow)}</span>
    </button>
  `;
}

function getSortedDiscordLastSeenReportRows() {
  const rows = [...discordLastSeenReportRows];
  const column = discordLastSeenReportSortColumn;
  const direction = discordLastSeenReportSortDirection;

  if (!column || !direction) {
    return rows;
  }

  const multiplier = direction === 'desc' ? -1 : 1;
  return rows.sort((left, right) => {
    if (column === 'date') {
      const leftValue = Number(left.last_seen || 0) || 0;
      const rightValue = Number(right.last_seen || 0) || 0;
      return (leftValue - rightValue) * multiplier;
    }

    if (column === 'days') {
      return (getDiscordLastSeenSortAgeDays(left.last_seen) - getDiscordLastSeenSortAgeDays(right.last_seen)) * multiplier;
    }

    if (column === 'action') {
      return formatDiscordLastSeenAction(left.last_seen_action).localeCompare(formatDiscordLastSeenAction(right.last_seen_action), undefined, { sensitivity: 'base' }) * multiplier;
    }

    if (column === 'eso') {
      const leftLink = getDiscordLastSeenEsoLinkData(left);
      const rightLink = getDiscordLastSeenEsoLinkData(right);
      const statusOrder = { linked: 0, candidate: 1, unlinked: 2 };
      const statusDelta = ((statusOrder[leftLink.status] ?? 9) - (statusOrder[rightLink.status] ?? 9));
      if (statusDelta !== 0) return statusDelta * multiplier;
      return leftLink.esoAccountName.localeCompare(rightLink.esoAccountName, undefined, { sensitivity: 'base' }) * multiplier;
    }

    return getDiscordLastSeenDisplayName(left).localeCompare(getDiscordLastSeenDisplayName(right), undefined, { sensitivity: 'base' }) * multiplier;
  });
}

function cycleDiscordLastSeenReportSort(column) {
  if (discordLastSeenReportSortColumn !== column) {
    discordLastSeenReportSortColumn = column;
    discordLastSeenReportSortDirection = 'asc';
  } else if (discordLastSeenReportSortDirection === 'asc') {
    discordLastSeenReportSortDirection = 'desc';
  } else {
    discordLastSeenReportSortColumn = '';
    discordLastSeenReportSortDirection = '';
  }

  renderGuildSyncTabLayout();
}

function getDiscordLastSeenDisplayName(member) {
  return member?.server_nickname || member?.global_name || member?.username || member?.discord_id || '';
}

function getDiscordLastSeenSearchText(member) {
  return [
    getDiscordLastSeenDisplayName(member),
    member?.server_nickname,
    member?.global_name,
    member?.username,
    member?.discord_id,
    member?.last_seen_action,
    getDiscordLastSeenEsoLinkSearchText(member),
    formatDiscordLastSeenDate(member?.last_seen),
    formatDiscordLastSeenAgeDays(member?.last_seen),
  ].filter(Boolean).join(' ');
}


function getDiscordLastSeenEsoLinkData(member) {
  const link = getMemberLinkByDiscordUserId(member?.discord_id);
  const status = String(link?.link_status || '').trim().toLowerCase();
  const esoAccountName = String(link?.eso_account_name || '').trim();

  if (status === 'linked' && esoAccountName) {
    return {
      status: 'linked',
      className: 'linked',
      label: 'Linked ESO account',
      esoAccountName,
      title: `Linked ESO account: ${esoAccountName}`,
    };
  }

  if ((status === 'candidate' || String(link?.link_method || '').trim().toLowerCase() === 'fuzzy') && esoAccountName) {
    return {
      status: 'candidate',
      className: 'candidate',
      label: 'Fuzzy ESO account candidate',
      esoAccountName,
      title: `Fuzzy ESO account candidate: ${esoAccountName}`,
    };
  }

  return {
    status: 'unlinked',
    className: 'unlinked',
    label: 'No linked ESO account',
    esoAccountName: '',
    title: 'No linked ESO account',
  };
}

function renderDiscordLastSeenEsoLinkIndicator(member) {
  const data = getDiscordLastSeenEsoLinkData(member);
  return `
    <span
      class="member-link-status-dot discord-last-seen-eso-link-dot member-link-status-${escapeAttribute(data.className)}"
      title="${escapeAttribute(data.title)}"
      aria-label="${escapeAttribute(data.label)}"
      role="img"
    ></span>
  `;
}

function getDiscordLastSeenEsoLinkSearchText(member) {
  const data = getDiscordLastSeenEsoLinkData(member);
  return [data.status, data.label, data.esoAccountName].filter(Boolean).join(' ');
}

function getDiscordLastSeenAvatarUrl(member) {
  const avatar = String(member?.avatar || '').trim();
  const discordId = String(member?.discord_id || '').trim();
  if (!avatar || !discordId) return '';
  if (/^https?:\/\//i.test(avatar)) return avatar;
  const extension = avatar.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/avatars/${encodeURIComponent(discordId)}/${encodeURIComponent(avatar)}.${extension}?size=64`;
}

function renderDiscordLastSeenAvatar(member) {
  const displayName = getDiscordLastSeenDisplayName(member);
  const initials = displayName ? displayName.slice(0, 2).toUpperCase() : '?';
  const url = getDiscordLastSeenAvatarUrl(member);
  if (!url) return `<span class="discord-member-avatar discord-last-seen-avatar-fallback">${escapeHtml(initials)}</span>`;
  return `<span class="discord-member-avatar"><img src="${escapeAttribute(url)}" alt="" loading="lazy" /></span>`;
}

function formatDiscordLastSeenDate(value) {
  const numeric = Number(value);
  if (!numeric) return 'Never';

  const date = new Date(numeric * 1000);
  if (Number.isNaN(date.getTime())) return String(value || '');

  const parts = new Intl.DateTimeFormat('en-US', {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(date).reduce((acc, part) => {
    acc[part.type] = part.value;
    return acc;
  }, {});

  return `${parts.month}/${parts.day}/${parts.year} ${parts.hour}:${parts.minute} ${parts.dayPeriod}`;
}

function getDiscordLastSeenAgeClass(value) {
  const numeric = Number(value);
  if (!numeric) return 'discord-last-seen-unknown';

  const ageDays = (Date.now() - numeric * 1000) / 86400000;
  if (ageDays > 30) return 'discord-last-seen-red';
  if (ageDays >= 15) return 'discord-last-seen-yellow';
  return 'discord-last-seen-green';
}

function formatDiscordLastSeenAgeDays(value) {
  const numeric = Number(value);
  if (!numeric) return 'Never';

  const ageMs = Date.now() - numeric * 1000;
  if (!Number.isFinite(ageMs)) return '';
  if (ageMs < 0) return '0 days';

  const ageDays = Math.floor(ageMs / 86400000);
  return `${ageDays} day${ageDays === 1 ? '' : 's'}`;
}


function getDiscordLastSeenSortAgeDays(value) {
  const numeric = Number(value);
  if (!numeric) return Number.POSITIVE_INFINITY;

  const ageMs = Date.now() - numeric * 1000;
  if (!Number.isFinite(ageMs)) return Number.POSITIVE_INFINITY;
  if (ageMs < 0) return 0;
  return Math.floor(ageMs / 86400000);
}

function formatDiscordLastSeenAction(value) {
  return String(value || '').trim() || 'None tracked';
}


function getDiscordLastSeenReportTsv(rows = getSortedDiscordLastSeenReportRows()) {
  const lines = [['Discord Member', 'ESO Link Status', 'ESO Account', 'Last Seen', 'Days Since', 'Action', 'Discord Username', 'Discord ID']];

  for (const row of rows) {
    const esoLink = getDiscordLastSeenEsoLinkData(row);
    lines.push([
      getDiscordLastSeenDisplayName(row),
      esoLink.label || '',
      esoLink.esoAccountName || '',
      formatDiscordLastSeenDate(row?.last_seen),
      formatDiscordLastSeenAgeDays(row?.last_seen),
      formatDiscordLastSeenAction(row?.last_seen_action),
      row?.username || '',
      row?.discord_id || '',
    ]);
  }

  return lines.map((row) => row.map(formatTsvCell).join('\t')).join('\n');
}

async function copyDiscordLastSeenReportGrid() {
  const rows = getSortedDiscordLastSeenReportRows().filter((row) => {
    const searchValue = normalizeSimpleMemberName(discordLastSeenReportSearchTerm);
    const linkStatusValue = String(discordLastSeenReportLinkStatusFilter || '').trim().toLowerCase();
    const matchesSearch = !searchValue || normalizeSimpleMemberName(getDiscordLastSeenSearchText(row)).includes(searchValue);
    const matchesLinkStatus = !linkStatusValue || getDiscordLastSeenEsoLinkData(row).status === linkStatusValue;
    return matchesSearch && matchesLinkStatus;
  });
  const tsv = getDiscordLastSeenReportTsv(rows);

  const copied = await copyTextToClipboard(tsv);
  if (copied) {
    addSystemMessage('discord-last-seen-report-copied', 'Discord Last Seen report copied to clipboard.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
    return;
  }

  const textArea = document.querySelector('#discordLastSeenReportTsv');
  if (textArea) {
    textArea.focus();
    textArea.select();
  }
  addSystemMessage('discord-last-seen-report-copy-failed', 'Could not copy automatically. The grid text is selected for manual copy.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
}

function openMemberLinksReportDialog() {
  memberLinksReportDialogOpen = true;
  memberLinksError = '';
  renderGuildSyncTabLayout();

  if (memberLinks.length === 0 && !memberLinksLoading) {
    refreshMemberLinks({ silent: true });
  }
}

function closeMemberLinksReportDialog() {
  memberLinksReportDialogOpen = false;
  memberLinkHistory = { pair: null, events: [], loading: false, error: '' };
  memberLinkDiagnostics = { pair: null, data: null, loading: false, error: '' };
  memberLinksReportSearchTerm = '';
  memberLinksReportActionFilter = '';
  memberLinksReportStatusFilter = '';
  memberLinksReportMethodFilter = '';
  memberLinksReportSelectedRowIndex = -1;
  renderGuildSyncTabLayout();
}

function getMemberLinksReportUniqueValues(fieldName) {
  return [...new Set((Array.isArray(memberLinks) ? memberLinks : [])
    .map((link) => String(link?.[fieldName] || '').trim().toLowerCase())
    .filter(Boolean))]
    .sort((left, right) => left.localeCompare(right, undefined, { sensitivity: 'base' }));
}

function renderMemberLinksReportSelectOptions(values, selectedValue) {
  return values.map((value) => `<option value="${escapeAttribute(value)}" ${selectedValue === value ? 'selected' : ''}>${escapeHtml(value)}</option>`).join('');
}

function getMemberLinksReportStatusOptions() {
  return renderMemberLinksReportSelectOptions(getMemberLinksReportUniqueValues('link_status'), memberLinksReportStatusFilter);
}

function getMemberLinksReportMethodOptions() {
  return renderMemberLinksReportSelectOptions(getMemberLinksReportUniqueValues('link_method'), memberLinksReportMethodFilter);
}

function renderMemberLinksReportDialog() {
  return `
    <div class="roster-history-overlay member-links-report-overlay" role="dialog" aria-modal="true" aria-labelledby="memberLinksReportTitle">
      <div class="roster-history-dialog report-results-dialog member-links-report-dialog">
        <div class="roster-history-header report-results-header">
          <div>
            <h3 id="memberLinksReportTitle">ESO / Discord Member Links</h3>
            <p>${canManageGuildSyncLinks() ? 'Review automatic links, accept fuzzy candidates, unblock/relink members, or run the matcher again.' : 'View ESO/Discord account links and suggested matches.'}</p>
          </div>
          <button id="closeMemberLinksReportButton" class="roster-history-close modal-close-button" type="button" aria-label="Close">×</button>
        </div>

        <div class="report-results-toolbar">
          <button id="refreshMemberLinksButton" class="clear-discord-filters-button" type="button" ${memberLinksLoading ? 'disabled' : ''}>Refresh Links</button>
          <button ${canIngestGuildSyncData() ? '' : 'hidden disabled'} id="runMemberAutoLinkButton" class="refresh-discord-button" type="button" ${memberLinksLoading ? 'disabled' : ''}>${memberLinksLoading ? 'Running...' : 'Run Auto-Linking'}</button>
          <span class="roster-history-muted">${escapeHtml(String(memberLinks.length))} link/candidate row${memberLinks.length === 1 ? '' : 's'}</span>
        </div>

        <div class="member-links-report-filter-row">
          <input
            id="memberLinksReportSearchInput"
            class="member-links-report-search-input"
            type="search"
            autocomplete="off"
            spellcheck="false"
            placeholder="Search Discord account or ESO member..."
            value="${escapeAttribute(memberLinksReportSearchTerm)}"
          />
          <label class="member-links-report-filter-label" for="memberLinksReportStatusFilter">Status</label>
          <select id="memberLinksReportStatusFilter" class="member-links-report-filter-select" aria-label="Filter ESO / Discord Member Links by status">
            <option value="" ${memberLinksReportStatusFilter === '' ? 'selected' : ''}>All statuses</option>
            ${getMemberLinksReportStatusOptions()}
          </select>
          <label class="member-links-report-filter-label" for="memberLinksReportMethodFilter">Method</label>
          <select id="memberLinksReportMethodFilter" class="member-links-report-filter-select" aria-label="Filter ESO / Discord Member Links by method">
            <option value="" ${memberLinksReportMethodFilter === '' ? 'selected' : ''}>All methods</option>
            ${getMemberLinksReportMethodOptions()}
          </select>
          <label class="member-links-report-filter-label" for="memberLinksReportActionFilter">Action</label>
          <select id="memberLinksReportActionFilter" class="member-links-report-filter-select" aria-label="Filter ESO / Discord Member Links by action">
            <option value="" ${memberLinksReportActionFilter === '' ? 'selected' : ''}>All actions</option>
            <option value="needs-link" ${memberLinksReportActionFilter === 'needs-link' ? 'selected' : ''}>Link Available</option>
            <option value="can-unlink" ${memberLinksReportActionFilter === 'can-unlink' ? 'selected' : ''}>Unlink Available</option>
            <option value="can-unblock" ${memberLinksReportActionFilter === 'can-unblock' ? 'selected' : ''}>Unblock Available</option>
          </select>
        </div>

        ${memberLinksError ? `<div class="discord-data-error member-links-report-error">${escapeHtml(memberLinksError)}</div>` : ''}

        <div class="report-results-body member-links-report-body">
          <div class="report-results-content member-links-report-content">
            ${renderMemberLinksRows()}
          </div>
        </div>
      </div>
    </div>
  `;
}

function wireMemberLinksReportDialog() {
  if (!memberLinksReportDialogOpen) {
    return;
  }

  syncReportSectionStickyHeights();

  document.querySelector('#closeMemberLinksReportButton')?.addEventListener('click', closeMemberLinksReportDialog);
  document.querySelector('#refreshMemberLinksButton')?.addEventListener('click', () => refreshMemberLinks());
  document.querySelector('#runMemberAutoLinkButton')?.addEventListener('click', () => runMemberAutoLinking());

  const memberLinksSearchInput = document.querySelector('#memberLinksReportSearchInput');
  if (memberLinksSearchInput) {
    memberLinksSearchInput.addEventListener('input', handleMemberLinksReportSearchInput);
    memberLinksSearchInput.addEventListener('keydown', handleMemberLinksReportSearchKeydown);
  }

  document.querySelector('#memberLinksReportActionFilter')?.addEventListener('change', handleMemberLinksReportActionFilterChange);
  document.querySelector('#memberLinksReportStatusFilter')?.addEventListener('change', handleMemberLinksReportStatusFilterChange);
  document.querySelector('#memberLinksReportMethodFilter')?.addEventListener('change', handleMemberLinksReportMethodFilterChange);
  applyMemberLinksReportSearchFilter();
  document.querySelectorAll('[data-accept-member-candidate]').forEach((button) => {
    button.addEventListener('click', () => acceptMemberLinkCandidate(button.dataset.acceptMemberCandidate || '', button.dataset.acceptMemberCandidateDiscordId || ''));
  });
  document.querySelectorAll('[data-unlink-member-link]').forEach((button) => {
    button.addEventListener('click', () => unlinkMemberLink(button.dataset.unlinkMemberLink || '', button.dataset.unlinkMemberLinkDiscordId || ''));
  });
  document.querySelectorAll('[data-unblock-member-auto-link]').forEach((button) => {
    button.addEventListener('click', () => unblockMemberAutoLink(button.dataset.unblockMemberAutoLink || '', button.dataset.unblockMemberAutoLinkDiscordId || ''));
  });
  document.querySelectorAll('[data-member-link-history]').forEach((button) => {
    button.addEventListener('click', () => openMemberLinkHistory(button.dataset.memberLinkHistory || '', button.dataset.memberLinkHistoryDiscordId || '', button.dataset.memberLinkHistoryLabel || ''));
  });
  document.querySelector('#closeMemberLinkHistoryButton')?.addEventListener('click', closeMemberLinkHistory);
  document.querySelectorAll('[data-member-link-diagnostics]').forEach((button) => {
    button.addEventListener('click', () => openMemberLinkDiagnostics(button.dataset.memberLinkDiagnostics || '', button.dataset.memberLinkDiagnosticsDiscordId || ''));
  });
  document.querySelector('#closeMemberLinkDiagnosticsButton')?.addEventListener('click', closeMemberLinkDiagnostics);

  const overlay = document.querySelector('.member-links-report-overlay');
  if (overlay) {
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) {
        closeMemberLinksReportDialog();
      }
    });
  }
}

function getMemberLinksReportGroupOrder(link) {
  const status = String(link?.link_status || '').trim().toLowerCase();

  if (status === 'candidate') return 0;
  if (status === 'linked') return 2;
  return 1;
}

function getMemberLinksReportSortName(link) {
  return [
    link?.eso_account_name,
    link?.discord_server_nickname,
    link?.discord_display_name,
    link?.discord_username,
    link?.discord_user_id,
  ].filter(Boolean).join(' ');
}

function getMemberLinksReportSearchText(link) {
  return [
    link?.eso_account_name,
    link?.discord_username,
    link?.discord_display_name,
    link?.discord_server_nickname,
    link?.discord_user_id,
  ].filter(Boolean).join(' ');
}

function getSortedMemberLinksForReport(links) {
  return [...(Array.isArray(links) ? links : [])].sort((left, right) => {
    const groupDelta = getMemberLinksReportGroupOrder(left) - getMemberLinksReportGroupOrder(right);
    if (groupDelta !== 0) return groupDelta;

    const nameDelta = getMemberLinksReportSortName(left).localeCompare(
      getMemberLinksReportSortName(right),
      undefined,
      { sensitivity: 'base' }
    );
    if (nameDelta !== 0) return nameDelta;

    return String(left?.discord_user_id || '').localeCompare(String(right?.discord_user_id || ''), undefined, { sensitivity: 'base' });
  });
}

function getMemberLinkReportDiscordDisplay(link) {
  const matchedField = getMemberLinkMatchedField(link);
  const strength = getMemberLinkMatchStrength(link?.match_confidence);
  const fuzzy = String(link?.link_method || '').trim().toLowerCase() === 'fuzzy' && strength !== 'exact';
  // All three Discord names, with the one the matcher compared highlighted, so a
  // reviewer can judge the link without opening another dialog.
  const names = renderDiscordNames(link, {
    matchField: matchedField || '',
    fuzzy,
    lowSimilarity: strength === 'low'
  });
  const fieldText = matchedField ? ` <span class="member-link-report-match-field">Matched on ${escapeHtml(matchedField)}</span>` : '';
  return `<span class="member-link-report-discord-name">${names}</span>${fieldText}`;
}

function renderMemberLinksRows() {
  if (memberLinksLoading && memberLinks.length === 0) {
    return '<div class="roster-history-muted">Loading member links...</div>';
  }

  if (!Array.isArray(memberLinks) || memberLinks.length === 0) {
    return '<div class="roster-history-muted">No links or candidates yet. Run auto-linking after roster and Discord data are loaded.</div>';
  }

  const sortedLinks = getSortedMemberLinksForReport(memberLinks);
  const statusOf = (link) => String(link.link_status || '').trim().toLowerCase();
  const isBlocked = (link) => Number(link.locked || 0) === 1 || statusOf(link) === 'blocked';
  // A member who told us they do not use Discord, do not play ESO or are not in the
  // guild is never offered as a fuzzy match; their pair stays listed apart so a
  // stale row can still be removed.
  const isOptedOut = (link) => Boolean(link.eso_opt_out || link.discord_opt_out);
  const candidates = sortedLinks.filter((link) => statusOf(link) === 'candidate' && !isBlocked(link) && !isOptedOut(link));
  const excluded = sortedLinks.filter((link) => statusOf(link) === 'candidate' && !isBlocked(link) && isOptedOut(link));
  const blocks = sortedLinks.filter((link) => isBlocked(link));
  const linked = sortedLinks.filter((link) => statusOf(link) === 'linked' && !isBlocked(link));
  const grouped = new Set([...candidates, ...excluded, ...blocks, ...linked]);
  const other = sortedLinks.filter((link) => !grouped.has(link));

  // A diagnostics or history panel belongs to the pair whose row was clicked, so it is
  // rendered as a detail row directly beneath that row instead of above every table.
  const detailRowFor = (link) => {
    const eso = String(link.eso_account_name || '').trim().toLowerCase();
    const discordId = String(link.discord_user_id || '').trim();
    const pairIsLink = (pair) => Boolean(pair)
      && String(pair.esoAccountName || '').trim().toLowerCase() === eso
      && (!pair.discordUserId || String(pair.discordUserId).trim() === discordId);
    const panels = [
      pairIsLink(typeof memberLinkDiagnostics !== 'undefined' ? memberLinkDiagnostics.pair : null) ? renderMemberLinkDiagnosticsPanel() : '',
      pairIsLink(typeof memberLinkHistory !== 'undefined' ? memberLinkHistory.pair : null) ? renderMemberLinkHistoryPanel() : ''
    ].join('');
    if (!panels) return '';
    return `<tr class="member-link-detail-row" data-member-link-detail-row>
      <td colspan="6" class="member-link-detail-cell">${panels}</td>
    </tr>`;
  };

  const renderRow = (link) => {
    const status = statusOf(link);
    const method = String(link.link_method || '').trim().toLowerCase();
    const blocked = isBlocked(link);
    // Removing a confirmed link only unlinks the pair, so the action is a broken chain
    // (Lucide "unlink") rather than a trash can. It also has two different outcomes, so
    // both the button and the row say which one this pair will get.
    const unlinkBlocked = method === 'exact';
    const unlinkOutcome = unlinkBlocked ? '→ block' : '→ candidate';
    const unlinkLabel = unlinkBlocked
      ? 'Unlink this exact auto-link; the pair becomes a block you can remove later'
      : 'Unlink this link; the pair returns to Possible links to make as a fuzzy candidate';
    const historyLabel = `Show the recorded changes for ${link.eso_account_name || 'this member'}`;
    const rowKey = `${String(link.eso_account_name || '').trim().toLowerCase()}|${String(link.discord_user_id || '').trim()}`;
    // The pair whose diagnostics or history is open keeps a source highlight, so the
    // detail row under it still says which pair it describes.
    // typeof guards keep this renderer usable on its own (the viewer tests extract it).
    const openPairs = [
      typeof memberLinkDiagnostics !== 'undefined' ? memberLinkDiagnostics?.pair : null,
      typeof memberLinkHistory !== 'undefined' ? memberLinkHistory?.pair : null
    ].filter(Boolean);
    const pairIsThisRow = (pair) => String(pair.esoAccountName || '').trim().toLowerCase() === String(link.eso_account_name || '').trim().toLowerCase()
      && (!pair.discordUserId || String(pair.discordUserId).trim() === String(link.discord_user_id || '').trim());
    const isSource = openPairs.some(pairIsThisRow);
    return `
      <tr
        class="${isSource ? 'member-links-report-row-source' : ''}"
        data-member-link-row-key="${escapeAttribute(rowKey)}"
        data-member-links-report-row
        data-member-links-report-eso="${escapeAttribute(link.eso_account_name || '')}"
        data-member-links-report-search="${escapeAttribute(getMemberLinksReportSearchText(link))}"
        data-member-links-report-status="${escapeAttribute(status)}"
        data-member-links-report-method="${escapeAttribute(method)}"
        data-member-links-report-action="${escapeAttribute(blocked ? 'can-unblock' : (status === 'linked' ? 'can-unlink' : (status === 'candidate' ? 'needs-link' : '')))}"
      >
        <td>${escapeHtml(link.eso_account_name || '')}</td>
        <td>${getMemberLinkReportDiscordDisplay(link)}</td>
        <td class="member-links-status-col">${escapeHtml(blocked ? 'blocked' : (status || ''))}</td>
        <td class="member-links-method-col">${escapeHtml(method || '')}${Number(link.locked || 0) === 1 ? ' 🔒' : ''}</td>
        <td class="member-links-action-col">
          <div class="member-link-actions">
            <button class="member-link-report-action member-link-report-why" type="button" data-member-link-diagnostics="${escapeAttribute(link.eso_account_name || '')}" data-member-link-diagnostics-discord-id="${escapeAttribute(link.discord_user_id || '')}" aria-label="Why is this pair matched this way?" title="Why is this pair matched this way?">?</button>
            <button class="member-link-report-action member-link-report-history" type="button" data-member-link-history="${escapeAttribute(link.eso_account_name || '')}" data-member-link-history-discord-id="${escapeAttribute(link.discord_user_id || '')}" data-member-link-history-label="${escapeAttribute(link.discord_server_nickname || link.discord_display_name || link.discord_username || link.discord_user_id || '')}" aria-label="${escapeAttribute(historyLabel)}" title="${escapeAttribute(historyLabel)}"><svg class="member-link-action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></button>
            ${canManageGuildSyncLinks() && status === 'candidate' ? `<button class="member-link-report-action member-link-report-accept" type="button" data-accept-member-candidate="${escapeAttribute(link.eso_account_name || '')}" data-accept-member-candidate-discord-id="${escapeAttribute(link.discord_user_id || '')}" aria-label="Accept candidate link" title="Accept candidate link"><svg class="member-link-action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg></button>` : ''}
            ${canManageGuildSyncLinks() && status === 'linked' ? `<button class="member-link-report-action member-link-report-trash" type="button" data-unlink-member-link="${escapeAttribute(link.eso_account_name || '')}" data-unlink-member-link-discord-id="${escapeAttribute(link.discord_user_id || '')}" aria-label="${escapeAttribute(unlinkLabel)}" title="${escapeAttribute(unlinkLabel)}"><svg class="member-link-unlink-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71"/><path d="m5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71"/><line x1="8" x2="8" y1="2" y2="5"/><line x1="2" x2="5" y1="8" y2="8"/><line x1="16" x2="16" y1="19" y2="22"/><line x1="19" x2="22" y1="16" y2="16"/></svg></button>` : ''}
            ${canManageGuildSyncLinks() && blocked ? `<button class="member-link-report-action member-link-report-unblock" type="button" data-unblock-member-auto-link="${escapeAttribute(link.eso_account_name || '')}" data-unblock-member-auto-link-discord-id="${escapeAttribute(link.discord_user_id || '')}" aria-label="Remove auto-link block" title="Remove auto-link block"><svg class="member-link-action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg></button>` : ''}
          </div>
          ${canManageGuildSyncLinks() && status === 'linked' ? `<span class="member-link-unlink-outcome${unlinkBlocked ? ' becomes-block' : ' becomes-candidate'}" title="${escapeAttribute(unlinkLabel)}">${unlinkOutcome}</span>` : ''}
        </td>
        <td class="member-links-confidence-col">${escapeHtml(String(link.match_confidence ?? ''))}</td>
      </tr>
      ${detailRowFor(link)}
    `;
  };

  const renderSection = (id, title, note, rows, emptyText) => `
    <section class="report-result-section member-links-section" data-member-links-section="${id}">
      <div class="report-result-section-header">
        <div>
          <h4>${escapeHtml(title)}</h4>
          <p>${escapeHtml(note)}</p>
        </div>
        <span>${escapeHtml(String(rows.length))} row${rows.length === 1 ? '' : 's'}</span>
      </div>
      ${rows.length > 0 ? `
        <div class="roster-history-event-table-shell member-links-table-shell">
          <table class="discord-member-table roster-history-event-table member-links-table">
            <thead>
              <tr>
                <th>ESO Account</th>
                <th>Discord Member</th>
                <th class="member-links-status-col">Status</th>
                <th class="member-links-method-col">Method</th>
                <th class="member-links-action-col">Action</th>
                <th class="member-links-confidence-col">Confidence %</th>
              </tr>
            </thead>
            <tbody>${rows.map(renderRow).join('')}</tbody>
          </table>
        </div>
      ` : `<div class="roster-history-muted report-section-empty">${escapeHtml(emptyText)}</div>`}
    </section>
  `;

  return `
    ${renderSection('candidates', 'Possible links to make',
      'Candidates the matcher scored at 82% or higher. Members who told us they do not use Discord, do not play ESO or are not guild members are not offered here.',
      candidates, 'No candidate links are waiting for review.')}
    ${renderSection('blocks', 'Blocks we can remove',
      'Auto-linking is blocked for these pairs. Remove a block to let the matcher consider them again.',
      blocks, 'No blocked pairs.')}
    ${renderSection('linked', 'Links we can unlink',
      'Confirmed ESO / Discord links. Removing an approved fuzzy link puts the pair back in Possible links to make as a fuzzy candidate; removing an exact auto-link turns the pair into a block you can remove later.',
      linked, 'No confirmed links yet.')}
    ${excluded.length ? renderSection('excluded', 'Excluded from fuzzy matching',
      'Members who told us they do not use Discord, do not play ESO or are not guild members. These pairs are left out of matching until the answer changes; remove stale rows here.',
      excluded, '') : ''}
    ${other.length ? renderSection('other', 'Other link rows',
      'Pairs that are neither candidates, blocked nor linked.', other, '') : ''}
    <div id="memberLinksReportSearchEmpty" class="roster-history-muted" hidden>No member links match your search.</div>
  `;
}

const memberLinkHistoryActionLabels = {
  auto_linked: 'Linked automatically',
  linked: 'Link confirmed',
  candidate_found: 'Candidate suggested',
  candidate_accepted: 'Candidate accepted',
  candidate_updated: 'Candidate re-scored',
  unlinked_to_candidate: 'Unlinked, back to candidate',
  unlinked_to_block: 'Unlinked and blocked',
  unlinked: 'Unlinked',
  block_removed: 'Block removed',
  blocked: 'Blocked',
  updated: 'Updated'
};

function formatMemberLinkHistoryWhen(value) {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

function renderMemberLinkHistoryPanel() {
  const { pair, events, loading, error } = memberLinkHistory;
  const rows = events.map((event) => `
    <li class="member-link-history-event" data-member-link-history-event="${escapeAttribute(event.action || '')}">
      <span class="member-link-history-when">${escapeHtml(formatMemberLinkHistoryWhen(event.recorded_at))}</span>
      <span class="member-link-history-action">${escapeHtml(memberLinkHistoryActionLabels[event.action] || event.action || '')}</span>
      <span class="member-link-history-state">${escapeHtml(`${event.previous_status || 'none'}${event.previous_method ? ` / ${event.previous_method}` : ''} → ${event.link_status || ''}${event.link_method ? ` / ${event.link_method}` : ''}`)}</span>
      <span class="member-link-history-actor">${escapeHtml(event.actor_name || 'System')}</span>
    </li>
  `).join('');

  return `
    <section class="member-link-history-panel" aria-label="Link change history">
      <div class="member-link-history-header">
        <div>
          <h4>Link history — ${escapeHtml(pair.esoAccountName || 'member')}${pair.discordLabel ? ` ↔ ${escapeHtml(pair.discordLabel)}` : ''}</h4>
          <p>Newest first. Confidence-only re-scoring is not recorded.</p>
        </div>
        <button id="closeMemberLinkHistoryButton" class="member-link-history-close" type="button" aria-label="Close link history">×</button>
      </div>
      ${loading ? '<div class="roster-history-muted">Loading link history...</div>' : ''}
      ${error ? `<div class="discord-data-error">${escapeHtml(error)}</div>` : ''}
      ${!loading && !error && events.length === 0 ? '<div class="roster-history-muted">No changes recorded for this pair yet.</div>' : ''}
      ${rows ? `<ul class="member-link-history-list">${rows}</ul>` : ''}
    </section>
  `;
}

async function openMemberLinkHistory(esoAccountName, discordUserId, discordLabel = '') {
  memberLinkHistory = { pair: { esoAccountName, discordUserId, discordLabel }, events: [], loading: true, error: '' };
  updateMemberLinksView();
  await loadMemberLinkHistoryEvents();
}

// keepStale is used by the silent refresh after a link change: a failed background
// request must not replace rows that are already on screen with an error.
async function loadMemberLinkHistoryEvents(options = {}) {
  const pair = memberLinkHistory.pair;
  if (!pair) return;

  try {
    if (!socket?.connected) throw new Error('You must be connected to read link history.');
    const response = await emitSocketWithAck('guildsync:request-member-link-history', {
      esoAccountName: pair.esoAccountName,
      discordUserId: pair.discordUserId,
      limit: 50
    }, 30000);
    if (!response?.ok) throw new Error(response?.message || response?.error || 'Failed to load link history.');
    if (!memberLinkHistory.pair) return;
    memberLinkHistory = { ...memberLinkHistory, events: Array.isArray(response.events) ? response.events : [], loading: false, error: '' };
  } catch (error) {
    if (options.keepStale) return;
    memberLinkHistory = { ...memberLinkHistory, error: formatError(error), loading: false };
  }

  updateMemberLinksView();
}

function closeMemberLinkHistory() {
  memberLinkHistory = { pair: null, events: [], loading: false, error: '' };
  updateMemberLinksView();
}

const memberLinkDiagnosticsLabels = {
  auto_link: 'Would auto-link (100%)',
  candidate: 'Would offer as a candidate',
  below_threshold: 'Below the 82% floor',
  already_linked: 'Already linked',
  blocked: 'Blocked by an officer',
  opted_out: 'Opted out of matching',
  protected_by_existing_link: 'Held back by an existing link or block'
};

function renderMemberLinkDiagnosticsPanel() {
  const { pair, data, loading, error } = memberLinkDiagnostics;
  const rows = (data?.candidates || []).map((candidate) => `
    <li class="member-link-history-event" data-member-link-diagnostic="${escapeAttribute(candidate.discord_user_id || '')}">
      <span class="member-link-history-when">${escapeHtml(String(candidate.score ?? 0))}%</span>
      <span class="member-link-history-action">${escapeHtml(memberLinkDiagnosticsLabels[candidate.decision] || candidate.decision || '')}</span>
      <span class="member-link-history-state">${escapeHtml(candidate.server_nickname || candidate.global_name || candidate.username || candidate.discord_user_id || '')}${candidate.match_field ? ` · ${escapeHtml(candidate.match_field)}` : ''}</span>
      <span class="member-link-history-actor">${escapeHtml(candidate.existing_link ? `${candidate.existing_link.link_status}/${candidate.existing_link.link_method}` : 'no row')}</span>
    </li>
  `).join('');

  return `
    <section class="member-link-history-panel" aria-label="Match diagnostics">
      <div class="member-link-history-header">
        <div>
          <h4>Match diagnostics — ${escapeHtml(pair.esoAccountName || 'member')}</h4>
          <p>Best name match per Discord member, strongest first. The candidate floor is ${escapeHtml(String(data?.candidate_threshold ?? 82))}%.</p>
        </div>
        <button id="closeMemberLinkDiagnosticsButton" class="member-link-history-close" type="button" aria-label="Close match diagnostics">×</button>
      </div>
      ${loading ? '<div class="roster-history-muted">Scoring Discord members...</div>' : ''}
      ${error ? `<div class="discord-data-error">${escapeHtml(error)}</div>` : ''}
      ${!loading && !error && rows === '' ? '<div class="roster-history-muted">No Discord members to compare against yet.</div>' : ''}
      ${rows ? `<ul class="member-link-history-list">${rows}</ul>` : ''}
    </section>
  `;
}

async function openMemberLinkDiagnostics(esoAccountName, discordUserId = '') {
  memberLinkDiagnostics = { pair: { esoAccountName, discordUserId }, data: null, loading: true, error: '' };
  updateMemberLinksView();

  try {
    if (!socket?.connected) throw new Error('You must be connected to read match diagnostics.');
    const response = await emitSocketWithAck('guildsync:request-member-link-diagnostics', { esoAccountName, limit: 10 }, 30000);
    if (!response?.ok) throw new Error(response?.message || response?.error || 'Failed to load match diagnostics.');
    memberLinkDiagnostics = { ...memberLinkDiagnostics, data: response.diagnostics || null, loading: false };
  } catch (error) {
    memberLinkDiagnostics = { ...memberLinkDiagnostics, error: formatError(error), loading: false };
  }

  updateMemberLinksView();
}

function closeMemberLinkDiagnostics() {
  memberLinkDiagnostics = { pair: null, data: null, loading: false, error: '' };
  updateMemberLinksView();
}

// A report section's title row is sticky, so its column headers have to start below
// it. Measure each title once per render (and again on resize) and hand the height to
// the table headers through a custom property.
let reportStickyHeightsWired = false;
function syncReportSectionStickyHeights(root = document) {
  if (!reportStickyHeightsWired) {
    reportStickyHeightsWired = true;
    window.addEventListener('resize', () => syncReportSectionStickyHeights());
  }

  root.querySelectorAll('.report-result-section').forEach((section) => {
    const header = section.querySelector(':scope > .report-result-section-header');
    if (!header) return;
    const height = header.offsetHeight;
    // A dialog that is not laid out yet measures 0; leave the previous value alone and
    // try again next frame instead of parking the column headers under the title.
    if (height > 0) {
      section.style.setProperty('--gs-section-head-h', `${height}px`);
    } else {
      requestAnimationFrame(() => syncReportSectionStickyHeights());
    }
  });

  syncReportStuckHeaders(root);
}

// A section header only paints its own background (and the band above it) once it is
// actually pinned. At rest it would otherwise square off the section's rounded top
// corner and paint a rectangle over its faint border.
let reportStuckHeadersWired = false;
function syncReportStuckHeaders(root = document) {
  if (!reportStuckHeadersWired) {
    reportStuckHeadersWired = true;
    window.addEventListener('resize', () => syncReportStuckHeaders());
    // Scroll does not bubble, so catch it in the capture phase for the report panes.
    document.addEventListener('scroll', (event) => {
      if (event.target instanceof Element
        && event.target.matches('.member-links-report-body, .associate-ticket-report-dialog .report-results-content')) {
        syncReportStuckHeaders();
      }
    }, true);
  }

  root.querySelectorAll('.report-result-section-header').forEach((header) => {
    const scroller = header.closest('.member-links-report-body, .associate-ticket-report-dialog .report-results-content');
    if (!scroller) return;
    // A sticky title pins at the pane's content edge, which sits below the pane's own
    // top padding. Comparing against the pane's outer top misses that pin, so the title
    // would scroll with a transparent background and its rows would show through it.
    // At the top of the pane every title sits on that same edge, so a pane that has not
    // scrolled yet cannot have a pinned title; that keeps the section's rounded corner.
    const paneTop = scroller.getBoundingClientRect().top + (parseFloat(getComputedStyle(scroller).paddingTop) || 0);
    const stuck = scroller.scrollTop > 0 && header.getBoundingClientRect().top <= paneTop + 1;
    header.classList.toggle('report-sticky-header-stuck', stuck);
  });
}

function getVisibleMemberLinksReportRows() {
  return [...document.querySelectorAll('[data-member-links-report-row]')]
    .filter((row) => row.offsetParent !== null);
}

function setActiveMemberLinksReportRowIndex(index) {
  const rows = getVisibleMemberLinksReportRows();
  rows.forEach((row) => row.classList.remove('member-links-report-row-active'));

  if (rows.length === 0) {
    memberLinksReportSelectedRowIndex = -1;
    return;
  }

  memberLinksReportSelectedRowIndex = Math.max(0, Math.min(index, rows.length - 1));
  const activeRow = rows[memberLinksReportSelectedRowIndex];
  activeRow.classList.add('member-links-report-row-active');
  activeRow.scrollIntoView({ block: 'nearest' });
}

function applyMemberLinksReportSearchFilter() {
  const searchValue = normalizeSimpleMemberName(memberLinksReportSearchTerm);
  const actionValue = String(memberLinksReportActionFilter || '').trim().toLowerCase();
  const statusValue = String(memberLinksReportStatusFilter || '').trim().toLowerCase();
  const methodValue = String(memberLinksReportMethodFilter || '').trim().toLowerCase();
  const rows = [...document.querySelectorAll('[data-member-links-report-row]')];
  let visibleCount = 0;

  rows.forEach((row) => {
    const searchText = normalizeSimpleMemberName(row.dataset.memberLinksReportSearch || '');
    const rowAction = String(row.dataset.memberLinksReportAction || '').trim().toLowerCase();
    const rowStatus = String(row.dataset.memberLinksReportStatus || '').trim().toLowerCase();
    const rowMethod = String(row.dataset.memberLinksReportMethod || '').trim().toLowerCase();
    const matchesSearch = !searchValue || searchText.includes(searchValue);
    const matchesAction = !actionValue || rowAction === actionValue;
    const matchesStatus = !statusValue || rowStatus === statusValue;
    const matchesMethod = !methodValue || rowMethod === methodValue;
    const visible = matchesSearch && matchesAction && matchesStatus && matchesMethod;
    row.hidden = !visible;
    row.classList.remove('member-links-report-row-active');
    if (visible) visibleCount += 1;
  });

  // A detail row travels with the row it describes, so hiding that row hides it too.
  document.querySelectorAll('[data-member-link-detail-row]').forEach((detail) => {
    const key = detail.previousElementSibling?.dataset.memberLinkRowKey || '';
    detail.hidden = !key || Boolean(detail.previousElementSibling?.hidden);
  });

  const emptyMessage = document.querySelector('#memberLinksReportSearchEmpty');
  if (emptyMessage) {
    emptyMessage.hidden = visibleCount !== 0;
  }

  // The panels describe one pair, so when the filters hide that pair they no longer
  // apply to what is on screen and close.
  const openPairEso = (typeof memberLinkDiagnostics !== 'undefined' ? memberLinkDiagnostics.pair?.esoAccountName : '')
    || (typeof memberLinkHistory !== 'undefined' ? memberLinkHistory.pair?.esoAccountName : '');
  // (The detail rows above are already hidden with their source row.)
  if (openPairEso && !getVisibleMemberLinksReportRows().some((row) => row.dataset.memberLinksReportEso === openPairEso)) {
    memberLinkDiagnostics = { pair: null, data: null, loading: false, error: '' };
    memberLinkHistory = { pair: null, events: [], loading: false, error: '' };
    updateMemberLinksView();
  }

  memberLinksReportSelectedRowIndex = -1;
}

function handleMemberLinksReportSearchInput(event) {
  memberLinksReportSearchTerm = event.target.value || '';
  applyMemberLinksReportSearchFilter();
}

function handleMemberLinksReportActionFilterChange(event) {
  memberLinksReportActionFilter = event.target.value || '';
  applyMemberLinksReportSearchFilter();
}

function handleMemberLinksReportStatusFilterChange(event) {
  memberLinksReportStatusFilter = event.target.value || '';
  applyMemberLinksReportSearchFilter();
}

function handleMemberLinksReportMethodFilterChange(event) {
  memberLinksReportMethodFilter = event.target.value || '';
  applyMemberLinksReportSearchFilter();
}

function handleMemberLinksReportSearchKeydown(event) {
  if (event.key === 'Enter') {
    event.preventDefault();
    return;
  }

  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
    return;
  }

  event.preventDefault();
  const rows = getVisibleMemberLinksReportRows();
  if (rows.length === 0) return;

  if (event.key === 'ArrowDown') {
    const nextIndex = memberLinksReportSelectedRowIndex < 0 ? 0 : memberLinksReportSelectedRowIndex + 1;
    setActiveMemberLinksReportRowIndex(nextIndex >= rows.length ? rows.length - 1 : nextIndex);
    return;
  }

  const previousIndex = memberLinksReportSelectedRowIndex < 0 ? rows.length - 1 : memberLinksReportSelectedRowIndex - 1;
  setActiveMemberLinksReportRowIndex(previousIndex < 0 ? 0 : previousIndex);
}

function shouldRefreshMemberLinksView() {
  return activeGuildSyncTab === 'discord-members' || activeGuildSyncTab === 'eso-members'
    || memberLinkDialogOpen || memberLinksReportDialogOpen || discordLastSeenReportDialogOpen;
}

function handleMemberLinksUpdated(payload = {}) {
  if (desktopSupport.blocked) return;
  if (!Array.isArray(payload.links)) return;
  const changed = JSON.stringify(memberLinks) !== JSON.stringify(payload.links);
  memberLinks = payload.links;
  // Linking clears contact preferences on the server, including links made from the ESO roster.
  void loadMembershipDMPreferences({ force: true });
  // Reports and Admin have no live member rows unless a member-link dialog is open.
  if (changed && shouldRefreshMemberLinksView()) {
    updateMemberLinksView();
  }
  // An open history panel would otherwise keep showing the state from before the
  // change the officer just made.
  if (changed && memberLinkHistory.pair) {
    void loadMemberLinkHistoryEvents({ keepStale: true });
  }
}

function updateMemberLinksReportButton() {
  const button = document.querySelector('#runMemberLinksReportButton');
  if (button) {
    button.disabled = memberLinksLoading;
    button.textContent = memberLinksLoading ? 'Loading...' : 'Run';
  }
}

async function refreshMemberLinks(options = {}) {
  if (!socket?.connected) {
    memberLinksError = 'You must be connected to load member links.';
    if (shouldRefreshMemberLinksView()) updateMemberLinksView();
    return;
  }

  memberLinksLoading = true;
  memberLinksError = '';
  updateMemberLinksReportButton();
  if (!options.silent && shouldRefreshMemberLinksView()) updateMemberLinksView();

  try {
    const response = await emitSocketWithAck('guildsync:request-member-links', {}, 30000);
    if (!response?.ok) throw new Error(response?.message || response?.error || 'Failed to load member links.');
    if (Array.isArray(response.links)) handleMemberLinksUpdated({ links: response.links });
    void loadMembershipDMPreferences();
  } catch (error) {
    memberLinksError = formatError(error);
  } finally {
    memberLinksLoading = false;
    updateMemberLinksReportButton();
    if (shouldRefreshMemberLinksView()) updateMemberLinksView();
  }
}

async function runMemberAutoLinking() {
  if (!socket?.connected || !guildSyncSession.logged_in) {
    memberLinksError = 'You must be logged in and connected to run auto-linking.';
    renderGuildSyncTabLayout();
    return;
  }

  memberLinksLoading = true;
  memberLinksError = '';
  renderGuildSyncTabLayout();

  try {
    const response = await emitSocketWithAck('guildsync:run-member-auto-linking', {}, 30000);
    if (!response?.ok) throw new Error(response?.message || response?.error || 'Failed to run auto-linking.');
    if (Array.isArray(response.links)) handleMemberLinksUpdated({ links: response.links });
    addSystemMessage('member-auto-link', response.message || 'Member auto-linking complete.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
  } catch (error) {
    memberLinksError = formatError(error);
  } finally {
    memberLinksLoading = false;
    renderGuildSyncTabLayout();
  }
}

async function acceptMemberLinkCandidate(esoAccountName, discordUserId = '') {
  try {
    const response = await emitSocketWithAck('guildsync:accept-member-link-candidate', { esoAccountName, discordUserId }, 30000);
    if (!response?.ok) throw new Error(response?.message || response?.error || 'Failed to accept candidate.');
    if (Array.isArray(response.links)) handleMemberLinksUpdated({ links: response.links });
    addSystemMessage('member-link-accepted', response.message || 'Candidate accepted as a link.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
  } catch (error) {
    memberLinksError = formatError(error);
    addSystemMessage('member-link-accept-error', memberLinksError, { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
  }
}


async function unblockMemberAutoLink(esoAccountName, discordUserId = '') {
  const confirmed = await openGuildSyncConfirmDialog({
    title: 'Remove Auto-Link Block?',
    message: `Remove the blocked auto-match record between ${esoAccountName} and this Discord account? Auto-linking will run immediately and this screen will refresh to show whether the pair linked again.`,
    confirmLabel: 'Unblock',
    cancelLabel: 'Cancel',
    confirmClass: 'danger',
  });
  if (!confirmed) return false;

  memberLinksLoading = true;
  memberLinksError = '';
  renderGuildSyncTabLayout();

  try {
    const response = await emitSocketWithAck('guildsync:unblock-member-auto-link', { esoAccountName, discordUserId }, 30000);
    if (!response?.ok) throw new Error(response?.message || response?.error || 'Failed to remove auto-link block.');
    if (Array.isArray(response.links)) handleMemberLinksUpdated({ links: response.links });

    const normalizedEso = normalizeMemberLinkName(esoAccountName);
    const normalizedDiscordId = String(discordUserId || '').trim();
    const refreshedPair = response.refreshedPair || memberLinks.find((link) => (
      normalizeMemberLinkName(link.eso_account_name) === normalizedEso
      && String(link.discord_user_id || '').trim() === normalizedDiscordId
    ));
    const refreshedStatus = String(refreshedPair?.link_status || '').trim().toLowerCase();
    const followup = refreshedStatus === 'linked'
      ? ' It linked again automatically.'
      : refreshedStatus === 'candidate'
        ? ' It is now showing as a candidate.'
        : ' No automatic link was recreated.';

    addSystemMessage('member-link-unblocked', `${response.message || 'Auto-link block removed.'}${followup}`, { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
    return true;
  } catch (error) {
    memberLinksError = formatError(error);
    addSystemMessage('member-link-unblock-error', memberLinksError, { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
    return false;
  } finally {
    memberLinksLoading = false;
    renderGuildSyncTabLayout();
  }
}


async function unlinkMemberLink(esoAccountName, discordUserId = '') {
  const confirmed = await openGuildSyncConfirmDialog({
    title: 'Unlink Member?',
    message: `Remove the link between ${esoAccountName} and this Discord account? Exact automatic links will be blocked; fuzzy and manual links can be suggested again.`,
    confirmLabel: 'Unlink',
    cancelLabel: 'Cancel',
    confirmClass: 'danger',
  });
  if (!confirmed) return;

  try {
    const response = await emitSocketWithAck('guildsync:manual-unlink-member', { esoAccountName, discordUserId }, 30000);
    if (!response?.ok) throw new Error(response?.message || response?.error || 'Failed to unlink member.');
    if (Array.isArray(response.links)) handleMemberLinksUpdated({ links: response.links });
    addSystemMessage('member-link-unlinked', response.message || 'Member link removed.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
  } catch (error) {
    memberLinksError = formatError(error);
  }
  renderGuildSyncTabLayout();
}


async function unlinkDiscordMemberLink(discordUserId) {
  const confirmed = await openGuildSyncConfirmDialog({
    title: 'Unlink Discord Member?',
    message: 'Remove this Discord member link and disable future automatic relinking? You can still manually relink later.',
    confirmLabel: 'Unlink',
    cancelLabel: 'Cancel',
    confirmClass: 'danger',
  });
  if (!confirmed) return;

  try {
    const response = await emitSocketWithAck('guildsync:manual-unlink-member', { discordUserId }, 30000);
    if (!response?.ok) throw new Error(response?.message || response?.error || 'Failed to unlink member.');
    if (Array.isArray(response.links)) handleMemberLinksUpdated({ links: response.links });
    addSystemMessage('member-link-unlinked', response.message || 'Member link removed. Auto-linking is disabled.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
  } catch (error) {
    memberLinksError = formatError(error);
  }
  renderGuildSyncTabLayout();
}

async function manuallyLinkEsoToDiscord(esoAccountName) {
  const optionsResponse = await emitSocketWithAck('guildsync:request-member-link-options', {
    mode: 'eso-to-discord',
    accountName: esoAccountName
  }, 30000);

  if (!optionsResponse?.ok) throw new Error(optionsResponse?.message || 'Failed to load Discord link options.');
  const options = Array.isArray(optionsResponse.options) ? optionsResponse.options.slice(0, 10) : [];
  if (options.length === 0) throw new Error('No unlinked Discord members are available.');

  const listText = options.map((option, index) => {
    const name = option.server_nickname || option.global_name || option.username || option.discord_id;
    return `${index + 1}. ${name} (${option.confidence || 0}%)`;
  }).join('\n');
  const choice = Number(window.prompt(`Choose Discord member to link to ${esoAccountName}:\n\n${listText}`, '1'));
  const selected = options[choice - 1];
  if (!selected) return;

  const response = await emitSocketWithAck('guildsync:manual-link-member', {
    esoAccountName,
    discordUserId: selected.discord_id
  }, 30000);
  if (!response?.ok) throw new Error(response?.message || 'Failed to link member.');
  memberLinks = Array.isArray(response.links) ? response.links : memberLinks;
  addSystemMessage('member-manual-link', response.message || 'Member linked.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
}

async function manuallyLinkDiscordToEso(discordUserId) {
  const optionsResponse = await emitSocketWithAck('guildsync:request-member-link-options', {
    mode: 'discord-to-eso',
    discordUserId
  }, 30000);

  if (!optionsResponse?.ok) throw new Error(optionsResponse?.message || 'Failed to load ESO link options.');
  const options = Array.isArray(optionsResponse.options) ? optionsResponse.options.slice(0, 10) : [];
  if (options.length === 0) throw new Error('No unlinked ESO roster members are available.');

  const listText = options.map((option, index) => `${index + 1}. ${option.account_name} (${option.confidence || 0}%)`).join('\n');
  const choice = Number(window.prompt(`Choose ESO account to link to this Discord member:\n\n${listText}`, '1'));
  const selected = options[choice - 1];
  if (!selected) return;

  const response = await emitSocketWithAck('guildsync:manual-link-member', {
    esoAccountName: selected.account_name,
    discordUserId
  }, 30000);
  if (!response?.ok) throw new Error(response?.message || 'Failed to link member.');
  memberLinks = Array.isArray(response.links) ? response.links : memberLinks;
  addSystemMessage('member-manual-link', response.message || 'Member linked.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
}


function normalizeMemberLinkName(value) {
  return String(value || '').trim().replace(/^@+/, '').toLowerCase();
}

function getMemberLinksByEsoAccount(esoAccountName) {
  const cleanName = normalizeMemberLinkName(esoAccountName);
  if (!cleanName) return [];
  return memberLinks.filter((link) => normalizeMemberLinkName(link.eso_account_name) === cleanName);
}

function getMemberLinksByDiscordUserId(discordUserId) {
  const cleanId = String(discordUserId || '').trim();
  if (!cleanId) return [];
  return memberLinks.filter((link) => String(link.discord_user_id || '').trim() === cleanId);
}

function getPreferredMemberLink(links = []) {
  const normalized = Array.isArray(links) ? links.filter(Boolean) : [];
  if (normalized.length === 0) return null;

  const linked = normalized.filter((link) => String(link.link_status || '').trim().toLowerCase() === 'linked');
  if (linked.length > 0) {
    const manual = linked.find((link) => String(link.link_method || '').trim().toLowerCase() === 'manual');
    if (manual) return manual;
    const exact = linked.find((link) => String(link.link_method || '').trim().toLowerCase() === 'exact');
    if (exact) return exact;
    return linked[0];
  }

  const candidate = normalized.find((link) => String(link.link_status || '').trim().toLowerCase() === 'candidate');
  if (candidate) return candidate;

  return normalized[0];
}

function getMemberLinkByEsoAccount(esoAccountName) {
  return getPreferredMemberLink(getMemberLinksByEsoAccount(esoAccountName));
}

function getMemberLinkByDiscordUserId(discordUserId) {
  return getPreferredMemberLink(getMemberLinksByDiscordUserId(discordUserId));
}

function memberLinkPairKeyFromLink(link) {
  return `${normalizeMemberLinkName(link?.eso_account_name)}::${String(link?.discord_user_id || '').trim()}`;
}

function getMemberLinksForDialog() {
  if (!memberLinkDialogContext) return [];
  return memberLinkDialogContext.mode === 'discord-to-eso'
    ? getMemberLinksByDiscordUserId(memberLinkDialogContext.discordUserId)
    : getMemberLinksByEsoAccount(memberLinkDialogContext.esoAccountName);
}

function getDiscordMemberDisplayNameById(discordUserId) {
  const cleanId = String(discordUserId || '').trim();
  const member = discordMembers.find((item) => String(item.discord_id || '').trim() === cleanId);
  if (!member) return cleanId;
  return member.server_nickname || member.global_name || member.username || member.discord_id || cleanId;
}

function getRosterMemberByAccount(accountName) {
  const cleanName = normalizeMemberLinkName(accountName);
  if (!cleanName) return null;
  return rosterMembers.find((member) => normalizeMemberLinkName(member.account_name) === cleanName) || null;
}

function getMemberLinkReminderOptOut(context) {
  if (context?.mode === 'eso-to-discord') return Boolean(getRosterMemberByAccount(context.esoAccountName)?.discord_opt_out);
  return getMemberLinksByDiscordUserId(context?.discordUserId).some((link) => String(link?.link_status || '').trim().toLowerCase() === 'linked'
    && Boolean(getRosterMemberByAccount(link?.eso_account_name)?.discord_opt_out));
}

function getMemberLinkButtonData(context) {
  const mode = context?.mode || '';
  const links = mode === 'discord-to-eso'
    ? getMemberLinksByDiscordUserId(context.discordUserId)
    : getMemberLinksByEsoAccount(context.esoAccountName);
  const link = getPreferredMemberLink(links);
  const status = String(link?.link_status || '').trim().toLowerCase();
  const linkedCount = links.filter((item) => String(item.link_status || '').trim().toLowerCase() === 'linked').length;
  const candidateCount = links.filter((item) => String(item.link_status || '').trim().toLowerCase() === 'candidate').length;

  const membershipPreference = getMemberLinkMembershipPreference(context);
  if (membershipPreference) {
    return { color: 'purple', label: 'Do not contact', className: 'opt-out', title: `Marked as ${membershipPreferenceLabel(membershipPreference).toLowerCase()}. Skipped by membership DM campaigns.` };
  }

  if (getMemberLinkReminderOptOut(context)) {
    return { color: 'purple', label: 'Does not use Discord', className: 'opt-out', title: 'Marked as “Does not use Discord”. Excluded from Discord reminder exports.' };
  }

  if (linkedCount > 0) {
    const linkedName = mode === 'discord-to-eso'
      ? (linkedCount === 1 ? link.eso_account_name : `${linkedCount} ESO accounts`)
      : (linkedCount === 1 ? (link.discord_server_nickname || link.discord_display_name || link.discord_username || link.discord_user_id || 'Discord member') : `${linkedCount} Discord accounts`);
    return { color: 'green', label: 'Linked', className: 'linked', title: `Linked to ${linkedName}` };
  }

  if (status === 'candidate' || candidateCount > 0) {
    const candidateName = mode === 'discord-to-eso'
      ? link.eso_account_name
      : (link.discord_server_nickname || link.discord_display_name || link.discord_username || link.discord_user_id || 'Discord member');
    return { color: 'yellow', label: 'Candidate', className: 'candidate', title: `Candidate link: ${candidateName}` };
  }

  if (status === 'blocked' || Number(link?.locked || 0) === 1) {
    return { color: 'gray', label: 'Unlinked', className: 'blocked', title: 'Unlinked. One or more automatic pairings are blocked, but manual linking is available.' };
  }

  return { color: 'red', label: 'Not linked', className: 'unlinked', title: 'Not linked' };
}

function renderMemberLinkStatusButton(context) {
  const mode = context?.mode || '';
  const value = mode === 'discord-to-eso' ? context.discordUserId : context.esoAccountName;
  const data = getMemberLinkButtonData(context);

  return `
    <button
      class="member-link-status-dot member-link-status-${escapeAttribute(data.className)}"
      type="button"
      title="${escapeAttribute(data.title)}"
      aria-label="${escapeAttribute(data.label)}"
      data-open-member-link-dialog="${escapeAttribute(mode)}"
      data-member-link-value="${escapeAttribute(value || '')}"
    ></button>
  `;
}

function getMemberLinkDialogSourceLabel() {
  if (!memberLinkDialogContext) return '';

  if (memberLinkDialogContext.mode === 'discord-to-eso') {
    return getDiscordMemberDisplayNameById(memberLinkDialogContext.discordUserId);
  }

  return memberLinkDialogContext.esoAccountName || '';
}

function getCurrentMemberLinkForDialog() {
  if (!memberLinkDialogContext) return null;
  return memberLinkDialogContext.mode === 'discord-to-eso'
    ? getMemberLinkByDiscordUserId(memberLinkDialogContext.discordUserId)
    : getMemberLinkByEsoAccount(memberLinkDialogContext.esoAccountName);
}

function formatDiscordMatchFieldName(value) {
  const field = String(value || '').trim().toLowerCase();
  if (field === 'discord_username' || field === 'username') return 'Username';
  if (field === 'discord_display_name' || field === 'global_name' || field === 'display_name') return 'Global Name';
  if (field === 'discord_server_nickname' || field === 'server_nickname' || field === 'nickname') return 'Server Nickname';
  return '';
}

function formatDiscordMatchFieldShort(value) {
  return formatDiscordMatchFieldName(value);
}

function getMemberLinkMatchedField(link) {
  const direct = formatDiscordMatchFieldName(link?.match_field || link?.matched_field || link?.discord_match_field);
  if (direct) return direct;

  const reason = String(link?.match_reason || '').toLowerCase();
  if (reason.includes('discord_username') || reason.includes('username')) return 'Username';
  if (reason.includes('discord_display_name') || reason.includes('global') || reason.includes('display')) return 'Global Name';
  if (reason.includes('discord_server_nickname') || reason.includes('server') || reason.includes('nickname')) return 'Server Nickname';

  const method = String(link?.link_method || '').trim().toLowerCase();
  if (method === 'exact' || method === 'fuzzy') {
    const esoName = link?.eso_account_name || '';
    const candidates = [
      { field: 'Username', value: link?.discord_username },
      { field: 'Global Name', value: link?.discord_display_name },
      { field: 'Server Nickname', value: link?.discord_server_nickname }
    ];

    let best = null;
    for (const candidate of candidates) {
      const score = getSimpleMemberNameMatchScore(esoName, candidate.value);
      if (!best || score > best.score) {
        best = { ...candidate, score };
      }
    }

    if (best && best.score > 0) {
      return best.field;
    }
  }

  return '';
}

function normalizeSimpleMemberName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function getSimpleMemberNameMatchScore(left, right) {
  const a = normalizeSimpleMemberName(left);
  const b = normalizeSimpleMemberName(right);

  if (!a || !b) return 0;
  if (a === b) return 100;
  if ((a.includes(b) || b.includes(a)) && Math.min(a.length, b.length) >= 4) return 88;

  const lengthDelta = Math.abs(a.length - b.length);
  const prefixLength = [...a].findIndex((char, index) => char !== b[index]);
  const sharedPrefix = prefixLength === -1 ? Math.min(a.length, b.length) : prefixLength;
  return Math.max(0, Math.min(75, Math.round((sharedPrefix * 10) - (lengthDelta * 3))));
}

function getMemberLinkDialogIsLinked() {
  return getMemberLinksForDialog().some((link) => String(link?.link_status || '').trim().toLowerCase() === 'linked');
}


function formatMemberLinkStatusForDisplay(value) {
  const status = String(value || '').trim().toLowerCase();
  if (status === 'blocked' || status === 'unlinked') return 'unlinked';
  return status || 'unlinked';
}

function formatMemberLinkMethodForDisplay(value) {
  const method = String(value || '').trim().toLowerCase();
  if (method === 'manual_unlink') return 'auto-link disabled';
  return method || 'none';
}

function renderMemberLinkCurrentStatus(link) {
  const status = String(link?.link_status || '').trim().toLowerCase();
  const displayStatus = formatMemberLinkStatusForDisplay(link?.link_status);
  const statusClass = status === 'linked'
    ? 'member-link-status-word member-link-status-word-linked'
    : status === 'candidate'
      ? 'member-link-status-word member-link-status-word-candidate'
      : 'member-link-status-word';

  return `<span class="${statusClass}">${escapeHtml(displayStatus)}</span>`;
}

function renderMemberLinkCurrentCard(link) {
  const discordName = link.discord_server_nickname || link.discord_display_name || link.discord_username || link.discord_user_id || '';
  const lockedText = Number(link.locked || 0) === 1 ? 'Auto-link blocked' : 'Auto-managed';
  const status = String(link.link_status || '').trim().toLowerCase();
  const isLinked = status === 'linked';
  const isCandidate = status === 'candidate';
  // A member who said they no longer play ESO or do not use Discord, or who has left the
  // roster, would lose the ESO half of the pair; a removed link could not be rebuilt, so
  // removal is not offered for them. typeof keeps this renderer usable in the viewer test.
  const canReadRoster = typeof getRosterMemberByAccount === 'function';
  const rosterMember = canReadRoster ? getRosterMemberByAccount(link.eso_account_name || '') : null;
  const linkRemovalBlocked = isLinked && (Boolean(link.eso_opt_out || link.discord_opt_out || rosterMember?.discord_opt_out) || (canReadRoster && !rosterMember));
  const linkRemovalBlockedReason = Boolean(link.eso_opt_out || link.discord_opt_out || rosterMember?.discord_opt_out)
    ? 'they no longer play ESO or do not use Discord'
    : 'they are not on the guild roster';
  let actionButton = isLinked
    ? `<button
        class="member-link-trash-button"
        type="button"
        aria-label="Unlink this ESO/Discord pair"
        title="Unlink this ESO/Discord pair"
        data-unlink-dialog-member-link
        data-unlink-eso-account="${escapeAttribute(link.eso_account_name || '')}"
        data-unlink-discord-user-id="${escapeAttribute(link.discord_user_id || '')}"
      ><svg class="member-link-unlink-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71"/><path d="m5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71"/><line x1="8" x2="8" y1="2" y2="5"/><line x1="2" x2="5" y1="8" y2="8"/><line x1="16" x2="16" y1="19" y2="22"/><line x1="19" x2="22" y1="16" y2="16"/></svg></button>`
    : isCandidate
      ? `<button
          class="member-link-approve-button"
          type="button"
          aria-label="Approve suggested link"
          title="Approve suggested link"
          data-accept-dialog-member-candidate="${escapeAttribute(link.eso_account_name || '')}"
          data-accept-dialog-discord-user-id="${escapeAttribute(link.discord_user_id || '')}"
        ><svg class="member-link-action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg></button>`
      : (Number(link.locked || 0) === 1 || status === 'blocked')
        ? `<button
            class="member-link-approve-button member-link-unblock-button"
            type="button"
            aria-label="Remove auto-link block"
            title="Remove auto-link block"
            data-unblock-dialog-member-auto-link
            data-unblock-eso-account="${escapeAttribute(link.eso_account_name || '')}"
            data-unblock-discord-user-id="${escapeAttribute(link.discord_user_id || '')}"
          ><svg class="member-link-action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg></button>`
        : '';

  if (linkRemovalBlocked) actionButton = '';

  return `
    <div class="member-link-current-card">
      <div class="member-link-current-details">
        <div><span>ESO:</span> ${escapeHtml(link.eso_account_name || '')}</div>
        <div><span>Discord:</span> ${escapeHtml(discordName)}</div>
        ${renderDiscordNames(link, {matchField: getMemberLinkMatchedField(link), fuzzy: isCandidate || link.link_method === 'fuzzy'})}
        <div><span>Status:</span> ${renderMemberLinkCurrentStatus(link)} · ${escapeHtml(formatMemberLinkMethodForDisplay(link.link_method))} · ${escapeHtml(String(link.match_confidence ?? ''))}% · ${escapeHtml(lockedText)}</div>
        ${getMemberLinkMatchedField(link) ? `<div><span>Matched:</span> Matched on ${escapeHtml(getMemberLinkMatchedField(link))}</div>` : ''}
      </div>
      ${canManageGuildSyncLinks() ? actionButton : ''}
      ${canManageGuildSyncLinks() && linkRemovalBlocked ? `<p class="member-link-removal-blocked" title="This link cannot be rebuilt, so it cannot be removed.">Unlink disabled: ${escapeHtml(linkRemovalBlockedReason)}.</p>` : ''}
    </div>
  `;
}

function renderMemberLinkDialogCurrentLink() {
  const links = getMemberLinksForDialog();
  if (!links.length) {
    return '<div class="member-link-current-empty">No current link.</div>';
  }

  const sortedLinks = [...links].sort((left, right) => {
    const leftStatus = String(left.link_status || '').trim().toLowerCase();
    const rightStatus = String(right.link_status || '').trim().toLowerCase();
    const statusOrder = { linked: 0, candidate: 1, blocked: 2, unlinked: 3 };
    const statusDelta = (statusOrder[leftStatus] ?? 9) - (statusOrder[rightStatus] ?? 9);
    if (statusDelta !== 0) return statusDelta;
    return Number(right.match_confidence || 0) - Number(left.match_confidence || 0);
  });

  return sortedLinks.map((link) => renderMemberLinkCurrentCard(link)).join('');
}

function renderMemberLinkDialogOptions() {
  if (!canManageGuildSyncLinks()) return '';
  if (memberLinkDialogLoading) {
    return '<div class="member-link-options-muted">Loading suggested matches...</div>';
  }

  if (memberLinkDialogError) {
    return `<div class="discord-data-error">${escapeHtml(memberLinkDialogError)}</div>`;
  }

  if (!Array.isArray(memberLinkDialogOptions) || memberLinkDialogOptions.length === 0) {
    return '<div class="member-link-options-muted">No additional suggested matches found.</div>';
  }

  // Candidates and blocked pairs must remain available for an officer's explicit manual link.
  const currentPairKeys = new Set(getMemberLinksForDialog()
    .filter((link) => String(link.link_status || '').toLowerCase() === 'linked')
    .map((link) => memberLinkPairKeyFromLink(link)));
  const sortedOptions = [...memberLinkDialogOptions]
    .filter((option) => {
      const pairKey = memberLinkDialogContext?.mode === 'discord-to-eso'
        ? `${normalizeMemberLinkName(option.account_name)}::${String(memberLinkDialogContext.discordUserId || '').trim()}`
        : `${normalizeMemberLinkName(memberLinkDialogContext?.esoAccountName)}::${String(option.discord_id || '').trim()}`;
      return !currentPairKeys.has(pairKey);
    })
    .sort((left, right) => {
      const confidenceDelta = Number(right.confidence || 0) - Number(left.confidence || 0);
      if (confidenceDelta !== 0) return confidenceDelta;
      return getMemberLinkOptionSortName(left).localeCompare(getMemberLinkOptionSortName(right), undefined, { sensitivity: 'base' });
    });

  if (sortedOptions.length === 0) {
    return '<div class="member-link-options-muted">No additional suggested matches found.</div>';
  }

  const suggestions = sortedOptions.filter(option => ['exact', 'fuzzy'].includes(getMemberLinkMatchStrength(option.confidence)));
  const otherAccounts = sortedOptions.filter(option => !['exact', 'fuzzy'].includes(getMemberLinkMatchStrength(option.confidence)));
  // Members who said they do not use Discord, or that they are not in the guild or no
  // longer play ESO, stay out of the automatic list but remain searchable here.
  const hasExcluded = sortedOptions.some((option) => option.excluded === true);
  return `
    <div class="member-link-option-list">
      ${suggestions.length ? `<div class="member-link-option-group" data-member-link-option-group="suggested">
        <h5>Suggested matches · 82% or higher</h5>
        ${suggestions.map(option => renderMemberLinkDialogOption(option)).join('')}
      </div>` : '<div class="member-link-options-muted">No suggested matches at 82% or higher.</div>'}
      ${otherAccounts.length ? `<div class="member-link-option-group" data-member-link-option-group="other">
        <h5>Other accounts · low similarity · manual linking</h5>
        ${otherAccounts.map(option => renderMemberLinkDialogOption(option)).join('')}
      </div>` : ''}
    </div>
    <div id="memberLinkSuggestionSearchEmpty" class="member-link-options-muted" hidden>No suggested matches match your search.</div>
    ${hasExcluded ? '<div class="member-link-options-muted member-link-option-hint">Members marked as “does not use Discord”, “not playing ESO” or “not a guild member” are hidden until you search for them.</div>' : ''}
  `;
}

function getMemberLinkOptionSortName(option) {
  const mode = memberLinkDialogContext?.mode || '';
  if (mode === 'discord-to-eso') return String(option.account_name || '');
  return String(option.server_nickname || option.global_name || option.username || option.discord_id || '');
}

function renderMemberLinkDialogOption(option, options = {}) {
  const mode = memberLinkDialogContext?.mode || '';
  const matchField = formatDiscordMatchFieldName(option.matchField || option.match_field || option.discordMatchField || option.discord_match_field);
  const esoName = String(option.account_name || (mode === 'eso-to-discord' ? memberLinkDialogContext?.esoAccountName : '') || '').trim();
  const rankText = option.rank ? `Rank: ${option.rank}` : '';
  // The same two facts on every row: the ESO roster account, then the Discord names it
  // was compared with. renderDiscordNames marks the name that produced the score.
  const strength = getMemberLinkMatchStrength(option.confidence);
  const suggested = strength === 'exact' || strength === 'fuzzy';
  const comparison = matchField ? `${suggested ? 'Matched on' : 'Compared with'} ${matchField}` : '';
  const similarityLabel = !suggested ? 'Low similarity' : '';
  const discord = mode === 'discord-to-eso'
    ? discordMembers.find(member => String(member.discord_id) === String(memberLinkDialogContext?.discordUserId)) || getMemberLinksForDialog()[0] || {}
    : option;
  const names = renderDiscordNames(discord, {matchField: strength === 'none' ? '' : matchField, fuzzy: strength === 'fuzzy', lowSimilarity: strength === 'low'});
  const value = mode === 'discord-to-eso' ? option.account_name : option.discord_id;
  const disabled = options.disabled === true;
  const excluded = option.excluded === true;
  const excludeReason = excluded ? String(option.excludeReason || option.exclude_reason || 'Opted out of Discord contact') : '';

  const searchText = [esoName, rankText, option.username, option.global_name, option.server_nickname,
    discord.username, discord.global_name, discord.server_nickname, option.discord_id, discord.discord_id,
    matchField, excludeReason]
    .filter(Boolean)
    .join(' ');

  const fullDisplayText = [esoName ? `ESO Account: ${esoName}` : '', rankText,
    comparison, similarityLabel,
    excludeReason ? `Not shown automatically — ${excludeReason}` : '', `${option.confidence ?? 0}%`]
    .filter(Boolean)
    .join(' • ');

  return `
    <button class="member-link-option-row" type="button" data-member-link-option-value="${escapeAttribute(value || '')}" data-member-link-option-search="${escapeAttribute(searchText)}" data-member-link-option-excluded="${excluded ? '1' : '0'}" title="${escapeAttribute(fullDisplayText)}" ${disabled ? 'disabled' : ''}${excluded ? ' hidden' : ''}>
      <span class="member-link-option-eso">
        <span class="member-link-option-label">ESO Account:</span>
        <span class="member-link-option-name" title="${escapeAttribute(esoName || '')}">${escapeHtml(esoName || '—')}</span>
        ${rankText ? `<span class="member-link-option-rank" title="${escapeAttribute(rankText)}">${escapeHtml(rankText)}</span>` : ''}
      </span>
      <span class="member-link-option-discord" title="${escapeAttribute(fullDisplayText)}">
        <span class="member-link-option-label">Discord:</span>
        ${comparison || similarityLabel ? `<span class="member-link-option-comparison">${escapeHtml([comparison, similarityLabel].filter(Boolean).join(' • '))}</span>` : ''}
        ${names}
        ${excluded ? `<span class="member-link-option-excluded-note">Not shown automatically — ${escapeHtml(excludeReason)}</span>` : ''}
      </span>
      <span class="member-link-option-confidence" title="${escapeAttribute(String(option.confidence ?? 0))}%">${escapeHtml(String(option.confidence ?? 0))}%</span>
    </button>
  `;
}

function getMemberLinkDialogEsoAccount() {
  if (!memberLinkDialogContext) return '';
  if (memberLinkDialogContext.mode === 'eso-to-discord') return memberLinkDialogContext.esoAccountName || '';
  const linked = getMemberLinksByDiscordUserId(memberLinkDialogContext.discordUserId)
    .find((link) => String(link?.link_status || '').trim().toLowerCase() === 'linked');
  return linked?.eso_account_name || '';
}

function formatReminderHistoryValue(value) {
  if (!value) return 'Never';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Never' : date.toLocaleString();
}

function renderMemberLinkReminderSection() {
  const member = getRosterMemberByAccount(getMemberLinkDialogEsoAccount());
  if (!member) return '';
  const editable = canEditGuildSyncData();
  return `
          <section class="member-link-dialog-section member-link-reminder-section">
            <h4>Guild Roster · Discord reminder</h4>
            <div class="member-link-reminder-history">
              <span>Exported: ${escapeHtml(formatReminderHistoryValue(member.reminder_exported_at))}</span>
              <span>Sent: ${escapeHtml(formatReminderHistoryValue(member.reminder_sent_at))}</span>
            </div>
            <label class="member-link-reminder-opt-out">
              <input type="checkbox" data-member-link-reminder-opt-out="${escapeAttribute(member.account_name || '')}"${member.discord_opt_out ? ' checked' : ''}${editable ? '' : ' disabled'}>
              Does not use Discord
            </label>
            <p class="member-link-reminder-help">Member indicates they do not use discord, they will not be prompted for their discord again. Link dot changes to purple</p>
          </section>`;
}

function membershipPreferenceLabel(value) {
  if (value === 'not_playing') return 'Does not play ESO';
  if (value === 'community') return 'Not an Alphabet Mafia member';
  return 'Does not play ESO / not a guild member';
}

function membershipResponseLabel(choice) {
  if (choice === 'eso') return 'Provided an ESO login';
  if (choice === 'community') return 'Still plays ESO, not in the guild; staying on Discord';
  if (choice === 'not_playing') return 'No longer plays ESO; staying on Discord';
  if (choice === 'remove') return 'Asked to be removed from the server';
  return 'Other response';
}

function getMembershipDMUserIdForContext(context) {
  if (context?.mode === 'discord-to-eso') return String(context.discordUserId || '').trim();
  const linked = getMemberLinksByEsoAccount(context?.esoAccountName)
    .find((link) => String(link?.link_status || '').trim().toLowerCase() === 'linked');
  return String(linked?.discord_user_id || '').trim();
}

function getMemberLinkMembershipPreference(context) {
  const userId = getMembershipDMUserIdForContext(context);
  return userId ? String(membershipDMPreferences[userId] || '') : '';
}

function formatMembershipDMTime(seconds) {
  return seconds ? formatReminderHistoryValue(new Date(Number(seconds) * 1000).toISOString()) : 'Never';
}

function membershipAttemptText(result) {
  if (!result) return 'No attempt recorded';
  const reason = result.reason ? ` — ${result.reason}` : '';
  return `${result.status}${reason} (${formatMembershipDMTime(result.attemptedAt)})`;
}

function membershipResponseText(lastResponse) {
  if (!lastResponse) return 'No response yet';
  const account = lastResponse.accountName ? ` (ESO @${lastResponse.accountName})` : '';
  const at = lastResponse.at ? ` · ${formatMembershipDMTime(lastResponse.at)}` : '';
  return `${membershipResponseLabel(lastResponse.choice)}${account}${at}`;
}

async function loadMembershipDMPreferences({ force = false } = {}) {
  if (!socket?.connected || !isAuthenticatedSession()) return;
  if (membershipDMPreferenceLoadPromise) {
    if (!force) return membershipDMPreferenceLoadPromise;
    await membershipDMPreferenceLoadPromise;
    return loadMembershipDMPreferences();
  }
  membershipDMPreferenceLoadPromise = (async () => {
    try {
      const response = await emitSocketWithAck('guildsync:membership-dm-preferences', { action: 'list' });
      if (!response?.ok) throw new Error(response?.message || 'Could not load membership DM preferences.');
      const preferences = response.preferences && typeof response.preferences === 'object' ? response.preferences : {};
      const changed = JSON.stringify(membershipDMPreferences) !== JSON.stringify(preferences);
      membershipDMPreferences = preferences;
      if (changed && shouldRefreshMemberLinksView()) updateMemberLinksView();
    } catch (error) {
      membershipDMPreferences = membershipDMPreferences || {};
    } finally {
      membershipDMPreferenceLoadPromise = null;
    }
  })();
  return membershipDMPreferenceLoadPromise;
}

async function loadMemberLinkMembershipSummary(userId = getMembershipDMUserIdForContext(memberLinkDialogContext)) {
  const key = String(userId || '').trim();
  membershipDMPreferenceSummary = null;
  if (!key || !socket?.connected || !isAuthenticatedSession()) return;
  try {
    const response = await emitSocketWithAck('guildsync:membership-dm-preferences', { action: 'get', userId: key });
    if (!response?.ok) throw new Error(response?.message || 'Could not load the membership DM summary.');
    membershipDMPreferenceSummary = { ...response, userId: key };
    if (memberLinkDialogOpen) renderGuildSyncTabLayout();
  } catch (error) {
    membershipDMPreferenceSummary = null;
  }
}

async function saveMemberLinkMembershipPreference(input) {
  const userId = input.dataset.memberLinkMembershipOptOut || '';
  const optedOut = Boolean(input.checked);
  const value = optedOut ? 'opt_out' : '';
  input.disabled = true;
  try {
    const response = await emitSocketWithAck('guildsync:membership-dm-preferences', { action: 'set', userId, value });
    if (!response?.ok) throw new Error(response?.message || 'Could not save the membership DM preference.');
    if (value) membershipDMPreferences[userId] = value;
    else delete membershipDMPreferences[userId];
    addSystemMessage('member-link-membership-preference', optedOut
      ? 'Membership DMs stopped for this Discord member.'
      : 'Membership DMs are allowed for this Discord member again.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
    await loadMemberLinkMembershipSummary(userId);
  } catch (error) {
    input.checked = !optedOut;
    addSystemMessage('member-link-membership-preference-error', error.message || 'Could not save the membership DM preference.');
  } finally {
    input.disabled = false;
  }
}

function renderMemberLinkMembershipSection() {
  const userId = getMembershipDMUserIdForContext(memberLinkDialogContext);
  if (!userId) return '';
  const preference = String(membershipDMPreferences[userId] || '');
  const summary = membershipDMPreferenceSummary?.userId === userId ? membershipDMPreferenceSummary : null;
  const editable = canEditGuildSyncData() && memberLinkDialogContext?.mode === 'discord-to-eso';
  return `
          <section class="member-link-dialog-section member-link-membership-section">
            <h4>Discord · Membership DM</h4>
            <div class="member-link-reminder-history">
              <span>DM sent: ${escapeHtml(formatMembershipDMTime(summary?.result?.sentAt))}</span>
              <span>Last attempt: ${escapeHtml(membershipAttemptText(summary?.result))}</span>
              <span>Response: ${escapeHtml(membershipResponseText(summary?.lastResponse))}</span>
            </div>
            <label class="member-link-reminder-opt-out">
              <input type="checkbox" data-member-link-membership-opt-out="${escapeAttribute(userId)}"${preference ? ' checked' : ''}${editable ? '' : ' disabled'}>
              Does not play ESO / not in Alphabet Mafia (stay on Discord)
            </label>
            <p class="member-link-reminder-help">Checked members are skipped by the membership DM campaign, so GuildSync does not contact them on Discord again. Their link dot turns purple. Their DM replies stay in their Discord member history.</p>
          </section>`;
}

function renderMemberLinkDialog() {
  const mode = memberLinkDialogContext?.mode || '';
  const sourceLabel = getMemberLinkDialogSourceLabel();
  const targetLabel = mode === 'discord-to-eso' ? 'ESO Account' : 'Discord Member';

  return `
    <div class="roster-history-overlay member-link-dialog-overlay" role="dialog" aria-modal="true" aria-labelledby="memberLinkDialogTitle">
      <div class="roster-history-dialog member-link-dialog">
        <div class="roster-history-header">
          <div>
            <h3 id="memberLinkDialogTitle">Member Link</h3>
            <p>${escapeHtml(sourceLabel)}${canManageGuildSyncLinks() ? ` → choose ${escapeHtml(targetLabel)}.` : ' · View current account links.'}</p>
          </div>
          <button id="closeMemberLinkDialogButton" class="roster-history-close modal-close-button" type="button" aria-label="Close member link window" title="Close">×</button>
        </div>

        <div class="member-link-dialog-body">
          <section class="member-link-dialog-section member-link-current-section">
            ${renderMemberLinkDialogCurrentLink()}
          </section>

          ${renderMemberLinkReminderSection()}

          ${renderMemberLinkMembershipSection()}

          <section class="member-link-dialog-section member-link-suggestions-section" ${canManageGuildSyncLinks() ? '' : 'hidden inert'}>
            <div class="member-link-suggestions-header">
            <h4>Suggested Matches</h4>
            <input
              id="memberLinkSuggestionSearchInput"
              class="member-link-suggestion-search-input"
              type="search"
              autocomplete="off"
              spellcheck="false"
              placeholder="Search suggested matches..."
              value="${escapeAttribute(memberLinkDialogSearchTerm)}"
            />
            </div>
            ${renderMemberLinkDialogOptions()}
          </section>
        </div>

      </div>
    </div>
  `;
}

async function openMemberLinkDialog(mode, value) {
  if (!socket?.connected || !isAuthenticatedSession()) {
    addSystemMessage('member-link-not-connected', 'You must be logged in and connected to manage member links.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
    return;
  }

  memberLinkDialogOpen = true;
  memberLinkDialogContext = mode === 'discord-to-eso'
    ? { mode, discordUserId: value }
    : { mode: 'eso-to-discord', esoAccountName: value };
  memberLinkDialogOptions = [];
  memberLinkDialogLoading = true;
  memberLinkDialogError = '';
  memberLinkDialogSearchTerm = '';
  memberLinkDialogSelectedOptionIndex = -1;
  renderGuildSyncTabLayout();
  void loadMemberLinkMembershipSummary();
  void loadMembershipDMPreferences();

  try {
    if (!Array.isArray(memberLinks) || memberLinks.length === 0) {
      const linksResponse = await emitSocketWithAck('guildsync:request-member-links', {}, 30000);
      if (linksResponse?.ok) memberLinks = Array.isArray(linksResponse.links) ? linksResponse.links : [];
    }

    const payload = mode === 'discord-to-eso'
      ? { mode: 'discord-to-eso', discordUserId: value }
      : { mode: 'eso-to-discord', accountName: value };
    const response = await emitSocketWithAck('guildsync:request-member-link-options', payload, 30000);
    if (!response?.ok) throw new Error(response?.message || response?.error || 'Failed to load link suggestions.');
    memberLinkDialogOptions = Array.isArray(response.options) ? response.options : [];
  } catch (error) {
    memberLinkDialogError = formatError(error);
  } finally {
    memberLinkDialogLoading = false;
    renderGuildSyncTabLayout();
  }
}

function closeMemberLinkDialog() {
  document.removeEventListener('keydown', handleMemberLinkDialogKeydown);
  memberLinkDialogOpen = false;
  memberLinkDialogContext = null;
  memberLinkDialogOptions = [];
  memberLinkDialogLoading = false;
  memberLinkDialogError = '';
  memberLinkDialogSearchTerm = '';
  memberLinkDialogSelectedOptionIndex = -1;
  renderGuildSyncTabLayout();
}


function getVisibleMemberLinkOptionRows() {
  return [...document.querySelectorAll('.member-link-option-row')]
    .filter((row) => row.offsetParent !== null && !row.disabled);
}

function setActiveMemberLinkOptionIndex(index) {
  const rows = getVisibleMemberLinkOptionRows();
  rows.forEach((row) => row.classList.remove('member-link-option-row-active'));

  if (rows.length === 0) {
    memberLinkDialogSelectedOptionIndex = -1;
    return;
  }

  memberLinkDialogSelectedOptionIndex = Math.max(0, Math.min(index, rows.length - 1));
  const activeRow = rows[memberLinkDialogSelectedOptionIndex];
  activeRow.classList.add('member-link-option-row-active');
  activeRow.scrollIntoView({ block: 'nearest' });
}

function applyMemberLinkSuggestionFilter() {
  const searchValue = normalizeSimpleMemberName(memberLinkDialogSearchTerm);
  const rows = [...document.querySelectorAll('.member-link-option-row')];
  let visibleCount = 0;

  rows.forEach((row) => {
    const searchText = normalizeSimpleMemberName(row.dataset.memberLinkOptionSearch || row.textContent || '');
    const matches = !searchValue || searchText.includes(searchValue);
    // An opted-out member is never listed automatically; typing a search still finds them.
    const visible = row.dataset.memberLinkOptionExcluded === '1' ? Boolean(searchValue) && matches : matches;
    row.hidden = !visible;
    row.classList.remove('member-link-option-row-active');
    if (visible) visibleCount += 1;
  });

  document.querySelectorAll('[data-member-link-option-group]').forEach(group => {
    group.hidden = ![...group.querySelectorAll('.member-link-option-row')].some(row => !row.hidden);
  });

  const emptyMessage = document.querySelector('#memberLinkSuggestionSearchEmpty');
  if (emptyMessage) {
    emptyMessage.hidden = visibleCount !== 0;
  }

  memberLinkDialogSelectedOptionIndex = -1;
}

function handleMemberLinkSuggestionSearchInput(event) {
  memberLinkDialogSearchTerm = event.target.value || '';
  applyMemberLinkSuggestionFilter();
}

function handleMemberLinkSuggestionSearchKeydown(event) {
  if (event.key === 'Enter') {
    event.preventDefault();
    return;
  }

  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
    return;
  }

  event.preventDefault();
  const rows = getVisibleMemberLinkOptionRows();
  if (rows.length === 0) return;

  if (event.key === 'ArrowDown') {
    const nextIndex = memberLinkDialogSelectedOptionIndex < 0 ? 0 : memberLinkDialogSelectedOptionIndex + 1;
    setActiveMemberLinkOptionIndex(nextIndex >= rows.length ? rows.length - 1 : nextIndex);
    return;
  }

  const previousIndex = memberLinkDialogSelectedOptionIndex < 0 ? rows.length - 1 : memberLinkDialogSelectedOptionIndex - 1;
  setActiveMemberLinkOptionIndex(previousIndex < 0 ? 0 : previousIndex);
}

function handleMemberLinkDialogKeydown(event) {
  if (!memberLinkDialogOpen) return;

  if (event.key === 'Escape') {
    event.preventDefault();
    closeMemberLinkDialog();
  }
}

async function selectMemberLinkDialogOption(value) {
  if (!memberLinkDialogContext || !value) return;

  try {
    const payload = memberLinkDialogContext.mode === 'discord-to-eso'
      ? { esoAccountName: value, discordUserId: memberLinkDialogContext.discordUserId }
      : { esoAccountName: memberLinkDialogContext.esoAccountName, discordUserId: value };
    const response = await emitSocketWithAck('guildsync:manual-link-member', payload, 30000);
    if (!response?.ok) throw new Error(response?.message || response?.error || 'Failed to link members.');
    if (Array.isArray(response.links)) handleMemberLinksUpdated({ links: response.links });
    addSystemMessage('member-link-saved', response.message || 'Member link saved.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
    closeMemberLinkDialog();
  } catch (error) {
    memberLinkDialogError = formatError(error);
    renderGuildSyncTabLayout();
  }
}

async function acceptMemberLinkCandidateFromDialog(esoAccountName, discordUserId = '') {
  await acceptMemberLinkCandidate(esoAccountName, discordUserId);
  closeMemberLinkDialog();
}

async function reloadMemberLinkDialogOptions() {
  if (!memberLinkDialogContext) return;

  memberLinkDialogLoading = true;
  memberLinkDialogError = '';
  renderGuildSyncTabLayout();

  try {
    const payload = memberLinkDialogContext.mode === 'discord-to-eso'
      ? { mode: 'discord-to-eso', discordUserId: memberLinkDialogContext.discordUserId }
      : { mode: 'eso-to-discord', accountName: memberLinkDialogContext.esoAccountName };
    const response = await emitSocketWithAck('guildsync:request-member-link-options', payload, 30000);
    if (!response?.ok) throw new Error(response?.message || response?.error || 'Failed to load link suggestions.');
    memberLinkDialogOptions = Array.isArray(response.options) ? response.options : [];
  } catch (error) {
    memberLinkDialogError = formatError(error);
  } finally {
    memberLinkDialogLoading = false;
    renderGuildSyncTabLayout();
  }
}

async function unlinkMemberLinkFromDialog(esoAccountName = '', discordUserId = '') {
  const link = getMemberLinksForDialog().find((item) =>
    normalizeMemberLinkName(item.eso_account_name) === normalizeMemberLinkName(esoAccountName)
    && String(item.discord_user_id || '').trim() === String(discordUserId || '').trim()
  );
  if (!link) return;

  const confirmed = await openGuildSyncConfirmDialog({
    title: 'Unlink Member?',
    message: 'Remove this specific ESO/Discord link? Exact automatic links will be blocked; fuzzy and manual links can be suggested again.',
    confirmLabel: 'Unlink',
    cancelLabel: 'Cancel',
    confirmClass: 'danger',
  });
  if (!confirmed) return;

  try {
    const response = await emitSocketWithAck('guildsync:manual-unlink-member', {
      esoAccountName: link.eso_account_name,
      discordUserId: link.discord_user_id
    }, 30000);
    if (!response?.ok) throw new Error(response?.message || response?.error || 'Failed to unlink member.');
    if (Array.isArray(response.links)) handleMemberLinksUpdated({ links: response.links });
    addSystemMessage('member-link-unlinked', response.message || 'Member link removed.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
    await reloadMemberLinkDialogOptions();
  } catch (error) {
    memberLinkDialogError = formatError(error);
    renderGuildSyncTabLayout();
  }
}


async function unblockMemberAutoLinkFromDialog(esoAccountName = '', discordUserId = '') {
  const unblocked = await unblockMemberAutoLink(esoAccountName, discordUserId);
  if (unblocked) {
    await reloadMemberLinkDialogOptions();
  }
}


async function saveMemberLinkReminderOptOut(input) {
  const accountName = input.dataset.memberLinkReminderOptOut || '';
  const optOut = Boolean(input.checked);
  input.disabled = true;
  try {
    const response = await emitSocketWithAck('guildsync:discord-reminders', { action: 'opt-out', accountName, optOut });
    if (!response?.ok) throw new Error(response?.message || 'Could not save the Discord reminder preference.');
    const member = getRosterMemberByAccount(accountName);
    if (member) member.discord_opt_out = optOut;
    renderGuildSyncTabLayout();
  } catch (error) {
    input.checked = !optOut;
    addSystemMessage('member-link-reminder-opt-out-error', error.message || 'Could not save the Discord reminder preference.');
  } finally {
    input.disabled = false;
  }
}

function wireMemberLinkDialog() {
  stopMemberLinkSummaryObserver?.();
  stopMemberLinkSummaryObserver = null;
  if (!memberLinkDialogOpen) return;
  stopMemberLinkSummaryObserver = observeMemberLinkSummary(document.querySelector('.member-link-dialog-body'));

  document.removeEventListener('keydown', handleMemberLinkDialogKeydown);
  document.addEventListener('keydown', handleMemberLinkDialogKeydown);

  document.querySelector('#closeMemberLinkDialogButton')?.addEventListener('click', closeMemberLinkDialog);

  const suggestionSearchInput = document.querySelector('#memberLinkSuggestionSearchInput');
  if (suggestionSearchInput) {
    suggestionSearchInput.addEventListener('input', handleMemberLinkSuggestionSearchInput);
    suggestionSearchInput.addEventListener('keydown', handleMemberLinkSuggestionSearchKeydown);
    applyMemberLinkSuggestionFilter();
  }

  document.querySelectorAll('[data-unlink-dialog-member-link]').forEach((button) => {
    button.addEventListener('click', () => unlinkMemberLinkFromDialog(button.dataset.unlinkEsoAccount || '', button.dataset.unlinkDiscordUserId || ''));
  });

  document.querySelectorAll('[data-unblock-dialog-member-auto-link]').forEach((button) => {
    button.addEventListener('click', () => unblockMemberAutoLinkFromDialog(button.dataset.unblockEsoAccount || '', button.dataset.unblockDiscordUserId || ''));
  });

  document.querySelectorAll('[data-member-link-option-value]').forEach((button) => {
    button.addEventListener('click', () => selectMemberLinkDialogOption(button.dataset.memberLinkOptionValue || ''));
  });

  document.querySelectorAll('[data-member-link-reminder-opt-out]').forEach((input) => {
    input.addEventListener('change', () => saveMemberLinkReminderOptOut(input));
  });

  document.querySelectorAll('[data-member-link-membership-opt-out]').forEach((input) => {
    input.addEventListener('change', () => saveMemberLinkMembershipPreference(input));
  });

  document.querySelectorAll('[data-accept-dialog-member-candidate]').forEach((button) => {
    button.addEventListener('click', () => acceptMemberLinkCandidateFromDialog(button.dataset.acceptDialogMemberCandidate || '', button.dataset.acceptDialogDiscordUserId || ''));
  });

  const overlay = document.querySelector('.member-link-dialog-overlay');
  if (overlay) {
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) closeMemberLinkDialog();
    });
  }
}

function wireAssociateTicketReportDialog() {
  if (!associateTicketReportDialogOpen) {
    return;
  }

  syncReportSectionStickyHeights();

  document.querySelector('#closeAssociateTicketReportButton')?.addEventListener('click', closeAssociateTicketReportDialog);
  document.querySelector('#rerunAssociateTicketReportButton')?.addEventListener('click', () => runAssociateTicketReport());
  document.querySelector('#copyAssociateTicketReportGridButton')?.addEventListener('click', () => copyAssociateTicketReportGrid());

  const overlay = document.querySelector('.report-results-overlay');
  if (overlay) {
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) {
        closeAssociateTicketReportDialog();
      }
    });
  }
}

function wireDiscordRankAuditReportDialog() {
  if (!discordRankAuditReportDialogOpen) {
    return;
  }

  document.querySelector('#closeDiscordRankAuditReportButton')?.addEventListener('click', closeDiscordRankAuditReportDialog);
  document.querySelector('#rerunDiscordRankAuditReportButton')?.addEventListener('click', () => runDiscordRankAuditReport());
  document.querySelector('#copyDiscordRankAuditReportGridButton')?.addEventListener('click', () => copyDiscordRankAuditReportGrid());

  const overlay = document.querySelector('.report-results-overlay');
  if (overlay) {
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) {
        closeDiscordRankAuditReportDialog();
      }
    });
  }
}

function wireDiscordLastSeenReportDialog() {
  if (!discordLastSeenReportDialogOpen) {
    return;
  }

  document.querySelector('#closeDiscordLastSeenReportButton')?.addEventListener('click', closeDiscordLastSeenReportDialog);
  document.querySelector('#rerunDiscordLastSeenReportButton')?.addEventListener('click', () => runDiscordLastSeenReport());
  document.querySelector('#copyDiscordLastSeenReportGridButton')?.addEventListener('click', () => copyDiscordLastSeenReportGrid());

  document.querySelectorAll('[data-discord-last-seen-sort]').forEach((button) => {
    button.addEventListener('click', () => cycleDiscordLastSeenReportSort(button.dataset.discordLastSeenSort || ''));
  });

  const searchInput = document.querySelector('#discordLastSeenReportSearchInput');
  if (searchInput) {
    searchInput.addEventListener('input', handleDiscordLastSeenReportSearchInput);
  }

  const linkStatusFilter = document.querySelector('#discordLastSeenLinkStatusFilter');
  if (linkStatusFilter) {
    linkStatusFilter.addEventListener('change', handleDiscordLastSeenReportLinkStatusFilterChange);
  }

  applyDiscordLastSeenReportSearchFilter();

  const overlay = document.querySelector('.discord-last-seen-report-overlay');
  if (overlay) {
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) {
        closeDiscordLastSeenReportDialog();
      }
    });
  }
}

function handleDiscordLastSeenReportSearchInput(event) {
  discordLastSeenReportSearchTerm = event.target.value || '';
  applyDiscordLastSeenReportSearchFilter();
}

function handleDiscordLastSeenReportLinkStatusFilterChange(event) {
  discordLastSeenReportLinkStatusFilter = event.target.value || '';
  applyDiscordLastSeenReportSearchFilter();
}

function applyDiscordLastSeenReportSearchFilter() {
  const searchValue = normalizeSimpleMemberName(discordLastSeenReportSearchTerm);
  const linkStatusValue = String(discordLastSeenReportLinkStatusFilter || '').trim().toLowerCase();
  const rows = [...document.querySelectorAll('[data-discord-last-seen-row]')];
  let visibleCount = 0;

  rows.forEach((row) => {
    const searchText = normalizeSimpleMemberName(row.dataset.discordLastSeenSearch || row.textContent || '');
    const linkStatus = String(row.dataset.discordLastSeenLinkStatus || '').trim().toLowerCase();
    const matchesSearch = !searchValue || searchText.includes(searchValue);
    const matchesLinkStatus = !linkStatusValue || linkStatus === linkStatusValue;
    const visible = matchesSearch && matchesLinkStatus;
    row.hidden = !visible;
    if (visible) visibleCount += 1;
  });

  const emptyMessage = document.querySelector('#discordLastSeenReportSearchEmpty');
  if (emptyMessage) {
    emptyMessage.hidden = visibleCount !== 0;
  }
}

async function runDiscordLastSeenReport() {
  if (!socket?.connected || !isAuthenticatedSession()) {
    discordLastSeenReportError = 'You must be logged in and connected to run this report.';
    renderGuildSyncTabLayout();
    return;
  }

  discordLastSeenReportLoading = true;
  discordLastSeenReportError = '';
  renderGuildSyncTabLayout();

  try {
    const response = await emitSocketWithAck('guildsync:request-discord-member-dataJSON', {}, 30000);
    if (!response?.ok) throw new Error(response?.message || response?.error || 'Failed to load Discord roster data.');

    discordMembers = normalizeDiscordMembers(response.members);
    discordRoles = normalizeDiscordRoles(response.roles);
    discordLastSeenReportRows = [...discordMembers];
  } catch (error) {
    discordLastSeenReportError = formatError(error);
  } finally {
    discordLastSeenReportLoading = false;
    renderGuildSyncTabLayout();
    focusInputById('discordLastSeenReportSearchInput');
  }
}

async function runDiscordRankAuditReport() {
  if (!socket?.connected || !isAuthenticatedSession()) {
    discordRankAuditReportError = 'You must be logged in and connected to run this report.';
    renderGuildSyncTabLayout();
    return;
  }

  discordRankAuditReportLoading = true;
  discordRankAuditReportError = '';
  renderGuildSyncTabLayout();

  try {
    const response = await emitSocketWithAck('guildsync:request-discord-rank-audit-report', {}, 30000);

    if (!response?.ok) {
      throw new Error(response?.message || response?.error || 'Failed to run report.');
    }

    discordRankAuditReportRows = Array.isArray(response.rows) ? response.rows : [];
  } catch (error) {
    discordRankAuditReportError = formatError(error);
  } finally {
    discordRankAuditReportLoading = false;
    renderGuildSyncTabLayout();
  }
}

async function runAssociateTicketReport() {
  if (!socket?.connected || !isAuthenticatedSession()) {
    associateTicketReportError = 'You must be logged in and connected to run this report.';
    renderGuildSyncTabLayout();
    return;
  }

  associateTicketReportLoading = true;
  associateTicketReportError = '';
  renderGuildSyncTabLayout();

  try {
    const response = await emitSocketWithAck('guildsync:request-associate-ticket-report', {}, 30000);

    if (!response?.ok) {
      throw new Error(response?.message || response?.error || 'Failed to run report.');
    }

    associateTicketReportRows = Array.isArray(response.rows) ? response.rows : [];
  } catch (error) {
    associateTicketReportError = formatError(error);
  } finally {
    associateTicketReportLoading = false;
    renderGuildSyncTabLayout();
  }
}


function getManualTicketMemberMatches() {
  const query = String(manualBiweeklyTicketAccountSearchText || '').trim().toLowerCase();
  const anonymousOption = { account_name: 'Anonymous', rank: 'Manual Entry' };
  const seenAccountNames = new Set(['anonymous']);

  const matches = rosterMembers
    .filter((member) => String(member.account_name || '').trim())
    .filter((member) => {
      const accountName = String(member.account_name || '').trim();
      const normalizedAccountName = accountName.toLowerCase();

      if (!normalizedAccountName || seenAccountNames.has(normalizedAccountName)) {
        return false;
      }

      if (query && !normalizedAccountName.includes(query)) {
        return false;
      }

      seenAccountNames.add(normalizedAccountName);
      return true;
    })
    .slice()
    .sort((left, right) => {
      const leftName = String(left.account_name || '').toLowerCase();
      const rightName = String(right.account_name || '').toLowerCase();
      const leftStarts = query && leftName.startsWith(query) ? 0 : 1;
      const rightStarts = query && rightName.startsWith(query) ? 0 : 1;

      if (leftStarts !== rightStarts) {
        return leftStarts - rightStarts;
      }

      return leftName.localeCompare(rightName);
    })
    .slice(0, 19);

  return [anonymousOption, ...matches];
}

function renderManualTicketMatchListHtml(memberMatches = getManualTicketMemberMatches()) {
  const selectedAccountName = String(manualBiweeklyTicketForm.accountName || '').trim();

  return memberMatches.length === 0
    ? '<div class="roster-history-muted manual-ticket-no-matches">No matching guild members found.</div>'
    : memberMatches.map((member, index) => `
        <button class="roster-history-match${index === manualBiweeklyTicketActiveMatchIndex || member.account_name === selectedAccountName ? ' is-selected' : ''}" type="button" data-manual-ticket-account="${escapeAttribute(member.account_name)}" role="option" aria-selected="${index === manualBiweeklyTicketActiveMatchIndex || member.account_name === selectedAccountName ? 'true' : 'false'}">
          <span>${escapeHtml(member.account_name)}</span>
          <strong>${escapeHtml(member.rank || '')}</strong>
          ${index === manualBiweeklyTicketActiveMatchIndex ? '<small>Enter</small>' : ''}
        </button>
      `).join('');
}

function wireManualTicketMatchList() {
  document.querySelectorAll('[data-manual-ticket-account]').forEach((button) => {
    button.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });

    button.addEventListener('click', () => {
      selectManualTicketAccount(button.dataset.manualTicketAccount || '');
    });
  });
}

function refreshManualTicketMatchList() {
  const matchList = document.querySelector('#manualTicketMatchList');
  if (!matchList) {
    return;
  }

  const matches = getManualTicketMemberMatches();
  if (manualBiweeklyTicketActiveMatchIndex >= matches.length) {
    manualBiweeklyTicketActiveMatchIndex = matches.length > 0 ? matches.length - 1 : -1;
  }

  matchList.innerHTML = renderManualTicketMatchListHtml(matches);
  wireManualTicketMatchList();
}

function selectManualTicketAccount(accountName) {
  const cleanAccountName = String(accountName || '').trim();

  manualBiweeklyTicketForm.accountName = cleanAccountName;
  manualBiweeklyTicketAccountSearchText = cleanAccountName;
  manualBiweeklyTicketAccountDropdownOpen = false;
  manualBiweeklyTicketActiveMatchIndex = -1;
  manualBiweeklyTicketError = '';
  renderGuildSyncTabLayout();
}

function focusInputById(inputId) {
  window.setTimeout(() => {
    const input = document.querySelector(`#${inputId}`);
    if (!input) {
      return;
    }

    input.focus();

    const valueLength = String(input.value || '').length;
    if (typeof input.setSelectionRange === 'function') {
      input.setSelectionRange(valueLength, valueLength);
    }
  }, 0);
}

function renderManualBiweeklyTicketDialog() {
  const memberMatches = manualBiweeklyTicketAccountDropdownOpen ? getManualTicketMemberMatches() : [];
  const selectedAccountName = String(manualBiweeklyTicketForm.accountName || '').trim();

  return `
    <div class="roster-history-overlay" role="dialog" aria-modal="true" aria-labelledby="manualBiweeklyTicketTitle">
      <div class="roster-history-dialog manual-ticket-dialog">
        <div class="roster-history-header">
          <div>
            <h3 id="manualBiweeklyTicketTitle">Add Manual Entry</h3>
            <p>Add a manual banking or raffle entry such as FFTG, officer corrections, or anonymous gold.</p>
          </div>
          <button id="closeManualBiweeklyTicketButton" class="roster-history-close modal-close-button" type="button" aria-label="Close">×</button>
        </div>

        ${manualBiweeklyTicketError ? `<div class="discord-data-error">${escapeHtml(manualBiweeklyTicketError)}</div>` : ''}

        <div class="manual-ticket-form">
          <div class="manual-ticket-member-picker">
            <label class="manual-ticket-member-field" for="manualTicketAccountSearchInput">
              <input id="manualTicketAccountSearchInput" class="discord-search-input" type="search" placeholder="Start typing part of an account name..." value="${escapeAttribute(manualBiweeklyTicketAccountSearchText)}" autocomplete="off" />
            </label>

            ${manualBiweeklyTicketAccountDropdownOpen ? `
              <div id="manualTicketMatchList" class="roster-history-match-list manual-ticket-match-list" role="listbox" aria-label="Matching guild members">
                ${renderManualTicketMatchListHtml(memberMatches)}
              </div>
            ` : ''}
          </div>

          ${selectedAccountName ? `<div class="roster-history-muted manual-ticket-selected-member">Selected: ${escapeHtml(selectedAccountName)}</div>` : ''}

          <div class="manual-ticket-entry-row">
            <div class="manual-ticket-type-field" role="group" aria-label="Ticket type">
              <button class="manual-ticket-type-label${manualBiweeklyTicketForm.ticketType !== 'monthly' ? ' is-selected' : ''}" type="button" data-manual-ticket-type="biweekly" aria-pressed="${manualBiweeklyTicketForm.ticketType !== 'monthly' ? 'true' : 'false'}">Bi-Weekly</button>
              <button class="manual-ticket-type-switch" type="button" data-manual-ticket-toggle="true" data-selected-type="${manualBiweeklyTicketForm.ticketType === 'monthly' ? 'monthly' : 'biweekly'}" aria-label="Toggle ticket type. Current selection is ${manualBiweeklyTicketForm.ticketType === 'monthly' ? '50/50' : 'Bi-Weekly'}">
                <span class="manual-ticket-type-track" aria-hidden="true"></span>
                <span class="manual-ticket-type-thumb" aria-hidden="true"></span>
              </button>
              <button class="manual-ticket-type-label${manualBiweeklyTicketForm.ticketType === 'monthly' ? ' is-selected' : ''}" type="button" data-manual-ticket-type="monthly" aria-pressed="${manualBiweeklyTicketForm.ticketType === 'monthly' ? 'true' : 'false'}">50/50</button>
            </div>
            <label class="manual-ticket-note-field">
              <textarea id="manualTicketNoteInput" class="discord-search-input manual-ticket-note-input" rows="4" placeholder="Enter a reason such as FFTG">${escapeHtml(manualBiweeklyTicketForm.note)}</textarea>
            </label>
            <div class="manual-ticket-side-fields">
              <label class="manual-ticket-gold-field">
                <input id="manualTicketGoldInput" class="discord-search-input manual-ticket-gold-input" type="number" min="0" step="1" inputmode="numeric" placeholder="Gold Value" value="${escapeAttribute(manualBiweeklyTicketForm.goldValue)}" />
                <span class="manual-ticket-gold-coin" aria-hidden="true"></span>
              </label>
              <label class="manual-ticket-count-field">
                <div class="manual-ticket-number-wrap">
                  <input id="manualTicketCountInput" class="discord-search-input manual-ticket-count-input" type="number" min="0" step="1" inputmode="numeric" placeholder="# Tickets" value="${escapeAttribute(manualBiweeklyTicketForm.tickets)}" />
                  <div class="manual-ticket-number-buttons" aria-hidden="true">
                    <button id="manualTicketCountUpButton" class="manual-ticket-number-button" type="button" tabindex="-1">⌃</button>
                    <button id="manualTicketCountDownButton" class="manual-ticket-number-button" type="button" tabindex="-1">⌄</button>
                  </div>
                </div>
              </label>
            </div>
          </div>
          <div class="manual-ticket-actions">
            <button id="saveManualBiweeklyTicketButton" class="refresh-discord-button" type="button" ${manualBiweeklyTicketSubmitting ? 'disabled' : ''}>${manualBiweeklyTicketSubmitting ? 'Saving...' : 'Add Manual Entry'}</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function wireManualBiweeklyTicketDialog() {
  if (!manualBiweeklyTicketDialogOpen) {
    return;
  }

  document.querySelector('#closeManualBiweeklyTicketButton')?.addEventListener('click', () => {
    manualBiweeklyTicketDialogOpen = false;
    renderGuildSyncTabLayout();
  });

  const accountSearchInput = document.querySelector('#manualTicketAccountSearchInput');
  if (accountSearchInput) {
    const openManualTicketDropdown = ({ rerender = false } = {}) => {
      manualBiweeklyTicketAccountDropdownOpen = true;
      manualBiweeklyTicketActiveMatchIndex = getManualTicketMemberMatches().length > 0 ? 0 : -1;

      if (rerender) {
        renderGuildSyncTabLayout();
        focusInputById('manualTicketAccountSearchInput');
        return;
      }

      refreshManualTicketMatchList();
    };

    accountSearchInput.addEventListener('focus', () => {
      if (!manualBiweeklyTicketAccountDropdownOpen) {
        openManualTicketDropdown({ rerender: true });
      }
    });

    accountSearchInput.addEventListener('click', () => {
      if (!manualBiweeklyTicketAccountDropdownOpen) {
        openManualTicketDropdown({ rerender: true });
      }
    });

    accountSearchInput.addEventListener('input', (event) => {
      manualBiweeklyTicketAccountSearchText = event.target.value || '';
      manualBiweeklyTicketForm.accountName = '';
      manualBiweeklyTicketAccountDropdownOpen = true;
      manualBiweeklyTicketActiveMatchIndex = getManualTicketMemberMatches().length > 0 ? 0 : -1;
      refreshManualTicketMatchList();
    });

    accountSearchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        return;
      }

      if (!manualBiweeklyTicketAccountDropdownOpen) {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          openManualTicketDropdown({ rerender: true });
        }
        return;
      }

      const matches = getManualTicketMemberMatches();

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (matches.length === 0) {
          return;
        }

        event.preventDefault();
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        const currentIndex = manualBiweeklyTicketActiveMatchIndex < 0 ? 0 : manualBiweeklyTicketActiveMatchIndex;
        manualBiweeklyTicketActiveMatchIndex = (currentIndex + direction + matches.length) % matches.length;
        refreshManualTicketMatchList();
        return;
      }

      if (event.key !== 'Enter') {
        return;
      }

      event.preventDefault();
      const selectedMatch = matches[manualBiweeklyTicketActiveMatchIndex >= 0 ? manualBiweeklyTicketActiveMatchIndex : 0];
      if (selectedMatch?.account_name) {
        selectManualTicketAccount(selectedMatch.account_name);
      }
    });
  }

  wireManualTicketMatchList();

  document.querySelector('#manualTicketNoteInput')?.addEventListener('input', (event) => {
    manualBiweeklyTicketForm.note = event.target.value || '';
  });

  document.querySelectorAll('[data-manual-ticket-type]').forEach((button) => {
    button.addEventListener('click', () => {
      const value = String(button.dataset.manualTicketType || '').trim().toLowerCase();
      manualBiweeklyTicketForm.ticketType = value === 'monthly' ? 'monthly' : 'biweekly';
      renderGuildSyncTabLayout();
    });
  });

  document.querySelector('[data-manual-ticket-toggle]')?.addEventListener('click', () => {
    manualBiweeklyTicketForm.ticketType = manualBiweeklyTicketForm.ticketType === 'monthly' ? 'biweekly' : 'monthly';
    renderGuildSyncTabLayout();
  });

  const goldInput = document.querySelector('#manualTicketGoldInput');
  goldInput?.addEventListener('input', (event) => {
    const numericValue = String(event.target.value || '').replace(/\D/g, '');
    if (event.target.value !== numericValue) {
      event.target.value = numericValue;
    }
    manualBiweeklyTicketForm.goldValue = numericValue;
  });

  const ticketCountInput = document.querySelector('#manualTicketCountInput');
  ticketCountInput?.addEventListener('input', (event) => {
    const numericValue = String(event.target.value || '').replace(/\D/g, '');
    if (event.target.value !== numericValue) {
      event.target.value = numericValue;
    }
    manualBiweeklyTicketForm.tickets = numericValue;
  });

  const stepManualTicketCount = (direction) => {
    const currentValue = Number(manualBiweeklyTicketForm.tickets) || 0;
    const nextValue = Math.max(0, currentValue + direction);
    manualBiweeklyTicketForm.tickets = String(nextValue);
    if (ticketCountInput) {
      ticketCountInput.value = manualBiweeklyTicketForm.tickets;
      ticketCountInput.focus();
    }
  };

  document.querySelector('#manualTicketCountUpButton')?.addEventListener('click', () => stepManualTicketCount(1));
  document.querySelector('#manualTicketCountDownButton')?.addEventListener('click', () => stepManualTicketCount(-1));

  document.querySelector('#saveManualBiweeklyTicketButton')?.addEventListener('click', () => submitManualBiweeklyTicket());

  const overlay = document.querySelector('.roster-history-overlay');
  if (overlay) {
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) {
        manualBiweeklyTicketDialogOpen = false;
        renderGuildSyncTabLayout();
      }
    });
  }
}

async function submitManualBiweeklyTicket() {
  if (!canEditGuildSyncData()) return;
  const accountName = String(manualBiweeklyTicketForm.accountName || '').trim();
  const note = String(manualBiweeklyTicketForm.note || '').trim();
  const ticketType = String(manualBiweeklyTicketForm.ticketType || 'biweekly').trim().toLowerCase() === 'monthly' ? 'monthly' : 'biweekly';
  const goldValue = Number(String(manualBiweeklyTicketForm.goldValue || '').trim() || 0);
  const tickets = Number(String(manualBiweeklyTicketForm.tickets || '').trim() || 0);

  if (manualBiweeklyTicketAccountDropdownOpen) {
    manualBiweeklyTicketError = 'Select a matching guild member or Anonymous from the list before saving.';
    renderGuildSyncTabLayout();
    focusInputById('manualTicketAccountSearchInput');
    return;
  }

  if (!accountName) {
    manualBiweeklyTicketError = 'Select a matching guild member or Anonymous from the list before saving.';
    renderGuildSyncTabLayout();
    focusInputById('manualTicketAccountSearchInput');
    return;
  }

  if (!Number.isFinite(goldValue) || goldValue < 0) {
    manualBiweeklyTicketError = 'Gold value must be zero or greater.';
    renderGuildSyncTabLayout();
    return;
  }

  if (!Number.isFinite(tickets) || tickets < 0) {
    manualBiweeklyTicketError = 'Tickets must be zero or greater.';
    renderGuildSyncTabLayout();
    return;
  }

  const isAnonymousManualTicketEntry = accountName.toLowerCase() === 'anonymous';

  if (isAnonymousManualTicketEntry && Math.floor(tickets) > 0) {
    manualBiweeklyTicketError = 'Anonymous cannot be awarded tickets. Use 0 tickets and enter a gold value.';
    renderGuildSyncTabLayout();
    return;
  }

  if (Math.floor(goldValue) === 0 && Math.floor(tickets) === 0) {
    manualBiweeklyTicketError = isAnonymousManualTicketEntry
      ? 'Enter a gold value for Anonymous when tickets are 0.'
      : 'Enter gold or tickets. Both cannot be zero.';
    renderGuildSyncTabLayout();
    return;
  }

  manualBiweeklyTicketSubmitting = true;
  manualBiweeklyTicketError = '';
  renderGuildSyncTabLayout();

  try {
    const response = await emitSocketWithAck('guildsync:add-manual-biweekly-ticket-entry', {
      account_name: accountName,
      note,
      ticket_type: ticketType,
      gold_value: Math.floor(goldValue),
      tickets: Math.floor(tickets)
    }, 30000);

    if (!response?.ok) {
      throw new Error(response?.message || response?.error || 'Failed to add manual entry.');
    }

    manualBiweeklyTicketDialogOpen = false;
    manualBiweeklyTicketForm = { accountName: '', note: '', ticketType: 'biweekly', goldValue: '', tickets: '' };
    manualBiweeklyTicketAccountSearchText = '';
    manualBiweeklyTicketActiveMatchIndex = -1;
    manualBiweeklyTicketAccountDropdownOpen = false;
    await refreshBankingDataFromBackend({ silent: true });
    addSystemMessage('manual-ticket-added', response.message || 'Manual entry added.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
  } catch (error) {
    manualBiweeklyTicketError = formatError(error);
  } finally {
    manualBiweeklyTicketSubmitting = false;
    renderGuildSyncTabLayout();
  }
}

async function openRosterNotesDialog(accountName = '') {
  const cleanAccountName = String(accountName || '').trim();
  if (!cleanAccountName) return;

  const generation = ++rosterNotesLoadGeneration;
  rosterNotesDialogOpen = true;
  rosterNotesDialogAccountName = cleanAccountName;
  rosterNotesDialogNotes = [];
  rosterNotesDialogLoading = true;
  rosterNotesDialogSaving = false;
  rosterNotesDialogError = '';
  rosterNotesDialogNewNote = '';
  renderGuildSyncTabLayout();

  try {
    const response = await emitSocketWithAck('guildsync:request-roster-member-notes', {
      account_name: cleanAccountName
    }, 30000);

    if (generation !== rosterNotesLoadGeneration) return;
    if (!response?.ok) {
      throw new Error(response?.message || response?.error || 'Failed to load roster notes.');
    }

    rosterNotesDialogNotes = Array.isArray(response.notes) ? response.notes : [];
  } catch (error) {
    if (generation !== rosterNotesLoadGeneration) return;
    rosterNotesDialogError = formatError(error);
  } finally {
    if (generation !== rosterNotesLoadGeneration) return;
    rosterNotesDialogLoading = false;
    renderGuildSyncTabLayout();
  }
}

function closeRosterNotesDialog() {
  rosterNotesLoadGeneration++;
  rosterNotesDialogOpen = false;
  rosterNotesDialogAccountName = '';
  rosterNotesDialogNotes = [];
  rosterNotesDialogLoading = false;
  rosterNotesDialogSaving = false;
  rosterNotesDialogError = '';
  rosterNotesDialogNewNote = '';
  renderGuildSyncTabLayout();
}

function wireRosterNotesDialog() {
  if (!rosterNotesDialogOpen) return;

  document.querySelector('#closeRosterNotesButton')?.addEventListener('click', closeRosterNotesDialog);

  const textarea = document.querySelector('#rosterNotesNewNote');
  if (textarea) {
    textarea.addEventListener('input', (event) => {
      rosterNotesDialogNewNote = event.target.value || '';
    });
  }

  document.querySelector('#saveRosterNoteButton')?.addEventListener('click', () => submitRosterMemberNote());

  const overlay = document.querySelector('.roster-notes-overlay');
  if (overlay) {
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) {
        closeRosterNotesDialog();
      }
    });
  }
}

async function submitRosterMemberNote() {
  if (!canEditGuildSyncData()) return;
  const note = String(rosterNotesDialogNewNote || '').trim();
  if (!note) {
    rosterNotesDialogError = 'Enter a note before saving.';
    renderGuildSyncTabLayout();
    return;
  }

  const generation = rosterNotesLoadGeneration;
  rosterNotesDialogSaving = true;
  rosterNotesDialogError = '';
  renderGuildSyncTabLayout();

  try {
    const response = await emitSocketWithAck('guildsync:add-roster-member-note', {
      account_name: rosterNotesDialogAccountName,
      note
    }, 30000);

    if (generation !== rosterNotesLoadGeneration) return;
    if (!response?.ok) {
      throw new Error(response?.message || response?.error || 'Failed to save roster note.');
    }

    if (response.note) {
      rosterNotesDialogNotes = [...rosterNotesDialogNotes, response.note];
    }

    rosterNotesDialogNewNote = '';
    const rosterMember = rosterMembers.find((member) => normalizeMemberLinkName(member.account_name) === normalizeMemberLinkName(rosterNotesDialogAccountName));
    if (rosterMember) {
      rosterMember.note_count = Number(rosterMember.note_count || 0) + 1;
    }
  } catch (error) {
    if (generation !== rosterNotesLoadGeneration) return;
    rosterNotesDialogError = formatError(error);
  } finally {
    if (generation !== rosterNotesLoadGeneration) return;
    rosterNotesDialogSaving = false;
    renderGuildSyncTabLayout();
  }
}

function wireEsoRosterPanel() {
  memberHistoryActions.wire(document.querySelector('.eso-roster-panel'));
  const refreshButton = document.querySelector('#refreshRosterDataButton');
  if (refreshButton) {
    refreshButton.addEventListener('click', () => refreshRosterDataFromBackend());
  }

  const historyButton = document.querySelector('#openRosterHistoryButton');
  if (historyButton) {
    historyButton.addEventListener('click', () => {
      rosterHistoryDialogOpen = true;
      rosterHistoryError = '';
      renderGuildSyncTabLayout();
    });
  }

  const rosterSearchInput = document.querySelector('#rosterMemberSearch');
  if (rosterSearchInput) {
    rosterSearchInput.addEventListener('input', (event) => {
      rosterSearchText = event.target.value || '';
      rosterSearchSelectionStart = event.target.selectionStart;
      rosterSearchSelectionEnd = event.target.selectionEnd;
      rosterSearchActiveIndex = -1;
      renderGuildSyncTabLayout({ restoreRosterSearchFocus: true });
      memberHistoryFallback.schedule('roster');
    });

    rosterSearchInput.addEventListener('keydown', handleRosterSearchKeydown);
  }

  document.querySelectorAll('[data-roster-sort-column]').forEach((button) => {
    button.addEventListener('click', () => {
      setRosterSort(button.dataset.rosterSortColumn || 'account_name');
    });
  });

  const rankSelect = document.querySelector('#rosterRankFilter');
  if (rankSelect) {
    rankSelect.addEventListener('change', (event) => {
      const rankName = String(event.target.value || '').trim();
      if (rankName) {
        rosterSelectedRankNames.add(rankName);
        rosterSearchActiveIndex = -1;
        renderGuildSyncTabLayout();
      }
    });
  }

  document.querySelectorAll('[data-remove-roster-rank-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      const rankName = button.dataset.removeRosterRankFilter || '';
      rosterSelectedRankNames.delete(rankName);
      rosterSearchActiveIndex = -1;
      renderGuildSyncTabLayout();
    });
  });

  const rosterLinkStatusSelect = document.querySelector('#rosterLinkStatusFilter');
  if (rosterLinkStatusSelect) {
    rosterLinkStatusSelect.addEventListener('change', (event) => {
      const status = String(event.target.value || '').trim();
      if (status) {
        rosterSelectedLinkStatuses.add(status);
        rosterSearchActiveIndex = -1;
        renderGuildSyncTabLayout();
      }
    });
  }

  document.querySelectorAll('[data-remove-roster-link-status-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      const status = button.dataset.removeRosterLinkStatusFilter || '';
      rosterSelectedLinkStatuses.delete(status);
      rosterSearchActiveIndex = -1;
      renderGuildSyncTabLayout();
    });
  });

  document.querySelectorAll('[data-open-member-link-dialog]').forEach((button) => {
    button.addEventListener('click', () => openMemberLinkDialog(button.dataset.openMemberLinkDialog || '', button.dataset.memberLinkValue || ''));
  });

  document.querySelectorAll('[data-open-roster-notes]').forEach((button) => {
    button.addEventListener('click', () => openRosterNotesDialog(button.dataset.openRosterNotes || ''));
  });

  wireRosterNotesDialog();

  const clearButton = document.querySelector('#clearRosterFiltersButton');
  if (clearButton) {
    clearButton.addEventListener('click', () => {
      rosterSearchText = '';
      rosterSelectedRankNames.clear();
      rosterSelectedLinkStatuses.clear();
      rosterSortColumn = '';
      rosterSortDirection = '';
      rosterSearchActiveIndex = -1;
      renderGuildSyncTabLayout();
    });
  }

  wireRosterHistoryDialog();
}


function handleRosterSearchKeydown(event) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Enter') {
    return;
  }

  if (event.key === 'Enter') {
    event.preventDefault();
    return;
  }

  const visibleRows = Array.from(document.querySelectorAll('.eso-roster-row[data-roster-row-index]'));

  if (visibleRows.length === 0) {
    rosterSearchActiveIndex = -1;
    return;
  }

  event.preventDefault();

  if (event.key === 'ArrowDown') {
    rosterSearchActiveIndex = rosterSearchActiveIndex < 0
      ? 0
      : Math.min(rosterSearchActiveIndex + 1, visibleRows.length - 1);
  } else if (event.key === 'ArrowUp') {
    rosterSearchActiveIndex = rosterSearchActiveIndex < 0
      ? visibleRows.length - 1
      : Math.max(rosterSearchActiveIndex - 1, 0);
  }

  visibleRows.forEach((row, index) => {
    row.classList.toggle('roster-search-active-row', index === rosterSearchActiveIndex);
  });

  const activeRow = visibleRows[rosterSearchActiveIndex];
  if (activeRow && typeof activeRow.scrollIntoView === 'function') {
    activeRow.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

function wireRosterHistoryDialog() {
  esoAccountRename.wire(document);
  const closeButton = document.querySelector('#closeRosterHistoryButton');
  if (closeButton) {
    closeButton.addEventListener('click', () => {
      rosterHistoryDialogOpen = false;
      esoAccountRename.reset();
      renderGuildSyncTabLayout();
    });
  }

  const searchInput = document.querySelector('#rosterHistorySearchInput');
  if (searchInput) {
    searchInput.addEventListener('input', (event) => {
      rosterHistorySearchText = event.target.value || '';
      rosterHistoryActiveMatchIndex = -1;

      if (!rosterHistorySearchText.trim()) {
        clearTimeout(rosterHistorySearchTimer);
        rosterHistoryError = '';
        rosterHistoryMatches = [];
        rosterHistorySelectedAccount = '';
        esoAccountRename.reset();
        rosterHistoryApplications = [];
        rosterHistoryApplicationsLoaded = false;
        rosterHistoryEvents = [];
        rosterHistoryLoading = false;
        renderGuildSyncTabLayout();
        focusInputById('rosterHistorySearchInput');
        return;
      }

      clearTimeout(rosterHistorySearchTimer);
      rosterHistorySearchTimer = setTimeout(() => {
        searchRosterRankHistory({ auto: true, keepFocus: true });
      }, 250);
    });

    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (rosterHistoryMatches.length === 0) {
          return;
        }

        event.preventDefault();
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        const currentIndex = rosterHistoryActiveMatchIndex < 0 ? 0 : rosterHistoryActiveMatchIndex;
        rosterHistoryActiveMatchIndex = (currentIndex + direction + rosterHistoryMatches.length) % rosterHistoryMatches.length;
        renderGuildSyncTabLayout();
        focusInputById('rosterHistorySearchInput');
        return;
      }

      if (event.key !== 'Enter') {
        return;
      }

      event.preventDefault();
      const selectedMatch = rosterHistoryMatches[rosterHistoryActiveMatchIndex >= 0 ? rosterHistoryActiveMatchIndex : 0];
      if (selectedMatch?.account_name) {
        loadRosterStreamHistory(selectedMatch.account_name);
      }
    });
  }

  document.querySelectorAll('[data-roster-history-account]').forEach((button) => {
    button.addEventListener('click', () => {
      loadRosterStreamHistory(button.dataset.rosterHistoryAccount || '');
    });
  });
}

function wireDiscordHistoryDialog() {
  const closeButton = document.querySelector('#closeDiscordHistoryButton');
  if (closeButton) {
    closeButton.addEventListener('click', () => {
      discordHistoryLoadGeneration++;
    discordHistoryDialogOpen = false;
      renderGuildSyncTabLayout();
    });
  }

  const searchInput = document.querySelector('#discordHistorySearchInput');
  if (searchInput) {
    searchInput.addEventListener('input', (event) => {
      discordHistorySearchText = event.target.value || '';
      discordHistoryActiveMatchIndex = -1;
      discordHistorySearchGeneration += 1;
      const searchGeneration = discordHistorySearchGeneration;

      clearTimeout(discordHistorySearchTimer);

      if (!discordHistorySearchText.trim()) {
        discordHistoryError = '';
        discordHistoryMatches = [];
        discordHistorySelectedID = '';
        discordHistorySelectedName = '';
        discordHistoryEvents = [];
        discordHistoryLoading = false;
        renderGuildSyncTabLayout();
        focusInputById('discordHistorySearchInput');
        return;
      }

      discordHistorySearchTimer = setTimeout(() => {
        searchDiscordMemberHistory({ auto: true, keepFocus: true, generation: searchGeneration });
      }, DISCORD_HISTORY_SEARCH_DEBOUNCE_MS);
    });

    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (discordHistoryMatches.length === 0) {
          return;
        }

        event.preventDefault();
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        const currentIndex = discordHistoryActiveMatchIndex < 0 ? 0 : discordHistoryActiveMatchIndex;
        discordHistoryActiveMatchIndex = (currentIndex + direction + discordHistoryMatches.length) % discordHistoryMatches.length;
        renderGuildSyncTabLayout();
        focusInputById('discordHistorySearchInput');
        return;
      }

      if (event.key !== 'Enter') {
        return;
      }

      event.preventDefault();
      const selectedMatch = discordHistoryMatches[discordHistoryActiveMatchIndex >= 0 ? discordHistoryActiveMatchIndex : 0];
      if (selectedMatch?.discord_id) {
        loadDiscordMemberHistory(selectedMatch.discord_id, getDiscordHistoryDisplayName(selectedMatch));
      }
    });
  }

  document.querySelectorAll('[data-discord-history-id]').forEach((button) => {
    button.addEventListener('click', () => {
      loadDiscordMemberHistory(button.dataset.discordHistoryId || '', button.dataset.discordHistoryName || '');
    });
  });
}

async function searchDiscordMemberHistory(options = {}) {
  const requestGeneration = Number.isInteger(options.generation)
    ? options.generation
    : ++discordHistorySearchGeneration;
  const query = discordHistorySearchText.trim();

  if (requestGeneration !== discordHistorySearchGeneration) {
    return;
  }

  if (!query) {
    discordHistoryError = '';
    discordHistoryMatches = [];
    discordHistoryActiveMatchIndex = -1;
    discordHistorySelectedID = '';
    discordHistorySelectedName = '';
    discordHistoryEvents = [];
    discordHistoryLoading = false;
    renderGuildSyncTabLayout();
    if (options.keepFocus) {
      focusInputById('discordHistorySearchInput');
    }
    return;
  }

  discordHistoryLoading = true;
  discordHistoryError = '';
  discordHistoryMatches = [];
  discordHistoryActiveMatchIndex = -1;
  discordHistorySelectedID = '';
  discordHistorySelectedName = '';
  discordHistoryEvents = [];
  renderGuildSyncTabLayout();
  if (options.keepFocus) {
    focusInputById('discordHistorySearchInput');
  }

  try {
    const response = await emitSocketWithAck('guildsync:request-discord-member-history', { query }, 30000);

    if (requestGeneration !== discordHistorySearchGeneration || query !== discordHistorySearchText.trim()) {
      return;
    }

    if (!response?.ok) {
      throw new Error(response?.message || response?.error || 'Failed to search Discord member history.');
    }

    discordHistoryMatches = normalizeDiscordHistoryMatches(response.matches);
    discordHistoryActiveMatchIndex = discordHistoryMatches.length > 0 ? 0 : -1;
  } catch (error) {
    if (requestGeneration !== discordHistorySearchGeneration || query !== discordHistorySearchText.trim()) {
      return;
    }
    discordHistoryError = formatError(error);
  } finally {
    if (requestGeneration !== discordHistorySearchGeneration || query !== discordHistorySearchText.trim()) {
      return;
    }
    discordHistoryLoading = false;
    renderGuildSyncTabLayout();
    if (options.keepFocus) {
      focusInputById('discordHistorySearchInput');
    }
  }
}

function openRosterMemberHistory(accountName) {
  clearTimeout(rosterHistorySearchTimer);
  rosterHistorySearchGeneration++;
  const member = rosterMembers.find(item => item.account_name === accountName);
  rosterHistoryMatches = [{account_name: accountName, rank: member?.rank || ''}];
  rosterHistoryActiveMatchIndex = 0;
  rosterHistoryDialogOpen = true;
  return loadRosterStreamHistory(accountName, {focusHistory:true});
}

function openDiscordMemberHistory(discordID, displayName) {
  clearTimeout(discordHistorySearchTimer);
  discordHistorySearchGeneration++;
  const member = discordMembers.find(item => String(item.discord_id) === discordID);
  discordHistoryMatches = [{...member, discord_id: discordID, username: member?.username || displayName}];
  discordHistoryActiveMatchIndex = 0;
  discordHistoryDialogOpen = true;
  return loadDiscordMemberHistory(discordID, displayName, {focusHistory:true});
}

async function loadDiscordMemberHistory(discordID, displayName = '', options = {}) {
  const cleanDiscordID = String(discordID || '').trim();

  if (!cleanDiscordID) {
    return;
  }

  const generation = ++discordHistoryLoadGeneration;
  discordHistorySelectedID = cleanDiscordID;
  discordHistorySelectedName = String(displayName || cleanDiscordID).trim();
  discordHistorySearchText = discordHistorySelectedName;
  discordHistoryEvents = [];
  discordHistoryLoading = true;
  discordHistoryError = '';
  renderGuildSyncTabLayout();
  if (options.focusHistory) focusInputById('discordHistorySearchInput');

  try {
    const response = await emitSocketWithAck('guildsync:request-discord-member-history-events', { discord_id: cleanDiscordID }, 30000);

    if (generation !== discordHistoryLoadGeneration || discordHistorySelectedID !== cleanDiscordID) return;
    if (!response?.ok) {
      throw new Error(response?.message || response?.error || 'Failed to load Discord member history.');
    }

    discordHistoryEvents = normalizeDiscordHistoryEvents(response.events);
    discordHistoryMatches = discordHistoryMatches.map(match => match.discord_id === cleanDiscordID ? {...match, event_count:discordHistoryEvents.length} : match);
  } catch (error) {
    if (generation !== discordHistoryLoadGeneration || discordHistorySelectedID !== cleanDiscordID) return;

    discordHistoryError = formatError(error);
  } finally {
    if (generation !== discordHistoryLoadGeneration || discordHistorySelectedID !== cleanDiscordID) return;

    discordHistoryLoading = false;
    if (!options.keepLoading) {
      const focusId = options.focusHistory ? document.activeElement?.id || 'discordHistorySearchInput' : '';
      renderGuildSyncTabLayout();
      if (options.focusHistory && discordHistoryDialogOpen) focusInputById(focusId);
    }
  }
}

function normalizeDiscordHistoryMatches(matches) {
  return Array.isArray(matches)
    ? matches
      .filter((item) => item && typeof item === 'object')
      .map((item) => ({
        discord_id: String(item.discord_id || item.discordID || '').trim(),
        username: String(item.username || '').trim(),
        global_name: String(item.global_name || item.globalName || '').trim(),
        server_nickname: String(item.server_nickname || item.serverNickname || '').trim(),
        event_count: Number(item.event_count || item.eventCount || 0)
      }))
      .filter((item) => item.discord_id)
    : [];
}

function normalizeDiscordHistoryEvents(events) {
  return Array.isArray(events)
    ? events
      .filter((item) => item && typeof item === 'object')
      .map((item) => ({
        event_type: String(item.event_type || item.eventType || '').trim(),
        field_name: String(item.field_name || item.fieldName || '').trim(),
        old_value: String(item.old_value ?? item.oldValue ?? '').trim(),
        new_value: String(item.new_value ?? item.newValue ?? '').trim(),
        event_timestamp: item.event_timestamp ?? item.eventTimestamp ?? item.timestamp ?? '',
        event_datetime: item.event_datetime ?? item.eventDatetime ?? '',
        initiator: String(item.initiator ?? item.initiatorName ?? '').trim(),
        source: String(item.source || '').trim()
      }))
    : [];
}

async function searchRosterRankHistory(options = {}) {
  const generation = ++rosterHistorySearchGeneration;
  const query = rosterHistorySearchText.trim();

  if (!query) {
    rosterHistoryError = '';
    rosterHistoryMatches = [];
    rosterHistoryActiveMatchIndex = -1;
    rosterHistorySelectedAccount = '';
    esoAccountRename.reset();
    rosterHistoryApplications = [];
    rosterHistoryApplicationsLoaded = false;
    rosterHistoryEvents = [];
    rosterHistoryLoading = false;
    renderGuildSyncTabLayout();
    if (options.keepFocus) {
      focusInputById('rosterHistorySearchInput');
    }
    return;
  }

  rosterHistoryLoading = true;
  rosterHistoryError = '';
  rosterHistoryMatches = [];
  rosterHistoryActiveMatchIndex = -1;
  rosterHistorySelectedAccount = '';
  esoAccountRename.reset();
  rosterHistoryApplications = [];
  rosterHistoryApplicationsLoaded = false;
  rosterHistoryEvents = [];
  renderGuildSyncTabLayout();
  if (options.keepFocus) {
    focusInputById('rosterHistorySearchInput');
  }

  try {
    const response = await emitSocketWithAck('guildsync:request-roster-rank-history', { query }, 30000);

    if (generation !== rosterHistorySearchGeneration) return;
    if (!response?.ok) {
      throw new Error(response?.message || response?.error || 'Failed to search roster rank history.');
    }

    rosterHistoryMatches = normalizeRosterHistoryMatches(response.matches);
    rosterHistoryActiveMatchIndex = rosterHistoryMatches.length > 0 ? 0 : -1;
  } catch (error) {
    if (generation !== rosterHistorySearchGeneration) return;

    rosterHistoryError = formatError(error);
  } finally {
    if (generation !== rosterHistorySearchGeneration) return;

    rosterHistoryLoading = false;
    renderGuildSyncTabLayout();
    if (options.keepFocus) {
      focusInputById('rosterHistorySearchInput');
    }
  }
}

async function loadRosterStreamHistory(accountName, options = {}) {
  const cleanAccountName = String(accountName || '').trim();

  if (!cleanAccountName) {
    return;
  }

  esoAccountRename.reset();
  const generation = ++rosterHistoryLoadGeneration;
  rosterHistorySelectedAccount = cleanAccountName;
  rosterHistoryApplications = [];
  rosterHistoryApplicationsLoaded = false;
  rosterHistorySearchText = cleanAccountName;
  rosterHistoryEvents = [];
  rosterHistoryLoading = true;
  rosterHistoryError = '';
  renderGuildSyncTabLayout();
  if (options.focusHistory) focusInputById('rosterHistorySearchInput');

  try {
    const [response,applications] = await Promise.all([
      emitSocketWithAck('guildsync:request-roster-stream-history', { account_name: cleanAccountName }, 30000),
      emitSocketWithAck('guildsync:request-application-history', { account_name: cleanAccountName }, 30000).catch(() => null)
    ]);
    if (generation !== rosterHistoryLoadGeneration || rosterHistorySelectedAccount !== cleanAccountName) return;
    rosterHistoryApplicationsLoaded = !!applications?.ok;
    rosterHistoryApplications = applications?.ok && Array.isArray(applications.records) ? applications.records : [];

    if (!response?.ok) {
      throw new Error(response?.message || response?.error || 'Failed to load roster stream history.');
    }

    rosterHistoryEvents = normalizeRosterHistoryEvents(response.events);
  } catch (error) {
    if (generation !== rosterHistoryLoadGeneration || rosterHistorySelectedAccount !== cleanAccountName) return;
    rosterHistoryError = formatError(error);
  } finally {
    if (generation !== rosterHistoryLoadGeneration || rosterHistorySelectedAccount !== cleanAccountName) return;
    rosterHistoryLoading = false;
    if (!options.keepLoading) {
      const focusId = options.focusHistory ? document.activeElement?.id || 'rosterHistorySearchInput' : '';
      renderGuildSyncTabLayout();
      if (options.focusHistory && rosterHistoryDialogOpen) focusInputById(focusId);
    }
  }
}

function normalizeRosterHistoryMatches(matches) {
  return Array.isArray(matches)
    ? matches
      .filter((item) => item && typeof item === 'object')
      .map((item) => ({
        account_name: String(item.account_name || item.accountName || '').trim(),
        rank: String(item.rank || item.rankName || '').trim()
      }))
    : [];
}

function normalizeRosterHistoryEvents(events) {
  return Array.isArray(events)
    ? events
      .filter((item) => item && typeof item === 'object')
      .map((item) => ({
        event_type: String(item.event_type || item.eventType || '').trim(),
        rank: String(item.rank || item.rankName || '').trim(),
        timestamp: item.timestamp ?? item.timestampS ?? '',
        officer: String(item.officer || '').trim(),
        officer_original: String(item.officer_original || '').trim(),
        details: String(item.details || '').trim(),
        account_name_original: String(item.account_name_original || '').trim()
      }))
    : [];
}

function normalizeRosterMembers(members) {
  return Array.isArray(members)
    ? members
      .filter((member) => member && typeof member === 'object')
      .map((member) => ({
        account_name: String(member.account_name || member.accountName || '').trim(),
        rank: String(member.rank || member.rankName || '').trim(),
        joined: member.joined ?? '',
        discord_opt_out: Boolean(Number(member.discord_opt_out)),
        reminder_exported_at: member.reminder_exported_at || null,
        reminder_sent_at: member.reminder_sent_at || null,
        aliases: Array.isArray(member.aliases)?member.aliases.map(String):[],
        note_count: Number(member.note_count ?? member.noteCount ?? 0) || 0
      }))
      .sort((left, right) => left.account_name.localeCompare(right.account_name))
    : [];
}

function formatRosterRefreshDate(value) {
  if (!value) {
    return 'Never';
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  return date.toLocaleString();
}

function formatRosterJoinedDate(value) {
  const numeric = Number(value);
  if (!numeric) {
    return '';
  }

  return new Date(numeric * 1000).toLocaleDateString();
}

function formatRosterHistoryTimestamp(value) {
  const numeric = Number(value);
  if (!numeric) {
    return '';
  }

  return new Date(numeric * 1000).toLocaleString();
}

async function handleRosterDataUpdated(payload = {}) {
  if (desktopSupport.blocked) return;
  const members = normalizeRosterMembers(payload.members);
  rosterMembers = members;
  rosterLastRefreshValue = payload.last_refresh || new Date().toISOString();
  rosterServerRefreshValue = rosterLastRefreshValue;

  updateRosterDataView();

  addSystemMessage('roster-data-updated', `Roster data updated. Loaded ${rosterMembers.length} member record${rosterMembers.length === 1 ? '' : 's'}.`, {
    ttlMs: TRANSIENT_MESSAGE_TTL_MS
  });
}

async function refreshRosterDataFromBackend(options = {}) {
  if (!socket?.connected) {
    return;
  }

  rosterDataLoading = true;
  updateRosterDataView();

  try {
    const response = await emitSocketWithAck('guildsync:request-roster-data', {}, 30000);

    if (!response?.ok) {
      throw new Error(response?.message || response?.error || 'Failed to retrieve roster data.');
    }

    rosterMembers = normalizeRosterMembers(response.members);
    rosterLastRefreshValue = response.last_refresh || rosterLastRefreshValue;
    rosterServerRefreshValue = response.last_refresh || rosterLastRefreshValue || null;

    if (!options.silent) {
      addSystemMessage('roster-data-loaded', `Loaded ${rosterMembers.length} roster member${rosterMembers.length === 1 ? '' : 's'}.`, {
        ttlMs: TRANSIENT_MESSAGE_TTL_MS
      });
    }
  } catch (error) {
    addSystemMessage('roster-data-error', formatError(error), {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
  } finally {
    rosterDataLoading = Boolean(options.deferPendingRefresh);
    updateRosterDataView();
    if (!options.deferPendingRefresh) refreshPendingTabData('eso-members');
  }
}

async function collectAndSendGuildSyncRosterData(payload = {}) {
  const nativeGeneration=sessionGeneration;
  if(userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;
  if (!canIngestGuildSyncData()) {
    return;
  }

  if (!socket?.connected) {
    addSystemMessage('roster-data-pending', 'Roster SavedVariables changed, but GuildSync websocket is not connected yet. The file was not cleared.', {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
    return;
  }

  rosterDataLoading = true;
  updateRosterDataView();

  try {
    const result = await CollectGuildSyncRosterData(payload);
    if(nativeGeneration!==sessionGeneration || userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;

    if (!result?.ok) {
      addSystemMessage('roster-data-pending', result?.message || 'Roster SavedVariables changed, but no roster data was sent yet.', {
        ttlMs: TRANSIENT_MESSAGE_TTL_MS
      });
      return;
    }

    const rosterPayload = {
      local_upload_id: createLocalRosterUploadId(),
      authenticated_username: getDisplayName(),
      authenticated_discord_user_id: guildSyncSession?.user?.discord_user_id || '',
      source: 'guildsync-frontend-client',
      file_name: result.fileName || payload.fileName || '',
      file_path: result.filePath || payload.filePath || '',
      collected_at: new Date().toISOString(),
      data: result.data || {}
    };

    try {
      await sendQueuedGuildSyncRosterUpload(rosterPayload);
    } catch (sendError) {
      enqueuePendingGuildSyncRosterUpload(rosterPayload);
      throw sendError;
    }

    await refreshRosterDataFromBackend({ silent: true, deferPendingRefresh: true });
  } catch (error) {
    addSystemMessage('roster-data-error', formatError(error), {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
  } finally {
    rosterDataLoading = false;
    updateRosterDataView();
    refreshPendingTabData('eso-members');
  }
}

function createLocalRosterUploadId() {
  return `roster-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function loadPendingGuildSyncRosterUploads() {
  try {
    const raw = window.localStorage.getItem(PENDING_ROSTER_UPLOADS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item === 'object') : [];
  } catch {
    return [];
  }
}

function savePendingGuildSyncRosterUploads(queue) {
  window.localStorage.setItem(PENDING_ROSTER_UPLOADS_STORAGE_KEY, JSON.stringify(Array.isArray(queue) ? queue : []));
}

function enqueuePendingGuildSyncRosterUpload(payload) {
  const uploadId = String(payload?.local_upload_id || createLocalRosterUploadId());
  const queue = loadPendingGuildSyncRosterUploads().filter((item) => item?.local_upload_id !== uploadId);

  queue.push({
    ...payload,
    local_upload_id: uploadId,
    pending_saved_at: new Date().toISOString()
  });

  savePendingGuildSyncRosterUploads(queue);

  addSystemMessage('roster-data-pending', 'Roster data is queued and will retry after GuildSync reconnects.', {
    ttlMs: TRANSIENT_MESSAGE_TTL_MS
  });
}

function removePendingGuildSyncRosterUpload(uploadId) {
  const queue = loadPendingGuildSyncRosterUploads().filter((item) => item?.local_upload_id !== uploadId);
  savePendingGuildSyncRosterUploads(queue);
}

async function processPendingGuildSyncRosterUploads() {
  const nativeGeneration=sessionGeneration;
  if(userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;
  if (rosterUploadQueueProcessing || !socket?.connected || !canIngestGuildSyncData()) {
    return;
  }

  const queue = loadPendingGuildSyncRosterUploads();
  if (queue.length === 0) {
    return;
  }

  rosterUploadQueueProcessing = true;

  try {
    for (const pendingPayload of queue) {
      if (!socket?.connected || !canIngestGuildSyncData()) {
        return;
      }

      await sendQueuedGuildSyncRosterUpload(pendingPayload);
      removePendingGuildSyncRosterUpload(pendingPayload.local_upload_id);
    }
  } catch (error) {
    addSystemMessage('roster-data-pending-error', `Pending roster upload retry failed: ${formatError(error)}`, {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
  } finally {
    rosterUploadQueueProcessing = false;
  }
}

async function sendQueuedGuildSyncRosterUpload(rosterPayload) {
  const nativeGeneration=sessionGeneration;
  if(userSwitchTransition || guildSyncSession.user?.user_switch?.active)throw new Error("Native uploads are paused while switching accounts.");
  if (!socket?.connected) {
    throw new Error('GuildSync websocket is not connected. Roster data was not cleared.');
  }

  const response = await emitSocketWithAck('guildsync:sending-roster-data', rosterPayload, 30000);

  if (!response?.ok) {
    throw new Error(response?.message || response?.error || 'Backend rejected the roster data payload. Roster data was not cleared.');
  }

  if(nativeGeneration!==sessionGeneration || userSwitchTransition || guildSyncSession.user?.user_switch?.active)throw new Error("Account session changed before native commit.");
  const commitResult = await CommitGuildSyncRosterData(
    rosterPayload.file_path || '',
    rosterPayload.file_name || ''
  );

  if (!commitResult?.ok) {
    throw new Error(commitResult?.message || 'Backend confirmed roster data, but the SavedVariables file could not be cleared.');
  }

  addSystemMessage('roster-data-sent', response.message || 'Roster data sent to GuildSync backend.', {
    ttlMs: TRANSIENT_MESSAGE_TTL_MS
  });

  return response;
}


async function collectAndSendGuildSyncApplicationsData(payload = {}) {
  const nativeGeneration=sessionGeneration;
  if(userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;
  if (!canIngestGuildSyncData()) {
    return;
  }

  if (!socket?.connected) {
    addSystemMessage('applications-data-pending', 'Applications SavedVariables changed, but GuildSync websocket is not connected yet. The file was not cleared.', {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
    return;
  }

  try {
    const result = await CollectGuildSyncApplicationsData(payload);
    if(nativeGeneration!==sessionGeneration || userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;

    if (!result?.ok) {
      addSystemMessage('applications-data-info', result?.message || 'No application records were found to process.', {
        ttlMs: TRANSIENT_MESSAGE_TTL_MS
      });
      return;
    }

    const collectedRecords = Array.isArray(result?.data?.records)
      ? result.data.records
      : [];

    if (collectedRecords.length === 0) {
      addSystemMessage('applications-data-info', `No application records were found in ${result.fileName || 'GuildSyncApplications.lua'}. Nothing was uploaded.`, {
        ttlMs: TRANSIENT_MESSAGE_TTL_MS
      });
      return;
    }

    const applicationsPayload = {
      local_upload_id: createLocalApplicationsUploadId(),
      authenticated_username: getDisplayName(),
      authenticated_discord_user_id: guildSyncSession?.user?.discord_user_id || '',
      source: 'guildsync-frontend-client',
      file_name: result.fileName || payload.fileName || '',
      file_path: result.filePath || payload.filePath || '',
      collected_at: new Date().toISOString(),
      data: result.data || {}
    };

    try {
      await sendQueuedGuildSyncApplicationsUpload(applicationsPayload);
    } catch (sendError) {
      enqueuePendingGuildSyncApplicationsUpload(applicationsPayload);
      throw sendError;
    }
  } catch (error) {
    addSystemMessage('applications-data-error', formatError(error), {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
  }
}

function createLocalApplicationsUploadId() {
  return `applications-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function loadPendingGuildSyncApplicationsUploads() {
  try {
    const raw = window.localStorage.getItem(PENDING_APPLICATIONS_UPLOADS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item === 'object') : [];
  } catch {
    return [];
  }
}

function savePendingGuildSyncApplicationsUploads(queue) {
  window.localStorage.setItem(PENDING_APPLICATIONS_UPLOADS_STORAGE_KEY, JSON.stringify(Array.isArray(queue) ? queue : []));
}

function enqueuePendingGuildSyncApplicationsUpload(payload) {
  const uploadId = String(payload?.local_upload_id || createLocalApplicationsUploadId());
  const queue = loadPendingGuildSyncApplicationsUploads().filter((item) => item?.local_upload_id !== uploadId);

  queue.push({
    ...payload,
    local_upload_id: uploadId,
    pending_saved_at: new Date().toISOString()
  });

  savePendingGuildSyncApplicationsUploads(queue);

  addSystemMessage('applications-data-pending', 'Application data is queued and will retry after GuildSync reconnects.', {
    ttlMs: TRANSIENT_MESSAGE_TTL_MS
  });
}

function removePendingGuildSyncApplicationsUpload(uploadId) {
  const queue = loadPendingGuildSyncApplicationsUploads().filter((item) => item?.local_upload_id !== uploadId);
  savePendingGuildSyncApplicationsUploads(queue);
}

async function processPendingGuildSyncApplicationsUploads() {
  const nativeGeneration=sessionGeneration;
  if(userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;
  if (applicationsUploadQueueProcessing || !socket?.connected || !canIngestGuildSyncData()) {
    return;
  }

  const queue = loadPendingGuildSyncApplicationsUploads();
  if (queue.length === 0) {
    return;
  }

  applicationsUploadQueueProcessing = true;

  try {
    for (const pendingPayload of queue) {
      if (!socket?.connected || !canIngestGuildSyncData()) {
        return;
      }

      await sendQueuedGuildSyncApplicationsUpload(pendingPayload);
      removePendingGuildSyncApplicationsUpload(pendingPayload.local_upload_id);
    }
  } catch (error) {
    addSystemMessage('applications-data-pending-error', `Pending application upload retry failed: ${formatError(error)}`, {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
  } finally {
    applicationsUploadQueueProcessing = false;
  }
}

async function sendQueuedGuildSyncApplicationsUpload(applicationsPayload) {
  const nativeGeneration=sessionGeneration;
  if(userSwitchTransition || guildSyncSession.user?.user_switch?.active)throw new Error("Native uploads are paused while switching accounts.");
  if (!socket?.connected) {
    throw new Error('GuildSync websocket is not connected. Application data was not cleared.');
  }

  const records = Array.isArray(applicationsPayload?.data?.records)
    ? applicationsPayload.data.records
    : [];

  if (records.length === 0) {
    addSystemMessage('applications-data-info', 'No application records were found to process. Nothing was uploaded.', {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
    return { ok: true, sent_count: 0, skipped_empty: true };
  }

  let sentCount = 0;

  for (const record of records) {
    const response = await emitSocketWithAck('guildsync:eso-guild-application-message', {
      ...applicationsPayload,
      record,
      recordKey: record?.recordKey || '',
      message: formatGuildSyncApplicationDiscordMessage(record)
    }, 30000);

    if (!response?.ok) {
      throw new Error(response?.message || response?.error || 'Backend rejected the application data payload. Application data was not cleared.');
    }

    sentCount += 1;
  }

  if(nativeGeneration!==sessionGeneration || userSwitchTransition || guildSyncSession.user?.user_switch?.active)throw new Error("Account session changed before native commit.");
  const commitResult = await CommitGuildSyncApplicationsData(
    applicationsPayload.file_path || '',
    applicationsPayload.file_name || '',
    applicationsPayload.data?.snapshot_hash || ''
  );

  if (!commitResult?.ok && !commitResult?.data?.cleanup_deferred) {
    throw new Error(commitResult?.message || 'Backend confirmed application data, but the SavedVariables file could not be cleared.');
  }

  if (commitResult?.data?.cleanup_deferred) {
    setTimeout(() => collectAndSendGuildSyncApplicationsData({
      filePath: applicationsPayload.file_path || '',
      fileName: applicationsPayload.file_name || ''
    }), 0);
  }

  addSystemMessage('applications-data-sent', `Sent ${sentCount} application record${sentCount === 1 ? '' : 's'} to GuildSync backend.`, {
    ttlMs: TRANSIENT_MESSAGE_TTL_MS
  });

  return { ok: true, sent_count: sentCount };
}

function formatGuildSyncApplicationDiscordMessage(record = {}) {
  const timestamp = Math.floor(Number(record.capturedAt || Math.floor(Date.now() / 1000)));
  const officer = String(record.officerAccount || 'Unknown officer').trim() || 'Unknown officer';
  const action = String(record.action || 'processed').trim() || 'processed';
  const applicant = String(record.applicantAccount || record.recordKey || 'Unknown applicant').trim() || 'Unknown applicant';
  const applicationText = String(record.applicationText || '_No application text captured._');
  const extraFields = Object.entries(record)
    .filter(([key]) => !['recordKey', 'capturedAt', 'officerAccount', 'applicantAccount', 'action', 'applicationText'].includes(key))
    .map(([key, value]) => `**${key}:** ${formatApplicationRecordValue(value)}`);

  return [
    `📝 <t:${timestamp}:F>`,
    `**${officer}** ${action} an application from **${applicant}**.`,
    '',
    '**Application text:**',
    '```',
    applicationText.slice(0, 1500),
    '```',
    extraFields.length > 0 ? '' : null,
    extraFields.length > 0 ? '**Full captured record fields:**' : null,
    ...extraFields
  ].filter((line) => line !== null).join('\n');
}

function formatApplicationRecordValue(value) {
  if (value === null || value === undefined) {
    return '';
  }

  if (typeof value === 'object') {
    try {
      return `\`${JSON.stringify(value).slice(0, 900)}\``;
    } catch {
      return String(value);
    }
  }

  return String(value).slice(0, 900);
}

async function handleGuildSyncApplicationsSavedVarsModified(payload = {}) {
  await collectAndSendGuildSyncApplicationsData(payload);
}

function renderBankDepositsPanel() {
  if (!isBankingOtherVisible() && bankingActiveSection === 'other') bankingActiveSection = 'biweekly';
  const rows = getBankingRowsForSection(bankingActiveSection);
  const totals = getBankingTotals(rows, bankingActiveSection);
  const showTicketColumn = bankingActiveSection !== 'other';
  const showBonusColumns = showTicketColumn && isBankingRaffleBonusEnabled(bankingActiveSection);

  return `
    <div class="guildsync-tab-panel bank-deposits-panel" data-active-tab="more">
      <div class="discord-data-header bank-deposits-header">
        <div>
          <h2 class="discord-data-title">Bank Deposits / Raffle Tickets</h2>
          <p class="discord-data-subtitle">View guild bank deposits and raffle ticket allocations by raffle period.</p>
        </div>
        <div class="discord-data-actions">
          <button id="openBankingHistoryButton" class="refresh-discord-button banking-history-button" type="button" ${isAuthenticatedSession() ? '' : 'disabled title="Login required to lookup banking history."'}>
            <span aria-hidden="true">⌕</span>
            <span>Lookup Banking History</span>
          </button>
          <button ${canEditGuildSyncData() ? '' : 'hidden disabled'} id="openManualBiweeklyTicketButton" class="bank-export-button" type="button" ${isAuthenticatedSession() ? '' : 'disabled title="Login required to add manual entries."'}>
            <span aria-hidden="true">＋</span>
            <span>Add Manual Entry</span>
          </button>
          ${renderDepositMailCheckoutButton()}
          <button class="bank-export-button" type="button" data-bank-export-section="biweekly">
            <span aria-hidden="true">▦</span>
            <span>Export Bi-Weekly</span>
          </button>
          <button class="bank-export-button" type="button" data-bank-export-section="monthly">
            <span aria-hidden="true">▦</span>
            <span>Export 50/50</span>
          </button>
          <span class="discord-last-refresh">Last Refresh: ${escapeHtml(formatDiscordRefreshDate(bankingLastRefreshValue))}</span>
          <button id="refreshBankingDataButton" class="refresh-discord-button" type="button" ${bankingDataLoading || !isAuthenticatedSession() ? 'disabled' : ''} ${isAuthenticatedSession() ? '' : 'title="Login required to send banking file updates. Existing banking data still loads automatically."'}>
            <span class="refresh-discord-icon" aria-hidden="true">↻</span>
            <span>${bankingDataLoading ? 'Refreshing...' : 'Refresh Deposits'}</span>
          </button>
        </div>
      </div>

      <div class="bank-deposits-body">
        <div class="bank-section-cards" role="tablist" aria-label="Bank deposit sections">
          ${renderBankSectionCard('biweekly', '▣', 'Bi-Weekly', 'Two-week raffle ticket deposits')}
          ${renderBankSectionCard('monthly', '🎟', '50/50', 'Four-week 50/50 ticket deposits')}
          ${isBankingOtherVisible() ? renderBankSectionCard('other', '?', 'Other', 'All other deposits') : ''}
        </div>

        ${renderBankingRafflePeriodControls(bankingActiveSection)}

        <div class="bank-deposit-table-shell">
          <table class="bank-deposit-table${showTicketColumn ? '' : ' bank-deposit-table-no-tickets'}">
            <thead>
              <tr>
                <th>Event ID</th>
                <th>Date / Time (Local)</th>
                <th>Depositor</th>
                <th>Amount Deposited</th>
                ${showTicketColumn ? `<th>Purchased</th>${showBonusColumns ? '<th>Bonus %</th><th>Bonus Tickets</th>' : ''}<th>Total Tickets</th>` : ''}
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${rows.length > 0 ? rows.map((entry) => renderBankDepositRow(entry, showTicketColumn, showBonusColumns)).join('') : renderEmptyBankDepositRow(showTicketColumn, showBonusColumns)}
            </tbody>
          </table>
        </div>

        <div class="bank-deposits-summary-row">
          <div>Total Deposits: <strong>${escapeHtml(formatGoldAmount(totals.amount))}</strong> <span aria-hidden="true">🪙</span></div>
          ${bankingActiveSection === 'monthly' ? `<div>Raffle Pot: <strong>${escapeHtml(formatGoldAmount(Math.floor(totals.amount / 2)))}</strong> <span aria-hidden="true">🪙</span></div>` : ''}
          ${bankingActiveSection === 'biweekly' ? `<div>Raffle Pot: <strong>${escapeHtml(formatGoldAmount(getRoundedBiweeklyRafflePot(totals.amount)))}</strong> <span aria-hidden="true">🪙</span></div>` : ''}
          ${bankingActiveSection === 'biweekly' ? `<div>Draws: <strong>${escapeHtml(String(getBiweeklyDrawCount(totals.amount)))}</strong></div>` : ''}
          ${showTicketColumn ? `<div>Purchased: <strong>${escapeHtml(formatTicketAmount(totals.purchased))}</strong></div>${showBonusColumns ? `<div>Bonus: <strong>${escapeHtml(formatTicketAmount(totals.bonus))}</strong></div>` : ''}<div>Total Tickets: <strong>${escapeHtml(formatTicketAmount(totals.tickets))}</strong> <span aria-hidden="true">🎟</span></div><div title="Deposits that bought at least one ticket">Entries: <strong>${escapeHtml(String(totals.entries))}</strong></div>` : ''}
        </div>
      </div>
      ${bankingExportGridOpen ? renderBankingExportGrid(getBankingRowsForSection(bankingExportSection)) : ''}
    </div>
  `;
}

function renderBankingHistoryDialog() {
  return `
    <div class="roster-history-overlay member-history-navigation-overlay" role="dialog" aria-labelledby="bankingHistoryTitle">
      <div class="roster-history-dialog banking-history-dialog">
        <div class="roster-history-header banking-history-header">
          <div>
            <h3 id="bankingHistoryTitle">Banking History Lookup</h3>
            <p>Search prior banking records for a guild member.</p>
          </div>
        </div>

        <div class="banking-history-search-block">
          <label class="manual-ticket-field banking-history-search-field">
            <span>Search Member</span>
            <input id="bankingHistorySearchInput" class="discord-search-input roster-history-search-input" type="search" autocomplete="off" placeholder="Start typing part of an account name..." value="${escapeAttribute(bankingHistorySearchText)}" />
          </label>
          ${renderBankingHistoryMatches()}
        </div>

        ${bankingHistoryError ? `<div class="discord-data-error">${escapeHtml(bankingHistoryError)}</div>` : ''}

        <div class="banking-history-results">
          <div class="roster-history-section-title">Banking History${bankingHistorySelectedAccount ? `: ${escapeHtml(bankingHistorySelectedAccount)}` : ''}${bankingHistorySelectedAccount ? `<span class="banking-history-count">${escapeHtml(String(bankingHistoryRecords.length))} record${bankingHistoryRecords.length === 1 ? '' : 's'} found</span>` : ''}</div>
          ${renderBankingHistoryRecords()}
        </div>
      </div>
    </div>
  `;
}

function renderBankingHistoryMatches() {
  if (!bankingHistorySearchText.trim()) {
    return '';
  }

  if (bankingHistoryLoading && bankingHistoryMatches.length === 0 && !bankingHistorySelectedAccount) {
    return '<div class="banking-history-autocomplete"><div class="banking-history-autocomplete-empty">Searching...</div></div>';
  }

  if (bankingHistoryMatches.length === 0 && !bankingHistorySelectedAccount) {
    return '<div class="banking-history-autocomplete"><div class="banking-history-autocomplete-empty">No matching banking names found.</div></div>';
  }

  if (bankingHistoryMatches.length === 0) {
    return '';
  }

  return `
    <div class="banking-history-autocomplete" role="listbox" aria-label="Banking history matches">
      ${bankingHistoryMatches.map((match, index) => `
        <button class="banking-history-autocomplete-option${index === bankingHistoryActiveMatchIndex ? ' is-selected' : ''}" type="button" data-banking-history-account="${escapeAttribute(match.account_name)}">
          <span>${escapeHtml(match.account_name)}</span>
          <small>${escapeHtml(String(Number(match.record_count || match.recordCount || 0) || 0))} record${Number(match.record_count || match.recordCount || 0) === 1 ? '' : 's'}</small>
        </button>
      `).join('')}
    </div>
  `;
}

function renderBankingHistoryRecords() {
  const showBonusColumns = bankingHistoryRecords.some((record) => record.bonus_enabled);
  if (!bankingHistorySelectedAccount) {
    return '<div class="roster-history-muted">Choose a matching account to see banking history.</div>';
  }

  if (bankingHistoryLoading && bankingHistoryRecords.length === 0) {
    return '<div class="roster-history-muted">Loading banking history...</div>';
  }

  if (bankingHistoryRecords.length === 0) {
    return '<div class="roster-history-muted">No banking history found for this account.</div>';
  }

  return `
    <div class="roster-history-event-table-shell banking-history-table-shell">
      <table class="banking-history-table">
        <thead>
          <tr>
            <th class="banking-history-date-column">Date / Time (Local)</th>
            <th>Type</th>
            <th style="text-align:right;">Amount</th>
            <th style="text-align:right;">Purchased</th>
            ${showBonusColumns ? '<th style="text-align:right;">Bonus %</th><th style="text-align:right;">Bonus Tickets</th>' : ''}
            <th style="text-align:right;">Total Tickets</th>
            <th class="banking-history-notes-column">Notes</th>
          </tr>
        </thead>
        <tbody>
          ${bankingHistoryRecords.map((record) => `
            <tr>
              <td>${escapeHtml(formatBankingHistoryTimestamp(record.event_timestamp ?? record.eventTimestamp ?? record.time ?? ''))}</td>
              <td>${escapeHtml(formatBankingHistoryType(record.transaction_type || record.type || ''))}</td>
              <td style="text-align:right;">${escapeHtml(formatBankingHistoryAmount(record.deposit_amount ?? record.depositAmount ?? record.amount))} 🪙</td>
              <td style="text-align:right;">${escapeHtml(formatBankingHistoryTickets(record.purchased_tickets))}</td>
              ${showBonusColumns ? `<td style="text-align:right;">${record.bonus_enabled ? `${escapeHtml(formatTicketAmount(record.bonus_percent))}%` : ''}</td><td style="text-align:right;">${record.bonus_enabled ? escapeHtml(formatBankingHistoryTickets(record.bonus_tickets)) : ''}</td>` : ''}
              <td style="text-align:right;">${escapeHtml(formatBankingHistoryTickets(record.total_tickets))}</td>
              <td class="banking-history-note-cell">${escapeHtml(record.note || '')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderBankingExportGrid(rows) {
  const showBonusColumns = isBankingRaffleBonusEnabled(bankingExportSection);
  return `
    <div class="bank-export-overlay" role="dialog" aria-modal="true" aria-label="Export bank deposits to spreadsheet">
      <div class="bank-export-dialog">
        <div class="bank-export-dialog-header">
          <div>
            <h3 class="bank-export-title">Export ${escapeHtml(getBankingSectionLabel(bankingExportSection))} Deposits</h3>
            <p class="bank-export-subtitle">Copy this grid and paste it directly into Google Sheets.</p>
          </div>
          <button id="closeBankingExportGridButton" class="roster-history-close modal-close-button bank-export-close-button" type="button" aria-label="Close export grid">×</button>
        </div>

        <div class="bank-export-toolbar">
          <button id="copyBankingExportGridButton" class="bank-export-copy-button" type="button" ${rows.length === 0 ? 'disabled' : ''}>Copy Grid</button>
          <span class="bank-export-count">${escapeHtml(String(rows.length))} row${rows.length === 1 ? '' : 's'}</span>
        </div>

        <div class="bank-export-grid-shell">
          <table id="bankingExportGrid" class="bank-export-grid">
            <thead>
              <tr>
                <th>Guildie Name</th>
                <th>Deposit Amount</th>
                <th>Purchased Tickets</th>
                ${showBonusColumns ? '<th>Bonus %</th><th>Bonus Tickets</th>' : ''}
                <th>Total Tickets</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              ${rows.length > 0 ? rows.map((entry) => renderBankingExportGridRow(entry)).join('') : renderEmptyBankingExportGridRow()}
            </tbody>
          </table>
        </div>

        <textarea id="bankingExportTsv" class="bank-export-tsv" readonly>${escapeHtml(getBankingExportTsv(rows))}</textarea>
      </div>
    </div>
  `;
}

function renderBankingExportGridRow(entry) {
  const showBonusColumns = isBankingRaffleBonusEnabled(bankingExportSection);
  return `
    <tr data-bank-event-id="${escapeAttribute(entry.eventId || '')}">
      <td>${escapeHtml(entry.displayName || '')}</td>
      <td>${escapeHtml(String(getBankingTotalDepositAmount(entry, bankingExportSection)))}</td>
      <td>${escapeHtml(String(entry.purchasedTickets))}</td>
      ${showBonusColumns ? `<td>${escapeHtml(String(entry.bonusPercent))}%</td><td>${escapeHtml(String(entry.bonusTickets))}</td>` : ''}
      <td>${escapeHtml(String(entry.totalTickets))}</td>
      <td>${escapeHtml(entry.note || '')}</td>
    </tr>
  `;
}

function renderEmptyBankingExportGridRow() {
  return `
    <tr>
      <td class="bank-empty-row" colspan="${isBankingRaffleBonusEnabled(bankingExportSection) ? 7 : 5}">No deposits to export for ${escapeHtml(getBankingSectionLabel(bankingExportSection))}.</td>
    </tr>
  `;
}

function renderBankingRafflePeriodControls(section) {
  if (section === 'other') {
    return `
      <div class="bank-raffle-period-strip">
        <div>
          <div class="bank-raffle-period-label">Other Deposits</div>
          <div class="bank-raffle-period-range">Other deposits are not assigned raffle tickets.</div>
        </div>
      </div>
    `;
  }

  const windowInfo = getBankingRaffleWindow(section);
  const offset = getBankingRafflePeriodOffset(section);
  const canMoveForward = offset < 0;

  return `
    <div class="bank-raffle-period-strip">
      <button class="bank-period-arrow" type="button" data-bank-period-move="previous" aria-label="Previous ${escapeAttribute(getBankingSectionLabel(section))} raffle period">‹</button>
      <div class="bank-raffle-period-content">
        <div class="bank-raffle-period-label">${escapeHtml(getBankingSectionLabel(section))} Raffle Period ${offset === 0 ? '(Current)' : `(${Math.abs(offset)} period${Math.abs(offset) === 1 ? '' : 's'} back)`}</div>
        <div class="bank-raffle-period-range">Sales: ${escapeHtml(formatBankingTimestamp(windowInfo.salesStart, true))} through ${escapeHtml(formatBankingTimestamp(windowInfo.salesEnd, true))}</div>
        <div class="bank-raffle-period-raffle">Raffle Time: ${escapeHtml(formatBankingTimestamp(windowInfo.raffleTime, true))}</div>
      </div>
      <button class="bank-period-arrow" type="button" data-bank-period-move="next" ${canMoveForward ? '' : 'disabled'} aria-label="Next ${escapeAttribute(getBankingSectionLabel(section))} raffle period">›</button>
    </div>
  `;
}

function renderBankSectionCard(section, icon, title, subtitle) {
  const isActive = bankingActiveSection === section;

  return `
    <button class="bank-section-card${isActive ? ' active' : ''}" type="button" data-bank-section="${escapeAttribute(section)}" aria-selected="${isActive ? 'true' : 'false'}">
      <span class="bank-section-icon" aria-hidden="true">${escapeHtml(icon)}</span>
      <span class="bank-section-text">
        <span class="bank-section-title">${escapeHtml(title)}</span>
        <span class="bank-section-subtitle">${escapeHtml(subtitle)}</span>
      </span>
    </button>
  `;
}


function renderDepositMailCheckoutButton() {
  if (!canEditGuildSyncData()) return '';
  const availableCount = getUnsentDepositMailCount();
  const pendingCount = getPendingDepositMailWriteCount();
  const writtenCount = getWrittenDepositMailWaitingCount();
  if (!availableCount && !pendingCount && !writtenCount) return '';

  const running = getReceiptEsoRunningState();
  const receipts = count => `${count} Receipt${count === 1 ? '' : 's'}`;
  const labels = [];
  if (availableCount) labels.push(`Check Out ${availableCount} Deposit Mail`);
  if (pendingCount) {
    if (depositMailPendingWriteRunning) labels.push(`${receipts(pendingCount)} Being Prepared`);
    else if (running === true) labels.push(`${receipts(pendingCount)} Checked Out — Close ESO to Prepare Receipts`);
    else if (running === null) labels.push(`${receipts(pendingCount)} Checked Out — ESO Status Unknown`);
    else {
      schedulePendingDepositMailAutoWrite('render-pending-mail-button');
      labels.push(`${receipts(pendingCount)} Being Prepared`);
    }
  }
  if (writtenCount) {
    labels.push(running === true
      ? `${receipts(writtenCount)} Awaiting Confirmation — Exit ESO to Save Send Results`
      : running === false
        ? `${receipts(writtenCount)} Ready to Send — Log Into ESO`
        : `${receipts(writtenCount)} Awaiting ESO Status — Open GuildSync Desktop`);
  }
  const label = labels.join(' · ');
  const statusText = 'Receipts are confirmed only after ESO saves the send results and GuildSync reads them.';
  const action = availableCount ? 'checkout' : '';
  const disabled = !availableCount || depositMailCheckoutRunning || depositMailPendingWriteRunning;
  return `
    <button id="checkoutDepositMailButton" class="bank-export-button deposit-mail-button${disabled ? ' deposit-mail-status-only' : ''}" type="button" data-deposit-mail-action="${action}" ${disabled ? 'aria-disabled="true"' : ''} title="${escapeAttribute(statusText)}" aria-label="${escapeAttribute(`${label}. ${statusText}`)}">
      <span aria-hidden="true">📬</span>
      <span>${escapeHtml(label)}</span>
    </button>
  `;
}

function getReceiptEsoRunningState() {
  return esoRunningStatus.error ? null : Boolean(esoRunningStatus.running);
}

function getPendingDepositMailWriteCount() {
  const local = loadPendingDepositMailBatches().flatMap(batch => normalizeBankingEntries(batch.records));
  const server = bankingEntries.filter(entry => ['biweekly', 'monthly'].includes(String(entry.type).toLowerCase())
    && String(entry.mailStatus).toLowerCase() === 'checked_out' && isDepositMailOwnedByCurrentUser(entry));
  return new Set([...local, ...server].map(entry => String(entry.eventId))).size;
}

function getCurrentDepositMailOwnerKeys() {
  const user = guildSyncSession?.user || {};
  return new Set([
    getDisplayName(),
    user.display_name,
    user.global_name,
    user.username,
    user.discord_user_id,
    user.id
  ]
    .map((value) => String(value || '').trim().toLowerCase())
    .filter(Boolean));
}

function isDepositMailOwnedByCurrentUser(entry) {
  const checkedOutBy = String(entry?.checkedOutBy || entry?.checked_out_by || '').trim().toLowerCase();
  if (!checkedOutBy) {
    return false;
  }
  return getCurrentDepositMailOwnerKeys().has(checkedOutBy);
}

function getWrittenDepositMailWaitingCount() {
  if (!isAuthenticatedSession()) {
    return 0;
  }

  // The backend reserves the handoff before the local file write completes.
  // Keep those receipts in preparation until the local write queue is cleared.
  const preparing = new Set(loadPendingDepositMailBatches().flatMap(batch =>
    normalizeBankingEntries(batch.records).map(entry => String(entry.eventId))));
  return bankingEntries.filter((entry) => {
    const type = String(entry?.type || '').toLowerCase();
    const mailStatus = String(entry?.mailStatus || '').toLowerCase();
    return (type === 'biweekly' || type === 'monthly')
      && mailStatus === 'written_to_eso'
      && !preparing.has(String(entry.eventId))
      && isDepositMailOwnedByCurrentUser(entry);
  }).length;
}

function getUnsentDepositMailCount() {
  return bankingEntries.filter((entry) => {
    const type = String(entry?.type || '').toLowerCase();
    const mailStatus = String(entry?.mailStatus || '').toLowerCase();
    return (type === 'biweekly' || type === 'monthly') && mailStatus === 'unsent';
  }).length;
}

function getBankingEntryByEventId(eventId) {
  const cleanEventId = String(eventId || '').trim();
  return bankingEntries.find((entry) => String(entry.eventId || '').trim() === cleanEventId) || null;
}

function getBankingMoveTargetOptions(currentType) {
  const cleanType = String(currentType || 'other').toLowerCase();
  const validTypes = ['biweekly', 'monthly', 'other'];
  const current = validTypes.includes(cleanType) ? cleanType : 'other';
  const sideOptions = validTypes.filter((type) => type !== current);
  return [sideOptions[0] || 'biweekly', current, sideOptions[1] || 'other'];
}

function getBankingMoveCalculatedTickets(entry = {}, targetType = 'other') {
  const cleanTargetType = String(targetType || 'other').toLowerCase();
  const amount = Number(entry?.amount) || 0;
  if (cleanTargetType === String(entry?.type || '').toLowerCase()) {
    return Number(entry?.ticketAmount) || 0;
  }
  if (cleanTargetType === 'biweekly') {
    return Math.floor(amount / 500);
  }
  if (cleanTargetType === 'monthly') {
    return Math.floor(amount / 2500);
  }
  return 0;
}

function getBankingMovePreviewNote(entry = {}, targetType = 'other', moveReason = '') {
  const currentType = String(entry.type || 'other').toLowerCase();
  const currentLabel = getBankingSectionLabel(currentType);
  const targetLabel = getBankingSectionLabel(targetType);
  const movedBy = getDisplayName() || 'Unknown user';
  const lines = [
    `Moved from ${currentLabel} to ${targetLabel} by ${movedBy}.`,
    `Ref ${entry.eventId || ''}`
  ];
  const cleanReason = String(moveReason || '').trim();
  if (cleanReason) {
    lines.push(`Reason: ${cleanReason}`);
  }
  return lines.join('\n');
}

function openBankingMoveDialog(eventId) {
  if (!canEditGuildSyncData()) return;
  const entry = getBankingEntryByEventId(eventId);
  if (!entry) {
    addSystemMessage('banking-move-missing', 'Could not find the selected banking entry.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
    return;
  }

  const currentType = String(entry.type || 'other').toLowerCase();

  bankingMoveEntry = entry;
  bankingMoveForm = {
    targetType: currentType,
    note: '',
    tickets: String(getBankingMoveCalculatedTickets(entry, currentType))
  };
  bankingMoveError = '';
  bankingMoveSubmitting = false;
  bankingMoveDialogOpen = true;
  renderGuildSyncTabLayout();
}

function closeBankingMoveDialog() {
  bankingMoveDialogOpen = false;
  bankingMoveSubmitting = false;
  bankingMoveError = '';
  bankingMoveEntry = null;
  bankingMoveForm = { targetType: 'other', note: '', tickets: '' };
  renderGuildSyncTabLayout();
}

function renderBankingMoveDialog() {
  const entry = bankingMoveEntry || {};
  const currentType = String(entry.type || 'other').toLowerCase();
  const currentLabel = getBankingSectionLabel(currentType);
  const targetOptions = getBankingMoveTargetOptions(currentType);
  let targetType = String(bankingMoveForm.targetType || targetOptions[0] || 'other').toLowerCase();
  if (!targetOptions.includes(targetType)) {
    targetType = targetOptions[0] || 'other';
    bankingMoveForm.targetType = targetType;
  }
  const generatedNote = getBankingMovePreviewNote(entry, targetType, bankingMoveForm.note);

  return `
    <div class="roster-history-overlay" role="dialog" aria-modal="true" aria-labelledby="bankingMoveDialogTitle">
      <div class="roster-history-dialog manual-ticket-dialog banking-move-dialog">
        <div class="roster-history-header">
          <div>
            <h3 id="bankingMoveDialogTitle">Move Banking Entry</h3>
            <p>Move this deposit to a different banking section while preserving a reference to the original event.</p>
          </div>
          <button id="closeBankingMoveDialogButton" class="roster-history-close modal-close-button" type="button" aria-label="Close">×</button>
        </div>

        ${bankingMoveError ? `<div class="discord-data-error">${escapeHtml(bankingMoveError)}</div>` : ''}

        <div class="manual-ticket-form banking-move-form">
          <div class="banking-move-current-entry">
            <div><strong>Current Type:</strong> ${escapeHtml(currentLabel)}</div>
            <div><strong>Event ID:</strong> ${escapeHtml(entry.eventId || '')}</div>
            <div><strong>Depositor:</strong> ${escapeHtml(entry.displayName || '')}</div>
            <div><strong>Amount:</strong> ${escapeHtml(formatGoldAmount(entry.amount))} 🪙</div>
          </div>

          <div class="banking-move-target-row banking-move-slider-row">
            <span>Move To</span>
            <div class="banking-move-slider-control" role="radiogroup" aria-label="Move banking entry destination">
              <div class="banking-move-slider-labels">
                ${targetOptions.map((type) => `
                  <button
                    class="banking-move-slider-label ${targetType === type ? 'selected' : ''} ${type === currentType ? 'current' : ''}"
                    type="button"
                    role="radio"
                    aria-checked="${targetType === type ? 'true' : 'false'}"
                    data-banking-move-target="${escapeAttribute(type)}"
                  >
                    <strong>${escapeHtml(getBankingSectionLabel(type))}</strong>
                    <span>${type === currentType ? 'Current / restore original values' : `${escapeHtml(String(getBankingMoveCalculatedTickets(entry, type)))} tickets`}</span>
                  </button>
                `).join('')}
              </div>
            </div>
          </div>

          <div class="banking-move-compact-row">
            <label class="manual-ticket-count-field banking-move-ticket-field">
              <span>Tickets Awarded</span>
              <input id="bankingMoveTicketsInput" class="discord-search-input manual-ticket-count-input" type="number" min="0" step="1" inputmode="numeric" placeholder="# Tickets" value="${escapeAttribute(bankingMoveForm.tickets)}" ${targetType === 'other' ? 'disabled' : ''} />
            </label>

            <label class="manual-ticket-note-field banking-move-note-field">
              <span>Move Note</span>
              <textarea id="bankingMoveNoteInput" class="discord-search-input manual-ticket-note-input banking-move-note-input" rows="1" placeholder="Optional reason for this move">${escapeHtml(bankingMoveForm.note)}</textarea>
            </label>
          </div>

          <div class="roster-history-muted banking-move-generated-note">${escapeHtml(generatedNote).replace(/\n/g, '<br>')}</div>

          <div class="manual-ticket-actions banking-move-actions">
            <button id="saveBankingMoveButton" class="refresh-discord-button banking-move-submit-button" type="button" ${(bankingMoveSubmitting || targetType === currentType) ? 'disabled' : ''}>${bankingMoveSubmitting ? 'MOVING...' : (targetType === currentType ? 'SELECT A SIDE TO MOVE' : 'MOVE')}</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function wireBankingMoveDialog() {
  if (!bankingMoveDialogOpen) {
    return;
  }

  document.querySelector('#closeBankingMoveDialogButton')?.addEventListener('click', () => closeBankingMoveDialog());

  function applyBankingMoveTarget(value) {
    const cleanValue = String(value || 'other').toLowerCase();
    const currentType = String(bankingMoveEntry?.type || 'other').toLowerCase();
    const targetOptions = getBankingMoveTargetOptions(currentType);
    bankingMoveForm.targetType = targetOptions.includes(cleanValue) ? cleanValue : currentType;
    bankingMoveForm.tickets = String(getBankingMoveCalculatedTickets(bankingMoveEntry || {}, bankingMoveForm.targetType));
    renderGuildSyncTabLayout();
  }

  document.querySelectorAll('[data-banking-move-target]').forEach((button) => {
    button.addEventListener('click', () => applyBankingMoveTarget(button.dataset.bankingMoveTarget));
  });


  document.querySelector('#bankingMoveTicketsInput')?.addEventListener('input', (event) => {
    const numericValue = String(event.target.value || '').replace(/\D/g, '');
    if (event.target.value !== numericValue) {
      event.target.value = numericValue;
    }
    bankingMoveForm.tickets = numericValue;
  });

  document.querySelector('#bankingMoveNoteInput')?.addEventListener('input', (event) => {
    bankingMoveForm.note = event.target.value || '';
    const preview = document.querySelector('.banking-move-generated-note');
    if (preview) {
      preview.innerText = getBankingMovePreviewNote(bankingMoveEntry || {}, bankingMoveForm.targetType || 'other', bankingMoveForm.note);
    }
  });

  document.querySelector('#saveBankingMoveButton')?.addEventListener('click', () => submitBankingMove());

  const overlay = document.querySelector('.roster-history-overlay');
  if (overlay) {
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) {
        closeBankingMoveDialog();
      }
    });
  }
}

async function submitBankingMove() {
  if (!canEditGuildSyncData()) return;
  const entry = bankingMoveEntry;
  if (!entry?.eventId) {
    bankingMoveError = 'No banking entry is selected.';
    renderGuildSyncTabLayout();
    return;
  }

  const currentType = String(entry.type || 'other').toLowerCase();
  const targetOptions = getBankingMoveTargetOptions(currentType);
  const targetType = String(bankingMoveForm.targetType || targetOptions[0] || 'other').toLowerCase();
  if (!targetOptions.includes(targetType) || targetType === currentType) {
    bankingMoveError = 'Select one of the side destinations before moving this entry.';
    renderGuildSyncTabLayout();
    return;
  }

  const tickets = targetType === 'other' ? 0 : Math.floor(Number(String(bankingMoveForm.tickets || '').trim() || 0));
  if (!Number.isFinite(tickets) || tickets < 0) {
    bankingMoveError = 'Tickets must be zero or greater.';
    renderGuildSyncTabLayout();
    return;
  }

  bankingMoveSubmitting = true;
  bankingMoveError = '';
  renderGuildSyncTabLayout();

  try {
    const response = await emitSocketWithAck('guildsync:move-banking-entry', {
      event_id: entry.eventId,
      target_type: targetType,
      tickets,
      note: bankingMoveForm.note || ''
    }, 30000);

    if (!response?.ok) {
      throw new Error(response?.message || response?.error || 'Failed to move banking entry.');
    }

    closeBankingMoveDialog();
    await refreshBankingDataFromBackend({ silent: true });
    addSystemMessage('banking-entry-moved', response.message || 'Banking entry moved.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
  } catch (error) {
    bankingMoveSubmitting = false;
    bankingMoveError = formatError(error);
    renderGuildSyncTabLayout();
  }
}

function openBankingHistoryDialog() {
  if (!isAuthenticatedSession()) {
    addSystemMessage('banking-history-login-required', 'Login required to lookup banking history.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
    return;
  }

  bankingHistoryDialogOpen = true;
  bankingHistorySearchText = '';
  bankingHistoryMatches = [];
  bankingHistoryRecords = [];
  bankingHistorySelectedAccount = '';
  bankingHistoryLoading = false;
  bankingHistoryError = '';
  bankingHistoryActiveMatchIndex = -1;
  clearTimeout(bankingHistorySearchTimer);
  renderGuildSyncTabLayout();
  focusInputById('bankingHistorySearchInput');
}

function closeBankingHistoryDialog() {
  bankingHistoryGeneration++;
  bankingHistoryDialogOpen = false;
  bankingHistoryLoading = false;
  bankingHistoryError = '';
  clearTimeout(bankingHistorySearchTimer);
}

function wireBankingHistoryDialog() {
  if (!bankingHistoryDialogOpen) {
    return;
  }

  const searchInput = document.querySelector('#bankingHistorySearchInput');
  if (searchInput) {
    searchInput.addEventListener('input', (event) => {
      bankingHistorySearchText = event.target.value || '';
      bankingHistoryActiveMatchIndex = -1;
      bankingHistorySelectedAccount = '';
      bankingHistoryRecords = [];

      if (!bankingHistorySearchText.trim()) {
        clearTimeout(bankingHistorySearchTimer);
        bankingHistoryError = '';
        bankingHistoryMatches = [];
        bankingHistoryLoading = false;
        renderGuildSyncTabLayout();
        focusInputById('bankingHistorySearchInput');
        return;
      }

      clearTimeout(bankingHistorySearchTimer);
      bankingHistorySearchTimer = setTimeout(() => {
        searchBankingHistoryMatches({ keepFocus: true });
      }, 250);
    });

    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (bankingHistoryMatches.length === 0) {
          return;
        }

        event.preventDefault();
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        const currentIndex = bankingHistoryActiveMatchIndex < 0 ? 0 : bankingHistoryActiveMatchIndex;
        bankingHistoryActiveMatchIndex = (currentIndex + direction + bankingHistoryMatches.length) % bankingHistoryMatches.length;
        renderGuildSyncTabLayout();
        focusInputById('bankingHistorySearchInput');
        return;
      }

      if (event.key !== 'Enter') {
        return;
      }

      event.preventDefault();
      const selectedMatch = bankingHistoryMatches[bankingHistoryActiveMatchIndex >= 0 ? bankingHistoryActiveMatchIndex : 0];
      if (selectedMatch?.account_name) {
        loadBankingHistoryRecords(selectedMatch.account_name);
      }
    });
  }

  document.querySelectorAll('[data-banking-history-account]').forEach((button) => {
    button.addEventListener('click', () => {
      loadBankingHistoryRecords(button.dataset.bankingHistoryAccount || '');
    });
  });
}

async function searchBankingHistoryMatches(options = {}) {
  const generation = ++bankingHistoryGeneration;
  const query = bankingHistorySearchText.trim();

  if (!query) {
    bankingHistoryError = '';
    bankingHistoryMatches = [];
    bankingHistoryActiveMatchIndex = -1;
    bankingHistorySelectedAccount = '';
    bankingHistoryRecords = [];
    bankingHistoryLoading = false;
    renderGuildSyncTabLayout();
    if (options.keepFocus) {
      focusInputById('bankingHistorySearchInput');
    }
    return;
  }

  bankingHistoryLoading = true;
  bankingHistoryError = '';
  bankingHistoryMatches = [];
  bankingHistoryActiveMatchIndex = -1;
  renderGuildSyncTabLayout();
  if (options.keepFocus) {
    focusInputById('bankingHistorySearchInput');
  }

  try {
    const response = await emitSocketWithAck('guildsync:request-banking-history-matches', { query }, 30000);

    if (generation !== bankingHistoryGeneration || !bankingHistoryDialogOpen) return;
    if (!response?.ok) {
      throw new Error(response?.message || response?.error || 'Failed to search banking history.');
    }

    bankingHistoryMatches = normalizeBankingHistoryMatches(response.matches);
    bankingHistoryActiveMatchIndex = bankingHistoryMatches.length > 0 ? 0 : -1;
  } catch (error) {
    if (generation !== bankingHistoryGeneration || !bankingHistoryDialogOpen) return;
    bankingHistoryError = formatError(error);
  } finally {
    if (generation !== bankingHistoryGeneration || !bankingHistoryDialogOpen) return;
    bankingHistoryLoading = false;
    renderGuildSyncTabLayout();
    if (options.keepFocus) {
      focusInputById('bankingHistorySearchInput');
    }
  }
}

async function loadBankingHistoryRecords(accountName) {
  const generation = ++bankingHistoryGeneration;
  const cleanAccountName = String(accountName || '').trim();

  if (!cleanAccountName) {
    return;
  }

  clearTimeout(bankingHistorySearchTimer);
  bankingHistorySelectedAccount = cleanAccountName;
  bankingHistorySearchText = cleanAccountName;
  bankingHistoryMatches = [];
  bankingHistoryRecords = [];
  bankingHistoryLoading = true;
  bankingHistoryError = '';
  renderGuildSyncTabLayout();

  try {
    const response = await emitSocketWithAck('guildsync:request-banking-history-records', { account_name: cleanAccountName }, 30000);

    if (generation !== bankingHistoryGeneration || !bankingHistoryDialogOpen) return;
    if (!response?.ok) {
      throw new Error(response?.message || response?.error || 'Failed to load banking history.');
    }

    bankingHistoryRecords = normalizeBankingHistoryRecords(response.records);
  } catch (error) {
    if (generation !== bankingHistoryGeneration || !bankingHistoryDialogOpen) return;
    bankingHistoryError = formatError(error);
  } finally {
    if (generation !== bankingHistoryGeneration || !bankingHistoryDialogOpen) return;
    bankingHistoryLoading = false;
    renderGuildSyncTabLayout();
  }
}

function normalizeBankingHistoryMatches(matches) {
  return Array.isArray(matches)
    ? matches
      .filter((item) => item && typeof item === 'object')
      .map((item) => ({
        account_name: String(item.account_name || item.accountName || '').trim(),
        record_count: Number(item.record_count ?? item.recordCount ?? 0) || 0,
        last_event_timestamp: item.last_event_timestamp ?? item.lastEventTimestamp ?? ''
      }))
      .filter((item) => item.account_name)
    : [];
}

function normalizeBankingHistoryRecords(records) {
  return Array.isArray(records)
    ? records
      .filter((item) => item && typeof item === 'object')
      .map((item) => ({
        event_id: String(item.event_id || item.eventId || '').trim(),
        transaction_type: String(item.transaction_type || item.transactionType || item.type || '').trim(),
        event_timestamp: item.event_timestamp ?? item.eventTimestamp ?? item.time ?? '',
        deposit_amount: item.deposit_amount ?? item.depositAmount ?? item.amount ?? '',
        ticket_quantity: item.ticket_quantity ?? item.ticketQuantity ?? item.ticketAmount ?? '',
        purchased_tickets: item.purchasedTickets ?? item.ticket_quantity ?? item.ticketQuantity ?? item.ticketAmount ?? 0,
        bonus_tickets: item.bonusTickets ?? 0,
        bonus_percent: item.bonusPercent ?? 0,
        bonus_enabled: item.bonusEnabled === true,
        total_tickets: item.totalTickets ?? item.ticket_quantity ?? item.ticketQuantity ?? item.ticketAmount ?? 0,
        note: String(item.note || '').trim()
      }))
      .sort((left, right) => {
        const leftTime = Number(left.event_timestamp) || 0;
        const rightTime = Number(right.event_timestamp) || 0;
        if (leftTime !== rightTime) {
          return leftTime - rightTime;
        }
        return String(left.event_id).localeCompare(String(right.event_id), undefined, { numeric: true });
      })
    : [];
}

function formatBankingHistoryTimestamp(value) {
  const numeric = Number(value);
  if (!numeric) {
    return '';
  }

  const date = new Date(numeric * 1000);
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const yyyy = String(date.getFullYear());
  const hh = String(date.getHours()).padStart(2, '0');
  const ii = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${mm}/${dd}/${yyyy} ${hh}:${ii}:${ss}`;
}

function formatBankingHistoryType(value) {
  const cleanValue = String(value || '').trim().toLowerCase();
  if (cleanValue === 'monthly') {
    return '50/50';
  }
  if (cleanValue === 'biweekly') {
    return 'Bi-Weekly';
  }
  if (cleanValue === 'other') {
    return 'Other';
  }
  return cleanValue ? cleanValue.replace(/\b\w/g, (letter) => letter.toUpperCase()) : '';
}

function formatBankingHistoryAmount(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return '';
  }
  return formatGoldAmount(numeric);
}

function formatBankingHistoryTickets(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return '';
  }
  return formatTicketAmount(numeric);
}

function wireBankDepositsPanel() {
  if (activeGuildSyncTab !== 'more') {
    return;
  }

  wireBankingMoveDialog();
  wireBankingHistoryDialog();

  document.querySelectorAll('[data-bank-entry-move]').forEach((button) => {
    button.addEventListener('click', () => openBankingMoveDialog(button.dataset.bankEntryMove || ''));
  });

  document.querySelectorAll('[data-bank-section]').forEach((button) => {
    button.addEventListener('click', () => {
      const requestedSection = button.dataset.bankSection || 'biweekly';
      if (requestedSection === 'other' && !isBankingOtherVisible()) return;
      bankingActiveSection = requestedSection;
      renderGuildSyncTabLayout();
    });
  });

  document.querySelectorAll('[data-bank-export-section]').forEach((button) => {
    button.addEventListener('click', () => {
      const requestedSection = button.dataset.bankExportSection || 'biweekly';
      bankingExportSection = requestedSection === 'monthly' ? 'monthly' : 'biweekly';
      bankingExportGridOpen = true;
      renderGuildSyncTabLayout();
    });
  });

  document.querySelectorAll('[data-bank-period-move]').forEach((button) => {
    button.addEventListener('click', () => {
      moveBankingRafflePeriod(button.dataset.bankPeriodMove || '');
      renderGuildSyncTabLayout();
    });
  });

  const closeExportButton = document.querySelector('#closeBankingExportGridButton');
  if (closeExportButton) {
    closeExportButton.addEventListener('click', () => {
      bankingExportGridOpen = false;
      renderGuildSyncTabLayout();
    });
  }

  const copyExportButton = document.querySelector('#copyBankingExportGridButton');
  if (copyExportButton) {
    copyExportButton.addEventListener('click', () => copyBankingExportGrid());
  }

  const exportOverlay = document.querySelector('.bank-export-overlay');
  if (exportOverlay) {
    exportOverlay.addEventListener('click', (event) => {
      if (event.target === exportOverlay) {
        bankingExportGridOpen = false;
        renderGuildSyncTabLayout();
      }
    });
  }

  const bankingHistoryButton = document.querySelector('#openBankingHistoryButton');
  if (bankingHistoryButton) {
    bankingHistoryButton.addEventListener('click', () => openBankingHistoryDialog());
  }

  const manualTicketButton = document.querySelector('#openManualBiweeklyTicketButton');
  if (manualTicketButton) {
    manualTicketButton.addEventListener('click', async () => {
      if (!canEditGuildSyncData()) return;
      if (!isAuthenticatedSession()) {
        addSystemMessage('manual-ticket-login-required', 'Login required to add manual entries.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
        return;
      }
      manualBiweeklyTicketDialogOpen = true;
      manualBiweeklyTicketError = '';
      manualBiweeklyTicketAccountSearchText = manualBiweeklyTicketForm.accountName || '';
      manualBiweeklyTicketAccountDropdownOpen = false;
      manualBiweeklyTicketActiveMatchIndex = -1;
      if (rosterMembers.length === 0 && socket?.connected && isAuthenticatedSession()) {
        await refreshRosterDataFromBackend({ silent: true });
      }
      renderGuildSyncTabLayout();
    });
  }

  const checkoutMailButton = document.querySelector('#checkoutDepositMailButton');
  if (checkoutMailButton) {
    checkoutMailButton.addEventListener('click', () => {
      if (checkoutMailButton.dataset.depositMailAction === 'checkout' && checkoutMailButton.getAttribute('aria-disabled') !== 'true') {
        checkoutDepositMailFromBackend();
      }
    });
  }

  const refreshButton = document.querySelector('#refreshBankingDataButton');
  if (refreshButton) {
    refreshButton.addEventListener('click', () => {
      if (!canIngestGuildSyncData()) { void refreshBankingDataFromBackend(); return; }
      if (!isAuthenticatedSession()) {
        addSystemMessage('banking-login-required', 'Login required to send banking file updates. Existing banking data still loads automatically.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
        return;
      }
      collectAndSendGuildSyncBankingData({ key: 'banking' });
    });
  }
}

function getBankingExportTsv(rows) {
  const showBonusColumns = isBankingRaffleBonusEnabled(bankingExportSection);
  const lines = [['Guildie Name', 'Deposit Amount', 'Purchased Tickets', ...(showBonusColumns ? ['Bonus %', 'Bonus Tickets'] : []), 'Total Tickets', 'Note']];

  for (const entry of rows) {
    lines.push([
      entry.displayName || '',
      String(getBankingTotalDepositAmount(entry, bankingExportSection)),
      String(entry.purchasedTickets),
      ...(showBonusColumns ? [`${entry.bonusPercent}%`, String(entry.bonusTickets)] : []),
      String(entry.totalTickets),
      entry.note || ''
    ]);
  }

  return lines.map((row) => row.map(formatTsvCell).join('\t')).join('\n');
}

function formatTsvCell(value) {
  return String(value ?? '').replace(/[\t\r\n]+/g, ' ').trim();
}

async function copyTextToClipboard(text) {
  const value = String(text ?? '');

  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch (error) {
      // Fall through to the textarea-based copy below.
    }
  }

  const textArea = document.createElement('textarea');
  textArea.value = value;
  textArea.setAttribute('readonly', 'readonly');
  textArea.style.position = 'fixed';
  textArea.style.left = '0';
  textArea.style.top = '0';
  textArea.style.width = '1px';
  textArea.style.height = '1px';
  textArea.style.opacity = '0';
  textArea.style.pointerEvents = 'none';
  textArea.style.zIndex = '-1';

  document.body.appendChild(textArea);
  textArea.focus();
  textArea.select();
  textArea.setSelectionRange(0, textArea.value.length);

  let copied = false;
  try {
    copied = document.execCommand('copy');
  } finally {
    document.body.removeChild(textArea);
  }

  return copied;
}

async function copyBankingExportGrid() {
  const rows = getBankingRowsForSection(bankingExportSection);
  const tsv = getBankingExportTsv(rows);

  const copied = await copyTextToClipboard(tsv);
  if (copied) {
    addSystemMessage('banking-export-copied', 'Bank deposit export grid copied to clipboard.', {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
    return;
  }

  const textArea = document.querySelector('#bankingExportTsv');
  if (textArea) {
    textArea.focus();
    textArea.select();
  }

  addSystemMessage('banking-export-copy-error', 'Could not copy automatically. The export text is selected so you can press Ctrl+C.', {
    ttlMs: TRANSIENT_MESSAGE_TTL_MS
  });
}

function getBankingRowsForSection(section) {
  return bankingEntries
    .filter((entry) => entry.type === section)
    .filter((entry) => isBankingEntryInSelectedPeriod(section, entry))
    .sort((left, right) => (Number(left.time) || 0) - (Number(right.time) || 0));
}

function isBankingEntryInSelectedPeriod(section, entry) {
  if (section === 'other') {
    return true;
  }

  const timestamp = Number(entry?.time) || 0;

  if (timestamp <= 0) {
    return false;
  }

  const windowInfo = getBankingRaffleWindow(section);
  return timestamp >= windowInfo.salesStart && timestamp <= windowInfo.salesEnd;
}

function getBankingRafflePeriodOffset(section) {
  return Number(bankingRafflePeriodOffsets[section]) || 0;
}

function moveBankingRafflePeriod(direction) {
  if (bankingActiveSection !== 'biweekly' && bankingActiveSection !== 'monthly') {
    return;
  }

  const currentOffset = getBankingRafflePeriodOffset(bankingActiveSection);

  if (direction === 'previous') {
    bankingRafflePeriodOffsets[bankingActiveSection] = currentOffset - 1;
    return;
  }

  if (direction === 'next' && currentOffset < 0) {
    bankingRafflePeriodOffsets[bankingActiveSection] = currentOffset + 1;
  }
}

function getBankingRaffleWindow(section) {
  const now = Math.floor(Date.now() / 1000);

  if (section === 'monthly') {
    const salesEnd = getBankingMonthlySalesEndForOffset(now, getBankingRafflePeriodOffset(section));
    const previousSalesEnd = getBankingPreviousMonthlySalesEnd(salesEnd);

    return {
      salesStart: previousSalesEnd + 1,
      salesEnd,
      raffleTime: salesEnd + BANKING_RAFFLE_AFTER_SALES_SECONDS
    };
  }

  const salesEnd = scheduledShiftRaffleSalesEnd(
    getBankingBiweeklySalesEndAtOrAfter(now),
    getBankingRafflePeriodOffset(section)
  );

  return {
    salesStart: scheduledShiftRaffleSalesEnd(salesEnd, -1) + 1,
    salesEnd,
    raffleTime: salesEnd + BANKING_RAFFLE_AFTER_SALES_SECONDS
  };
}

function getBankingBiweeklySalesEndAtOrAfter(referenceTime) {
  return scheduledBiweeklySalesEndAtOrAfter(referenceTime);
}

function getBankingMonthlySalesEndForOffset(referenceTime, offset = 0) {
  let salesEnd = getBankingMonthlySalesEndAtOrAfter(referenceTime);
  let remainingOffset = Number(offset) || 0;

  while (remainingOffset < 0) {
    salesEnd = getBankingPreviousMonthlySalesEnd(salesEnd);
    remainingOffset += 1;
  }

  while (remainingOffset > 0) {
    salesEnd = getBankingNextMonthlySalesEnd(salesEnd);
    remainingOffset -= 1;
  }

  return salesEnd;
}

function getBankingMonthlySalesEndAtOrAfter(referenceTime) {
  return scheduledMonthlySalesEndAtOrAfter(referenceTime);
}

function getBankingPreviousMonthlySalesEnd(currentSalesEnd) {
  return scheduledPreviousMonthlySalesEnd(currentSalesEnd);
}

function getBankingNextMonthlySalesEnd(currentSalesEnd) {
  return scheduledNextMonthlySalesEnd(currentSalesEnd);
}

function isBankingLastRaffleSalesEndInEasternMonth(salesEnd) {
  return scheduledIsLastRaffleInEasternMonth(salesEnd);
}

function getBankingEasternMonthKey(timestamp) {
  const date = new Date(Number(timestamp || 0) * 1000);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit'
  }).formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value || '';
  const month = parts.find((part) => part.type === 'month')?.value || '';
  return `${year}-${month}`;
}

function getBankingRaffleTypeMarker(section = bankingActiveSection) {
  const cleanSection = String(section || '').toLowerCase();
  if (cleanSection !== 'monthly' && cleanSection !== 'biweekly') {
    return 0;
  }

  // ESO raffle deposits carry a small visible type marker on the gold amount:
  // +1 for Bi-Weekly and +3 for 50/50. Totals and pots should exclude either
  // marker if it is present, even if an entry has been moved between sections.
  return 'auto';
}

function getBankingTotalDepositAmount(entry = {}, section = bankingActiveSection) {
  const rawAmount = Number(entry.amount) || 0;
  if (!getBankingRaffleTypeMarker(section)) {
    return rawAmount;
  }

  const finalDigit = Math.abs(Math.trunc(rawAmount)) % 10;
  const markerAmount = finalDigit === 1 || finalDigit === 3 ? finalDigit : 0;

  if (markerAmount > 0 && rawAmount > markerAmount) {
    return rawAmount - markerAmount;
  }

  return rawAmount;
}

function getBankingTotals(rows, section = bankingActiveSection) {
  return rows.reduce(
    (totals, entry) => {
      totals.amount += getBankingTotalDepositAmount(entry, section);
      totals.purchased += Number(entry.purchasedTickets) || 0;
      totals.bonus += Number(entry.bonusTickets) || 0;
      totals.tickets += Number(entry.totalTickets) || 0;
      // A deposit that bought no ticket is not a raffle entry.
      if (Number(entry.totalTickets) > 0) totals.entries += 1;
      return totals;
    },
    { amount: 0, purchased: 0, bonus: 0, tickets: 0, entries: 0 }
  );
}

function getRoundedBiweeklyRafflePot(totalDeposits) {
  const halfTotal = Math.ceil((Number(totalDeposits) || 0) / 2);
  if (halfTotal <= 0) return 0;
  return Math.ceil(halfTotal / 200000) * 200000;
}

function getBiweeklyDrawCount(totalDeposits) {
  const pot = getRoundedBiweeklyRafflePot(totalDeposits);
  return pot > 0 ? pot / 200000 : 0;
}

function isBankingRaffleBonusEnabled(section) {
  if (section !== 'biweekly' && section !== 'monthly') return false;
  const { salesEnd } = getBankingRaffleWindow(section);
  // A historical raffle or explicit override can differ from today's defaults.
  return raffleBonusRaffles.find((raffle) => raffle.type === section && raffle.salesEnd === salesEnd)?.enabled === true;
}

function renderBankDepositRow(entry, showTicketColumn = true, showBonusColumns = isBankingRaffleBonusEnabled(bankingActiveSection)) {
  return `
    <tr data-bank-event-id="${escapeAttribute(entry.eventId || '')}">
      <td>${escapeHtml(entry.note || entry.eventId || '')}</td>
      <td>${escapeHtml(formatBankingTimestamp(entry.time))}</td>
      <td>${escapeHtml(entry.displayName || '')}</td>
      <td><strong class="bank-gold-amount">${escapeHtml(formatGoldAmount(entry.amount))}</strong> <span aria-hidden="true">🪙</span></td>
      ${showTicketColumn ? `<td>${escapeHtml(formatTicketAmount(entry.purchasedTickets))}</td>${showBonusColumns ? `<td>${escapeHtml(formatTicketAmount(entry.bonusPercent))}%</td><td>${escapeHtml(formatTicketAmount(entry.bonusTickets))}</td>` : ''}<td><strong class="bank-ticket-amount">${escapeHtml(formatTicketAmount(entry.totalTickets))}</strong></td>` : ''}
      <td>${canEditGuildSyncData() ? `<button class="bank-entry-move-button" type="button" data-bank-entry-move="${escapeAttribute(entry.eventId || '')}">Move</button>` : ''}</td>
    </tr>
  `;
}

function renderEmptyBankDepositRow(showTicketColumn = true, showBonusColumns = false) {
  return `
    <tr>
      <td class="bank-empty-row" colspan="${showTicketColumn ? (showBonusColumns ? '9' : '7') : '5'}">No ${escapeHtml(getBankingSectionLabel(bankingActiveSection))} deposits found for this ${bankingActiveSection === 'other' ? 'section' : 'raffle period'}.</td>
    </tr>
  `;
}

function getBankingSectionLabel(section) {
  if (section === 'biweekly') {
    return 'Bi-Weekly';
  }

  if (section === 'monthly') {
    return '50/50';
  }

  return 'Other';
}

function formatBankingTimestamp(value, showTimeZone = false) {
  const timestamp = Number(value);

  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return 'Unknown';
  }

  return new Date(timestamp * 1000).toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    ...(showTimeZone ? { timeZoneName: 'short' } : {})
  });
}

function formatGoldAmount(value) {
  const amount = Number(value) || 0;
  return amount.toLocaleString();
}

function formatTicketAmount(value) {
  const amount = Number(value) || 0;
  return amount.toLocaleString();
}

function normalizeBankingEntries(entries) {
  if (!Array.isArray(entries)) {
    return [];
  }

  return entries.map((entry) => {
    const type = String(entry?.type || 'other').trim().toLowerCase();

    return {
      type: type === 'monthly' || type === 'biweekly' || type === 'other' ? type : 'other',
      eventId: String(entry?.eventId ?? entry?.event_id ?? '').trim(),
      time: Number(entry?.time ?? entry?.timestamp ?? 0) || 0,
      displayName: String(entry?.displayName ?? entry?.display_name ?? '').trim(),
      amount: Number(entry?.amount ?? 0) || 0,
      ticketAmount: Number(entry?.ticketAmount ?? entry?.ticket_amount ?? 0) || 0,
      purchasedTickets: Number(entry?.purchasedTickets ?? entry?.ticketAmount ?? 0) || 0,
      bonusTickets: Number(entry?.bonusTickets ?? 0) || 0,
      bonusPercent: Number(entry?.bonusPercent ?? 0) || 0,
      bonusEnabled: entry?.bonusEnabled === true,
      totalTickets: Number(entry?.totalTickets ?? entry?.ticketAmount ?? 0) || 0,
      note: String(entry?.note ?? '').trim(),
      dataSource: String(entry?.dataSource ?? entry?.data_source ?? '').trim(),
      emailRequested: Boolean(entry?.emailRequested ?? entry?.email_requested),
      mailStatus: String(entry?.mailStatus ?? entry?.mail_status ?? '').trim(),
      mailRequestId: String(entry?.mailRequestId ?? entry?.mail_request_id ?? '').trim(),
      mailBatchId: String(entry?.mailBatchId ?? entry?.mail_batch_id ?? '').trim(),
      checkedOutBy: String(entry?.checkedOutBy ?? entry?.checked_out_by ?? '').trim(),
      checkedOutAt: String(entry?.checkedOutAt ?? entry?.checked_out_at ?? '').trim(),
      checkoutExpiresAt: String(entry?.checkoutExpiresAt ?? entry?.checkout_expires_at ?? '').trim(),
      writtenToEsoAt: String(entry?.writtenToEsoAt ?? entry?.written_to_eso_at ?? '').trim(),
      sentAt: String(entry?.sentAt ?? entry?.sent_at ?? '').trim(),
      failedReason: String(entry?.failedReason ?? entry?.failed_reason ?? '').trim(),
      recipient: String(entry?.recipient ?? entry?.account_name ?? entry?.displayName ?? entry?.display_name ?? '').trim(),
      subject: String(entry?.subject ?? entry?.mailSubject ?? entry?.mail_subject ?? '').trim(),
      body: String(entry?.body ?? entry?.mailBody ?? entry?.mail_body ?? '').trim()
    };
  });
}

function mergeBankingEntries(entries) {
  const byEventId = new Map();

  for (const existing of bankingEntries) {
    if (existing.eventId) {
      byEventId.set(existing.eventId, existing);
    }
  }

  for (const entry of entries) {
    if (!entry.eventId) {
      continue;
    }

    byEventId.set(entry.eventId, entry);
  }

  bankingEntries = Array.from(byEventId.values()).sort((left, right) => (Number(right.time) || 0) - (Number(left.time) || 0));
}

function bindLiveDataActions(root) {
  memberHistoryActions.wire(root);
  root.querySelectorAll('[data-open-member-link-dialog]').forEach(button => {
    button.addEventListener('click', () => openMemberLinkDialog(button.dataset.openMemberLinkDialog || '', button.dataset.memberLinkValue || ''));
  });
  root.querySelectorAll('[data-open-roster-notes]').forEach(button => {
    button.addEventListener('click', () => openRosterNotesDialog(button.dataset.openRosterNotes || ''));
  });
  root.querySelectorAll('[data-bank-entry-move]').forEach(button => {
    button.addEventListener('click', () => openBankingMoveDialog(button.dataset.bankEntryMove || ''));
  });
}

function updateLiveDataView(selector, markup, banking = false, roster = false) {
  const panel = document.querySelector(selector);
  if (!panel) return;
  const restoreScroll = captureGuildSyncScrollPosition(panel);
  const focused = document.activeElement;
  const selection = focused && 'selectionStart' in focused ? [focused.selectionStart, focused.selectionEnd] : null;
  const template = document.createElement('template');
  template.innerHTML = markup;
  const next = template.content.firstElementChild;
  const table = banking ? '.bank-deposit-table' : roster ? '.eso-roster-table' : '.discord-member-table';
  reconcileDataRows(panel.querySelector(`${table} tbody`), next.querySelector(`${table} tbody`), banking ? 'data-bank-event-id' : roster ? 'data-eso-account-name' : 'data-discord-user-id', bindLiveDataActions);
  syncDataHTML(panel.querySelector(`${table} thead`), next.querySelector(`${table} thead`));
  syncDataText(panel.querySelector('.discord-data-actions .discord-last-refresh'), next.querySelector('.discord-data-actions .discord-last-refresh'));
  const buttonSelector = banking ? '#refreshBankingDataButton' : roster ? '#refreshRosterDataButton' : '#refreshDiscordDataButton';
  const button = panel.querySelector(buttonSelector), wantedButton = next.querySelector(buttonSelector);
  // The roster refresh button appears only while newer data exists, so a plain text
  // sync cannot add or remove it; a full redraw keeps the header honest.
  if (!button !== !wantedButton) {
    renderGuildSyncTabLayout();
    return;
  }
  if (button && wantedButton) {
    button.disabled = wantedButton.disabled;
    syncDataText(button.lastElementChild, wantedButton.lastElementChild);
  }
  if (!banking) {
    syncDataText(panel.querySelector('.discord-results-count'), next.querySelector('.discord-results-count'));
    const chipAttribute = roster ? 'data-remove-roster-rank-filter' : 'data-remove-role-filter';
    for (const chip of panel.querySelectorAll(`[${chipAttribute}]`)) {
      const wantedChip = Array.from(next.querySelectorAll(`[${chipAttribute}]`))
        .find(candidate => candidate.getAttribute(chipAttribute) === chip.getAttribute(chipAttribute));
      if (wantedChip) chip.setAttribute('style', wantedChip.getAttribute('style') || '');
    }
    const filterSelector = roster ? '#rosterRankFilter' : '#discordRoleFilter';
    const select = panel.querySelector(filterSelector), wanted = next.querySelector(filterSelector);
    if (select && wanted && select.innerHTML !== wanted.innerHTML) {
      const value = select.value; select.innerHTML = wanted.innerHTML; select.value = value;
    }
  } else {
    syncDataHTML(panel.querySelector('.bank-deposits-summary-row'), next.querySelector('.bank-deposits-summary-row'));
    syncDataHTML(panel.querySelector('.bank-raffle-period-content'), next.querySelector('.bank-raffle-period-content'));
    const currentMail = panel.querySelector('#checkoutDepositMailButton'), nextMail = next.querySelector('#checkoutDepositMailButton');
    if (!nextMail) currentMail?.remove();
    else if (!currentMail || !currentMail.isEqualNode(nextMail)) {
      const replacement = nextMail.cloneNode(true);
      replacement.addEventListener('click', () => {
        if (replacement.dataset.depositMailAction === 'checkout' && replacement.getAttribute('aria-disabled') !== 'true') checkoutDepositMailFromBackend();
      });
      if (currentMail) currentMail.replaceWith(replacement);
      else panel.querySelector('.discord-data-actions').insertBefore(replacement, panel.querySelector('[data-bank-export-section]'));
    }
    reconcileDataRows(panel.querySelector('#bankingExportGrid tbody'), next.querySelector('#bankingExportGrid tbody'), 'data-bank-event-id');
    syncDataHTML(panel.querySelector('#bankingExportGrid thead'), next.querySelector('#bankingExportGrid thead'));
    syncDataText(panel.querySelector('.bank-export-count'), next.querySelector('.bank-export-count'));
    const copy = panel.querySelector('#copyBankingExportGridButton'), wantedCopy = next.querySelector('#copyBankingExportGridButton');
    if (copy && wantedCopy) copy.disabled = wantedCopy.disabled;
    const tsv = panel.querySelector('#bankingExportTsv'), wantedTsv = next.querySelector('#bankingExportTsv');
    if (tsv && wantedTsv && tsv.value !== wantedTsv.value) tsv.value = wantedTsv.value;
  }
  // Moving a keyed row can blur its surviving focused control in some webviews.
  if (focused?.isConnected && document.activeElement !== focused) {
    focused.focus({ preventScroll: true });
    if (selection && selection[0] !== null) focused.setSelectionRange(...selection);
  }
  restoreScroll();
}

function updateRosterDataView() {
  if (activeGuildSyncTab === 'eso-members' && document.querySelector('.eso-roster-panel')) {
    updateLiveDataView('.eso-roster-panel', renderEsoRosterPanel(), false, true);
  }
}

function updateMemberLinksView() {
  if (memberLinkDialogOpen || memberLinksReportDialogOpen || discordLastSeenReportDialogOpen) renderGuildSyncTabLayout();
  else if (activeGuildSyncTab === 'discord-members') updateDiscordDataView();
  else if (activeGuildSyncTab === 'eso-members') updateRosterDataView();
}

function updateDiscordDataView() {
  if (activeGuildSyncTab === 'discord-members' && document.querySelector('.discord-member-panel')) {
    updateLiveDataView('.discord-member-panel', renderDiscordMemberDataPanel());
  }
}

function applyBankingBonusData(payload) {
  const selected = raffleBonusRaffles.find(raffle => `${raffle.type}:${raffle.salesEnd}` === selectedBonusRaffle);
  if (payload.bonusSettings) { raffleBonusSettings = payload.bonusSettings; raffleBonusSettingsError = ''; }
  if (Array.isArray(payload.bonusRaffles)) {
    const choices = [...payload.bonusRaffles];
    // Keep the open editor tied to its raffle even if its last purchase disappears.
    if (selected && !choices.some(raffle => `${raffle.type}:${raffle.salesEnd}` === selectedBonusRaffle)) choices.push(selected);
    raffleBonusRaffles = choices;
  }
}

function updateBonusSettingsView() {
  if (activeGuildSyncTab !== 'admin') return;
  const card = document.querySelector('.raffle-bonus-card');
  if (!card) return;
  const restoreScroll = captureGuildSyncScrollPosition(card.parentElement);
  const template = document.createElement('template'); template.innerHTML = renderRaffleBonusSettings();
  const next = template.content.firstElementChild;
  if (!card.querySelector('#raffleBonusSettingsForm')) {
    const replacement = next.cloneNode(true); card.replaceWith(replacement);
    wireRaffleBonusSettings(replacement);
    // The page-level delegated accordion handlers are bound per button.
    wireReportAccordions(reportsAccordion, { refresh: true, root: replacement });
  } else {
    const picker = card.querySelector('#bonusRafflePicker'), wantedPicker = next.querySelector('#bonusRafflePicker');
    if (picker && wantedPicker && picker.innerHTML !== wantedPicker.innerHTML) {
      const value = picker.value; picker.innerHTML = wantedPicker.innerHTML; picker.value = value;
    }
    // A banking poll must never overwrite unsaved bonus edits or a reset preview.
    if (!bonusResetToDefaults && !(raffleBonusDraft?.raffle === selectedBonusRaffle)) {
      syncDataText(card.querySelector('[data-bonus-settings-source]'), next.querySelector('[data-bonus-settings-source]'));
      const fields = card.querySelectorAll('.raffle-bonus-tiers'), wanted = next.querySelectorAll('.raffle-bonus-tiers');
      fields.forEach((fieldset, index) => {
        const target = wanted[index]; if (!target) return;
        if (fieldset.querySelectorAll('input').length !== target.querySelectorAll('input').length) syncDataHTML(fieldset, target);
        else target.querySelectorAll('input').forEach(input => {
          const current = Array.from(fieldset.querySelectorAll('input')).find(item => item.name === input.name);
          if (!current) return;
          if (current.type === 'checkbox') { if (current.checked !== input.checked) current.checked = input.checked; }
          else if (current.value !== input.value) current.value = input.value;
        });
      });
    }
  }
  restoreScroll();
}

function syncReceiptTrayIndicator() {
  const allowed = isAuthenticatedSession() && canEditGuildSyncData() && !userSwitchTransition && !guildSyncSession.user?.user_switch?.active;
  const count = pendingReceiptCount({allowed, unsent: getUnsentDepositMailCount(), queued: allowed ? getPendingDepositMailWriteCount() : 0, written: allowed ? getWrittenDepositMailWaitingCount() : 0});
  void publishReceiptTrayCount(count);
}

function updateBankingDataView() {
  syncReceiptTrayIndicator();
  const tabBar = document.querySelector('.guildsync-tabs');
  if (tabBar) {
    const tabs = renderGuildSyncTabs();
    if (tabBar.innerHTML !== tabs) {
      tabBar.innerHTML = tabs;
      wireGuildSyncTabs();
    }
  }
  updateBonusSettingsView();
  if (activeGuildSyncTab === 'more' && document.querySelector('.bank-deposits-panel')) {
    updateLiveDataView('.bank-deposits-panel', renderBankDepositsPanel(), true);
  }
}

function markBankingLastRefreshNow() {
  bankingLastRefreshValue = new Date().toISOString();
}

async function handleBankingDataUpdated(payload = {}) {
  if (desktopSupport.blocked) return;
  if (!payload?.ok) {
    return;
  }

  bankingEntries = normalizeBankingEntries(payload.entries);
  applyBankingBonusData(payload);
  markBankingLastRefreshNow();

  updateBankingDataView();

  addSystemMessage('banking-data-updated', `Banking data updated. Loaded ${bankingEntries.length} deposit record${bankingEntries.length === 1 ? '' : 's'}.`, {
    ttlMs: TRANSIENT_MESSAGE_TTL_MS
  });
}

async function refreshBankingDataFromBackend(options = {}) {
  const generation = sessionGeneration;
  const silent = Boolean(options.silent);
  const background = Boolean(options.background);

  if (!socket?.connected) {
    if (!silent) {
      addSystemMessage('banking-data-error', 'GuildSync websocket is not connected.', {
        ttlMs: TRANSIENT_MESSAGE_TTL_MS
      });
    }
    return;
  }

  if (!raffleBonusSettings) raffleBonusSettingsError = '';
  if (!background) {
    bankingDataLoading = true;
    updateBankingDataView();
  }

  try {
    const response = await emitSocketWithAck('guildsync:request-banking-data', {}, 30000);
    if (generation !== sessionGeneration || !isAuthenticatedSession()) return;

    if (!response?.ok) {
      throw new Error(response?.message || 'Unable to retrieve banking data.');
    }

    bankingEntries = normalizeBankingEntries(response.entries);
    applyBankingBonusData(response);
    markBankingLastRefreshNow();

    if (!silent) {
      addSystemMessage('banking-data', `Loaded ${bankingEntries.length} banking deposit record${bankingEntries.length === 1 ? '' : 's'}.`, {
        ttlMs: TRANSIENT_MESSAGE_TTL_MS
      });
    }
  } catch (error) {
    if (generation !== sessionGeneration) return;
    if (!raffleBonusSettings) raffleBonusSettingsError = formatError(error);
    if (!silent) {
      addSystemMessage('banking-data-error', formatError(error), {
        ttlMs: TRANSIENT_MESSAGE_TTL_MS
      });
    }
  } finally {
    if (generation !== sessionGeneration) return;
    if (!background) {
      bankingDataLoading = Boolean(options.deferPendingRefresh);
    }
    updateBankingDataView();
    if (!options.deferPendingRefresh) refreshPendingTabData('more');
  }
}

async function refreshDepositMailAvailabilityFromBackend() {
  if(userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;
  if (!socket?.connected || !canEditGuildSyncData() || bankingDataLoading) {
    return;
  }

  await refreshBankingDataFromBackend({ silent: true, background: true });

  if (getUnsentDepositMailCount() <= 0 && getPendingDepositMailWriteCount() > 0) {
    if (esoRunningStatus.running) {
      updateBankingDataView();
    } else {
      schedulePendingDepositMailAutoWrite('availability-refresh');
    }
  }
}

function startDepositMailAvailabilityPolling() {
  if(userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;
  if (depositMailAvailabilityPollTimer) {
    clearInterval(depositMailAvailabilityPollTimer);
  }

  refreshDepositMailAvailabilityFromBackend();
  depositMailAvailabilityPollTimer = window.setInterval(refreshDepositMailAvailabilityFromBackend, DEPOSIT_MAIL_AVAILABILITY_POLL_INTERVAL_MS);
}

function stopDepositMailAvailabilityPolling() {
  if (depositMailAvailabilityPollTimer) {
    clearInterval(depositMailAvailabilityPollTimer);
    depositMailAvailabilityPollTimer = null;
  }
}


async function collectAndSendDepositMailAck(payload = {}) {
  const nativeGeneration=sessionGeneration;
  if(userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;
  if(userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;
  if (!canEditGuildSyncData()) {
    return;
  }

  if (!socket?.connected) {
    addSystemMessage('deposit-mail-ack-pending', 'Deposit mail acknowledgements were found, but GuildSync websocket is not connected yet.', {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
    return;
  }

  try {
    const ackResult = await CollectDepositMailAckFromGuildSyncBanking(payload);
    if(nativeGeneration!==sessionGeneration || userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;
    if (!ackResult?.ok) {
      return;
    }

    const ackEntries = Array.isArray(ackResult.ackEntries) ? ackResult.ackEntries : [];
    if (ackEntries.length === 0) {
      return;
    }

    const response = await emitSocketWithAck('guildsync:mark-deposit-mail-sent', {
      mail_ack: ackEntries,
      mail_request_ids: ackEntries.map((entry) => entry?.mail_request_id || entry?.mailRequestId).filter(Boolean),
      source: 'guildsync-frontend-client',
      file_name: ackResult.fileName || payload.fileName || '',
      file_path: ackResult.filePath || payload.filePath || ''
    }, 30000);

    if (!response?.ok) {
      throw new Error(response?.message || 'Backend rejected the deposit mail acknowledgements.');
    }

    const confirmedIds = Array.isArray(response.mail_request_ids)
      ? response.mail_request_ids
      : Array.isArray(response.mailRequestIds)
        ? response.mailRequestIds
        : [];

    if (confirmedIds.length === 0) {
      addSystemMessage('deposit-mail-ack-none', response.message || 'No matching deposit mail acknowledgements were confirmed by the backend.', {
        ttlMs: TRANSIENT_MESSAGE_TTL_MS
      });
      return;
    }

    if(nativeGeneration!==sessionGeneration || userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;
    const cleanupResult = await CleanupDepositMailAckFromGuildSyncBanking(confirmedIds);
    if (!cleanupResult?.ok) {
      throw new Error(cleanupResult?.message || 'Backend confirmed sent mail, but local mailAck cleanup failed.');
    }

    addSystemMessage('deposit-mail-ack-sent', cleanupResult.message || `Confirmed ${confirmedIds.length} deposit mail acknowledgement(s).`, {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });

    await refreshBankingDataFromBackend({ silent: true });
  } catch (error) {
    addSystemMessage('deposit-mail-ack-error', formatError(error), {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
  }
}

async function flushPendingDepositMailAckCleanup() {
  const nativeGeneration=sessionGeneration;
  if(userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;
  if(userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;
  if (!canEditGuildSyncData()) return;
  if (depositMailAckCleanupFlushRunning) {
    return;
  }
  depositMailAckCleanupFlushRunning = true;
  try {
    if(nativeGeneration!==sessionGeneration || userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;
    const result = await FlushPendingDepositMailAckCleanup();
    if (result?.ok && Number(result.removedCount || 0) > 0) {
      addSystemMessage('deposit-mail-ack-cleanup-flushed', result.message || 'Cleaned up pending deposit mail acknowledgements.', {
        ttlMs: TRANSIENT_MESSAGE_TTL_MS
      });
    }
  } catch (error) {
    addSystemMessage('deposit-mail-ack-cleanup-error', formatError(error), {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
  } finally {
    depositMailAckCleanupFlushRunning = false;
  }
}

async function collectAndSendGuildSyncBankingData(payload = {}) {
  const nativeGeneration=sessionGeneration;
  if(userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;
  if (!canIngestGuildSyncData()) {
    return;
  }

  if (!socket?.connected) {
    addSystemMessage('banking-data-pending', 'Banking SavedVariables changed, but GuildSync websocket is not connected yet. The file was not cleared.', {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
    return;
  }

  bankingDataLoading = true;
  updateBankingDataView();

  try {
    const result = await CollectGuildSyncBankingData(payload);
    if(nativeGeneration!==sessionGeneration || userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;

    if (!result?.ok) {
      addSystemMessage('banking-data-pending', result?.message || 'Banking SavedVariables changed, but no banking data was sent yet.', {
        ttlMs: TRANSIENT_MESSAGE_TTL_MS
      });
      return;
    }

    const collectedEntries = normalizeBankingEntries(result?.data?.entries);
    mergeBankingEntries(collectedEntries);
    const collectedAt = new Date().toISOString();

    const bankingPayload = {
      local_upload_id: createLocalBankingUploadId(),
      authenticated_username: getDisplayName(),
      authenticated_discord_user_id: guildSyncSession?.user?.discord_user_id || '',
      source: 'guildsync-frontend-client',
      file_name: result.fileName || payload.fileName || '',
      file_path: result.filePath || payload.filePath || '',
      collected_at: collectedAt,
      data: result.data || {}
    };

    try {
      await sendQueuedGuildSyncBankingUpload(bankingPayload);
    } catch (sendError) {
      enqueuePendingGuildSyncBankingUpload(bankingPayload);
      throw sendError;
    }

    await refreshBankingDataFromBackend({ silent: true, deferPendingRefresh: true });
  } catch (error) {
    addSystemMessage('banking-data-error', formatError(error), {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
  } finally {
    bankingDataLoading = false;
    updateBankingDataView();
    refreshPendingTabData('more');
  }
}


async function collectAndSendGuildSyncTraderData(payload = {}) {
  const nativeGeneration = sessionGeneration;
  if (userSwitchTransition || guildSyncSession.user?.user_switch?.active) return;
  if (!canIngestGuildSyncData()) return;

  if (!socket?.connected) {
    addSystemMessage('trader-data-pending', 'Trader SavedVariables changed, but GuildSync websocket is not connected yet. The file was not cleared.', {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
    return;
  }

  try {
    const result = await CollectGuildSyncTraderData(payload);
    if (nativeGeneration !== sessionGeneration || userSwitchTransition || guildSyncSession.user?.user_switch?.active) return;

    if (!result?.ok) {
      addSystemMessage('trader-data-pending', result?.message || 'Trader SavedVariables changed, but no trader data was sent yet.', {
        ttlMs: TRANSIENT_MESSAGE_TTL_MS
      });
      return;
    }

    const traderPayload = {
      local_upload_id: createLocalTraderUploadId(),
      authenticated_username: getDisplayName(),
      authenticated_discord_user_id: guildSyncSession?.user?.discord_user_id || '',
      source: 'guildsync-frontend-client',
      file_name: result.fileName || payload.fileName || '',
      file_path: result.filePath || payload.filePath || '',
      collected_at: new Date().toISOString(),
      data: result.data || {}
    };

    try {
      await sendQueuedGuildSyncTraderUpload(traderPayload);
    } catch (sendError) {
      enqueuePendingGuildSyncTraderUpload(traderPayload);
      throw sendError;
    }
  } catch (error) {
    addSystemMessage('trader-data-error', formatError(error), {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
  }
}

function createLocalDepositMailBatchId() {
  return `deposit-mail-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function loadPendingDepositMailBatches() {
  try {
    const raw = window.localStorage.getItem(PENDING_DEPOSIT_MAIL_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item === 'object') : [];
  } catch {
    return [];
  }
}

function savePendingDepositMailBatches(queue) {
  window.localStorage.setItem(PENDING_DEPOSIT_MAIL_STORAGE_KEY, JSON.stringify(Array.isArray(queue) ? queue : []));
}

function enqueuePendingDepositMailBatch(batch) {
  const batchId = String(batch?.mail_batch_id || batch?.mailBatchId || batch?.local_batch_id || createLocalDepositMailBatchId());
  const queue = loadPendingDepositMailBatches().filter((item) => String(item?.mail_batch_id || item?.mailBatchId || item?.local_batch_id || '') !== batchId);
  queue.push({
    ...batch,
    local_batch_id: batchId,
    pending_saved_at: new Date().toISOString()
  });
  savePendingDepositMailBatches(queue);
}

function removePendingDepositMailBatch(batchId) {
  const cleanBatchId = String(batchId || '').trim();
  if (!cleanBatchId) {
    return;
  }
  const queue = loadPendingDepositMailBatches().filter((item) => String(item?.mail_batch_id || item?.mailBatchId || item?.local_batch_id || '') !== cleanBatchId);
  savePendingDepositMailBatches(queue);
}

async function checkoutDepositMailFromBackend() {
  const nativeGeneration=sessionGeneration;
  if(userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;
  if(userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;
  if (!canEditGuildSyncData()) {
    addSystemMessage('deposit-mail-login-required', 'Login required to check out deposit mail.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
    return;
  }

  if (!socket?.connected) {
    addSystemMessage('deposit-mail-socket-error', 'GuildSync websocket is not connected.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
    return;
  }

  const pending = loadPendingDepositMailBatches();
  const availableCount = getUnsentDepositMailCount();
  if (pending.length > 0 && availableCount <= 0) {
    await processPendingDepositMailBatches();
    return;
  }

  depositMailCheckoutRunning = true;
  updateBankingDataView();

  try {
    const response = await emitSocketWithAck('guildsync:checkout-deposit-mail', {
      source: 'guildsync-frontend-client',
      max_records: 100,
      checkout_minutes: 60,
      handoff_protocol: 1
    }, 30000);

    if (!response?.ok) {
      throw new Error(response?.message || 'Backend rejected the deposit mail checkout request.');
    }

    const records = normalizeBankingEntries(response.records);
    if (records.length === 0) {
      addSystemMessage('deposit-mail-none', response.message || 'No unsent deposit mail is available.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
      await refreshBankingDataFromBackend({ silent: true });
      return;
    }

    const batch = {
      mail_batch_id: response.mail_batch_id || response.mailBatchId || createLocalDepositMailBatchId(),
      checked_out_by: response.checked_out_by || response.checkedOutBy || getDisplayName(),
      checked_out_at: new Date().toISOString(),
      records
    };

    enqueuePendingDepositMailBatch(batch);
    await processPendingDepositMailBatches();
  } catch (error) {
    addSystemMessage('deposit-mail-error', formatError(error), { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
  } finally {
    depositMailCheckoutRunning = false;
    updateBankingDataView();
  }
}


function schedulePendingDepositMailAutoWrite(reason = '') {
  if (depositMailPendingWriteAutoTimer || depositMailPendingWriteRunning || !canEditGuildSyncData()) {
    return;
  }

  if (getPendingDepositMailWriteCount() <= 0 || esoRunningStatus.running) {
    return;
  }

  depositMailPendingWriteAutoTimer = window.setTimeout(() => {
    depositMailPendingWriteAutoTimer = null;
    processPendingDepositMailBatches();
  }, 100);
}

async function processPendingDepositMailBatches() {
  const nativeGeneration=sessionGeneration;
  if(userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;
  if(userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;
  if (depositMailPendingWriteAutoTimer) {
    window.clearTimeout(depositMailPendingWriteAutoTimer);
    depositMailPendingWriteAutoTimer = null;
  }

  if (depositMailPendingWriteRunning || !canEditGuildSyncData()) {
    return;
  }

  const queue = loadPendingDepositMailBatches();
  if (queue.length === 0) {
    return;
  }

  await refreshESORunningStatus({ silent: true });
  if (esoRunningStatus.running) {
    addSystemMessage('deposit-mail-waiting-eso', `${queue.length} deposit mail batch${queue.length === 1 ? '' : 'es'} checked out. Close ESO to write them to SavedVariables.`, { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
    updateBankingDataView();
    return;
  }

  depositMailPendingWriteRunning = true;
  updateBankingDataView();

  try {
    for (const batch of queue) {
      if (!canEditGuildSyncData()) return;
      const batchId = String(batch?.mail_batch_id || batch?.mailBatchId || batch?.local_batch_id || '').trim();
      const records = normalizeBankingEntries(batch?.records);
      if (records.length === 0) {
        removePendingDepositMailBatch(batchId);
        continue;
      }

      if (!socket?.connected) {
        throw new Error('Connect to GuildSync before writing checked-out mail to SavedVariables.');
      }
      // Reserve the durable ESO handoff first. Once handed off it may be sent offline,
      // so the backend must not automatically reassign these records.
      const response = await emitSocketWithAck('guildsync:mark-deposit-mail-written-to-eso', {
        mail_batch_id: batchId,
        event_ids: records.map(record => record.eventId).filter(Boolean),
        source: 'guildsync-frontend-client'
      }, 30000);
      if (!response?.ok) {
        throw new Error(response?.message || 'Backend did not authorize the deposit mail handoff.');
      }
      const authorizedIds = new Set((response.records || []).map(record => String(record.eventId || record.event_id || '')));
      const authorizedRecords = records.filter(record => authorizedIds.has(String(record.eventId)));
      if (!authorizedRecords.length) {
        removePendingDepositMailBatch(batchId);
        addSystemMessage('deposit-mail-expired', 'This checkout expired or is no longer assigned to you. Its local pending batch was removed without writing to ESO.', {ttlMs:TRANSIENT_MESSAGE_TTL_MS});
        continue;
      }
      if(nativeGeneration!==sessionGeneration || userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;
      const writeResult = await WriteDepositMailToGuildSyncBanking(authorizedRecords);
      if (!writeResult?.ok) {
        throw new Error(writeResult?.message || 'Deposit mail could not be written to GuildSyncBanking.lua. The batch remains reserved for retry.');
      }

      removePendingDepositMailBatch(batchId);
      addSystemMessage('deposit-mail-written', writeResult.message || `Wrote ${authorizedRecords.length} deposit mail record(s) to GuildSyncBanking.lua.`, { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
    }

    await refreshBankingDataFromBackend({ silent: true });
  } catch (error) {
    addSystemMessage('deposit-mail-write-error', formatError(error), { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
  } finally {
    depositMailPendingWriteRunning = false;
    updateBankingDataView();
  }
}

// Reminders refused a mailAck cleanup while ESO ran; apply the stored IDs now that
// it has exited, the same way deposit mail acknowledgement cleanup is flushed.
async function flushPendingDiscordReminderAckCleanup() {
  if (discordReminderAckCleanupFlushRunning || !isAuthenticatedSession() || !canEditGuildSyncData()) {
    return;
  }

  discordReminderAckCleanupFlushRunning = true;
  try {
    const result = await FlushPendingDiscordReminderAckCleanup();
    if (result?.ok && Number(result.removedCount || 0) > 0) {
      addSystemMessage('discord-reminder-ack-cleanup-flushed', result.message || 'Removed saved reminder acknowledgements.', {
        ttlMs: TRANSIENT_MESSAGE_TTL_MS
      });
    }
  } catch (error) {
    logGuildSyncFileWatcher(`Pending reminder acknowledgement cleanup failed: ${formatError(error)}`);
  } finally {
    discordReminderAckCleanupFlushRunning = false;
  }
}

// Text-only companion to Server Ready: it shows that the desktop client can still see
// the ESO process, the check that gates SavedVariables writes.
function updateESORunningIndicator() {
  const label = document.querySelector('#esoRunningLabel');
  if (!label) {
    return;
  }

  const text = esoRunningStatus.error
    ? 'ESO Status Unknown'
    : esoRunningStatus.running ? 'ESO Running' : 'ESO Not Running';
  label.textContent = text;
  label.title = esoRunningStatus.error || esoRunningStatus.message || text;
}

async function refreshESORunningStatus(options = {}) {
  try {
    const previousRunning = Boolean(esoRunningStatus.running);
    const previousError = String(esoRunningStatus.error || '');
    const status = await GetESORunningStatus();
    esoRunningStatus = {
      running: Boolean(status?.running) || Boolean(status?.error),
      error: String(status?.error || ''),
      message: String(status?.message || '')
    };
    // A failed detector is unknown, not "running", so only a clean report counts.
    reportESOStatusToBackend(esoRunningStatus.running && !esoRunningStatus.error);
    updateESORunningIndicator();

    if (!esoRunningStatus.running) {
      await flushPendingDepositMailAckCleanup();
      await flushPendingDiscordReminderAckCleanup();
    }

    if (previousRunning && !esoRunningStatus.running) {
      addSystemMessage('eso-closed-deposit-mail-flush', 'ESO is no longer running. Processing pending deposit mail SavedVariables work now.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
      await processPendingDepositMailBatches();
      await discordReminderControls.sync().catch(error => {
        addSystemMessage('discord-reminder-sync', formatError(error), { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
      });
      await uploadGuildSyncChatFromFile();
    }

    if (previousRunning !== esoRunningStatus.running || previousError !== esoRunningStatus.error) {
      updateBankingDataView();
    }
  } catch (error) {
    if (!options.silent) {
      addSystemMessage('eso-status-error', formatError(error), { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
    }
  }
}

function startESOStatusPolling() {
  if (esoStatusPollTimer) {
    clearInterval(esoStatusPollTimer);
  }
  refreshESORunningStatus({ silent: true }).then(() => {
    if (!esoRunningStatus.running && getPendingDepositMailWriteCount() > 0) {
      processPendingDepositMailBatches();
    }
    if (!esoRunningStatus.running) {
      uploadGuildSyncChatFromFile();
    }
  });
  esoStatusPollTimer = window.setInterval(() => refreshESORunningStatus({ silent: true }), ESO_STATUS_POLL_INTERVAL_MS);
}

function stopESOStatusPolling() {
  if (esoStatusPollTimer) {
    clearInterval(esoStatusPollTimer);
    esoStatusPollTimer = null;
  }
}

function createLocalBankingUploadId() {
  return `banking-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function loadPendingGuildSyncBankingUploads() {
  try {
    const raw = window.localStorage.getItem(PENDING_BANKING_UPLOADS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item === 'object') : [];
  } catch {
    return [];
  }
}

function savePendingGuildSyncBankingUploads(queue) {
  window.localStorage.setItem(PENDING_BANKING_UPLOADS_STORAGE_KEY, JSON.stringify(Array.isArray(queue) ? queue : []));
}

function enqueuePendingGuildSyncBankingUpload(payload) {
  const uploadId = String(payload?.local_upload_id || createLocalBankingUploadId());
  const queue = loadPendingGuildSyncBankingUploads().filter((item) => item?.local_upload_id !== uploadId);

  queue.push({
    ...payload,
    local_upload_id: uploadId,
    pending_saved_at: new Date().toISOString()
  });

  savePendingGuildSyncBankingUploads(queue);

  addSystemMessage('banking-data-pending', 'Banking data is queued and will retry after GuildSync reconnects.', {
    ttlMs: TRANSIENT_MESSAGE_TTL_MS
  });
}

function removePendingGuildSyncBankingUpload(uploadId) {
  const queue = loadPendingGuildSyncBankingUploads().filter((item) => item?.local_upload_id !== uploadId);
  savePendingGuildSyncBankingUploads(queue);
}

async function processPendingGuildSyncBankingUploads() {
  const nativeGeneration=sessionGeneration;
  if(userSwitchTransition || guildSyncSession.user?.user_switch?.active)return;
  if (bankingUploadQueueProcessing || !socket?.connected || !canIngestGuildSyncData()) {
    return;
  }

  const queue = loadPendingGuildSyncBankingUploads();
  if (queue.length === 0) {
    return;
  }

  bankingUploadQueueProcessing = true;

  try {
    for (const pendingPayload of queue) {
      if (!socket?.connected || !canIngestGuildSyncData()) {
        return;
      }

      await sendQueuedGuildSyncBankingUpload(pendingPayload);
      removePendingGuildSyncBankingUpload(pendingPayload.local_upload_id);
    }
  } catch (error) {
    addSystemMessage('banking-data-pending-error', `Pending banking upload retry failed: ${formatError(error)}`, {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
  } finally {
    bankingUploadQueueProcessing = false;
  }
}

async function sendQueuedGuildSyncBankingUpload(bankingPayload) {
  const nativeGeneration=sessionGeneration;
  if(userSwitchTransition || guildSyncSession.user?.user_switch?.active)throw new Error("Native uploads are paused while switching accounts.");
  if (!socket?.connected) {
    throw new Error('GuildSync websocket is not connected. Banking data was not cleared.');
  }

  const response = await emitSocketWithAck('guildsync:sending-banking-data', bankingPayload, 30000);

  if (!response?.ok) {
    throw new Error(response?.message || response?.error || 'Backend rejected the banking data payload. Banking data was not cleared.');
  }

  if(nativeGeneration!==sessionGeneration || userSwitchTransition || guildSyncSession.user?.user_switch?.active)throw new Error("Account session changed before native commit.");
  const commitResult = await CommitGuildSyncBankingData(
    bankingPayload.file_path || '',
    bankingPayload.file_name || ''
  );

  if (!commitResult?.ok) {
    throw new Error(commitResult?.message || 'Backend confirmed banking data, but the SavedVariables file could not be cleared.');
  }

  addSystemMessage('banking-data-sent', response.message || 'Banking data sent to GuildSync backend.', {
    ttlMs: TRANSIENT_MESSAGE_TTL_MS
  });

  return response;
}

function createLocalTraderUploadId() {
  return `trader-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function loadPendingGuildSyncTraderUploads() {
  try {
    const raw = window.localStorage.getItem(PENDING_TRADER_UPLOADS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item === 'object') : [];
  } catch {
    return [];
  }
}

function savePendingGuildSyncTraderUploads(queue) {
  window.localStorage.setItem(PENDING_TRADER_UPLOADS_STORAGE_KEY, JSON.stringify(Array.isArray(queue) ? queue : []));
}

function enqueuePendingGuildSyncTraderUpload(payload) {
  const uploadId = String(payload?.local_upload_id || createLocalTraderUploadId());
  const queue = loadPendingGuildSyncTraderUploads().filter((item) => item?.local_upload_id !== uploadId);

  queue.push({
    ...payload,
    local_upload_id: uploadId,
    pending_saved_at: new Date().toISOString()
  });

  savePendingGuildSyncTraderUploads(queue);

  addSystemMessage('trader-data-pending', 'Trader data is queued and will retry after GuildSync reconnects.', {
    ttlMs: TRANSIENT_MESSAGE_TTL_MS
  });
}

function removePendingGuildSyncTraderUpload(uploadId) {
  const queue = loadPendingGuildSyncTraderUploads().filter((item) => item?.local_upload_id !== uploadId);
  savePendingGuildSyncTraderUploads(queue);
}

async function processPendingGuildSyncTraderUploads() {
  if (traderUploadQueueProcessing || !socket?.connected || !canIngestGuildSyncData()) {
    return;
  }

  const queue = loadPendingGuildSyncTraderUploads();
  if (queue.length === 0) {
    return;
  }

  traderUploadQueueProcessing = true;

  try {
    for (const pendingPayload of queue) {
      if (!socket?.connected || !canIngestGuildSyncData()) {
        return;
      }

      await sendQueuedGuildSyncTraderUpload(pendingPayload);
      removePendingGuildSyncTraderUpload(pendingPayload.local_upload_id);
    }
  } catch (error) {
    addSystemMessage('trader-data-pending-error', `Pending trader upload retry failed: ${formatError(error)}`, {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
  } finally {
    traderUploadQueueProcessing = false;
  }
}

async function sendQueuedGuildSyncTraderUpload(traderPayload) {
  const nativeGeneration = sessionGeneration;
  if (userSwitchTransition || guildSyncSession.user?.user_switch?.active) throw new Error('Native uploads are paused while switching accounts.');
  if (!socket?.connected) {
    throw new Error('GuildSync websocket is not connected. Trader data was not cleared.');
  }

  const response = await emitSocketWithAck('guildsync:sending-trader-data', traderPayload, 30000);

  if (!response?.ok) {
    throw new Error(response?.message || response?.error || 'Backend rejected the trader data payload. Trader data was not cleared.');
  }

  if (nativeGeneration !== sessionGeneration || userSwitchTransition || guildSyncSession.user?.user_switch?.active) throw new Error('Account session changed before native commit.');
  const commitResult = await CommitGuildSyncTraderData(
    traderPayload.file_path || '',
    traderPayload.file_name || ''
  );

  if (!commitResult?.ok) {
    throw new Error(commitResult?.message || 'Backend confirmed trader data, but the SavedVariables file could not be cleared.');
  }

  addSystemMessage('trader-data-sent', response.message || 'Trader data sent to GuildSync backend.', {
    ttlMs: TRANSIENT_MESSAGE_TTL_MS
  });

  return response;
}

function wireDiscordMemberDataPanel() {
  memberHistoryActions.wire(document.querySelector('.discord-member-panel'));
  if (activeGuildSyncTab !== 'discord-members') {
    return;
  }

  const refreshButton = document.querySelector('#refreshDiscordDataButton');
  if (refreshButton) {
    refreshButton.addEventListener('click', () => requestDiscordDataRefresh());
  }

  const historyButton = document.querySelector('#openDiscordHistoryButton');
  if (historyButton) {
    historyButton.addEventListener('click', () => {
      discordHistoryDialogOpen = true;
      discordHistoryError = '';
      renderGuildSyncTabLayout();
      focusInputById('discordHistorySearchInput');
    });
  }

  const searchInput = document.querySelector('#discordMemberSearch');
  if (searchInput) {
    searchInput.addEventListener('input', (event) => {
      discordSearchText = event.target.value || '';
      discordSearchSelectionStart = event.target.selectionStart;
      discordSearchSelectionEnd = event.target.selectionEnd;
      renderGuildSyncTabLayout({ restoreDiscordSearchFocus: true });
      memberHistoryFallback.schedule('discord');
    });
  }

  document.querySelectorAll('[data-discord-sort-column]').forEach((button) => {
    button.addEventListener('click', () => {
      setDiscordSort(button.dataset.discordSortColumn || 'username');
    });
  });

  const roleSelect = document.querySelector('#discordRoleFilter');
  if (roleSelect) {
    roleSelect.addEventListener('change', (event) => {
      const roleName = String(event.target.value || '').trim();
      if (roleName) {
        discordSelectedRoleNames.add(roleName);
        renderGuildSyncTabLayout();
      }
    });
  }

  document.querySelectorAll('[data-remove-role-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      const roleName = button.dataset.removeRoleFilter || '';
      discordSelectedRoleNames.delete(roleName);
      renderGuildSyncTabLayout();
    });
  });

  const linkStatusSelect = document.querySelector('#discordLinkStatusFilter');
  if (linkStatusSelect) {
    linkStatusSelect.addEventListener('change', (event) => {
      const status = String(event.target.value || '').trim();
      if (status) {
        discordSelectedLinkStatuses.add(status);
        renderGuildSyncTabLayout();
      }
    });
  }

  document.querySelectorAll('[data-remove-discord-link-status-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      const status = button.dataset.removeDiscordLinkStatusFilter || '';
      discordSelectedLinkStatuses.delete(status);
      renderGuildSyncTabLayout();
    });
  });

  document.querySelectorAll('[data-open-member-link-dialog]').forEach((button) => {
    button.addEventListener('click', () => openMemberLinkDialog(button.dataset.openMemberLinkDialog || '', button.dataset.memberLinkValue || ''));
  });

  const clearButton = document.querySelector('#clearDiscordFiltersButton');
  if (clearButton) {
    clearButton.addEventListener('click', () => {
      discordSearchText = '';
      discordSelectedRoleNames.clear();
      discordSelectedLinkStatuses.clear();
      renderGuildSyncTabLayout();
    });
  }
}


async function requestDiscordDataRefresh() {
  if (!canIngestGuildSyncData()) { await refreshDiscordData(); return; }
  if (!socket?.connected) {
    addSystemMessage('discord-refresh-error', 'GuildSync websocket is not connected.', {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
    return;
  }

  discordRefreshRequestRunning = true;
  updateDiscordDataView();

  addSystemMessage('discord-refresh-requested', 'Refresh request sent to GuildSync backend. Waiting for the Discord bot to sync roles and members...', {
    ttlMs: 180000
  });

  try {
    const response = await emitSocketWithAck(
      'guildsync:request-discord-data-refresh',
      {
        requested_by: guildSyncSession?.user?.display_name || guildSyncSession?.user?.username || 'GuildSync Client',
        requested_at: new Date().toISOString()
      },
      180000
    );

    if (!response?.ok) {
      throw new Error(response?.message || 'Unable to request Discord data refresh.');
    }

    addSystemMessage('discord-refresh-requested', response.message || 'Discord data refresh completed.', {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });

    // The backend broadcasts updated member data to every client after the bot finishes.
    // This follow-up fetch keeps this client correct even if the broadcast was missed.
    await refreshDiscordData({ silent: true });
  } catch (error) {
    addSystemMessage('discord-refresh-error', formatError(error), {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
  } finally {
    discordRefreshRequestRunning = false;
    updateDiscordDataView();
  }
}

async function refreshDiscordLastRefreshDate() {
  if (!socket?.connected) {
    return;
  }

  const dateResponse = await emitSocketWithAck('guildsync:request-discord-data-date', {});

  if (dateResponse?.ok) {
    discordLastRefreshValue = dateResponse.value || null;
  }
}

async function handleDiscordMemberDataUpdated(payload = {}) {
  if (desktopSupport.blocked) return;
  if (!payload?.ok) {
    return;
  }

  discordMembers = normalizeDiscordMembers(payload.members);
  discordRoles = normalizeDiscordRoles(payload.roles);

  if (payload.last_refresh) {
    discordLastRefreshValue = payload.last_refresh;
  }

  try {
    await refreshDiscordLastRefreshDate();
  } catch {
    // The member data is still valid even if the date follow-up request fails.
  }

  updateDiscordDataView();
  updateRosterDataView();

  addSystemMessage('discord-data-updated', `Discord data updated. Loaded ${discordMembers.length} member record${discordMembers.length === 1 ? '' : 's'}.`, {
    ttlMs: TRANSIENT_MESSAGE_TTL_MS
  });
}

async function refreshDiscordData(options = {}) {
  const silent = Boolean(options.silent);

  if (!socket?.connected) {
    addSystemMessage('discord-data-error', 'GuildSync websocket is not connected.', {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
    return;
  }

  discordDataLoading = true;
  updateDiscordDataView();

  try {
    const [dateResponse, memberResponse] = await Promise.all([
      emitSocketWithAck('guildsync:request-discord-data-date', {}),
      emitSocketWithAck('guildsync:request-discord-member-dataJSON', {})
    ]);

    if (!dateResponse?.ok) {
      throw new Error(dateResponse?.message || 'Unable to retrieve Discord refresh date.');
    }

    if (!memberResponse?.ok) {
      throw new Error(memberResponse?.message || 'Unable to retrieve Discord member data.');
    }

    discordLastRefreshValue = dateResponse.value || null;
    discordMembers = normalizeDiscordMembers(memberResponse.members);
    discordRoles = normalizeDiscordRoles(memberResponse.roles);

    if (!silent) {
      addSystemMessage('discord-data', `Loaded ${discordMembers.length} Discord member record${discordMembers.length === 1 ? '' : 's'}.`, {
        ttlMs: TRANSIENT_MESSAGE_TTL_MS
      });
    }
  } catch (error) {
    addSystemMessage('discord-data-error', formatError(error), {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
  } finally {
    discordDataLoading = false;
    updateDiscordDataView();
    updateRosterDataView();
    refreshPendingTabData('discord-members');
  }
}

function emitSocketWithAck(eventName, payload = {}, timeoutMs = 30000) {
  const diagnosticKind = ({
    'guildsync:sending-roster-data': 'roster',
    'guildsync:sending-banking-data': 'banking',
    'guildsync:sending-trader-data': 'trader',
    'guildsync:sending-chat-data': 'chat',
    'guildsync:eso-guild-application-message': 'applications'
  })[eventName] || '';
  const request = new Promise((resolve, reject) => {
    const requestGeneration=sessionGeneration;
    const requestSocket=socket;
    if (!(canUseUserSwitch(guildSyncSession.user) && ['guildsync:request-user-switch-options','guildsync:set-user-switch'].includes(eventName)) && !(eventName === 'guildsync:set-role-view' && (guildSyncSession.user?.actual_role || guildSyncSession.user?.role) === 'admin') && !canPerformGuildSyncEvent(guildSyncSession.user?.role,eventName)) {
      reject(new Error('Your current role or view does not have permission to perform this action.'));
      return;
    }
    if (!socket?.connected || !desktopVersionAccepted || desktopSupport.blocked) {
      reject(new Error('GuildSync connection is not supported or not ready.'));
      return;
    }

    let finished = false;

    const timer = window.setTimeout(() => {
      if (finished) {
        return;
      }

      finished = true;
      reject(new Error(`${eventName} timed out.`));
    }, timeoutMs);

    socket.emit(eventName, payload, (response) => {
      if (finished) {
        return;
      }

      finished = true;
      window.clearTimeout(timer);
      if (desktopSupport.blocked || !desktopVersionAccepted) {
        reject(new Error('This GuildSync desktop connection is unsupported or no longer active.'));
        return;
      }
      if(requestGeneration!==sessionGeneration || requestSocket!==socket){reject(new Error('Account session changed.'));return;}
      resolve(response);
    });
  });
  if (!diagnosticKind) return request;
  return request.then(response => {
    if (typeof RecordDesktopDiagnosticSync === 'function') void Promise.resolve(RecordDesktopDiagnosticSync(diagnosticKind, response?.ok !== false, response?.message || `${diagnosticKind} synchronization acknowledged.`)).catch(() => {});
    return response;
  }, error => {
    if (typeof RecordDesktopDiagnosticSync === 'function') void Promise.resolve(RecordDesktopDiagnosticSync(diagnosticKind, false, formatError(error))).catch(() => {});
    throw error;
  });
}

function normalizeDiscordMembers(members) {
  if (!Array.isArray(members)) {
    return [];
  }

  return members
    .map((member) => ({
      discord_id: String(member?.discord_id || member?.id || '').trim(),
      username: String(member?.username || '').trim(),
      global_name: String(member?.global_name || '').trim(),
      server_nickname: String(member?.server_nickname || '').trim(),
      last_seen: String(member?.last_seen || member?.lastSeen || '').trim(),
      last_seen_action: String(member?.last_seen_action || member?.lastSeenAction || '').trim(),
      avatar: String(member?.avatar || '').trim(),
      roles: Array.isArray(member?.roles) ? member.roles.map(normalizeDiscordRole).filter(Boolean) : []
    }))
    .filter((member) => member.discord_id || member.username || member.global_name || member.server_nickname)
    .sort((a, b) => getMemberSortName(a).localeCompare(getMemberSortName(b), undefined, { sensitivity: 'base' }));
}

function normalizeDiscordRoles(roles) {
  if (!Array.isArray(roles)) {
    return [];
  }

  const byRoleKey = new Map();

  for (const role of roles) {
    const normalizedRole = normalizeDiscordRole(role);
    if (!normalizedRole) {
      continue;
    }

    const key = normalizedRole.role_id || normalizeDiscordRoleName(normalizedRole.role_name);
    if (key && !byRoleKey.has(key)) {
      byRoleKey.set(key, normalizedRole);
    }
  }

  return Array.from(byRoleKey.values())
    .sort((a, b) => String(a.role_name || '').localeCompare(String(b.role_name || ''), undefined, { sensitivity: 'base' }));
}

function normalizeDiscordRole(role) {
  if (!role || typeof role !== 'object') {
    return null;
  }

  const roleID = String(role.role_id || role.id || '').trim();
  const roleName = String(role.role_name || role.name || 'Unnamed Role').trim();
  const roleColor = role.role_color ?? role.color ?? null;

  return {
    role_id: roleID,
    role_name: roleName || 'Unnamed Role',
    role_color: roleColor,
    role_position: Number(role.role_position ?? role.position ?? 0) || 0
  };
}

function getFilteredDiscordMembers() {
  const search = discordSearchText.trim().toLowerCase();
  const selectedRoleNames = Array.from(discordSelectedRoleNames);

  const filteredMembers = discordMembers.filter((member) => {
    if (search) {
      const haystack = [
        member.username,
        member.global_name,
        member.server_nickname,
        member.discord_id,
        ...member.roles.map((role) => role.role_name)
      ]
        .join(' ')
        .toLowerCase();

      if (!haystack.includes(search)) {
        return false;
      }
    }

    if (selectedRoleNames.length > 0) {
      const memberRoleNames = new Set(member.roles.map((role) => role.role_name));
      if (!selectedRoleNames.some((roleName) => memberRoleNames.has(roleName))) {
        return false;
      }
    }

    if (!memberLinkFilterSetMatches(discordSelectedLinkStatuses, getDiscordMemberLinkFilterStatus(member))) {
      return false;
    }

    return true;
  });

  return sortDiscordMembers(filteredMembers);
}

function sortDiscordMembers(members) {
  const directionMultiplier = discordSortDirection === 'desc' ? -1 : 1;

  return [...members].sort((a, b) => {
    const valueA = getDiscordSortValue(a, discordSortColumn);
    const valueB = getDiscordSortValue(b, discordSortColumn);
    const comparison = valueA.localeCompare(valueB, undefined, {
      sensitivity: 'base',
      numeric: true
    });

    if (comparison !== 0) {
      return comparison * directionMultiplier;
    }

    return getMemberSortName(a).localeCompare(getMemberSortName(b), undefined, {
      sensitivity: 'base',
      numeric: true
    });
  });
}

function getDiscordSortValue(member, column) {
  if (column === 'display_name') return discordDisplayName(member);
  if (column === 'global_name') {
    return member.global_name || '';
  }

  if (column === 'server_nickname') {
    return member.server_nickname || '';
  }

  if (column === 'roles') {
    return (member.roles || [])
      .map((role) => role.role_name || '')
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
      .join(' ');
  }

  return member.username || member.discord_id || '';
}

function setDiscordSort(column) {
  const allowedColumns = new Set(['display_name', 'username', 'global_name', 'server_nickname', 'roles']);
  const nextColumn = allowedColumns.has(column) ? column : 'username';

  if (discordSortColumn === nextColumn) {
    discordSortDirection = discordSortDirection === 'asc' ? 'desc' : 'asc';
  } else {
    discordSortColumn = nextColumn;
    discordSortDirection = 'asc';
  }

  renderGuildSyncTabLayout();
}

function renderDiscordSortableHeader(column, label) {
  const isActive = discordSortColumn === column;
  const directionText = discordSortDirection === 'asc' ? 'ascending' : 'descending';
  const arrow = isActive
    ? discordSortDirection === 'asc'
      ? '▲'
      : '▼'
    : '↕';

  return `
    <th aria-sort="${isActive ? directionText : 'none'}">
      <button
        class="discord-sort-header${isActive ? ' active' : ''}"
        type="button"
        data-discord-sort-column="${escapeAttribute(column)}"
        title="Sort ${escapeAttribute(label)} ${isActive && discordSortDirection === 'asc' ? 'descending' : 'ascending'}"
      >
        <span>${escapeHtml(label)}</span>
        <span class="discord-sort-arrow" aria-hidden="true">${arrow}</span>
      </button>
    </th>
  `;
}

function restoreDiscordSearchFocus() {
  const searchInput = document.querySelector('#discordMemberSearch');

  if (!searchInput) {
    return;
  }

  searchInput.focus({ preventScroll: true });

  if (typeof searchInput.setSelectionRange === 'function') {
    const start = Number.isInteger(discordSearchSelectionStart)
      ? discordSearchSelectionStart
      : searchInput.value.length;
    const end = Number.isInteger(discordSearchSelectionEnd)
      ? discordSearchSelectionEnd
      : start;

    searchInput.setSelectionRange(start, end);
  }
}

function restoreRosterSearchFocus() {
  const searchInput = document.querySelector('#rosterMemberSearch');

  if (!searchInput) {
    return;
  }

  searchInput.focus({ preventScroll: true });

  if (typeof searchInput.setSelectionRange === 'function') {
    const start = Number.isInteger(rosterSearchSelectionStart)
      ? rosterSearchSelectionStart
      : searchInput.value.length;
    const end = Number.isInteger(rosterSearchSelectionEnd)
      ? rosterSearchSelectionEnd
      : start;

    searchInput.setSelectionRange(start, end);
  }
}

function getAllDiscordRoleNames() {
  // Include synced roles even before any member has been assigned to them.
  const roleNames = new Set(discordRoles.map(role => role.role_name).filter(Boolean));

  for (const member of discordMembers) {
    for (const role of member.roles) {
      if (role.role_name) {
        roleNames.add(role.role_name);
      }
    }
  }

  return Array.from(roleNames).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

function getDiscordMemberColor(member) {
  // Resolve fresh role records so color and hierarchy edits apply to member snapshots.
  const roles = (member.roles || [])
    .map(role => discordRoles.find(current => current.role_id && current.role_id === role.role_id) || role)
    .filter(role => Number(role.role_color) > 0)
    .sort((left, right) => {
      const difference = (Number(right.role_position) || 0) - (Number(left.role_position) || 0);
      if (difference) return difference;
      // Discord gives the lower snowflake precedence at equal positions.
      if (/^\d+$/.test(left.role_id) && /^\d+$/.test(right.role_id)) {
        const a = BigInt(left.role_id), b = BigInt(right.role_id);
        return a < b ? -1 : a > b ? 1 : 0;
      }
      return 0;
    });
  return discordRoleColorToHex(roles[0]?.role_color);
}

function renderDiscordMemberRow(member) {
  const avatarURL = getDiscordMemberAvatarURL(member);
  const displayName = getMemberSortName(member);
  const roles = (member.roles || []).map(role => discordRoles.find(current => current.role_id && current.role_id === role.role_id) || role);
  const rowColor = getDiscordMemberColor(member);

  return `
    <tr style="color: ${rowColor};" data-discord-user-id="${escapeAttribute(member.discord_id || '')}">
      <td>
        <div class="discord-member-cell">
          <div class="discord-member-avatar">
            ${avatarURL
      ? `<img src="${escapeAttribute(avatarURL)}" alt="${escapeAttribute(displayName)}" />`
      : `<span>${escapeHtml(getInitials(displayName))}</span>`}
          </div>
          <span>${escapeHtml(displayName)}</span>
        </div>
      </td>
      <td>${escapeHtml(member.username || member.discord_id || 'Unknown')}</td>
      <td>${escapeHtml(member.global_name || '')}</td>
      <td>${escapeHtml(member.server_nickname || '')}</td>
      <td>
        <div class="discord-member-roles">
          ${roles.length > 0
      ? roles.map((role) => renderDiscordRoleBadge(role)).join('')
      : '<span class="discord-no-roles">No roles</span>'}
        </div>
      </td>
      <td class="member-history-cell">${renderMemberHistoryButton({kind:'discord',id:member.discord_id,name:displayName})}</td>
      <td class="member-link-action-cell">${renderMemberLinkStatusButton({ mode: 'discord-to-eso', discordUserId: member.discord_id })}</td>
    </tr>
  `;
}

function renderEmptyDiscordMemberRow() {
  const message = discordDataLoading
    ? 'Loading Discord member data...'
    : 'No Discord members found.';

  return `
    <tr>
      <td colspan="7" class="discord-empty-row">${escapeHtml(message)}</td>
    </tr>
  `;
}

function renderDiscordRoleBadge(role) {
  const hexColor = discordRoleColorToHex(role.role_color);
  const textColor = getReadableTextColor(hexColor);
  const roleStyle = buildFilledRoleStyle(hexColor, textColor);

  return `
    <span
      class="discord-role-badge"
      title="${escapeAttribute(role.role_name)}"
      style="${roleStyle}"
    >${escapeHtml(role.role_name)}</span>
  `;
}

function renderRoleFilterChip(roleName) {
  const role = findRoleByName(roleName);
  const hexColor = discordRoleColorToHex(role?.role_color);
  const textColor = getReadableTextColor(hexColor);
  const roleStyle = buildFilledRoleStyle(hexColor, textColor);

  return `
    <button
      class="discord-role-filter-chip"
      type="button"
      data-remove-role-filter="${escapeAttribute(roleName)}"
      style="${roleStyle}"
      title="Remove ${escapeAttribute(roleName)} filter"
    >
      <span>${escapeHtml(roleName)}</span>
      <span aria-hidden="true">×</span>
    </button>
  `;
}

function findRoleByRosterRankName(rankName) {
  const candidateNames = getDiscordRoleNamesForRosterRank(rankName);

  for (const candidateName of candidateNames) {
    const role = findRoleByName(candidateName);
    if (role) {
      return role;
    }
  }

  return null;
}

function getDiscordRoleNamesForRosterRank(rankName) {
  const cleanRankName = String(rankName || '').trim();

  if (!cleanRankName) {
    return [];
  }

  const normalizedRankName = normalizeDiscordRoleName(cleanRankName);
  const rankAliases = {
    associate: ['Associates', 'Associate'],
    associates: ['Associates', 'Associate'],
    soldier: ['Soldiers', 'Soldier'],
    soldiers: ['Soldiers', 'Soldier'],
    capo: ['Capo', 'Capos'],
    capos: ['Capo', 'Capos'],
    gangster: ['Gangsters', 'Gangster'],
    gangsters: ['Gangsters', 'Gangster'],
    caporegime: ['CapoRegime', 'Capo Regime', 'Capo Regimes', 'Caporegimes'],
    caporegimes: ['Caporegimes', 'CapoRegime', 'Capo Regime', 'Capo Regimes'],
    consiglieres: ['Consigliere', 'Consiglieres'],
    consigliere: ['Consigliere', 'Consiglieres']
  };

  const candidates = rankAliases[normalizedRankName] || [cleanRankName];

  return Array.from(new Set([...candidates, cleanRankName].filter(Boolean)));
}

function normalizeDiscordRoleName(roleName) {
  return String(roleName || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function findRoleByName(roleName) {
  const normalizedRoleName = normalizeDiscordRoleName(roleName);

  if (!normalizedRoleName) {
    return null;
  }

  const directRole = discordRoles.find((item) => normalizeDiscordRoleName(item.role_name) === normalizedRoleName);
  if (directRole) {
    return directRole;
  }

  for (const member of discordMembers) {
    const role = member.roles.find((item) => normalizeDiscordRoleName(item.role_name) === normalizedRoleName);
    if (role) {
      return role;
    }
  }

  return null;
}

function discordRoleColorToHex(decimalColor) {
  const colorNumber = Number(decimalColor);

  if (!Number.isFinite(colorNumber) || colorNumber <= 0) {
    return '#64748b';
  }

  return `#${Math.max(0, Math.min(0xFFFFFF, Math.trunc(colorNumber))).toString(16).padStart(6, '0')}`;
}


function buildFilledRoleStyle(hexColor, textColor) {
  return [
    `--role-fill-top: ${mixHexColor(hexColor, '#ffffff', 0.16)}`,
    `--role-fill-bottom: ${mixHexColor(hexColor, '#000000', 0.10)}`,
    `--role-fill-glow: ${hexToRgba(hexColor, 0.28)}`,
    `--role-fill-edge: ${hexToRgba(hexColor, 0.46)}`,
    `color: ${textColor}`
  ].join('; ');
}

function mixHexColor(hexColor, mixWithHexColor, amount) {
  const base = parseHexColor(hexColor) || parseHexColor('#64748b');
  const mix = parseHexColor(mixWithHexColor) || parseHexColor('#ffffff');
  const ratio = Math.max(0, Math.min(1, Number(amount) || 0));

  const red = Math.round(base.red + (mix.red - base.red) * ratio);
  const green = Math.round(base.green + (mix.green - base.green) * ratio);
  const blue = Math.round(base.blue + (mix.blue - base.blue) * ratio);

  return `#${toHexPair(red)}${toHexPair(green)}${toHexPair(blue)}`;
}

function parseHexColor(hexColor) {
  const hex = String(hexColor || '').replace('#', '');

  if (!/^[0-9a-f]{6}$/i.test(hex)) {
    return null;
  }

  return {
    red: parseInt(hex.slice(0, 2), 16),
    green: parseInt(hex.slice(2, 4), 16),
    blue: parseInt(hex.slice(4, 6), 16)
  };
}

function toHexPair(value) {
  return Math.max(0, Math.min(255, value)).toString(16).padStart(2, '0');
}

function hexToRgba(hexColor, alpha) {
  const hex = String(hexColor || '#64748b').replace('#', '');
  const value = /^[0-9a-f]{6}$/i.test(hex) ? hex : '64748b';
  const red = parseInt(value.slice(0, 2), 16);
  const green = parseInt(value.slice(2, 4), 16);
  const blue = parseInt(value.slice(4, 6), 16);

  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

function getReadableTextColor(hexColor) {
  const hex = String(hexColor || '#64748b').replace('#', '');

  if (!/^[0-9a-f]{6}$/i.test(hex)) {
    return '#E5E7EB';
  }

  const red = parseInt(hex.slice(0, 2), 16);
  const green = parseInt(hex.slice(2, 4), 16);
  const blue = parseInt(hex.slice(4, 6), 16);
  const brightness = (red * 299 + green * 587 + blue * 114) / 1000;

  return brightness > 150 ? '#0F172A' : '#F8FAFC';
}

function getDiscordMemberAvatarURL(member) {
  const avatar = String(member?.avatar || '').trim();
  const discordID = String(member?.discord_id || '').trim();

  if (!avatar) {
    return '';
  }

  if (avatar.startsWith('http://') || avatar.startsWith('https://')) {
    return avatar;
  }

  if (!discordID) {
    return '';
  }

  const extension = avatar.startsWith('a_') ? 'gif' : 'png';

  return `https://cdn.discordapp.com/avatars/${encodeURIComponent(discordID)}/${encodeURIComponent(avatar)}.${extension}?size=64`;
}

function getMemberSortName(member) {
  return discordDisplayName(member);
}

function formatDiscordRefreshDate(value) {
  const cleanValue = String(value || '').trim();

  if (!cleanValue) {
    return 'Not refreshed yet';
  }

  const date = new Date(cleanValue);

  if (Number.isNaN(date.getTime())) {
    return cleanValue;
  }

  return date.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}

function updateUserAdministrationBadge(count) {
  const admin=guildSyncSession.user?.role==='admin',value=admin?Number(count)||0:0;
  const badge=document.querySelector('#userPendingBadge');if(badge)badge.innerHTML=pendingBadge(value);
  const menuCount=document.querySelector('#userAdminMenuCount');if(menuCount)menuCount.textContent=value?`${value} pending`:'';
  const button=document.querySelector('#discordAvatarButton');if(button)button.setAttribute('aria-label',value?`GuildSync profile menu, ${value} pending account requests`:'GuildSync profile menu');
}

function handleCurrentAccountProfile(user) {
  if(!user)return;
  if(user.user_switch?.epoch===guildSyncSession.user?.user_switch?.epoch && user.user_switch?.revision!=null && Number(user.user_switch.revision)<Number(guildSyncSession.user?.user_switch?.revision||0))return;
  if(user.discord_user_id!==guildSyncSession.user?.discord_user_id || user.role!==guildSyncSession.user?.role || Boolean(user.user_switch?.active)!==Boolean(guildSyncSession.user?.user_switch?.active)){applyUserSwitchProfile(user);return;}
  const previousRole=guildSyncSession.user.role,previousSystemAdmin=guildSyncSession.user.system_admin;guildSyncSession.user={...user};
  if(previousRole!==user.role)void voiceHotkey.invalidateAccess();
  if(previousRole!==user.role||previousSystemAdmin!==user.system_admin){
    userAdministrationPanel.reset();adminConfigurationPanel.clear();sheetsExportQueuePanel.clear();systemDiagnosticsPanel.reset();
    if (!canEditGuildSyncRole(user.role)) { bankingMoveDialogOpen=false;manualBiweeklyTicketDialogOpen=false; }
    renderGuildSyncTabLayout();
    void syncGuildSyncFileWatcherWithAuthState({silent:true});
    if(canIngestGuildSyncRole(user.role)){processPendingGuildSyncBankingUploads();processPendingGuildSyncRosterUploads();processPendingGuildSyncApplicationsUploads();processPendingGuildSyncTraderUploads();}
    if(canEditGuildSyncRole(user.role))startDepositMailAvailabilityPolling();
    else stopDepositMailAvailabilityPolling();
  }
  renderDiscordArea();userAdministrationPanel.start();void refreshDiscordReminderAccess();
}

function renderDiscordArea() {
  syncReceiptTrayIndicator();
  resetGuildToolsLauncher();
  const area = document.querySelector('#discordArea');
  if (!area) {
    return;
  }

  closeProfileMenu(false);

  if (isAuthenticatedSession()) {
    const user = guildSyncSession.user || {};
    const displayName = getDisplayName();
    const avatarURL = getAvatarURL(user);
    const initials = getInitials(displayName);

    area.innerHTML = `
      <div class="discord-profile-wrap">
        <button id="discordAvatarButton" class="discord-avatar-button" type="button" title="Open GuildSync user menu" aria-label="GuildSync profile menu">
          ${avatarURL
        ? `<img src="${escapeAttribute(avatarURL)}" alt="${escapeAttribute(displayName)}" class="discord-avatar-image" />`
        : `<span class="discord-avatar-fallback">${escapeHtml(initials)}</span>`
      }
        </button>
        <span id="userPendingBadge" class="user-pending-badge-wrap"></span>
        <div id="discordProfileMenu" class="discord-profile-menu" aria-hidden="true"></div>
      </div>
    `;

    wireGuildToolsLauncher(area, {openExternal: BrowserOpenURL, closeProfile: () => closeProfileMenu()});
    updateUserAdministrationBadge(userAdministrationPanel.count);
    const avatarButton = document.querySelector('#discordAvatarButton');

    avatarButton.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      toggleProfileMenu();
    });

    avatarButton.addEventListener('click', () => {
      toggleProfileMenu();
    });

    return;
  }

  area.innerHTML = renderDiscordLoginButton();

  document
    .querySelector('#discordLoginButton')
    .addEventListener('click', startDiscordLogin);
}

function renderDiscordLoginButton(buttonID = 'discordLoginButton') {
  return `
    <button id="${escapeAttribute(buttonID)}" class="discord-login-button" type="button">
      <span class="discord-icon-wrap" aria-hidden="true">
        <svg class="discord-icon" viewBox="0 0 127.14 96.36" xmlns="http://www.w3.org/2000/svg">
          <path fill="currentColor" d="M107.7,8.07A105.15,105.15,0,0,0,81.47,0a72.06,72.06,0,0,0-3.36,6.83A97.68,97.68,0,0,0,49,6.83,72.37,72.37,0,0,0,45.64,0,105.89,105.89,0,0,0,19.39,8.09C2.79,33.35-1.71,57.98.54,82.26A105.73,105.73,0,0,0,32.71,96.36a77.7,77.7,0,0,0,6.89-11.26,68.42,68.42,0,0,1-10.85-5.18c.91-.66,1.8-1.34,2.66-2A75.57,75.57,0,0,0,95.73,78c.87.71,1.76,1.39,2.66,2a68.68,68.68,0,0,1-10.87,5.19,77,77,0,0,0,6.89,11.25A105.25,105.25,0,0,0,126.6,82.25C129.24,54.09,122.09,29.69,107.7,8.07ZM42.45,65.69C35.93,65.69,30.6,59.77,30.6,52.49s5.23-13.2,11.85-13.2S54.3,45.21,54.3,52.49,49.06,65.69,42.45,65.69Zm42.24,0c-6.52,0-11.85-5.92-11.85-13.2s5.24-13.2,11.85-13.2S96.54,45.21,96.54,52.49,91.3,65.69,84.69,65.69Z"/>
        </svg>
      </span>
      <span>Login with Discord</span>
    </button>
  `;
}

function toggleProfileMenu() {
  if (profileMenuOpen) {
    closeProfileMenu();
    return;
  }

  document.querySelector('.guild-tools-launcher')?.removeAttribute('open');
  openProfileMenu();
}


function renderProfileFileWatcherSection(status = guildSyncFileWatcherStatus) {
  if (!canIngestGuildSyncData()) return '<p class="roster-history-muted">Approved GuildSync access is required to upload files.</p>';
  const files = Array.isArray(status?.files) ? status.files : [];
  const directory = String(status?.directory || '').trim();
  const watching = Boolean(status?.watching);

  if (files.length === 0) {
    return `
      <div class="profile-filewatch-empty">No SavedVariables files are configured.</div>
    `;
  }

  return `
    <div class="profile-filewatch-list">
      ${files.map((file) => {
    const key = String(file?.key || file?.fileName || '').trim();
    const fileName = String(file?.fileName || 'SavedVariables file').trim();
    const filePath = String(file?.filePath || (directory ? `${directory}\\${fileName}` : fileName)).trim();
    const enabled = file?.enabled !== false;
    const active = watching && enabled;
    const toggleID = `profileFileWatchToggle-${sanitizeID(key || fileName)}`;

    return `
          <label class="profile-filewatch-item ${enabled ? 'enabled' : 'disabled'}" title="${escapeAttribute(filePath)}">
            <span class="profile-filewatch-main">
              <span class="profile-filewatch-name">${escapeHtml(fileName)}</span>
              <span class="profile-filewatch-state">${active ? 'Watching' : enabled ? 'On' : 'Off'}</span>
            </span>
            <input
              id="${escapeAttribute(toggleID)}"
              class="profile-filewatch-toggle"
              type="checkbox"
              data-filewatch-key="${escapeAttribute(key)}"
              ${enabled ? 'checked' : ''}
              aria-label="Turn file watch ${enabled ? 'off' : 'on'} for ${escapeAttribute(fileName)}"
            />
          </label>
        `;
  }).join('')}
    </div>
  `;
}

// The manual ships inside the desktop app's own assets, so it opens in an in-app
// window. The browser action uses the backend-hosted copy of the current page.
function openUserManual() {
  if (document.querySelector('#userManualOverlay')) {
    return;
  }
  const overlay = document.createElement('div');
  overlay.id = 'userManualOverlay';
  overlay.className = 'roster-history-overlay user-manual-overlay';
  overlay.innerHTML = `
    <div class="roster-history-dialog user-manual-dialog" role="dialog" aria-modal="true" aria-labelledby="userManualTitle">
      <div class="roster-history-header">
        <div><h3 id="userManualTitle">GuildSync User Manual</h3><p>Every page lists its sections, so you can jump straight to the thing you need.</p></div>
        <div class="user-manual-actions">
          <button class="bank-export-button user-manual-external" type="button">Open in browser ↗</button>
          <button class="roster-history-close modal-close-button user-manual-close" type="button" aria-label="Close the user manual">&times;</button>
        </div>
      </div>
      <p class="user-manual-browser-status" role="status" hidden></p>
      <iframe class="user-manual-frame" src="/manual/index.html" title="GuildSync user manual"></iframe>
    </div>`;
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) overlay.remove();
  });
  overlay.querySelector('.user-manual-external').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const status = overlay.querySelector('.user-manual-browser-status');
    status.hidden = true;
    button.disabled = true;
    try {
      let currentPage = null;
      try {
        const location = overlay.querySelector('.user-manual-frame').contentWindow.location;
        currentPage = {pathname: location.pathname, hash: location.hash};
      } catch { /* A frame that is still loading opens the help index instead. */ }
      await BrowserOpenURL(manualBrowserURL(currentPage, guildSyncSession.socket_url));
    } catch (error) {
      status.textContent = `Could not open the manual in your browser: ${formatError(error)}`;
      status.hidden = false;
    } finally {
      button.disabled = false;
    }
  });
  overlay.querySelector('.user-manual-close').addEventListener('click', () => overlay.remove());
  document.body.append(overlay);

  // The bundled pages are already showing. If Administrator Configuration asks
  // for the server's copy, swap to it and fall back if it never arrives.
  const frame = overlay.querySelector('.user-manual-frame');
  const status = overlay.querySelector('.user-manual-browser-status');
  const helpServerURL = guildSyncSession.socket_url || 'https://guildsync.perdues.me';
  let online = false;
  let fallbackTimer = null;
  frame.addEventListener('load', () => {
    if (online) clearTimeout(fallbackTimer);
  });
  void loadOnlineManualURL(helpServerURL).then((onlineURL) => {
    if (!onlineURL || !overlay.isConnected) return;
    online = true;
    frame.src = onlineURL;
    fallbackTimer = setTimeout(() => {
      if (!online) return;
      online = false;
      frame.src = '/manual/index.html';
      status.textContent = 'The online help did not respond, so this is the copy inside GuildSync.';
      status.hidden = false;
    }, 7000);
  });
}

function renderOpenProfileMenuContents() {
  const menu = document.querySelector('#discordProfileMenu');
  if (!menu) {
    return;
  }

  const displayName = getDisplayName();
  const rank = guildSyncSession.user?.role || 'member';

  menu.innerHTML = `
    <section class="profile-card">
      <div class="profile-card-title">GuildSync Profile</div>
      <div class="profile-row">
        <span class="profile-label">Name</span>
        <span class="profile-value">${escapeHtml(displayName)}</span>
      </div>
      <div class="profile-row">
        <span class="profile-label">Role</span>
        <span class="profile-value">${escapeHtml(formatRank(rank))}</span>
      </div>
      <div class="profile-row">
        <span class="profile-label">Client Version</span>
        <span class="profile-value">${escapeHtml(GUILDSYNC_APP_VERSION)}</span>
      </div>
      <label id="profileStartAtLoginRow" class="profile-row profile-start-at-login-row" hidden>
        <span class="profile-label">Start GuildSync at login</span>
        <input id="profileStartAtLogin" type="checkbox" aria-label="Start GuildSync when you log in to this computer" />
      </label>
      <label id="profileStartMinimizedRow" class="profile-row profile-start-at-login-row" hidden>
        <span class="profile-label">Start GuildSync minimized</span>
        <input id="profileStartMinimized" type="checkbox" aria-label="Start GuildSync minimized to the tray" />
      </label>
      <label id="profileMinimizeToTrayRow" class="profile-row profile-start-at-login-row" hidden>
        <span class="profile-label">Minimize to tray</span>
        <input id="profileMinimizeToTray" type="checkbox" aria-label="Keep GuildSync in the tray when the window is closed" />
      </label>
      <div class="profile-section profile-filewatch-section">
        <div class="profile-section-header">
          <span>File Watch</span>
          <span class="profile-section-subtitle">${guildSyncFileWatcherStatus?.watching ? 'Active' : 'Stopped'}</span>
        </div>
        ${renderProfileFileWatcherSection()}
        <div class="profile-user-settings-mount">
          <button id="openUserManualButton" class="profile-menu-link" type="button" title="Open the online GuildSync help in your browser">
            <span class="profile-menu-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></span>
            <span class="profile-menu-label">Help</span>
          </button>
          <button id="openUserSettingsButton" class="profile-menu-link" type="button">
            <span class="profile-menu-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></span>
            <span class="profile-menu-label">User Settings</span>
          </button>
        </div>
      </div>
      <div id="voiceHotkeyMount">${voiceHotkey.renderVoice()}</div>
      ${renderUserSwitchControls(guildSyncSession.user,userSwitchOptions)}
      ${guildSyncSession.user?.role==='admin'?`<section class="profile-section profile-user-management-section" aria-label="User Management"><div class="profile-section-header">User Management</div><button id="manageGuildSyncUsersButton" class="profile-menu-link user-admin-menu-button" type="button"><span class="profile-menu-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></span><span class="profile-menu-label">Manage GuildSync Users</span><span id="userAdminMenuCount" class="profile-menu-count"></span></button></section>`:''}
      <button id="discordLogoutButton" class="profile-menu-link profile-logout-button" type="button"><span class="profile-menu-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg></span><span class="profile-menu-label">Logout</span></button>
    </section>
  `;

  voiceHotkey.wire(menu);
  decorateProfileMenu(menu, {openExternal: BrowserOpenURL, openSections: profileOpenSections, onDesktopClose: () => voiceHotkey.close()});
  menu.querySelector('#openUserManualButton')?.addEventListener('click', () => openUserManual());
  menu.querySelector('#returnToMyAccount')?.addEventListener('click',()=>void changeGuildSyncUser(null));
  menu.querySelector('#switchGuildSyncAccount')?.addEventListener('change',event=>{if(event.target.value)void changeGuildSyncUser(event.target.value);});
  menu.querySelectorAll('[data-role-view]').forEach(button=>button.addEventListener('click',()=>void changeGuildSyncRoleView(button.dataset.roleView)));
  document.querySelector('#manageGuildSyncUsersButton')?.addEventListener('click',()=>{closeProfileMenu(false);userAdministrationPanel.open();});
  updateUserAdministrationBadge(userAdministrationPanel.count);
  document
    .querySelector('#discordLogoutButton')
    ?.addEventListener('click', logoutGuildSync);

  document
    .querySelector('#associateTicketReportButton')
    ?.addEventListener('click', () => {
      closeProfileMenu(false);
      openAssociatePromotionReportDialog();
    });

  document
    .querySelectorAll('.profile-filewatch-toggle')
    .forEach((toggle) => {
      toggle.addEventListener('change', handleProfileFileWatchToggleChange);
    });

  // The menu re-renders its contents and the tools decorator moves this button, so
  // the click is handled by the menu element itself instead of the button node.
  if (!menu.dataset.userSettingsWired) {
    menu.dataset.userSettingsWired = '1';
    menu.addEventListener('click', (event) => {
      if (!event.target.closest?.('#openUserSettingsButton')) return;
      event.preventDefault();
      closeProfileMenu(false);
      openUserSettingsDialog();
    });
  }

  // Login item: the profile menu is the one place this is set, and the host owns it.
  menu.querySelector('#profileStartAtLogin')?.addEventListener('change', (event) => {
    void saveStartAtLoginPreference(event.target.checked);
  });
  menu.querySelector('#profileMinimizeToTray')?.addEventListener('change', (event) => {
    void saveMinimizeToTrayPreference(event.target.checked);
  });
  menu.querySelector('#profileStartMinimized')?.addEventListener('change', async (event) => {
    const input = event.target;
    const enabled = input.checked;
    input.disabled = true;
    try { await AppBridge.SetStartMinimized(enabled); }
    catch (error) { input.checked = !enabled; addSystemMessage('start-minimized-error', formatError(error), {ttlMs: TRANSIENT_MESSAGE_TTL_MS}); }
    finally { input.disabled = false; }
  });
  void refreshStartAtLoginPreference();
}

// Both top rows describe host behaviour: "Start GuildSync at login" registers the
// operating system login item (Windows Run key, macOS LaunchAgent, XDG autostart
// entry) and "Minimize to tray" decides whether closing the window hides it. The
// menu only forwards the choice and shows what the host reports; the web client has
// no such bindings, so both rows stay hidden there.
function desktopPreferencesBridge() {
  return typeof AppBridge?.GetDesktopPreferences === 'function' ? AppBridge : null;
}

async function refreshStartAtLoginPreference() {
  const row = document.querySelector('#profileStartAtLoginRow');
  const input = document.querySelector('#profileStartAtLogin');
  const trayRow = document.querySelector('#profileMinimizeToTrayRow');
  const trayInput = document.querySelector('#profileMinimizeToTray');
  const bridge = desktopPreferencesBridge();

  if (!row || !input || !bridge) {
    return;
  }

  try {
    const prefs = await bridge.GetDesktopPreferences();

    if (prefs?.startAtLoginSupported) {
      input.checked = Boolean(prefs.startAtLogin);
      row.hidden = false;
    }

    // Only offer the tray row where there is a tray to minimize into; without one
    // closing the window has to keep quitting.
    if (prefs?.trayAvailable && trayRow && trayInput) {
      trayInput.checked = Boolean(prefs.closeToTray);
      const minimizedRow = document.querySelector('#profileStartMinimizedRow');
      const minimizedInput = document.querySelector('#profileStartMinimized');
      if (minimizedRow && minimizedInput) { minimizedRow.hidden = false; minimizedInput.checked = Boolean(prefs.startMinimized); }
      trayRow.hidden = false;
    }
  } catch (error) {
    // Leave the rows hidden when the host cannot answer.
    logGuildSyncFileWatcher('Desktop preferences could not be read.', formatError(error));
  }
}

async function saveMinimizeToTrayPreference(enabled) {
  const input = document.querySelector('#profileMinimizeToTray');

  if (!input || typeof AppBridge?.SetCloseToTray !== 'function') {
    return;
  }

  input.disabled = true;

  try {
    await AppBridge.SetCloseToTray(enabled);
  } catch (error) {
    input.checked = !enabled;
    addSystemMessage('minimize-to-tray-error', formatError(error), { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
  } finally {
    input.disabled = false;
  }
}

async function saveStartAtLoginPreference(enabled) {
  const input = document.querySelector('#profileStartAtLogin');
  const bridge = typeof AppBridge?.SetStartAtLogin === 'function' ? AppBridge : null;

  if (!input || !bridge) {
    return;
  }

  input.disabled = true;

  try {
    const prefs = await bridge.SetStartAtLogin(enabled);
    input.checked = Boolean(prefs?.startAtLogin ?? enabled);
  } catch (error) {
    input.checked = !enabled;
    addSystemMessage('start-at-login-error', formatError(error), { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
  } finally {
    input.disabled = false;
  }
}

async function loadUserSwitchOptions() {
 if(!canUseUserSwitch(guildSyncSession.user)||guildSyncSession.user.user_switch.active)return;
 const generation=sessionGeneration;
 try {
  const response=await emitSocketWithAck('guildsync:request-user-switch-options',{});
  if(generation!==sessionGeneration)return;
  if(!response?.ok)throw new Error(response?.message || 'Could not load approved accounts.');
  userSwitchOptions=Array.isArray(response.users)?response.users:[];
  if(profileMenuOpen)renderOpenProfileMenuContents();
 } catch(error){addSystemMessage('user-switch-error',formatError(error),{ttlMs:TRANSIENT_MESSAGE_TTL_MS});}
}
async function changeGuildSyncUser(discord_user_id) {
 if(userSwitchBusy)return;
 userSwitchBusy=true;
 userSwitchTransition=true;
  if(typeof smartChatMsgAccess !== 'undefined')smartChatMsgAccess.reset();
 void publishReceiptTrayCount(0);
 try {
  if(typeof AppBridge !== 'undefined')await AppBridge.StopSmartChatMsgSync?.();
  if(typeof AppBridge !== 'undefined')await AppBridge.CancelSmartChatMsgManualApply?.();
  await voiceHotkey.connection(false,{waitForRelease:true});
  stopDepositMailAvailabilityPolling();
  window.clearTimeout(depositMailPendingWriteAutoTimer);
  await StopGuildSyncFileWatcher();
  const response=await emitSocketWithAck('guildsync:set-user-switch',{discord_user_id});
  if(!response?.ok)throw new Error(response?.message||'Could not switch account.');
  applyUserSwitchProfile(response.user);
 } catch(error){if(error?.message!=='Account session changed.')addSystemMessage('user-switch-error',formatError(error),{ttlMs:TRANSIENT_MESSAGE_TTL_MS});}
 finally{userSwitchBusy=false;userSwitchTransition=false;if(!guildSyncSession.user?.user_switch?.active){void voiceHotkey.connection(true);void syncGuildSyncFileWatcherWithAuthState({silent:true});startDepositMailAvailabilityPolling();}}
}
function applyUserSwitchProfile(user) {
 if(!user)return;
 const previous=guildSyncSession.user;
 if(user.user_switch?.epoch===previous?.user_switch?.epoch && user.user_switch?.revision!=null && Number(user.user_switch.revision)<Number(previous?.user_switch?.revision||0))return;
 if(previous?.discord_user_id===user.discord_user_id && previous?.role===user.role && Boolean(previous?.user_switch?.active)===Boolean(user.user_switch?.active)){handleCurrentAccountProfile(user);return;}
 sessionGeneration++;
 void publishReceiptTrayCount(0);
 stopESOStatusPolling(); stopDepositMailAvailabilityPolling(); stopRosterRefreshPolling();
 window.clearTimeout(depositMailPendingWriteAutoTimer); depositMailPendingWriteAutoTimer=null;
 disconnectSocket(false);
 userAdministrationPanel.reset(); adminConfigurationPanel.clear(); sheetsExportQueuePanel.clear(); systemDiagnosticsPanel.reset();
 pendingTabDataRefreshes.clear(); userSwitchOptions=[];

  voiceHotkey.stop();
  discordReminderControls.resetAccess();
  void StopGuildSyncFileWatcher();
  discordHistoryLoadGeneration++;
  rosterHistorySearchGeneration++;
  discordMembers = [];
  discordRoles = [];
  discordLastRefreshValue = null;
  discordDataLoading = false;
  discordRefreshRequestRunning = false;
  discordDataError = '';
  discordSearchText = '';
  discordSelectedRoleNames = new Set();
  discordSelectedLinkStatuses = new Set();
  discordSortColumn = 'display_name';
  discordSortDirection = 'asc';
  discordSearchSelectionStart = null;
  discordSearchSelectionEnd = null;
  rosterMembers = [];
  rosterLastRefreshValue = null;
  rosterDataLoading = false;
  rosterAutoRefreshAttempted = false;
  rosterSearchText = '';
  rosterSearchSelectionStart = null;
  rosterSearchSelectionEnd = null;
  rosterSelectedRankNames = new Set();
  rosterSelectedLinkStatuses = new Set();
  rosterSortColumn = '';
  rosterSortDirection = '';
  rosterSearchActiveIndex = -1;
  rosterHistoryDialogOpen = false;
  esoAccountRename.reset();
  rosterHistorySearchText = '';
  rosterHistoryMatches = [];
  rosterHistorySelectedAccount = '';
  rosterHistoryApplications = [];
  rosterHistoryApplicationsLoaded = false;
  rosterHistoryLoadGeneration++;
  rosterHistoryEvents = [];
  rosterHistoryLoading = false;
  rosterHistoryError = '';
  window.clearTimeout(rosterHistorySearchTimer); rosterHistorySearchTimer=null;
  rosterHistoryActiveMatchIndex = -1;
  rosterNotesDialogOpen = false;
  rosterNotesDialogAccountName = '';
  rosterNotesDialogNotes = [];
  rosterNotesLoadGeneration++;
  rosterNotesDialogLoading = false;
  rosterNotesDialogSaving = false;
  rosterNotesDialogError = '';
  rosterNotesDialogNewNote = '';
  discordHistoryDialogOpen = false;
  discordHistorySearchText = '';
  discordHistoryMatches = [];
  discordHistorySelectedID = '';
  discordHistorySelectedName = '';
  discordHistoryEvents = [];
  discordHistoryLoading = false;
  discordHistoryError = '';
  window.clearTimeout(discordHistorySearchTimer); discordHistorySearchTimer=null;
  discordHistorySearchGeneration++;
  discordHistoryActiveMatchIndex = -1;
  associateTicketReportDialogOpen = false;
  associateTicketReportRows = [];
  associateTicketReportLoading = false;
  associateTicketReportError = '';
  discordRankAuditReportDialogOpen = false;
  discordRankAuditReportRows = [];
  discordRankAuditReportLoading = false;
  discordRankAuditReportError = '';
  discordLastSeenReportDialogOpen = false;
  discordLastSeenReportRows = [];
  discordLastSeenReportLoading = false;
  discordLastSeenReportError = '';
  discordLastSeenReportSearchTerm = '';
  discordLastSeenReportLinkStatusFilter = '';
  discordLastSeenReportSortColumn = '';
  discordLastSeenReportSortDirection = '';
  memberLinks = [];
  memberLinksLoading = false;
  memberLinksError = '';
  memberLinksReportDialogOpen = false;
  memberLinksReportSearchTerm = '';
  memberLinksReportActionFilter = '';
  memberLinksReportStatusFilter = '';
  memberLinksReportMethodFilter = '';
  memberLinksReportSelectedRowIndex = -1;
  memberLinksReportScrollTop = 0;
  memberLinkDialogOpen = false;
  memberLinkDialogContext = null;
  memberLinkDialogOptions = [];
  memberLinkDialogLoading = false;
  memberLinkDialogError = '';
  memberLinkDialogSearchTerm = '';
  memberLinkDialogSelectedOptionIndex = -1;
  guildSyncConfirmDialogOpen = false;
  guildSyncConfirmDialog = null;
  guildSyncConfirmResolve = null;
  bankingEntries = [];
  raffleBonusSettings = null;
  raffleBonusSettingsError = '';
  raffleBonusDraft = null;
  bonusResetToDefaults = false;
  raffleBonusRaffles = [];
  selectedBonusRaffle = '';
  raffleBonusSettingsRequested = false;
  bankingActiveSection = 'biweekly';
  bankingLastRefreshValue = null;
  bankingDataLoading = false;
  bankingExportGridOpen = false;
  bankingExportSection = 'biweekly';
  guildVisibility = { ...GUILD_VISIBILITY_DEFAULTS };
  bankingMoveDialogOpen = false;
  bankingMoveSubmitting = false;
  bankingMoveError = '';
  bankingMoveEntry = null;
  bankingMoveForm = { targetType: 'other', note: '', tickets: '' };
  bankingHistoryDialogOpen = false;
  bankingHistorySearchText = '';
  bankingHistoryMatches = [];
  bankingHistoryRecords = [];
  bankingHistorySelectedAccount = '';
  bankingHistoryLoading = false;
  bankingHistoryError = '';
  window.clearTimeout(bankingHistorySearchTimer); bankingHistorySearchTimer=null;
  bankingHistoryActiveMatchIndex = -1;
  manualBiweeklyTicketDialogOpen = false;
  manualBiweeklyTicketSubmitting = false;
  manualBiweeklyTicketError = '';
  manualBiweeklyTicketForm = { accountName: '', note: '', ticketType: 'biweekly', goldValue: '', tickets: '' };
  manualBiweeklyTicketAccountSearchText = '';
  manualBiweeklyTicketActiveMatchIndex = -1;
  manualBiweeklyTicketAccountDropdownOpen = false;
  bankingRafflePeriodOffsets = {
  biweekly: 0,
  monthly: 0
};
 guildSyncSession={...guildSyncSession,user};
 renderGuildSyncTabLayout(); renderDiscordArea(); connectSocket();
 void syncGuildSyncFileWatcherWithAuthState({silent:true});
}

async function changeGuildSyncRoleView(role) {
  const buttons=document.querySelectorAll('[data-role-view]');buttons.forEach(button=>button.disabled=true);
  try {
    const response=await emitSocketWithAck('guildsync:set-role-view',{role},30000);
    if(!response?.ok)throw new Error(response?.message || 'Could not change view.');
    // Account-profile events are authoritative; an ACK from another tab may describe an older view.
    closeProfileMenu(false);
    const currentRole=guildSyncSession.user?.role;
    addSystemMessage('role-view',currentRole === 'admin' ? 'Returned to Admin View.' : `Viewing GuildSync as ${currentRole === 'viewer' ? 'Viewer' : 'User'}. Use the profile menu to return to Admin View.`,{ttlMs:TRANSIENT_MESSAGE_TTL_MS});
  } catch(error) { addSystemMessage('role-view-error',formatError(error),{ttlMs:TRANSIENT_MESSAGE_TTL_MS}); }
  finally { buttons.forEach(button=>button.disabled=false); }
}

async function refreshProfileFileWatcherStatus() {
  try {
    guildSyncFileWatcherStatus = await GetGuildSyncFileWatcherStatus();

    if (profileMenuOpen) {
      renderOpenProfileMenuContents();
    }
  } catch (error) {
    addSystemMessage('file-watcher-error', formatError(error), {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
  }
}

async function handleProfileFileWatchToggleChange(event) {
  const toggle = event.currentTarget;
  const key = String(toggle?.dataset?.filewatchKey || '').trim();

  if (!key) {
    return;
  }

  try {
    toggle.disabled = true;
    guildSyncFileWatcherStatus = await SetGuildSyncSavedVarsWatchFileEnabled(key, toggle.checked);
    await syncGuildSyncFileWatcherWithAuthState({ silent: true });

    if (profileMenuOpen) {
      renderOpenProfileMenuContents();
    }
  } catch (error) {
    addSystemMessage('file-watcher-error', formatError(error), {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
    await refreshProfileFileWatcherStatus();
  }
}

function sanitizeID(value) {
  return String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-') || 'file';
}

// The SavedVariables folder belongs to the GuildSync account. The desktop applies the
// stored value for the signed-in user and moves an old settings-file value once.
async function syncUserSettingsFromBackend() {
  if (!canIngestGuildSyncData() || !socket?.connected || !desktopVersionAccepted) {
    return false;
  }

  try {
    const response = await emitSocketWithAck('guildsync:request-user-settings', {}, 15000);
    if (!response?.ok) {
      throw new Error(response?.message || 'Could not load your settings.');
    }

    let stored = String(response.settings?.savedVarsDir || '').trim();
    const local = await GetSavedVarsDirSetting();
    const legacy = String(local?.legacySavedVarsDir || '').trim();

    // One-time migration: a value in GuildSyncSettings.txt becomes the account value.
    if (!stored && legacy) {
      const saved = await emitSocketWithAck('guildsync:save-user-settings', { savedVarsDir: legacy }, 15000);
      if (saved?.ok) {
        stored = String(saved.settings?.savedVarsDir || '');
        addSystemMessage('user-settings-migrated', 'Moved your SavedVariables folder from GuildSyncSettings.txt into your GuildSync account.', {
          ttlMs: TRANSIENT_MESSAGE_TTL_MS
        });
      }
    }

    savedVarsDirAccountValue = stored;
    const applied = await SetSavedVarsDirSetting(stored);
    if (applied?.error) {
      addSystemMessage('user-settings-error', applied.error, { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
      return false;
    }

    return true;
  } catch (error) {
    logGuildSyncFileWatcher('User settings could not be loaded; using the default SavedVariables folder.', formatError(error));
    return false;
  }
}

const smartChatMsgAccess=createSmartChatMsgAccess({desktop:true,load:()=>AppBridge.GetSmartChatMsgSettingsAccess(),sync:{status:()=>AppBridge.GetSmartChatMsgSyncStatus(),configure:(enabled,account,interval)=>AppBridge.ConfigureSmartChatMsgAutomaticUpdates(enabled,account,interval),check:()=>AppBridge.CheckSmartChatMsgUpdates(),resume:()=>AppBridge.ResumeSmartChatMsgUpdates()},manual:{prepare:account=>AppBridge.PrepareSmartChatMsgUpdate(account),apply:planId=>AppBridge.ApplySmartChatMsgUpdate(planId),cancel:planId=>planId?AppBridge.CancelSmartChatMsgMergePlan(planId):AppBridge.CancelSmartChatMsgManualApply()},publication:{prepare:payload=>emitSocketWithAck('guildsync:prepare-smartchatmsg-publication',payload).then(smartChatMsgPublicationReply),publish:reviewId=>emitSocketWithAck('guildsync:publish-smartchatmsg-publication',{reviewId}).then(smartChatMsgPublicationReply),cancel:reviewId=>emitSocketWithAck('guildsync:cancel-smartchatmsg-publication',{reviewId}).then(smartChatMsgPublicationReply)},preview:account=>AppBridge.PreviewSmartChatMsg(account),save:enabled=>AppBridge.SetSmartChatMsgFileAccessEnabled(enabled),cancel:async clear=>{if(clear)await AppBridge.CancelSmartChatMsgManualApply?.();return AppBridge.CancelSmartChatMsgSettingsAccess();},session:()=>socket?.connected&&guildSyncSession.logged_in&&guildSyncSession.allowed&&!userSwitchTransition&&!guildSyncSession.user?.user_switch?.active?String(guildSyncSession.user?.discord_user_id||''):'',onChange:()=>{if(userSettingsDialogOpen)renderGuildSyncTabLayout();}});

function openUserSettingsDialog() {
  userSettingsDialogOpen = true;
  userSettingsSaving = false;
  userSettingsError = '';
  userSettingsInfo = null;
  userSettingsForm = { savedVarsDir: savedVarsDirAccountValue };
  desktopDiagnosticsInfo = null;
  desktopDiagnosticsError = '';
  desktopDiagnosticsNotice = '';
  desktopDiagnosticsLogsOpen = false;
  renderGuildSyncTabLayout();
  void loadUserSettingsDialogValues();
  if(typeof smartChatMsgAccess !== 'undefined')void smartChatMsgAccess.refresh();
  void loadDesktopDiagnostics();
}

function closeUserSettingsDialog() {
  if(typeof smartChatMsgAccess !== 'undefined')smartChatMsgAccess.reset();
  userSettingsDialogOpen = false;
  userSettingsSaving = false;
  userSettingsError = '';
  renderGuildSyncTabLayout();
}

// The folder picker walks the real filesystem, so a person can find the
// SavedVariables folder instead of typing the path from memory.
async function browseUserSettingsFolder() {
  if (userSettingsSaving) return;
  const startingDirectory = String(userSettingsForm.savedVarsDir || userSettingsInfo?.defaultSavedVarsDir || '').trim();
  try {
    const selected = await Dialogs.OpenFile({
      Title: 'Choose the ESO SavedVariables folder',
      Message: 'Select the folder that holds your ESO SavedVariables .lua files.',
      ButtonText: 'Use this folder',
      CanChooseDirectories: true,
      CanChooseFiles: false,
      CanCreateDirectories: true,
      ...(startingDirectory ? {Directory: startingDirectory} : {})
    });
    const picked = Array.isArray(selected) ? selected[0] : selected;
    if (!picked) return; // Cancelled: keep whatever is already in the field.
    userSettingsForm = { savedVarsDir: String(picked) };
    userSettingsError = '';
    renderGuildSyncTabLayout();
  } catch (error) {
    userSettingsError = formatError(error);
    renderGuildSyncTabLayout();
  }
}

async function loadUserSettingsDialogValues() {
  try {
    userSettingsInfo = await GetSavedVarsDirSetting();
  } catch (error) {
    userSettingsError = formatError(error);
  }

  if (userSettingsDialogOpen) {
    renderGuildSyncTabLayout();
  }
}

function formatDesktopDiagnosticDate(value) {
  if (!value) return 'Never';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : 'Unknown';
}

function desktopDiagnosticsStatus(message, tone = '') {
  if (!message) return '';
  return `<p class="desktop-diagnostics-message${tone ? ` ${tone}` : ''}" role="status">${escapeHtml(message)}</p>`;
}

function renderDesktopDiagnosticsSection() {
  if (!desktopDiagnosticsInfo) {
    return `<section class="user-settings-diagnostics" aria-labelledby="desktopDiagnosticsHeading">
      <div class="user-settings-diagnostics-heading"><div><h4 id="desktopDiagnosticsHeading">Diagnostics</h4><p>Local troubleshooting information for this computer.</p></div></div>
      ${desktopDiagnosticsError ? `<div class="discord-data-error">${escapeHtml(desktopDiagnosticsError)}</div>` : '<p class="roster-history-muted">Loading local diagnostics...</p>'}
    </section>`;
  }
  const view = desktopDiagnosticsInfo;
  const settings = view.settings || {};
  const state = view.state || {};
  const storage = view.storage || {};
  const addons = state.addOns || {};
  const saved = state.savedVariables || {};
  const watcher = state.fileWatcher || {};
  const queue = Number(state.queuePending || 0);
  const statusTone = settings.reportingActive ? 'ok' : 'muted';
  return `<section class="user-settings-diagnostics" aria-labelledby="desktopDiagnosticsHeading">
    <div class="user-settings-diagnostics-heading">
      <div><h4 id="desktopDiagnosticsHeading">Diagnostics</h4><p>GuildSync ${escapeHtml(view.version || '')} · ${escapeHtml(view.os || '')}/${escapeHtml(view.arch || '')}. Local troubleshooting information for this computer; ordinary connection heartbeats continue whether detailed reporting is on or off.</p></div>
      <span class="desktop-diagnostics-badge ${statusTone}">${escapeHtml(settings.reportingStatus || 'Off')}</span>
    </div>
    ${desktopDiagnosticsError ? `<div class="discord-data-error">${escapeHtml(desktopDiagnosticsError)}</div>` : ''}
    ${desktopDiagnosticsNotice ? desktopDiagnosticsStatus(desktopDiagnosticsNotice, 'ok') : ''}
    <dl class="desktop-diagnostics-facts">
      <div><dt>Backend</dt><dd>${escapeHtml(state.backendConnected ? 'Connected' : 'Disconnected')}</dd></div>
      <div><dt>Authentication</dt><dd>${escapeHtml(state.authStatus || 'Unknown')}${state.authRole ? ` · ${escapeHtml(state.authRole)}` : ''}</dd></div>
      <div><dt>ESO</dt><dd>${escapeHtml(state.esoRunning ? 'Running' : 'Not detected')}</dd></div>
      <div><dt>AddOns</dt><dd>${escapeHtml(addons.message || 'Not checked')}</dd></div>
      <div><dt>SavedVariables</dt><dd>${escapeHtml(saved.message || 'Not checked')}</dd></div>
      <div><dt>File watcher</dt><dd>${escapeHtml(watcher.watching ? `Watching ${watcher.enabledFiles || 0} file(s)` : 'Stopped')}</dd></div>
      <div><dt>Last sync attempt</dt><dd>${escapeHtml(state.lastSyncAt ? (state.lastSyncOk ? 'Succeeded' : 'Failed') : 'None')}${state.lastSyncAt ? ` · ${escapeHtml(formatDesktopDiagnosticDate(state.lastSyncAt))}` : ''}</dd></div>
      <div><dt>Last successful synchronization</dt><dd>${escapeHtml(formatDesktopDiagnosticDate(state.lastSuccessfulSyncAt))}${state.lastSyncKind ? ` · ${escapeHtml(state.lastSyncKind)}` : ''}</dd></div>
      <div><dt>Diagnostic queue</dt><dd>${queue ? `${queue} report pending` : 'Empty'}</dd></div>
      <div><dt>Last upload</dt><dd>${escapeHtml(formatDesktopDiagnosticDate(state.lastUploadAt))}${state.lastUploadMessage ? ` · ${escapeHtml(state.lastUploadMessage)}` : ''}</dd></div>
      <div><dt>Local log storage</dt><dd>${Number(storage.files || 0)} file(s), ${Math.ceil(Number(storage.bytes || 0) / 1024)} KB of ${Math.ceil(Number(storage.maxBytes || 0) / 1024)} KB</dd></div>
    </dl>
    ${state.lastSyncMessage ? `<p class="roster-history-muted">Last sync detail: ${escapeHtml(state.lastSyncMessage)}</p>` : ''}
    <form id="desktopDiagnosticsSettingsForm" class="desktop-diagnostics-settings-form">
      <label class="desktop-diagnostics-toggle"><input id="desktopDiagnosticsReportingEnabled" type="checkbox" ${settings.reportingActive ? 'checked' : ''} ${desktopDiagnosticsSaving ? 'disabled' : ''}> <span><strong>Enable remote diagnostic reporting</strong><small>Off by default. Sends detailed desktop diagnostic entries through your authenticated GuildSync connection so administrators can troubleshoot installation and synchronization issues.</small></span></label>
      <label class="desktop-diagnostics-duration">Temporary reporting
        <select id="desktopDiagnosticsTemporaryHours" ${desktopDiagnosticsSaving ? 'disabled' : ''}>
          <option value="0" ${Number(settings.temporaryHours || 0) === 0 ? 'selected' : ''}>Until I turn it off</option>
          <option value="1" ${Number(settings.temporaryHours) === 1 ? 'selected' : ''}>For 1 hour</option>
          <option value="24" ${Number(settings.temporaryHours) === 24 ? 'selected' : ''}>For 24 hours</option>
          <option value="72" ${Number(settings.temporaryHours) === 72 ? 'selected' : ''}>For 72 hours</option>
          <option value="168" ${Number(settings.temporaryHours) === 168 ? 'selected' : ''}>For 7 days</option>
        </select>
      </label>
      <button class="discord-secondary-button" type="submit" ${desktopDiagnosticsSaving ? 'disabled' : ''}>${desktopDiagnosticsSaving ? 'SAVING...' : 'SAVE DIAGNOSTIC REPORTING'}</button>
    </form>
    <div class="desktop-diagnostics-disclosure">
      <strong>What is transmitted</strong>
      <p>Application version, operating system and architecture, startup/shutdown events, backend connectivity, authentication status without credentials, ESO process and AddOn/SavedVariables detection, file watcher status, synchronization success or failure, relevant error messages, last successful synchronization, and queue/upload status. Recent local diagnostic entries are included when you submit a report.</p>
      <p><strong>Never transmitted:</strong> authentication tokens or credentials, complete SavedVariables contents, private messages, personal filesystem paths, or unrelated personal information.</p>
    </div>
    <div class="desktop-diagnostics-actions">
      <button id="viewDesktopDiagnosticLogsButton" class="discord-secondary-button" type="button">${desktopDiagnosticsLogsOpen ? 'HIDE LOCAL LOGS' : 'VIEW LOCAL LOGS'}</button>
      <button id="copyDesktopDiagnosticLogsButton" class="discord-secondary-button" type="button">COPY LOGS</button>
      <button id="exportDesktopDiagnosticLogsButton" class="discord-secondary-button" type="button">EXPORT LOGS...</button>
      <button id="submitDesktopDiagnosticReportButton" class="refresh-discord-button" type="button" ${desktopDiagnosticsSubmitting ? 'disabled' : ''}>${desktopDiagnosticsSubmitting ? 'SENDING...' : 'SEND DIAGNOSTIC REPORT NOW'}</button>
    </div>
    <p class="roster-history-muted">Sending a report now is a one-time action and does not turn on automatic reporting.</p>
    ${desktopDiagnosticsLogsOpen ? `<pre class="desktop-diagnostics-log" tabindex="0" aria-label="Local diagnostic log">${escapeHtml(view.logText || 'No local diagnostic entries yet.')}</pre>` : ''}
  </section>`;
}

async function loadDesktopDiagnostics() {
  if (desktopDiagnosticsLoading) return;
  desktopDiagnosticsLoading = true;
  desktopDiagnosticsError = '';
  try {
    desktopDiagnosticsInfo = await GetDesktopDiagnostics();
  } catch (error) {
    desktopDiagnosticsError = formatError(error);
  } finally {
    desktopDiagnosticsLoading = false;
    if (userSettingsDialogOpen) renderGuildSyncTabLayout();
  }
}

async function saveDesktopDiagnosticsSettings(event) {
  event?.preventDefault();
  if (desktopDiagnosticsSaving) return;
  desktopDiagnosticsSaving = true;
  desktopDiagnosticsError = '';
  desktopDiagnosticsNotice = '';
  renderGuildSyncTabLayout();
  try {
    const enabled = Boolean(document.querySelector('#desktopDiagnosticsReportingEnabled')?.checked);
    const temporaryHours = enabled ? Number(document.querySelector('#desktopDiagnosticsTemporaryHours')?.value || 0) : 0;
    desktopDiagnosticsInfo = await SetDesktopDiagnosticReporting(enabled, temporaryHours);
    desktopDiagnosticsNotice = enabled ? `Remote diagnostic reporting is on${temporaryHours ? ` for ${temporaryHours} hour(s)` : ''}.` : 'Remote diagnostic reporting is off.';
    if (enabled) void uploadDesktopDiagnosticsIfEnabled();
  } catch (error) {
    desktopDiagnosticsError = formatError(error);
  } finally {
    desktopDiagnosticsSaving = false;
    renderGuildSyncTabLayout();
  }
}

function fallbackCopyText(text) {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  const copied = document.execCommand('copy');
  area.remove();
  if (!copied) throw new Error('The clipboard is not available.');
}

async function copyDesktopDiagnosticLogs() {
  const logText = String(desktopDiagnosticsInfo?.logText || '');
  if (!logText) {
    desktopDiagnosticsNotice = 'There are no local diagnostic entries to copy yet.';
    renderGuildSyncTabLayout();
    return;
  }
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(logText);
    else fallbackCopyText(logText);
    desktopDiagnosticsNotice = 'Local diagnostic logs copied.';
  } catch (error) {
    desktopDiagnosticsError = formatError(error);
  }
  renderGuildSyncTabLayout();
}

async function exportDesktopDiagnosticLogs() {
  try {
    const path = await ExportDesktopDiagnostics();
    if (path) desktopDiagnosticsNotice = `Diagnostic logs saved as ${String(path).split(/[\\/]/).pop()}.`;
  } catch (error) {
    desktopDiagnosticsError = formatError(error);
  }
  renderGuildSyncTabLayout();
}

function submitDesktopDiagnosticReport(report) {
  return new Promise((resolve, reject) => {
    if (!socket?.connected || desktopSupport.blocked) {
      reject(new Error('GuildSync is not connected to the backend.'));
      return;
    }
    let finished = false;
    const timer = window.setTimeout(() => {
      if (finished) return;
      finished = true;
      reject(new Error('The diagnostic report timed out.'));
    }, 30000);
    socket.emit('guildsync:desktop-diagnostic-report', report, response => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      if (!response?.ok) reject(new Error(response?.message || 'The backend rejected the diagnostic report.'));
      else resolve(response);
    });
  });
}

async function submitDesktopDiagnosticReportNow() {
  if (desktopDiagnosticsSubmitting) return;
  desktopDiagnosticsSubmitting = true;
  desktopDiagnosticsError = '';
  desktopDiagnosticsNotice = '';
  renderGuildSyncTabLayout();
  let report = null;
  try {
    report = await CreateDesktopDiagnosticReport(true);
    if (!report?.reportId) throw new Error(report?.unavailable || 'Could not prepare a diagnostic report.');
    const response = await submitDesktopDiagnosticReport(report);
    desktopDiagnosticsInfo = await MarkDesktopDiagnosticReport(report.reportId, true, `Manual report accepted (${Number(response?.accepted || 0)} entries).`);
    desktopDiagnosticsNotice = 'Diagnostic report sent to GuildSync.';
  } catch (error) {
    desktopDiagnosticsError = formatError(error);
    if (report?.reportId) desktopDiagnosticsInfo = await MarkDesktopDiagnosticReport(report.reportId, false, formatError(error));
  } finally {
    desktopDiagnosticsSubmitting = false;
    renderGuildSyncTabLayout();
  }
}

async function uploadDesktopDiagnosticsIfEnabled() {
  if (!socket?.connected || !desktopVersionAccepted || desktopSupport.blocked) return;
  let report = null;
  try {
    report = await CreateDesktopDiagnosticReport(false);
    if (!report?.reportId) return;
    const response = await submitDesktopDiagnosticReport(report);
    desktopDiagnosticsInfo = await MarkDesktopDiagnosticReport(report.reportId, true, `Automatic report accepted (${Number(response?.accepted || 0)} entries).`);
  } catch (error) {
    if (report?.reportId) desktopDiagnosticsInfo = await MarkDesktopDiagnosticReport(report.reportId, false, formatError(error));
  }
  if (userSettingsDialogOpen) renderGuildSyncTabLayout();
}

function startDesktopDiagnosticsAutoUpload() {
  if (desktopDiagnosticsAutoTimer) return;
  desktopDiagnosticsAutoTimer = window.setInterval(() => void uploadDesktopDiagnosticsIfEnabled(), 5 * 60 * 1000);
}

async function saveUserSettingsDialog() {
  if (userSettingsSaving) {
    return;
  }

  userSettingsSaving = true;
  userSettingsError = '';
  renderGuildSyncTabLayout();

  try {
    const response = await emitSocketWithAck('guildsync:save-user-settings', {
      savedVarsDir: userSettingsForm.savedVarsDir
    }, 30000);
    if (!response?.ok) {
      throw new Error(response?.message || 'Could not save your settings.');
    }

    savedVarsDirAccountValue = String(response.settings?.savedVarsDir || '');
    const applied = await SetSavedVarsDirSetting(savedVarsDirAccountValue);
    if (applied?.error) {
      throw new Error(applied.error);
    }

    userSettingsDialogOpen = false;
    await syncGuildSyncFileWatcherWithAuthState({ silent: true });
    addSystemMessage('user-settings-saved', savedVarsDirAccountValue
      ? 'SavedVariables folder saved. GuildSync is using it now.'
      : 'SavedVariables folder returned to the default location.', { ttlMs: TRANSIENT_MESSAGE_TTL_MS });
  } catch (error) {
    userSettingsError = formatError(error);
  } finally {
    userSettingsSaving = false;
    renderGuildSyncTabLayout();
  }
}

function renderUserSettingsDialog() {
  const info = userSettingsInfo || {};
  const defaultValue = String(info.defaultSavedVarsDir || '').trim();
  const value = String(userSettingsForm.savedVarsDir || '');
  const appliedValue = String(savedVarsDirAccountValue || '').trim();
  const defaultLabel = defaultValue || 'Documents\\Elder Scrolls Online\\live\\SavedVariables';

  return `
    <div class="roster-history-overlay user-settings-overlay" role="dialog" aria-modal="true" aria-labelledby="userSettingsDialogTitle">
      <div class="roster-history-dialog manual-ticket-dialog user-settings-dialog">
        <div class="roster-history-header">
          <div>
            <h3 id="userSettingsDialogTitle">User Settings</h3>
            <p>SavedVariables folder for this GuildSync account.</p>
          </div>
          <button id="closeUserSettingsDialogButton" class="roster-history-close modal-close-button" type="button" aria-label="Close">×</button>
        </div>

        <div class="user-settings-body">
          <div class="user-settings-form">
            ${userSettingsError ? `<div class="discord-data-error">${escapeHtml(userSettingsError)}</div>` : ''}

            <label class="user-settings-field">
              <span>ESO SavedVariables folder</span>
              <div class="user-settings-folder-row">
                <input id="userSettingsSavedVarsDirInput" class="discord-search-input" type="text" spellcheck="false" placeholder="${escapeAttribute(defaultLabel)}" value="${escapeAttribute(value)}" />
                <button id="browseUserSettingsFolderButton" class="discord-secondary-button" type="button" ${userSettingsSaving ? 'disabled' : ''}>BROWSE…</button>
              </div>
            </label>

            <div class="roster-history-muted">
              Leave blank to use the default folder. This value is stored with your GuildSync account, and a leading <code>~</code> expands to your home folder. An existing GuildSyncSettings.txt value was moved here automatically.
            </div>
            <div class="roster-history-muted">Default: ${escapeHtml(defaultLabel)}</div>
            <div class="roster-history-muted user-settings-in-use">In use now: ${escapeHtml(appliedValue || defaultLabel)}</div>

            <div class="manual-ticket-actions banking-move-actions">
              <button id="useDefaultUserSettingsButton" class="discord-secondary-button" type="button" ${userSettingsSaving ? 'disabled' : ''}>USE DEFAULT</button>
              <button id="saveUserSettingsButton" class="refresh-discord-button" type="button" ${userSettingsSaving ? 'disabled' : ''}>${userSettingsSaving ? 'SAVING...' : 'SAVE'}</button>
            </div>
          </div>
          ${typeof smartChatMsgAccess !== 'undefined' ? smartChatMsgAccess.render() : ''}
          ${renderDesktopDiagnosticsSection()}
        </div>
      </div>
    </div>
  `;
}

function wireUserSettingsDialog() {
  if (!userSettingsDialogOpen) {
    return;
  }

  if(typeof smartChatMsgAccess !== 'undefined')smartChatMsgAccess.wire(document);
  document.querySelector('#closeUserSettingsDialogButton')?.addEventListener('click', closeUserSettingsDialog);
  document.querySelector('#browseUserSettingsFolderButton')?.addEventListener('click', () => void browseUserSettingsFolder());
  document.querySelector('#useDefaultUserSettingsButton')?.addEventListener('click', () => {
    userSettingsForm = { savedVarsDir: '' };
    userSettingsError = '';
    renderGuildSyncTabLayout();
  });
  document.querySelector('#userSettingsSavedVarsDirInput')?.addEventListener('input', (event) => {
    userSettingsForm = { savedVarsDir: String(event.target.value || '') };
  });
  document.querySelector('#saveUserSettingsButton')?.addEventListener('click', () => void saveUserSettingsDialog());
  document.querySelector('#desktopDiagnosticsSettingsForm')?.addEventListener('submit', event => void saveDesktopDiagnosticsSettings(event));
  document.querySelector('#viewDesktopDiagnosticLogsButton')?.addEventListener('click', () => {
    desktopDiagnosticsLogsOpen = !desktopDiagnosticsLogsOpen;
    renderGuildSyncTabLayout();
  });
  document.querySelector('#copyDesktopDiagnosticLogsButton')?.addEventListener('click', () => void copyDesktopDiagnosticLogs());
  document.querySelector('#exportDesktopDiagnosticLogsButton')?.addEventListener('click', () => void exportDesktopDiagnosticLogs());
  document.querySelector('#submitDesktopDiagnosticReportButton')?.addEventListener('click', () => void submitDesktopDiagnosticReportNow());
}

function openProfileMenu() {
  const menu = document.querySelector('#discordProfileMenu');
  if (!menu) {
    return;
  }

  renderOpenProfileMenuContents();

  menu.classList.add('open');
  menu.setAttribute('aria-hidden', 'false');
  profileMenuOpen = true;
  void loadUserSwitchOptions();
  void voiceHotkey.refreshAccess();

  refreshProfileFileWatcherStatus();

  setTimeout(() => {
    window.addEventListener('click', closeProfileMenuOnOutsideClick);
    window.addEventListener('keydown', closeProfileMenuOnEscape);
  }, 0);
}

function closeProfileMenu(removeListeners = true) {
  voiceHotkey.close();
  const menu = document.querySelector('#discordProfileMenu');
  if (menu) {
    menu.classList.remove('open');
    menu.setAttribute('aria-hidden', 'true');
  }

  profileMenuOpen = false;

  if (removeListeners) {
    window.removeEventListener('click', closeProfileMenuOnOutsideClick);
    window.removeEventListener('keydown', closeProfileMenuOnEscape);
  }
}

function closeProfileMenuOnOutsideClick(event) {
  const wrap = document.querySelector('.discord-profile-wrap');
  if (wrap && !wrap.contains(event.target)) {
    closeProfileMenu();
  }
}

function closeProfileMenuOnEscape(event) {
  if (event.key === 'Escape') {
    closeProfileMenu();
  }
}

async function startDiscordLogin() {
  try {
    addSystemMessage('auth', 'Opening Discord login...', {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });

    const result = await StartDiscordLogin();

    if (result?.status_message) {
      addSystemMessage('auth', result.status_message, {
        ttlMs: TRANSIENT_MESSAGE_TTL_MS
      });
    }

    updateStatusDot();
  } catch (error) {
    addSystemMessage('auth-error', formatError(error), {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });

    updateStatusDot();
  }
}

async function logoutGuildSync() {
  if(typeof AppBridge !== 'undefined')await AppBridge.StopSmartChatMsgSync?.();
  if(typeof AppBridge !== 'undefined')await AppBridge.CancelSmartChatMsgManualApply?.();
  if(typeof smartChatMsgAccess !== 'undefined')smartChatMsgAccess.reset();
  systemDiagnosticsPanel.reset();
  voiceHotkey.stop();discordReminderControls.resetAccess();
  guildVisibility = { ...GUILD_VISIBILITY_DEFAULTS };
  try {
    guildSyncSession = await LogoutGuildSync();
    syncReceiptTrayIndicator();

    addSystemMessage('auth', guildSyncSession.status_message || 'Logged out.', {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });

    showMainWindow();
    connectSocket();
    await syncGuildSyncFileWatcherWithAuthState();
  } catch (error) {
    addSystemMessage('auth-error', formatError(error), {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });

    updateStatusDot();
  }
}

function stopUnsupportedDesktop() {
  showUnsupportedDesktopScreen();
  socket?.io?.reconnection?.(false);
  stopVersionCheckTimer();
  stopESOStatusPolling();
  stopDepositMailAvailabilityPolling();
  window.clearTimeout(depositMailPendingWriteAutoTimer);
  depositMailPendingWriteAutoTimer = null;
  window.clearTimeout(rosterHistorySearchTimer);
  window.clearTimeout(discordHistorySearchTimer);
  window.clearTimeout(bankingHistorySearchTimer);
  disconnectSocket(false);
  discordMembers = []; discordRoles = []; rosterMembers = []; bankingEntries = []; memberLinks = [];
  bankingHistoryRecords = []; bankingHistoryMatches = []; discordHistoryEvents = []; discordHistoryMatches = [];
  rosterNotesDialogNotes = []; rosterHistoryEvents = []; rosterHistoryApplications = [];
  adminConfigurationPanel.clear(); sheetsExportQueuePanel.clear();
  guildSyncSession = {logged_in:false,allowed:false,token:''};
  syncReceiptTrayIndicator();
  systemMessages.clear();
  try { void Promise.resolve(StopGuildSyncFileWatcher()).catch(() => {}); } catch {}
}

function showUnsupportedDesktopScreen() {
  const info=desktopSupport.info || {};
  app.innerHTML=`<main class="main-window">
    <header class="title-bar"><div class="title-bar-drag-region"><img src="${appIcon}" alt="" class="title-icon"/><span class="app-title">GuildSync</span></div>
      <div class="window-buttons"><button id="unsupportedMinimize" class="window-button" title="Minimize">−</button><button id="unsupportedClose" class="window-button close-button" title="Close">×</button></div></header>
    <section class="desktop-unsupported" role="alert"><h1>GuildSync update required</h1>
      <p>${escapeHtml(info.message || 'This version of GuildSync is no longer supported.')}</p>
      <p>Installed: ${escapeHtml(GUILDSYNC_APP_VERSION)}${info.minimumVersion?` · Minimum supported: ${escapeHtml(info.minimumVersion)}`:''}</p>
      <button id="unsupportedDownload" type="button" ${info.downloadUrl?'':'disabled'}>Download latest GuildSync</button>
      <p class="desktop-unsupported-help">The server connection has stopped. Install the latest version and restart GuildSync to continue.</p>
    </section></main>`;
  document.querySelector('#unsupportedDownload')?.addEventListener('click',()=>{if(info.downloadUrl)void BrowserOpenURL(info.downloadUrl);});
  document.querySelector('#unsupportedClose')?.addEventListener('click',()=>void CloseWindow());
  document.querySelector('#unsupportedMinimize')?.addEventListener('click',()=>void MinimizeWindow());
}

function connectSocket() {
  if (desktopSupport.blocked) return showUnsupportedDesktopScreen();
  const socketURL = guildSyncSession.socket_url || 'https://guildsync.perdues.me';

  disconnectSocket(false);

  const socketOptions = {
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    auth: {client_type:'wails',version:GUILDSYNC_APP_VERSION,platform:getGuildSyncClientPlatform()}
  };

  if (guildSyncSession?.token) {
    socketOptions.auth = {
      ...socketOptions.auth,
      token: guildSyncSession.token
    };
  }

  socket = io(socketURL, socketOptions);
  const connectedSocket=socket;
  const onCurrentSocket=(event,handler)=>connectedSocket.on(event,(...args)=>{
    if(socket===connectedSocket)return handler(...args);
  });

  onCurrentSocket('guildsync:smartchatmsg-capability-changed',async()=>{const generation=sessionGeneration;if(typeof smartChatMsgAccess !== 'undefined'){const cleanup=smartChatMsgAccess.reset();try{if(typeof AppBridge !== 'undefined'){await AppBridge.StopSmartChatMsgSync?.();await cleanup;if(generation!==sessionGeneration||!socket?.connected||!desktopVersionAccepted||userSwitchTransition||guildSyncSession.user?.user_switch?.active)return;await AppBridge.StartSmartChatMsgSync?.();}if(generation===sessionGeneration&&userSettingsDialogOpen)void smartChatMsgAccess.refresh();}catch{}}});
  onCurrentSocket('connect', () => {
    desktopVersionAccepted = false;
    systemDiagnosticsPanel.onSocketConnected();
    if (typeof RecordDesktopDiagnosticConnection === 'function') void Promise.resolve(RecordDesktopDiagnosticConnection(true, 'Connected to the GuildSync backend.')).catch(() => {});
    window.setTimeout(() => void uploadDesktopDiagnosticsIfEnabled(), 5000);
    updateStatusDot();
    window.clearTimeout(desktopVersionHandshakeTimer);
    desktopVersionHandshakeTimer=window.setTimeout(()=>{
      if(!desktopVersionAccepted && !desktopSupport.blocked) {
        disconnectSocket();
        addSystemMessage('version-check','GuildSync could not confirm desktop compatibility. Restart the application to try again.');
      }
    },15000);
    sendVersionCheck();
    // Ask for the current roster of signed-in people, and re-report our own ESO
    // state because a reconnect starts a fresh server-side connection record.
    reportedEsoPresence = null;
    connectedSocket.emit('guildsync:presence-request');
    startRosterRefreshPolling();
  });

  onCurrentSocket('guildsync:presence',payload=>setGuildSyncPresence(payload));
  onCurrentSocket('guildsync:users-changed',payload=>userAdministrationPanel.changed(payload));
  onCurrentSocket('guildsync:system-health-update',payload=>systemDiagnosticsPanel.applyHealthUpdate(payload));
  onCurrentSocket('guildsync:system-log-events',payload=>systemDiagnosticsPanel.applyLogEvents(payload));
  onCurrentSocket('guildsync:system-health-subscription-revoked',payload=>systemDiagnosticsPanel.healthRevoked(payload));
  onCurrentSocket('guildsync:system-logs-subscription-revoked',payload=>systemDiagnosticsPanel.logsRevoked(payload));
  onCurrentSocket('guildsync:account-profile',user=>{if(socket===connectedSocket)handleCurrentAccountProfile(user);});
  onCurrentSocket('guildsync:guild-visibility',payload=>{if(socket===connectedSocket)applyGuildVisibility(payload);});
  onCurrentSocket('guildsync:user-switch-changed',payload=>{if(socket===connectedSocket)applyUserSwitchProfile(payload?.user);});
  onCurrentSocket('guildsync:account-removed',()=>void logoutGuildSync());
  onCurrentSocket('guildsync:voice-mute-access-changed',()=>void voiceHotkey.invalidateAccess());

  onCurrentSocket('connect_error', error => {
    if (error?.data?.supported === false) desktopSupport.receive(error.data);
    if (typeof RecordDesktopDiagnosticConnection === 'function') void Promise.resolve(RecordDesktopDiagnosticConnection(false, formatError(error))).catch(() => {});
    userAdministrationPanel.stop();
    updateStatusDot();
    stopVersionCheckTimer();
  });

  onCurrentSocket('disconnect', () => {
  if(typeof AppBridge !== 'undefined')void AppBridge.StopSmartChatMsgSync?.().catch(()=>{});
  if(typeof smartChatMsgAccess !== 'undefined')smartChatMsgAccess.reset();
    desktopVersionAccepted = false;
    window.clearTimeout(desktopVersionHandshakeTimer);
    void voiceHotkey.connection(false);
    userAdministrationPanel.stop();
    systemDiagnosticsPanel.onSocketDisconnected();
    if (typeof RecordDesktopDiagnosticConnection === 'function') void Promise.resolve(RecordDesktopDiagnosticConnection(false, 'Disconnected from the GuildSync backend.')).catch(() => {});
    updateStatusDot();
    stopVersionCheckTimer();
    stopESOStatusPolling();
    stopDepositMailAvailabilityPolling();
    stopRosterRefreshPolling();
    setGuildSyncPresence(null);
  });

  onCurrentSocket('guildsync:version-status', (payload) => {
    handleVersionStatus(payload);
  });

  onCurrentSocket('guildsync:discord-member-data-updated', (payload) => {
    void voiceHotkey.refreshAccess();
    void refreshDiscordReminderAccess();
    handleDiscordMemberDataUpdated(payload);
  });

  onCurrentSocket('guildsync:banking-data-updated', (payload) => {
    handleBankingDataUpdated(payload);
  });

  // The fundraising report mixes the workbooks, banking and trader tables, so the
  // backend says when any of them changed and the open panel refetches in place.
  onCurrentSocket('guildsync:fundraising-updated', () => guildFundraisingPanel.scheduleRefresh());

  onCurrentSocket('guildsync:deposit-mail-availability-changed', () => {
    void refreshDepositMailAvailabilityFromBackend();
  });

  onCurrentSocket('guildsync:roster-notes-access-changed', () => {
    rosterNotesLoadGeneration++;
    rosterNotesDialogNotes = [];
    if (rosterNotesDialogOpen) void openRosterNotesDialog(rosterNotesDialogAccountName);
  });

  onCurrentSocket('guildsync:roster-data-updated', (payload) => {
    handleRosterDataUpdated(payload);
  });

  onCurrentSocket('guildsync:member-links-updated', handleMemberLinksUpdated);

  onCurrentSocket('guildsync:discord-refresh-status', (payload = {}) => {
    const message = String(payload.message || '').trim();

    if (message) {
      addSystemMessage('discord-refresh-status', message, {
        ttlMs: TRANSIENT_MESSAGE_TTL_MS
      });
    }
  });
}

function startSupportedDesktopConnection() {
  if(desktopSupport.blocked || !socket?.connected)return;
  if(typeof AppBridge !== 'undefined')void AppBridge.StartSmartChatMsgSync?.().catch(()=>{});
  if(activeGuildSyncTab === 'admin')renderGuildSyncTabLayout();
  void refreshDiscordReminderAccess();
  void voiceHotkey.connection(true);
  userAdministrationPanel.start();
  void syncGuildSyncFileWatcherWithAuthState({silent:true});
  if (activeGuildSyncTab === 'discord-members') {
    refreshDiscordData({ silent: true });
  }

  if (activeGuildSyncTab === 'eso-members') {
    refreshRosterDataFromBackend({ silent: true });
  }

  if (activeGuildSyncTab === 'more' || activeGuildSyncTab === 'settings' && !raffleBonusSettings) {
    refreshBankingDataFromBackend({ silent: true });
  }

  processPendingGuildSyncBankingUploads();
  processPendingDepositMailBatches();
  startESOStatusPolling();
  startDepositMailAvailabilityPolling();
  processPendingGuildSyncRosterUploads();
  processPendingGuildSyncApplicationsUploads();
  processPendingGuildSyncTraderUploads();
  startVersionCheckTimer();
}


function disconnectSocket(updateDot = true) {
  if(typeof AppBridge !== 'undefined')void AppBridge.StopSmartChatMsgSync?.().catch(()=>{});
  if(typeof smartChatMsgAccess !== 'undefined')smartChatMsgAccess.reset();
  memberHistoryFallback.cancel();
  closeHistoryDialogsForNavigation();
  desktopVersionAccepted = false;
  window.clearTimeout(desktopVersionHandshakeTimer);
  rosterHistoryLoadGeneration++;
  rosterHistoryApplications = [];
  rosterHistoryApplicationsLoaded = false;
  rosterHistorySelectedAccount = '';
  esoAccountRename.reset();
  rosterHistoryEvents = [];
  rosterHistoryDialogOpen = false;
  esoAccountRename.reset();
  rosterNotesLoadGeneration++;
  rosterNotesDialogNotes = [];
  rosterNotesDialogOpen = false;
  voiceHotkey.stop();
  userAdministrationPanel.reset();
  stopVersionCheckTimer();

  if (socket) {
    socket.disconnect();
    socket = null;
  }

  if (updateDot) {
    updateStatusDot();
  }
}

function sendVersionCheck() {
  if (!socket?.connected) {
    return;
  }

  socket.emit('guildsync:client-version', {
    version: GUILDSYNC_APP_VERSION,
    platform: getGuildSyncClientPlatform(),
    client_type: 'wails'
  });
}

function startVersionCheckTimer() {
  stopVersionCheckTimer();

  versionCheckTimer = window.setInterval(() => {
    sendVersionCheck();
  }, VERSION_CHECK_INTERVAL_MS);
}

function stopVersionCheckTimer() {
  if (versionCheckTimer) {
    window.clearInterval(versionCheckTimer);
    versionCheckTimer = null;
  }
}

function handleVersionStatus(payload) {
  if (desktopSupport.receive(payload)) return;
  if (payload && typeof payload === 'object' && !desktopVersionAccepted && socket?.connected) {
    desktopVersionAccepted = true;
    window.clearTimeout(desktopVersionHandshakeTimer);
    startSupportedDesktopConnection();
  }
  if (!payload || typeof payload !== 'object') {
    return;
  }

  if (payload.update_required) {
    const latestVersion = payload.latest_version || 'unknown';
    const download = payload.download && typeof payload.download === 'object' ? payload.download : {};

    desktopClientUpdateInfo = {
      updateRequired: true,
      latestVersion,
      downloadUrl: String(payload.download_url || download.url || '').trim(),
      fileName: String(payload.download_file_name || download.file_name || '').trim(),
      platformLabel: String(download.label || payload.platform || getGuildSyncClientPlatform()).trim()
    };

    addSystemMessage(
      'version',
      `GuildSync is out of date. Current version: ${GUILDSYNC_APP_VERSION}. Latest version: ${latestVersion}.`
    );

    renderDesktopUpdateArea();
    return;
  }

  desktopClientUpdateInfo = {
    updateRequired: false,
    latestVersion: '',
    downloadUrl: '',
    fileName: '',
    platformLabel: ''
  };

  renderDesktopUpdateArea();
  removeSystemMessage('version');
}

function getGuildSyncClientPlatform() {
  const userAgent = String(navigator.userAgent || '').toLowerCase();
  const platform = String(navigator.platform || '').toLowerCase();
  const combined = `${platform} ${userAgent}`;

  if (combined.includes('mac')) {
    return 'macos';
  }

  if (combined.includes('linux')) {
    return 'linux';
  }

  return 'windows';
}

function renderDesktopUpdateArea() {
  const container = document.querySelector('#desktopUpdateArea');

  if (!container) {
    return;
  }

  if (!desktopClientUpdateInfo.updateRequired || !desktopClientUpdateInfo.downloadUrl) {
    container.innerHTML = '';
    return;
  }

  const platformLabel = desktopClientUpdateInfo.platformLabel || 'Desktop';
  const latestVersion = desktopClientUpdateInfo.latestVersion || 'latest';
  const fileName = desktopClientUpdateInfo.fileName || 'GuildSync client download';

  container.innerHTML = `
    <button
      id="desktopUpdateDownloadButton"
      class="desktop-client-download-button"
      type="button"
      title="Download ${escapeAttribute(fileName)}"
      aria-label="Download GuildSync ${escapeAttribute(latestVersion)} for ${escapeAttribute(platformLabel)}"
    >
      <span class="desktop-client-download-icon" aria-hidden="true">⬇</span>
      <span class="desktop-client-download-copy">
        <span class="desktop-client-download-title">Download Update</span>
        <span class="desktop-client-download-subtitle">${escapeHtml(platformLabel)} detected · ${escapeHtml(latestVersion)}</span>
      </span>
      <span class="desktop-client-download-caret" aria-hidden="true">▾</span>
    </button>
  `;

  const button = container.querySelector('#desktopUpdateDownloadButton');
  if (button) {
    button.addEventListener('click', () => {
      openDesktopClientUpdateDownload();
    });
  }
}

function openDesktopClientUpdateDownload() {
  const downloadUrl = String(desktopClientUpdateInfo.downloadUrl || '').trim();

  if (!downloadUrl) {
    addSystemMessage('version-download-error', 'No GuildSync update download URL was provided by the server.', {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
    return;
  }

  BrowserOpenURL(downloadUrl);
}

function addSystemMessage(id, text, options = {}) {
  const cleanID = String(id || '').trim();
  const cleanText = String(text || '').trim();

  if (!cleanID || !cleanText) {
    return;
  }

  systemMessages.set(cleanID, cleanText);

  if (systemMessageTimers.has(cleanID)) {
    window.clearTimeout(systemMessageTimers.get(cleanID));
    systemMessageTimers.delete(cleanID);
  }

  if (options.ttlMs && Number(options.ttlMs) > 0) {
    const timer = window.setTimeout(() => {
      removeSystemMessage(cleanID);
    }, Number(options.ttlMs));

    systemMessageTimers.set(cleanID, timer);
  }

  requestSystemMessageDisplayUpdate();
}

function removeSystemMessage(id) {
  const cleanID = String(id || '').trim();

  if (!cleanID) {
    return;
  }

  systemMessages.delete(cleanID);

  if (systemMessageTimers.has(cleanID)) {
    window.clearTimeout(systemMessageTimers.get(cleanID));
    systemMessageTimers.delete(cleanID);
  }

  if (activeSystemMessageID === cleanID) {
    fadeOutCurrentSystemMessage(() => {
      activeSystemMessageID = '';
      requestSystemMessageDisplayUpdate();
    });

    return;
  }

  requestSystemMessageDisplayUpdate();
}

function requestSystemMessageDisplayUpdate() {
  const ids = getSystemMessageIDs();

  if (ids.length === 0) {
    if (systemMessageDisplayActive) {
      fadeOutCurrentSystemMessage(clearSystemMessageDisplay);
    } else {
      clearSystemMessageDisplay();
    }

    return;
  }

  if (!systemMessageDisplayActive && !systemMessageIsTransitioning) {
    showSystemMessage(ids[0]);
  }
}

function getSystemMessageIDs() {
  return Array.from(systemMessages.keys());
}

function getNextSystemMessageID() {
  const ids = getSystemMessageIDs();

  if (ids.length === 0) {
    return '';
  }

  if (!activeSystemMessageID) {
    return ids[0];
  }

  const currentIndex = ids.indexOf(activeSystemMessageID);

  if (currentIndex < 0) {
    return ids[0];
  }

  return ids[(currentIndex + 1) % ids.length];
}

function showSystemMessage(id) {
  const track = document.querySelector('#statusMessageTrack');

  if (!track || !systemMessages.has(id)) {
    clearSystemMessageDisplay();
    return;
  }

  clearSystemMessageTimeouts();

  const message = systemMessages.get(id);

  activeSystemMessageID = id;
  systemMessageDisplayActive = true;
  systemMessageIsTransitioning = true;

  track.classList.remove('fade-in', 'fade-out', 'long-scroll');
  track.style.removeProperty('--message-fade-duration');
  track.style.removeProperty('--long-scroll-distance');
  track.style.removeProperty('--long-scroll-duration');
  track.style.opacity = '0';
  track.style.transform = 'translateX(0) translateY(-50%)';
  track.textContent = message;

  track.style.setProperty('--message-fade-duration', `${MESSAGE_FADE_MS}ms`);

  requestAnimationFrame(() => {
    track.classList.add('fade-in');

    track.addEventListener(
      'animationend',
      () => {
        track.classList.remove('fade-in');
        track.style.opacity = '1';
        track.style.transform = 'translateX(0) translateY(-50%)';
        systemMessageIsTransitioning = false;
        scheduleCurrentSystemMessage();
      },
      { once: true }
    );
  });
}

function scheduleCurrentSystemMessage() {
  const ids = getSystemMessageIDs();

  if (!activeSystemMessageID || !systemMessages.has(activeSystemMessageID)) {
    requestSystemMessageDisplayUpdate();
    return;
  }

  if (ids.length <= 1) {
    scheduleLongMessageScrollIfNeeded(false);
    return;
  }

  scheduleLongMessageScrollIfNeeded(true);
}

function scheduleLongMessageScrollIfNeeded(rotateAfterDisplay) {
  const viewport = document.querySelector('#statusMessageViewport');
  const track = document.querySelector('#statusMessageTrack');

  if (!viewport || !track) {
    return;
  }

  const overflowDistance = Math.max(0, track.scrollWidth - viewport.clientWidth);

  if (overflowDistance <= 0) {
    if (rotateAfterDisplay) {
      queueSystemMessageTimeout(() => {
        fadeOutCurrentSystemMessage(() => {
          const nextID = getNextSystemMessageID();
          activeSystemMessageID = '';

          if (nextID) {
            showSystemMessage(nextID);
          } else {
            clearSystemMessageDisplay();
          }
        });
      }, MESSAGE_VISIBLE_MS);
    }

    return;
  }

  queueSystemMessageTimeout(() => {
    startLongMessageScroll(overflowDistance, rotateAfterDisplay);
  }, LONG_MESSAGE_INITIAL_WAIT_MS);
}

function startLongMessageScroll(overflowDistance, rotateAfterDisplay) {
  const track = document.querySelector('#statusMessageTrack');

  if (!track || !activeSystemMessageID || !systemMessages.has(activeSystemMessageID)) {
    return;
  }

  const durationSeconds = Math.max(
    4,
    Math.ceil(overflowDistance / LONG_MESSAGE_SCROLL_PIXELS_PER_SECOND)
  );

  track.style.setProperty('--long-scroll-distance', `${overflowDistance}px`);
  track.style.setProperty('--long-scroll-duration', `${durationSeconds}s`);
  track.classList.add('long-scroll');

  track.addEventListener(
    'animationend',
    () => {
      track.classList.remove('long-scroll');
      track.style.transform = `translateX(-${overflowDistance}px) translateY(-50%)`;

      if (rotateAfterDisplay) {
        queueSystemMessageTimeout(() => {
          fadeOutCurrentSystemMessage(() => {
            const nextID = getNextSystemMessageID();
            activeSystemMessageID = '';

            if (nextID) {
              showSystemMessage(nextID);
            } else {
              clearSystemMessageDisplay();
            }
          });
        }, MESSAGE_VISIBLE_MS);

        return;
      }

      queueSystemMessageTimeout(() => {
        restartSingleLongMessageScroll();
      }, LONG_MESSAGE_REPEAT_WAIT_MS);
    },
    { once: true }
  );
}

function restartSingleLongMessageScroll() {
  const viewport = document.querySelector('#statusMessageViewport');
  const track = document.querySelector('#statusMessageTrack');

  if (!viewport || !track || !activeSystemMessageID || !systemMessages.has(activeSystemMessageID)) {
    return;
  }

  const ids = getSystemMessageIDs();

  if (ids.length !== 1) {
    requestSystemMessageDisplayUpdate();
    return;
  }

  track.classList.remove('long-scroll');
  track.style.removeProperty('--long-scroll-distance');
  track.style.removeProperty('--long-scroll-duration');
  track.style.transform = 'translateX(0) translateY(-50%)';

  const overflowDistance = Math.max(0, track.scrollWidth - viewport.clientWidth);

  if (overflowDistance <= 0) {
    return;
  }

  queueSystemMessageTimeout(() => {
    startLongMessageScroll(overflowDistance, false);
  }, LONG_MESSAGE_INITIAL_WAIT_MS);
}

function fadeOutCurrentSystemMessage(callback) {
  const track = document.querySelector('#statusMessageTrack');

  clearSystemMessageTimeouts();

  if (!track || !systemMessageDisplayActive) {
    if (typeof callback === 'function') {
      callback();
    }

    return;
  }

  systemMessageIsTransitioning = true;

  track.classList.remove('fade-in', 'long-scroll');
  track.style.setProperty('--message-fade-duration', `${MESSAGE_FADE_MS}ms`);
  track.classList.add('fade-out');

  track.addEventListener(
    'animationend',
    () => {
      track.classList.remove('fade-out');
      track.style.opacity = '0';
      track.style.transform = 'translateX(0) translateY(-50%)';
      systemMessageDisplayActive = false;
      systemMessageIsTransitioning = false;

      if (typeof callback === 'function') {
        callback();
      }
    },
    { once: true }
  );
}

function clearSystemMessageDisplay() {
  const track = document.querySelector('#statusMessageTrack');

  clearSystemMessageTimeouts();

  activeSystemMessageID = '';
  systemMessageDisplayActive = false;
  systemMessageIsTransitioning = false;

  if (track) {
    track.classList.remove('fade-in', 'fade-out', 'long-scroll');
    track.style.removeProperty('--message-fade-duration');
    track.style.removeProperty('--long-scroll-distance');
    track.style.removeProperty('--long-scroll-duration');
    track.style.opacity = '0';
    track.style.transform = 'translateX(0) translateY(-50%)';
    track.textContent = '';
  }
}

function queueSystemMessageTimeout(callback, delay) {
  const timer = window.setTimeout(() => {
    systemMessageTimeouts = systemMessageTimeouts.filter((item) => item !== timer);
    callback();
  }, delay);

  systemMessageTimeouts.push(timer);
}

function clearSystemMessageTimeouts() {
  for (const timer of systemMessageTimeouts) {
    window.clearTimeout(timer);
  }

  systemMessageTimeouts = [];
}

function recalculateCurrentSystemMessage() {
  if (!systemMessageDisplayActive || systemMessageIsTransitioning || !activeSystemMessageID) {
    return;
  }

  const currentID = activeSystemMessageID;

  clearSystemMessageTimeouts();

  showSystemMessage(currentID);
}

function setGuildSyncPresence(payload) {
  const users = Array.isArray(payload?.users) ? payload.users : [];

  guildSyncPresence = {
    users,
    total: Number(payload?.total) || users.length,
    eso_running: Number(payload?.eso_running) || users.filter(user => user?.eso_running).length
  };

  refreshGuildSyncPresence();
}

function guildSyncPresenceClients(user) {
  const clients = Array.isArray(user?.clients) ? user.clients.filter(client => client?.type) : [];

  if (clients.length) {
    return clients.map(client => ({type: String(client.type), version: String(client.version || '').trim()}));
  }

  // A server from before versions were collected sends only the client types.
  const types = Array.isArray(user?.client_types) ? user.client_types.filter(Boolean) : [];
  return (types.length ? types : ['desktop']).map(type => ({type: String(type), version: ''}));
}

function refreshGuildSyncPresence() {
  const host = document.querySelector('#guildSyncPresence');

  if (!host) {
    return;
  }

  const label = document.querySelector('#guildSyncPresenceLabel');
  const tooltip = document.querySelector('#guildSyncPresenceTooltip');
  // Everyone signed in is counted, including this session.
  const people = guildSyncPresence.users;
  const visible = people.length > 0;

  host.hidden = !visible;
  // The bar only shortens its status-message area while this line is showing.
  host.closest?.('.status-bar')?.classList.toggle('has-guildsync-presence', visible);

  if (tooltip) {
    tooltip.innerHTML = '';
  }

  if (!visible) {
    return;
  }

  const esoRunning = people.filter(user => user?.eso_running).length;

  if (label) {
    label.textContent = `${people.length} signed in \u00b7 ${esoRunning} with ESO running`;
  }

  if (tooltip) {
    const rows = people.map(user => {
      const login = String(user?.login || '').trim();
      // Each client is a pill so "desktop" / "web" reads as a tag, and the version
      // that client reported rides inside its own pill: one person can be signed in
      // on two different releases.
      const pills = guildSyncPresenceClients(user)
        .map(client => {
          const version = client.version
            ? `<span class="guildsync-presence-client-version">${escapeHtml(client.version)}</span>`
            : '';
          return `<span class="guildsync-presence-client is-${escapeHtml(client.type.toLowerCase().replace(/[^a-z0-9]+/g, '-'))}">${escapeHtml(client.type)}${version}</span>`;
        })
        .join('');
      const dotClass = user?.eso_running ? 'eso-on' : 'eso-off';
      return `<div class="guildsync-presence-row"><span class="guildsync-presence-dot ${dotClass}" aria-hidden="true"></span><div class="guildsync-presence-who"><b>${escapeHtml(user?.name || user?.user_id || 'GuildSync user')}</b><small class="guildsync-presence-meta">${login ? `<span class="guildsync-presence-login">${escapeHtml(login)}</span>` : ''}${pills}</small></div></div>`;
    }).join('');
    const count = `${people.length} ${people.length === 1 ? 'user' : 'users'}`;
    const summary = `${count} \u00b7 ${esoRunning} with ESO running`;
    tooltip.innerHTML = `<div class="guildsync-presence-title"><strong>Signed in to GuildSync</strong><span>${summary}</span></div><div class="guildsync-presence-list">${rows}</div>`;
  }
}

function reportESOStatusToBackend(running) {
  const next = Boolean(running);
  const status = esoRunningStatus.error ? 'unknown' : next;
  if (reportedEsoPresence === status || !socket?.connected) return;
  reportedEsoPresence = status;
  if (status === 'unknown') socket.emit('guildsync:report-eso-status', { running: false, known: false });
  else socket.emit('guildsync:report-eso-status', { running: next });
}

function updateStatusDot() {
  const dot = document.querySelector('#statusDot');
  const label = document.querySelector('#statusConnectionLabel');
  if (!dot) {
    return;
  }

  dot.classList.remove('status-red', 'status-yellow', 'status-green');

  if (!socket?.connected) {
    dot.classList.add('status-red');
    dot.title = 'Server Unavailable. Websocket is not connected.';
    if (label) {
      label.textContent = 'Server Unavailable';
      label.title = 'Server Unavailable';
    }
    return;
  }

  if (!isAuthenticatedSession()) {
    dot.classList.add('status-yellow');
    dot.title = 'Login Required. Websocket is connected but user is not authenticated.';
    if (label) {
      label.textContent = 'Login Required';
      label.title = 'Login Required';
    }
    return;
  }

  dot.classList.add('status-green');
  dot.title = `Server Ready. Authenticated as ${getDisplayName()}.`;
  if (label) {
    label.textContent = 'Server Ready';
    label.title = `Server Ready - ${getDisplayName()}`;
  }
}

async function syncGuildSyncFileWatcherWithAuthState(options = {}) {
  if (typeof RecordDesktopDiagnosticAuth === 'function') void Promise.resolve(RecordDesktopDiagnosticAuth(
    Boolean(guildSyncSession?.logged_in),
    Boolean(guildSyncSession?.allowed),
    String(guildSyncSession?.user?.role || '')
  )).catch(() => {});
  try {
    if (canIngestGuildSyncData() && desktopVersionAccepted) {
      await syncUserSettingsFromBackend();
      const status = await StartGuildSyncFileWatcher();
      if (desktopSupport.blocked || guildSyncSession.user?.user_switch?.active) { await StopGuildSyncFileWatcher(); return; }
      guildSyncFileWatcherStatus = status;

      if (!options.silent && status?.message) {
        addSystemMessage(status.watching ? 'file-watcher' : 'file-watcher-error', status.message, {
          ttlMs: TRANSIENT_MESSAGE_TTL_MS
        });
      }

      return;
    }

    guildSyncFileWatcherStatus = await StopGuildSyncFileWatcher();
    removeSystemMessage('file-watcher');
  } catch (error) {
    addSystemMessage('file-watcher-error', formatError(error), {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
  }
}

function logGuildSyncFileWatcher(message, payload = null) {
  const prefix = '[GuildSync File Watcher]';

  if (payload) {
    console.log(`${prefix} ${message}`, payload);
    return;
  }

  console.log(`${prefix} ${message}`);
}

function handleGuildSyncSavedVarsFileModified(payload = {}) {
  if (!canIngestGuildSyncData()) {
    logGuildSyncFileWatcher('SavedVariables change ignored because the account cannot edit data.', payload);
    return;
  }

  const key = String(payload.key || payload.fileName || 'saved-vars-file').trim() || 'saved-vars-file';
  const normalizedKey = key.toLowerCase();
  const label = String(payload.label || '').trim();
  const fileName = String(payload.fileName || 'SavedVariables file').trim() || 'SavedVariables file';
  const filePath = String(payload.filePath || '').trim();
  const displayName = label ? `${label} saved variables (${fileName})` : fileName;

  logGuildSyncFileWatcher(`SavedVariables change detected: ${fileName}${filePath ? ` (${filePath})` : ''}. Key: ${normalizedKey}.`, payload);
  if (typeof RecordDesktopDiagnosticEvent === 'function') void Promise.resolve(RecordDesktopDiagnosticEvent('savedvariables.change', 'INFO', `${label || normalizedKey} SavedVariables change detected.`)).catch(() => {});

  addSystemMessage(`saved-vars-file-updated-${key}`, `${displayName} has been updated.`, {
    ttlMs: TRANSIENT_MESSAGE_TTL_MS
  });

  if (normalizedKey === 'banking') {
    logGuildSyncFileWatcher(`Processing banking SavedVariables update from ${fileName}.`);
    handleGuildSyncBankingSavedVarsModified(payload);
  }

  if (normalizedKey === 'roster') {
    logGuildSyncFileWatcher(`Processing roster SavedVariables update from ${fileName}.`);
    handleGuildSyncRosterSavedVarsModified(payload);
  }

  if (normalizedKey === 'applications') {
    logGuildSyncFileWatcher(`Processing applications SavedVariables update from ${fileName}.`);
    handleGuildSyncApplicationsSavedVarsModified(payload);
  }

  if (normalizedKey === 'trader') {
    logGuildSyncFileWatcher(`Processing trader SavedVariables update from ${fileName}.`);
    handleGuildSyncTraderSavedVarsModified(payload);
  }

  if (normalizedKey === 'chat') {
    logGuildSyncFileWatcher(`Processing guild chat SavedVariables update from ${fileName}.`);
    void collectAndSendGuildSyncChatData(payload);
  }

  if (normalizedKey === 'discord_reminders') {
    logGuildSyncFileWatcher(`Processing Discord reminder SavedVariables update from ${fileName}.`);
    void handleDiscordReminderSavedVarsModified(payload);
  }
}

async function handleGuildSyncBankingSavedVarsModified(payload = {}) {
  await collectAndSendDepositMailAck(payload);
  await collectAndSendGuildSyncBankingData(payload);
}

async function handleGuildSyncRosterSavedVarsModified(payload = {}) {
  await collectAndSendGuildSyncRosterData(payload);
}

async function handleGuildSyncTraderSavedVarsModified(payload = {}) {
  await collectAndSendGuildSyncTraderData(payload);
}

// Guild chat messages are written to GuildSyncChat.lua by the add-on and are
// uploaded as soon as the file changes, even while ESO is running. Only the
// clearing of the file waits for ESO to close: the game rewrites SavedVariables
// on reload and logout, so clearing while ESO runs would race the next save. The
// file itself stays the queue, so a logout while GuildSync was closed is
// uploaded on the next start or reconnect.
async function collectAndSendGuildSyncChatData(payload = {}) {
  const nativeGeneration = sessionGeneration;
  if (userSwitchTransition || guildSyncSession.user?.user_switch?.active) return;
  if (!canIngestGuildSyncData()) return;

  if (!socket?.connected) {
    addSystemMessage('chat-data-pending', 'Guild chat SavedVariables changed, but GuildSync websocket is not connected yet. Messages were not cleared.', {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
    return;
  }

  try {
    const result = await CollectGuildSyncChatData(payload);
    if (nativeGeneration !== sessionGeneration || userSwitchTransition || guildSyncSession.user?.user_switch?.active) return;

    if (!result?.ok) {
      // Clearing the file after a successful upload rewrites it, so an empty
      // messages table is normal and should not report a problem.
      if (result?.empty) return;
      // ESO may be midway through writing the file; the watcher fires again
      // when it finishes, so this is a retry rather than an error.
      if (esoRunningStatus.running) return;
      addSystemMessage('chat-data-pending', result?.message || 'Guild chat SavedVariables changed, but no messages were sent yet.', {
        ttlMs: TRANSIENT_MESSAGE_TTL_MS
      });
      return;
    }

    await sendGuildSyncChatUpload({
      file_name: result.fileName || payload.fileName || '',
      file_path: result.filePath || payload.filePath || '',
      data: result.data || {}
    });
  } catch (error) {
    addSystemMessage('chat-data-error', formatError(error), {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });
  }
}

// Reads the SavedVariables file directly so messages left by a logout while
// GuildSync was closed, or by a missed websocket, are not stranded.
async function uploadGuildSyncChatFromFile() {
  if (chatUploadRunning || !socket?.connected || !canIngestGuildSyncData()) {
    return;
  }

  chatUploadRunning = true;

  try {
    await collectAndSendGuildSyncChatData({});
  } finally {
    chatUploadRunning = false;
  }
}

async function sendGuildSyncChatUpload(chatPayload) {
  const nativeGeneration = sessionGeneration;
  if (userSwitchTransition || guildSyncSession.user?.user_switch?.active) throw new Error('Native uploads are paused while switching accounts.');
  if (!socket?.connected) {
    throw new Error('GuildSync websocket is not connected. Guild chat was not cleared.');
  }

  // The upload always happens; clearing GuildSyncChat.lua waits for ESO to close.
  const outcome = await uploadGuildChatAndMaybeClear({
    esoRunning: Boolean(esoRunningStatus.running),
    upload: async () => {
      const response = await emitSocketWithAck('guildsync:sending-chat-data', chatPayload, 30000);

      if (!response?.ok) {
        throw new Error(response?.message || response?.error || 'Backend rejected the guild chat payload. Messages were not cleared.');
      }

      if (nativeGeneration !== sessionGeneration || userSwitchTransition || guildSyncSession.user?.user_switch?.active) throw new Error('Account session changed before native commit.');

      return response;
    },
    clear: () => CommitGuildSyncChatData(
      chatPayload.file_path || '',
      chatPayload.file_name || ''
    ),
    notify: (messageId, message) => addSystemMessage(messageId, message, {ttlMs: TRANSIENT_MESSAGE_TTL_MS})
  });

  return outcome.response;
}

// ESO writes the add-on's delivery results (mailAck) only when it saves
// SavedVariables: on /reloadui or a normal logout. Reading them here means the
// database reflects sent/failed mail without opening the Admin tab.
async function handleDiscordReminderSavedVarsModified() {
  if (!isAuthenticatedSession() || !canEditGuildSyncData()) {
    return;
  }

  try {
    const result = await discordReminderControls.sync();
    if (!result || !result.acks) {
      return;
    }

    addSystemMessage(
      'discord-reminder-results-synced',
      `Discord reminder delivery results saved: ${result.sent} sent, ${result.failed} failed, ${result.uncertain} uncertain.` +
        (result.deferred ? ` ${result.deferred} cancelled reminder(s) stay queued in the add-on until ESO closes.` : '') +
        (result.cleaned ? ` ${result.cleaned} saved acknowledgement(s) removed from the add-on.` : ''),
      { ttlMs: TRANSIENT_MESSAGE_TTL_MS }
    );
  } catch (error) {
    logGuildSyncFileWatcher(`Discord reminder delivery results could not be read: ${formatError(error)}`);
  }
}

function handleGuildSyncFileWatcherError(message) {
  if (!isAuthenticatedSession()) {
    return;
  }

  addSystemMessage('file-watcher-error', formatError(message), {
    ttlMs: TRANSIENT_MESSAGE_TTL_MS
  });
}

function wireGuildSyncEvents() {
  EventsOn('guildsync-savedvars-file-modified', handleGuildSyncSavedVarsFileModified);
  EventsOn('guildsync-file-watcher-error', handleGuildSyncFileWatcherError);

  EventsOn('guildsync-login-complete', async (session) => {
    guildSyncSession = session || { logged_in: false, allowed: false };
    if (guildSyncSession?.guild_visibility) applyGuildVisibility(guildSyncSession.guild_visibility);

    renderDiscordArea();
    renderGuildSyncTabLayout();
    connectSocket();
    await syncGuildSyncFileWatcherWithAuthState();

    addSystemMessage(
      'auth',
      guildSyncSession.status_message || `Logged in and authorized as ${getDisplayName()}.`,
      {
        ttlMs: TRANSIENT_MESSAGE_TTL_MS
      }
    );
  });

  EventsOn('guildsync-login-denied', async (message) => {
    guildSyncSession = {
      logged_in: false,
      allowed: false,
      status_message: ''
    };

    renderDiscordArea();
    renderGuildSyncTabLayout();
    await syncGuildSyncFileWatcherWithAuthState();

    addSystemMessage('auth', message || 'Access denied.', {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });

    connectSocket();
  });

  EventsOn('guildsync-login-failed', async (message) => {
    guildSyncSession = {
      logged_in: false,
      allowed: false,
      status_message: ''
    };

    renderDiscordArea();
    renderGuildSyncTabLayout();
    await syncGuildSyncFileWatcherWithAuthState();

    addSystemMessage('auth', message || 'Login failed.', {
      ttlMs: TRANSIENT_MESSAGE_TTL_MS
    });

    connectSocket();
  });
}

function isAuthenticatedSession() {
  return !desktopSupport.blocked && Boolean(guildSyncSession?.logged_in && guildSyncSession?.allowed && guildSyncSession?.token);
}

function canEditGuildSyncData() {
  return isAuthenticatedSession() && canEditGuildSyncRole(guildSyncSession.user?.role);
}

function canIngestGuildSyncData() {
  return !userSwitchTransition && !guildSyncSession.user?.user_switch?.active && isAuthenticatedSession() && canIngestGuildSyncRole(guildSyncSession.user?.role);
}

function canManageGuildSyncLinks() {
  return isAuthenticatedSession() && canManageGuildSyncLinksRole(guildSyncSession.user?.role);
}

// The Admin tab’s Discord Reminders section is for guild officers with GuildSync
// User or Admin access. The backend re-checks both before returning campaign data.
async function refreshDiscordReminderAccess(){
  const current=sessionGeneration,before=discordReminderControls.canOpen();
  await discordReminderControls.refreshAccess();
  if(current!==sessionGeneration)return;
  if(before!==discordReminderControls.canOpen())renderGuildSyncTabLayout();
}

function getDisplayName() {
  return guildSyncSession.user?.display_name || guildSyncSession.user?.username || 'Discord User';
}

function getAvatarURL(user) {
  if (!user) {
    return '';
  }

  if (user.avatar_url) {
    return user.avatar_url;
  }

  const avatar = String(user.avatar || '').trim();
  const discordUserID = String(user.discord_user_id || '').trim();

  if (!avatar || !discordUserID) {
    return '';
  }

  if (avatar.startsWith('http://') || avatar.startsWith('https://')) {
    return avatar;
  }

  const extension = avatar.startsWith('a_') ? 'gif' : 'png';

  return `https://cdn.discordapp.com/avatars/${encodeURIComponent(discordUserID)}/${encodeURIComponent(avatar)}.${extension}?size=128`;
}

function getInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (parts.length === 0) {
    return 'GS';
  }

  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }

  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatRank(rank) {
  return String(rank || 'member')
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function startWindowResizeObserver() {
  if (resizeObserver) {
    resizeObserver.disconnect();
    resizeObserver = null;
  }

  const target = document.querySelector('.main-window') || document.querySelector('#app');

  if (!target || typeof ResizeObserver === 'undefined') {
    return;
  }

  let lastWidth = Math.round(target.getBoundingClientRect().width);
  let lastHeight = Math.round(target.getBoundingClientRect().height);

  resizeObserver = new ResizeObserver((entries) => {
    const entry = entries[0];

    if (!entry) {
      return;
    }

    const width = Math.round(entry.contentRect.width);
    const height = Math.round(entry.contentRect.height);

    if (width === lastWidth && height === lastHeight) {
      return;
    }

    lastWidth = width;
    lastHeight = height;

    debounceSaveWindowState();
    recalculateCurrentSystemMessage();
  });

  resizeObserver.observe(target);
}

function debounceSaveWindowState() {
  clearTimeout(saveTimer);

  saveTimer = setTimeout(async () => {
    try {
      await SaveWindowState();
    } catch {
      // Ignore resize-save failures.
    }
  }, 500);
}

function formatError(error) {
  if (!error) {
    return 'Unknown error.';
  }

  if (typeof error === 'string') {
    return error;
  }

  return error.message || String(error);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function escapeAttribute(value) {
  return escapeHtml(value);
}

startDesktopDiagnosticsAutoUpload();
wireGuildSyncEvents();
showSplash();
