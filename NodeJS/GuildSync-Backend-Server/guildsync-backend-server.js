import {createSmartChatMsgCatalog,registerSmartChatMsgCatalogRoute} from './smartchatmsg-catalog.js';
import {createSmartChatMsgPublication,registerSmartChatMsgPublicationSocket} from './smartchatmsg-publication.js';
import {createSmartChatMsgCapability,registerSmartChatMsgCapabilityRoutes,registerSmartChatMsgCapabilitySocket} from './smartchatmsg-capability.js';
import {createBackendSystemHealth} from './system-health-runtime.js';
import {withHealth,reportHealth,healthFailure} from './system-health-hooks.js';
import {Log,captureSystemConsole,getSystemLogger} from './system-log.js';
import {startSystemLogPersistence} from './system-log-runtime.js';
import {registerSystemLogSocket} from './system-log-socket.js';
import {createSystemLogQuery} from './system-log-query.js';
import {createSystemLogLive} from './system-log-live.js';
import {registerSystemLogRoutes,registerSystemLogAdminSocket} from './system-log-api.js';
import {createSystemAdminAccess} from './system-admin-access.js';
import {createSystemHealthQuery} from './system-health-query.js';
import {createSystemHealthLive} from './system-health-live.js';
import {registerSystemHealthRoutes,registerSystemHealthAdminSocket} from './system-health-api.js';
import {installSystemLogLifecycle} from './system-log-lifecycle.js';
import {flushProtectedLogFiles} from './system-log-file.js';
import {startSheetsMoveRecovery,reconcileSheetsMovesBeforeArchive} from './sheets-move-queue.js';
import {configureSheetsEntryResolver} from './google-sheets-banking-sync.js';
import {initializeDiscordReminders,createDiscordReminders,registerDiscordReminderSocket,hasOfficerRole} from './discord-reminders.js';
import {initializeMembershipDMs,createMembershipDMService,registerMembershipDMSocket,registerMembershipDMPreferenceSocket,membershipDMManaged,reconcileOffRosterMemberMarks} from './membership-dms.js';
import {dmConfig} from './membership-dm-config.js';
import {createEsoAccountRenames,registerEsoAccountRenameSocket} from './eso-account-identity.js';
import {registerTraderSalesSubscriptionSocket, planTraderSaleNotices, announceTraderSaleNotices, markTraderSaleNoticesDelivered} from './trader-sales-subscriptions.js';
import {createUserSwitches,initializeUserSwitchSchema,registerUserSwitchSocket,registerUserSwitchGuard} from './user-switch.js';
import {registerApplicationHistorySocket} from './application-history.js';
import {createRosterNoteAccess} from './roster-note-access.js';
import {registerCommunityStatisticsSocket} from './community-statistics.js';
import {initializeFundraisingSchema,registerFundraisingSocket,startFundraisingScheduler,syncChangedTabs,syncFundraising} from './guild-fundraising.js';
import {createSheetChangeSync,debounceMinutesFrom,registerSheetChangeRoute} from './sheet-change-notify.js';
import {registerUserSettingsSocket} from './user-settings.js';
import {registerSheetsExportQueueSocket,startSheetsExportRecovery} from './sheets-export-queue.js';
import {createFundraisingUpdates} from './fundraising-updates.js';
import {initializeVoiceIdentitySchema,createVoiceIdentityService,registerVoiceIdentityRoutes,registerVoiceOnlyConnection,authorizeVoiceRequester,authenticateVoiceSocket} from './voice-auth.js';
import {esoGuildConfiguration, initializeEsoGuildIdentity, validateEsoGuildImport} from './eso-guild-origin.js';
import {registerDiscordGuildOrigin} from './discord-guild-origin.js';
import {createUserAdministration,registerUserAdministrationSocket} from './user-administration.js';
import {canIngestGuildSyncRole} from './role-permissions.js';
import {registerRolePermissions} from './role-permissions-socket.js';
import {createRoleViews,registerRoleViewSocket,roleViewSessionKey} from './role-view.js';
import {createConfigurationService} from './admin-configuration.js';
import {registerConfigurationSocket} from './admin-configuration-socket.js';
import {createSystemDiagnosticsAdmin,diagnosticsSocketEnvironment,initializeOptionalDiagnosticsAdmin} from './system-diagnostics-admin.js';
import {registerSystemDiagnosticsSocket} from './system-diagnostics-socket.js';
import {createDesktopDiagnosticsIngest,registerDesktopDiagnosticsSocket} from './desktop-diagnostics.js';
import { createDiscordOnboarding } from './discord-onboarding.js';
import { registerDiscordOnboardingSocket } from './discord-onboarding-socket.js';
import {createVoiceMuteStore} from './voice-mute-store.js';
import {registerVoiceMuteSocket} from './voice-mute-socket.js';
import {createGuildSyncPresence,registerGuildSyncPresenceSocket,normalizePresenceClientType,normalizePresenceClientVersion} from './guildsync-presence.js';
import 'dotenv/config';
import { readReleaseVersion } from './release-version.js';
import express from 'express';
import cors from 'cors';
import {registerDesktopHelpRoute} from './desktop-help-config.js';
import http from 'node:http';
import {createDesktopVersionPolicy} from './desktop-version-policy.js';
import {guildVisibilityFor} from './guild-rank-access.js';
import {ingestGuildChatMessages as ingestGuildChatMessagesOperation} from './guild-chat-ingest.js';
import {createMafiaChatRouter, mapMafiaChatRow, MAFIA_CHAT_BULK_LIMIT, MAFIA_CHAT_UPDATED_EVENT} from './mafia-chat-api.js';
import {createMafiaPermalinkHandler} from './mafia-permalink.js';
import {registerGuildChatTranscriptSocket} from './guild-chat-transcript.js';
import {releaseExpiredDepositMailCheckouts} from './deposit-mail-lease.js';
import {startDepositMailSweep} from './deposit-mail-sweep.js';
import fs from 'node:fs';
import { registerRaffleSocket, registerArchiveSocket } from './raffle-socket.js';
import { getActiveRaffleSummary, getRaffleUserTickets, getSheetsRaffleWindows, getRaffleRefreshSelection, selectSheetsCatchupEntries } from './guildsync-database-actions.js';
import { startSheetsRollover } from './sheets-rollover-runtime.js';
import { registerRaffleManagementSocket, registerRaffleRefreshSocket } from './raffle-admin-socket.js';
import { createHistoricalRaffles } from './historical-raffles.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {getReturningMemberHistory} from './returning-member-history.js';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { Server } from 'socket.io';

import {
  GUILDSYNC_DB_NAME,
  openLoginDB,
  upsertLoginUser,

  openAppDataDB,
  upsertDiscordRoles as upsertDiscordRolesOperation,
  upsertDiscordMembers as upsertDiscordMembersOperation,
  upsertDiscordMember as upsertDiscordMemberOperation,
  deleteDiscordMember,
  upsertDiscordRole,
  deleteDiscordRole,
  updateDiscordMemberLastSeen,
  getDiscordHistoricalScanStatus,
  getDiscordMemberHistoryMatches,
  getDiscordMemberHistoryForMember,
  markDiscordHistoricalScanComplete,
  getDiscordDataDate,
  getDiscordMemberDataJSON,
  getDiscordRoleDataJSON,
  getBankingDataDate,
  getBankingDataJSON,
  getRaffleBonusSettings,
  getRaffleBonusVersions,
  getRaffleBonusOverrides,
  getRaffleBonusChoices,
  saveRaffleBonusOverride,
  saveRaffleBonusSettings,
  getBankingHistoryMatches,
  getBankingHistoryForAccount,
  checkoutDepositMail,
  getDepositMailPreviewExamples,
  markDepositMailWrittenToESO,
  markDepositMailSent,
  insertBankingEntries as insertBankingEntriesOperation,
  insertTraderEntries as insertTraderEntriesOperation,
  addManualBiweeklyTicketEntry,
  moveBankingEntry,
  getAssociateTicketReport,
  getDiscordRankAuditReport,
  excludeOptedOutDiscordRankAuditRows,
  getRosterDataDate,
  getRosterDataJSON,
  getRosterRankHistoryMatches,
  getRosterStreamHistoryForAccount,
  getMemberLinks,
  getMemberLinkHistory,
  getMemberLinkMatchDiagnostics,
  upsertMemberLink,
  getMemberLinkOptions,
  acceptMemberLinkCandidate,
  manualLinkMember,
  manualUnlinkMember,
  unblockMemberAutoLink,
  runMemberAutoLinking,
  processRosterData as processRosterDataOperation,
  recordGuildSyncApplications as recordGuildSyncApplicationsOperation,
  getGuildSyncApplicationsByApplicantSearch,
  getPendingGuildSyncApplicationBroadcasts,
  markGuildSyncApplicationRecordBroadcasted,
  parseGuildSyncBankingSavedVarsLua,
  parseGuildSyncTraderSavedVarsLua,
  parseGuildSyncRosterSavedVarsLua,
  parseGuildSyncChatSavedVarsLua,
  parseGuildSyncDiscordReminderSavedVarsLua,
  parseGuildSyncApplicationsSavedVarsLua
} from './guildsync-database-actions.js';

const insertBankingEntries=(...args)=>withHealth('banking-sync',()=>insertBankingEntriesOperation(...args));
const processRosterData=(...args)=>withHealth('roster-sync',()=>processRosterDataOperation(...args));
const recordGuildSyncApplications=(...args)=>withHealth('guild-applications',()=>recordGuildSyncApplicationsOperation(...args));
const upsertDiscordMembers=(...args)=>withHealth('discord-membership-sync',()=>upsertDiscordMembersOperation(...args));
const upsertDiscordMember=(...args)=>withHealth('discord-membership-sync',()=>upsertDiscordMemberOperation(...args));
const upsertDiscordRoles=(...args)=>withHealth('discord-membership-sync',()=>upsertDiscordRolesOperation(...args));
const insertTraderEntries=(...args)=>withHealth('trader-sync',()=>insertTraderEntriesOperation(...args));
const ingestGuildChatMessages=(...args)=>withHealth('chat-sync',()=>ingestGuildChatMessagesOperation(...args));

captureSystemConsole();
let systemLogPersistence;
let systemHealthRuntime;
let stopLogProducers=async()=>{};
const logBudget={at:Date.now(),count:0};
// Live diagnostics streams are authorized per socket event and re-verified while open.
const systemLogLive=createSystemLogLive();
const systemHealthLive=createSystemHealthLive();
const systemLogQuery=createSystemLogQuery({getPool:()=>systemLogPersistence?.database,maxExportRows:process.env.SYSTEM_LOG_EXPORT_MAX_ROWS});
installSystemLogLifecycle({logger:getSystemLogger(),beforeFlush:()=>stopLogProducers(),afterFlush:async()=>{await systemHealthRuntime?.stop();await flushProtectedLogFiles();await systemLogPersistence?.stop();}});

let discordBotConnected = false;
let discordBotSocketId = null;
let discordBotConnectedAt = null;
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 3001);

const DISCORD_CLIENT_ID = requiredEnv('DISCORD_CLIENT_ID');
const DISCORD_CLIENT_SECRET = requiredEnv('DISCORD_CLIENT_SECRET');
const DISCORD_REDIRECT_URI = process.env.DISCORD_REDIRECT_URI || 'http://127.0.0.1:53682/callback';
const DISCORD_WEB_REDIRECT_URI = process.env.DISCORD_WEB_REDIRECT_URI || 'https://guildsync.perdues.me/api/auth/discord/web-callback';
const GUILDSYNC_WEB_PUBLIC_URL = process.env.GUILDSYNC_WEB_PUBLIC_URL || 'https://guildsync.perdues.me';
const GUILDSYNC_JWT_SECRET = requiredEnv('GUILDSYNC_JWT_SECRET');
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEB_DIST_DIR = process.env.GUILDSYNC_WEB_DIST_DIR || path.join(__dirname, 'public');
const GUILDSYNC_DOWNLOADS_DIR = process.env.GUILDSYNC_DOWNLOADS_DIR || path.join(__dirname, 'public', 'downloads');
// mafia.perdues.me is served by this same process from plain files, with no build step.
const MAFIA_DIST_DIR = process.env.MAFIA_WEB_DIST_DIR || path.join(__dirname, 'mafia');
// mafia.perdues.me runs on its own listener so the reverse proxy can send that
// host straight to it without going through the GuildSync app.
const MAFIA_PORT = Number(process.env.MAFIA_PORT || 3018);
// Public origin the message permalinks advertise: the listener only sees the
// proxy's internal request, so it cannot derive the address visitors use.
const MAFIA_PUBLIC_URL = (process.env.MAFIA_PUBLIC_URL || 'https://mafia.perdues.me').replace(/\/+$/, '');
// /m/<id> serves the same archive page with per-message Open Graph tags. The
// template only changes when the site ships, so it is read once.
let mafiaIndexTemplate = null;
async function loadMafiaIndexTemplate() {
  if (mafiaIndexTemplate == null) mafiaIndexTemplate = await fs.promises.readFile(path.join(MAFIA_DIST_DIR, 'index.html'), 'utf8');
  return mafiaIndexTemplate;
}

const GUILDSYNC_BOT_SOCKET_KEY = requiredEnv('GUILDSYNC_BOT_SOCKET_KEY');
const ESO_GUILD_CONFIGURATION = esoGuildConfiguration();
const GUILDSYNC_APPLICATIONS_GUILD_ID = String(ESO_GUILD_CONFIGURATION.guildId || process.env.GUILDSYNC_APPLICATIONS_GUILD_ID || '761817').trim();

const CURRENT_GUILDSYNC_CLIENT_VERSION = readReleaseVersion();
let loginDB;
let applicationDB;
let sheetsRuntime;
let sheetsExportRecovery;
let sheetsMoveRecovery;
let depositMailSweep;
let fundraisingSync;
let sheetChangeSync;
let configurationService;
const smartChatMsgCapability=createSmartChatMsgCapability({db:{execute:(...args)=>applicationDB.execute(...args)}});
const smartChatMsgCatalog=createSmartChatMsgCatalog({capability:smartChatMsgCapability,verify:verifyGuildSyncSession});
const smartChatMsgPublication=createSmartChatMsgPublication({capability:smartChatMsgCapability,audit:entry=>Log('SmartChatMsg publication confirmed.',entry)});
let systemDiagnosticsAdmin;
let desktopDiagnosticsIngest;
let voiceIdentityService;
systemHealthRuntime=createBackendSystemHealth({getPool:()=>applicationDB,onUpdate:snapshot=>systemHealthLive.publish(snapshot)});
const systemHealthQuery=createSystemHealthQuery({snapshot:()=>systemHealthRuntime.registry.snapshot(),history:systemHealthRuntime.history,logQuery:systemLogQuery});

try {
  loginDB = await openLoginDB();
  await initializeUserSwitchSchema(loginDB);
await initializeVoiceIdentitySchema(loginDB);
voiceIdentityService=createVoiceIdentityService(loginDB,{secret:GUILDSYNC_JWT_SECRET});
  applicationDB = await openAppDataDB();
  systemLogPersistence = startSystemLogPersistence();
  void systemLogPersistence.store.subscribe?.(events=>systemLogLive.publish(events),{isActive:()=>systemLogLive.size()>0});
  desktopDiagnosticsIngest=createDesktopDiagnosticsIngest({store:systemLogPersistence.store,database:systemLogPersistence.database});
  if(systemLogPersistence.database)systemHealthRuntime.attachDatabase(systemLogPersistence.database);
  await initializeEsoGuildIdentity(applicationDB);
  await initializeDiscordReminders(applicationDB);
  await initializeMembershipDMs(applicationDB);
  await initializeFundraisingSchema(applicationDB);
  Log(ESO_GUILD_CONFIGURATION.strict ? `ESO imports restricted to guild ${ESO_GUILD_CONFIGURATION.guildId}.` : 'ESO guild isolation: legacy mode; set GUILDSYNC_ESO_GUILD_ID after updating add-ons to enforce guild identity.');
  configurationService = createConfigurationService(applicationDB,{onApply:()=>{void systemDiagnosticsAdmin?.applySettings();smartChatMsgCapability.invalidate();},applyAtBoundary:fn=>sheetsRuntime?sheetsRuntime.applyConfiguration(fn):fn()});
  await configurationService.initialize();
  sheetsRuntime = startSheetsRollover(applicationDB, getSheetsRaffleWindows, {
    reconcileMoves:()=>reconcileSheetsMovesBeforeArchive(applicationDB,{loadEntries:()=>getBankingDataJSON(applicationDB)}),
    selectPeriods: getRaffleRefreshSelection,
    loadCatchupEntries: async (now, windows) => selectSheetsCatchupEntries(await getBankingDataJSON(applicationDB), now, windows)
  });
  configureSheetsEntryResolver(async entries => {
    const current = new Map((await getBankingDataJSON(applicationDB)).map(entry => [String(entry.eventId),entry]));
    return entries.map(entry => {
      const latest = current.get(String(entry.eventId));
      if (!latest) throw Error('Spreadsheet export record no longer exists: ' + entry.eventId);
      return latest;
    });
  });
  sheetsMoveRecovery=startSheetsMoveRecovery(applicationDB,{loadEntries:()=>getBankingDataJSON(applicationDB)});
  sheetsExportRecovery=startSheetsExportRecovery(applicationDB,{
    loadEntries:()=>getBankingDataJSON(applicationDB),
    selectBootstrapEntries:async(entries,time)=>{
      const {raffles}=await getActiveRaffleSummary(applicationDB,time);
      return entries.filter(entry=>Number(entry.time)<=time&&raffles.some(window=>entry.type===window.type&&Number(entry.time)>=window.salesStart&&Number(entry.time)<=window.salesEnd));
    }
  });

  fundraisingSync = startFundraisingScheduler(applicationDB, {
    log: async message => Log(message),
    // Every read that lands tells open fundraising panels to refetch in place.
    onSynced: async () => broadcastFundraisingUpdate('workbooks')
  });
  // Workbook edits arrive from each workbook's Apps Script, wait out the
  // administrator-set debounce, then read only the worksheets that changed.
  sheetChangeSync = createSheetChangeSync({
    debounceMs:()=>debounceMinutesFrom(configurationService.view().settings)*60000,
    sync:async({source,tabNames})=>{
      const result=await syncChangedTabs(applicationDB,{source,tabNames,log:async message=>Log(message)});
      broadcastFundraisingUpdate('workbooks');
      return result;
    },
    log: async message => Log(message)
  });
  Log(`MariaDB database ready: ${GUILDSYNC_DB_NAME}`);
} catch (error) {
  Log.fatal('Failed to initialize MariaDB.',error);
  await systemHealthRuntime?.stop();
  await getSystemLogger().close();
  process.exit(1);
}

const app = express();
app.use(systemHealthRuntime.httpMiddleware('guildsync-api'));
app.get('/health/live',(_req,res)=>res.json({alive:true}));
app.get('/health/ready',(_req,res)=>{const status=systemHealthRuntime.readiness();res.status(status.ready?200:503).json(status);});
const roleViews = createRoleViews(loginDB);
const systemAdminAccess=createSystemAdminAccess({loginDB,roleViews,env:process.env});
const discordReminders=createDiscordReminders(applicationDB,{guildId:ESO_GUILD_CONFIGURATION.guildId,
  guildName:process.env.GUILDSYNC_ESO_GUILD_NAME||''});

// Membership DM state belongs to the bot's Discord guild. Keep the id it reports so
// approved desktop users can read and set member preferences while they are online.
let discordGuildId='';
async function resolveDiscordGuildId() {
  if(discordGuildId)return discordGuildId;
  try {
    const [rows]=await applicationDB.execute("SELECT value FROM guildsync_settings WHERE setting_key='discord_guild_id'");
    discordGuildId=String(rows[0]?.value||'').trim();
  } catch {}
  return discordGuildId;
}
const userSwitches = createUserSwitches(loginDB,{log:Log});
const rosterNoteAccess=createRosterNoteAccess({db:applicationDB,loginDB,
  effectiveRole:(socket,role)=>roleViews.effective(socket.guildSyncRoleViewId,role),
  getRankRefs:()=>configurationService.view().settings.find(item=>item.key==='GUILDSYNC_VOICE_MUTE_RANK_ROLE_IDS')?.value ?? ''});
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  },
  // SavedVariables uploads send the whole Lua file in one socket message.
  // Allow 25 MiB (matching the express.json limit) instead of the 1 MB default.
  maxHttpBufferSize: 26214400
});

// The mafia site is its own Express app and Socket.IO server on MAFIA_PORT, so
// its pages, API and live notice never share a listener with GuildSync.
const mafiaWebApp = express.static(MAFIA_DIST_DIR, {index: 'index.html'});
const mafiaApp = express();
mafiaApp.use(systemHealthRuntime.httpMiddleware('mafia-api'));
mafiaApp.use(cors());
mafiaApp.use('/api/mafia/chat', createMafiaChatRouter({getDb: () => openAppDataDB(), log: Log}));
mafiaApp.use(mafiaWebApp);
// A message permalink is a page Discord can unfurl; #msg-<id> never reaches the
// server. Registered before the catch-all so it wins over the bare index.html.
mafiaApp.get('/m/:id', createMafiaPermalinkHandler({
  getDb: () => openAppDataDB(),
  loadTemplate: loadMafiaIndexTemplate,
  origin: MAFIA_PUBLIC_URL,
  log: Log
}));
mafiaApp.get('/{*splat}', (req, res, next) => {
  if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io/')) return next();
  return res.sendFile(path.join(MAFIA_DIST_DIR, 'index.html'));
});
const mafiaServer = http.createServer(mafiaApp);
const mafiaIo = new Server(mafiaServer, {
  cors: {
    origin: '*',
    methods: ['GET']
  }
});
// Create the live-update namespace now. Socket.IO rejects a client that joins a
// namespace nothing has created yet, so registering it lazily in the broadcast
// left the page on "Invalid namespace" until the next chat insert.
const mafiaChatNamespace = mafiaIo.of('/mafia');

// Sends the stored records themselves, so the page can slot each one into its
// sorted position without a reload. It goes out on the mafia listener only, so
// the GuildSync socket server is untouched and no namespace is opened on 3001.
async function broadcastMafiaChatUpdate(detail = {}) {
  try {
    const ids = (Array.isArray(detail.ids) ? detail.ids : [])
      .map(id => Number(id))
      .filter(id => Number.isInteger(id) && id > 0);
    const {ids: _ids, ...notice} = detail;
    let messages = [];

    // A first upload can insert thousands of rows at once; every open page only
    // needs to know to reload, not to receive the whole batch.
    if (ids.length > MAFIA_CHAT_BULK_LIMIT) {
      mafiaChatNamespace.emit(MAFIA_CHAT_UPDATED_EVENT, {
        ...notice,
        bulk: true,
        messages: [],
        at: new Date().toISOString()
      });
      return;
    }

    if (ids.length > 0) {
      const placeholders = ids.map(() => '?').join(', ');
      const [rows] = await applicationDB.execute(
        `SELECT id, channel, sender, message_text, message_timestamp, data_source, uploaded_by, received_at
         FROM guildsync_guild_chat_messages
         WHERE id IN (${placeholders})`,
        ids
      );
      messages = (Array.isArray(rows) ? rows : []).map(mapMafiaChatRow);
    }

    mafiaChatNamespace.emit(MAFIA_CHAT_UPDATED_EVENT, {
      ...notice,
      messages,
      at: new Date().toISOString()
    });
  } catch (error) {
    Log.error('Mafia guild chat update broadcast failed:', error.message);
  }
}

app.use(cors());

// The desktop client asks which copy of the manual to show, so Administrator
// Configuration can move help to the server without shipping a client release.
registerDesktopHelpRoute(app, {getConfiguration: () => configurationService?.view()});
app.use(express.json({ limit: '25mb' }));
registerSheetChangeRoute(app,{notify:change=>sheetChangeSync.notify(change),secret:process.env.GUILDSYNC_SHEETS_NOTIFY_SECRET||'',log:async message=>Log(message)});

registerVoiceIdentityRoutes(app,{service:voiceIdentityService,exchangeCode:exchangeCodeWithDiscord,fetchUser:fetchDiscordUser,redirectURI:DISCORD_REDIRECT_URI,disconnect:id=>{for(const socket of io.sockets.sockets.values())if(socket.guildSyncAuthType==='voice-mute'&&socket.guildSyncSessionId===id)socket.disconnect(true);}});

app.post('/api/auth/discord/desktop-token', async (req, res) => {
  try {
    const { code, redirect_uri: redirectURI } = req.body || {};

    if (!code || typeof code !== 'string') {
      return res.status(400).json({ ok: false, error: 'Missing Discord authorization code.' });
    }

    const effectiveRedirectURI = redirectURI || DISCORD_REDIRECT_URI;

    if (effectiveRedirectURI !== DISCORD_REDIRECT_URI) {
      return res.status(400).json({
        ok: false,
        error: 'Redirect URI mismatch. The desktop app and server must use the same Discord redirect URI.'
      });
    }

    const discordToken = await exchangeCodeWithDiscord(code, effectiveRedirectURI);
    const discordUser = await fetchDiscordUser(discordToken.access_token);
    const dbUser = await upsertLoginUser(loginDB, discordUser);
    void broadcastUserAdministrationCounts();

    if (!dbUser.allowed) {
      return res.status(403).json({
        ok: false,
        allowed: false,
        message: `Discord user ${preferredUserName(dbUser)} is authenticated, but access is pending approval.`,
        user: {
          discord_user_id: dbUser.discord_user_id,
          username: dbUser.username,
          global_name: dbUser.global_name,
          display_name: preferredUserName(dbUser),
          avatar: dbUser.avatar,
          avatar_url: discordAvatarURL(dbUser.discord_user_id, dbUser.avatar),
          email: dbUser.email,
          role: dbUser.role
        }
      });
    }

    const guildSyncUser = {
      discord_user_id: dbUser.discord_user_id,
      username: dbUser.username,
      global_name: dbUser.global_name,
      display_name: preferredUserName(dbUser),
      avatar: dbUser.avatar || '',
      avatar_url: discordAvatarURL(dbUser.discord_user_id, dbUser.avatar),
      email: dbUser.email || '',
      role: dbUser.role || 'user'
    };

    const token = await createGuildSyncJWT(guildSyncUser);

    return res.json({
      ok: true,
      allowed: true,
      token,
      guild_visibility: await resolveGuildVisibility(guildSyncUser.discord_user_id),
      user: guildSyncUser,
      message: `Logged in and authorized as ${guildSyncUser.display_name}.`
    });
  } catch (error) {
    Log.error('Discord desktop-token error:', error);

    return res.status(500).json({
      ok: false,
      error: error.message || 'Discord authentication failed.'
    });
  }
});


app.get('/api/auth/discord/web-login', (req, res) => {
  const state = Buffer.from(JSON.stringify({
    nonce: Math.random().toString(36).slice(2),
    created_at: Date.now()
  })).toString('base64url');

  const params = new URLSearchParams({
    client_id: DISCORD_CLIENT_ID,
    redirect_uri: DISCORD_WEB_REDIRECT_URI,
    response_type: 'code',
    scope: 'identify email',
    state
  });

  return res.redirect(`https://discord.com/api/oauth2/authorize?${params.toString()}`);
});

app.get('/api/auth/discord/web-callback', async (req, res) => {
  try {
    const code = String(req.query?.code || '').trim();

    if (!code) {
      return res.status(400).send(renderWebAuthResultPage({
        ok: false,
        message: 'Missing Discord authorization code.'
      }));
    }

    const discordToken = await exchangeCodeWithDiscord(code, DISCORD_WEB_REDIRECT_URI);
    const discordUser = await fetchDiscordUser(discordToken.access_token);
    const dbUser = await upsertLoginUser(loginDB, discordUser);
    void broadcastUserAdministrationCounts();

    if (!dbUser.allowed) {
      return res.status(403).send(renderWebAuthResultPage({
        ok: false,
        message: `Discord user ${preferredUserName(dbUser)} is authenticated, but access is pending approval.`
      }));
    }

    const guildSyncUser = buildGuildSyncUserFromDBUser(dbUser);
    const token = await createGuildSyncJWT(guildSyncUser);

    return res.send(renderWebAuthResultPage({
      ok: true,
      token,
      user: guildSyncUser,
      message: `Logged in and authorized as ${guildSyncUser.display_name}.`
    }));
  } catch (error) {
    Log.error('Discord web-callback error:', error);
    return res.status(500).send(renderWebAuthResultPage({
      ok: false,
      message: error.message || 'Discord web authentication failed.'
    }));
  }
});

registerSmartChatMsgCapabilityRoutes(app,smartChatMsgCapability,{verify:verifyGuildSyncSession,getToken:getBearerToken});
registerSmartChatMsgCatalogRoute(app,smartChatMsgCatalog,{getToken:getBearerToken});

app.get('/api/client-download', (req, res) => {
  const platform = normalizeClientPlatform(req.query.platform || req.query.os || req.query.operating_system);

  try {
    const download = getGuildSyncClientDownload(platform);
    if (!download) {
      return res.status(404).json({ ok: false, platform, download_available: false, release_version: CURRENT_GUILDSYNC_CLIENT_VERSION, error: `GuildSync ${CURRENT_GUILDSYNC_CLIENT_VERSION} is not currently available for ${platform}.` });
    }

    return res.json({
      ok: true,
      platform,
      download,
      download_url: download?.url || '',
      download_file_name: download?.file_name || ''
    });
  } catch (error) {
    Log.error(`Client download lookup failed for ${platform}: ${error.message}`, error);
    return res.status(404).json({
      ok: false,
      platform,
      error: error.message || `No ${platform} GuildSync client download file was found.`
    });
  }
});

app.get('/api/auth/session', async (req, res) => {
  try {
    const token = getBearerToken(req);
    if (!token) {
      return res.status(401).json({ ok: false, message: 'Missing session token.' });
    }

    const claims = await verifyGuildSyncSession(token);

    return res.json({
      ok: true,
      guild_visibility: await resolveGuildVisibility(claims.sub),
      user: {
        discord_user_id: claims.sub,
        username: claims.username || '',
        global_name: claims.global_name || '',
        display_name: claims.display_name || claims.global_name || claims.username || '',
        avatar_url: claims.avatar_url || '',
        role: claims.role || 'user',
        actual_role: claims.actual_role || claims.role,
        system_admin: await systemAdminCapability(claims),
        ...(claims.user_switch ? {user_switch:claims.user_switch} : {})
      }
    });
  } catch (error) {
    return res.status(error instanceof jwt.JsonWebTokenError || error.message === 'Session was logged out.' ? 401 : 503)
      .json({ ok: false, message: 'Session could not be verified. Please retry.' });
  }
});

app.post('/api/auth/logout', async (req, res) => {
  try {
    const claims = await verifyGuildSyncSession(getBearerToken(req));
    roleViews.clear(roleViewSessionKey(claims));
    await userSwitches.clear(roleViewSessionKey(claims),'logout');
    if (claims.jti) {
      await loginDB.execute('DELETE FROM guildsync_login_sessions WHERE session_id = ? AND discord_user_id = ?', [claims.jti, claims.actor_sub || claims.sub]);
      for (const socket of io.sockets.sockets.values()) {
        if (socket.guildSyncAuthType!=='voice-mute' && socket.guildSyncSessionId === claims.jti) socket.disconnect(true);
      }
    }
    return res.json({ ok: true });
  } catch (error) {
    return res.status(error instanceof jwt.JsonWebTokenError || error.message === 'Session was logged out.' ? 401 : 503)
      .json({ ok: false, message: 'Could not log out. Please retry.' });
  }
});

app.post('/api/guildsync/upload-savedvars/:kind', requireGuildSyncWebUser, async (req, res) => {
  try {
    const kind = String(req.params.kind || '').trim().toLowerCase();
    const fileName = String(req.body?.file_name || '').trim();
    const rawLuaText = String(req.body?.raw_lua_text || '').trim();

    if (!rawLuaText) {
      return res.status(400).json({ ok: false, message: 'Missing SavedVariables file content.' });
    }

    if (kind === 'banking') {
      const data = parseGuildSyncBankingSavedVarsLua(rawLuaText);
      validateEsoGuildImport('banking', data);
      const result = await insertBankingEntries(applicationDB, {
        source: data.table_name || 'GuildSyncBanking',
        uploadedBy: req.guildSyncUser.display_name || req.guildSyncUser.username || req.guildSyncUser.sub,
        entries: data.entries || []
      });

      await broadcastBankingDataUpdate();

      return res.json({
        ok: true,
        message: `Banking SavedVariables uploaded and processed. Entries: ${result.banking_entries_received}.`,
        file_name: fileName || null,
        ...result
      });
    }

    if (kind === 'trader') {
      const data = parseGuildSyncTraderSavedVarsLua(rawLuaText);
      validateEsoGuildImport('trader', data);
      const { insertedEntries, ...result } = await insertTraderEntries(applicationDB, {
        source: data.table_name || 'GuildSyncTrader',
        uploadedBy: req.guildSyncUser.display_name || req.guildSyncUser.username || req.guildSyncUser.sub,
        world: data.world || null,
        guildId: data.guildId || null,
        guildName: data.guildName || null,
        entries: data.entries || []
      });

      void notifyTraderSaleSubscribers(insertedEntries);
      if (insertedEntries.length) broadcastFundraisingUpdate('trader');

      return res.json({
        ok: true,
        message: `Trader SavedVariables uploaded and processed. Sales: ${result.trader_entries_received}.`,
        file_name: fileName || null,
        world: data.world || null,
        ...result
      });
    }

    if (kind === 'roster') {
      const data = parseGuildSyncRosterSavedVarsLua(rawLuaText);
      const result = await processRosterData(applicationDB, { data });

      await broadcastRosterDataUpdate();
      await broadcastMemberLinksUpdate();

      return res.json({
        ok: true,
        message: `Roster SavedVariables uploaded and processed. Guild list members: ${result.guildlist_members_received}. Stream events: ${result.stream_events_received}.`,
        file_name: fileName || null,
        ...result
      });
    }

    return res.status(400).json({ ok: false, message: 'Upload kind must be banking or roster.' });
  } catch (error) {
    Log.error('SavedVariables upload failed:', error);
    return res.status(500).json({
      ok: false,
      message: error.message || 'SavedVariables upload failed.'
    });
  }
});

registerSystemLogRoutes(app,{query:systemLogQuery,requireAdmin:requireSystemAdminUser,exportRowLimit:process.env.SYSTEM_LOG_EXPORT_MAX_ROWS});
registerSystemHealthRoutes(app,{health:systemHealthQuery,requireAdmin:requireSystemAdminUser});

app.use('/downloads', express.static(GUILDSYNC_DOWNLOADS_DIR, {
  fallthrough: false,
  index: false
}));

app.use(express.static(WEB_DIST_DIR));
// Express 5 parses paths with path-to-regexp v8, which rejects a bare '*'.
// '/{*splat}' is the optional named wildcard: it matches '/' as well as deeper
// paths, so the single-page app still loads from the root.
app.get('/{*splat}', (req, res, next) => {
  if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io/')) {
    return next();
  }

  return res.sendFile(path.join(WEB_DIST_DIR, 'index.html'));
});

// Authentication Middleware
io.use(async (socket, next) => {
  const auth = socket.handshake.auth || {};
  const token = auth.token;

  socket.guildSyncAuthenticated = false;
  socket.guildSyncAuthType = 'anonymous';
  socket.guildSyncUser = null;
  socket.guildSyncBot = null;
  socket.guildSyncEsoRunning = false;
  socket.guildSyncClientType = normalizePresenceClientType(auth.client_type);
  // Both clients send their build in the handshake, so the presence entry has the
  // version from the moment the connection is listed.
  socket.guildSyncClientVersion = normalizePresenceClientVersion(auth.version);

  if (auth.source === 'discord-bot') {
    const botKey = String(auth.botKey || '').trim();

    if (!botKey) {
      return next(new Error('Missing GuildSync bot socket key.'));
    }

    if (botKey !== GUILDSYNC_BOT_SOCKET_KEY) {
      return next(new Error('Invalid GuildSync bot socket key.'));
    }

    socket.guildSyncAuthenticated = true;
    socket.guildSyncAuthType = 'discord-bot';
    socket.guildSyncBot = {
      source: 'discord-bot',
      guild_id: String(auth.guildId || '').trim(),
      connected_at: new Date().toISOString()
    };

    discordGuildId = socket.guildSyncBot.guild_id;
    if (applicationDB && discordGuildId) {
      applicationDB.execute("INSERT INTO guildsync_settings(setting_key,value) VALUES('discord_guild_id',?) ON DUPLICATE KEY UPDATE value=VALUES(value)",[discordGuildId]).catch(()=>{});
    }

    return next();
  }

  if (!token) {
    if(auth.source==='voice-mute')return next(new Error('Discord voice login is required.'));
    socket.guildSyncAuthenticated = false;
    socket.guildSyncAuthType = 'anonymous';
    socket.guildSyncUser = null;
    return next();
  }

  try {
    if(await authenticateVoiceSocket(socket,voiceIdentityService))return next();
    const claims = await verifyGuildSyncSession(token);

    socket.guildSyncAuthenticated = true;
    socket.guildSyncAuthType = 'GuildSync user';
    socket.guildSyncToken = token;
    socket.guildSyncActorId = claims.actor_sub || claims.sub;
    socket.guildSyncSessionId = claims.jti || null;
    socket.guildSyncRoleViewId = roleViewSessionKey(claims);
    socket.guildSyncUser = {
      discord_user_id: claims.sub,
      username: claims.username,
      display_name: claims.display_name,
      avatar_url: claims.avatar_url || '',
      role: claims.role,
      actual_role: claims.actual_role,
      ...(claims.user_switch ? {user_switch:claims.user_switch} : {})
    };

    return next();
  } catch (error) {
    return next(new Error('Invalid or expired GuildSync token.'));
  }
});

const membershipDMService=createMembershipDMService(applicationDB,{
  configuration:()=>dmConfig(process.env),upsertLink:upsertMemberLink,
  authorizeOfficer:async id=>{
    const [rows]=await loginDB.execute('SELECT role,allowed FROM guildsync_users WHERE discord_user_id=? LIMIT 1',[id]);
    return Number(rows[0]?.allowed)===1&&['user','admin'].includes(rows[0]?.role);
  }
});
const onboardingService = createDiscordOnboarding(applicationDB, {log:Log,wake:()=>io.to('GuildSyncDiscordBot').emit('guildsync:onboarding-wake'),
  suppressReminder:(guildId,userId)=>membershipDMManaged(applicationDB,guildId,userId)});
const voiceMuteStore = createVoiceMuteStore(applicationDB);

const userAdministration = createUserAdministration(loginDB, {log:Log,onChange:async change=>{
  Log(`GuildSync user ${change.action} by ${change.actor_id}: ${change.discord_user_id}`);
  if(change.removed || change.user?.role !== 'admin') roleViews.clearUser(change.discord_user_id);
  const changedSwitchSessions = new Set(await userSwitches.clearUser(change.discord_user_id));
  for(const client of io.sockets.sockets.values()) {
    if(changedSwitchSessions.has(client.guildSyncRoleViewId)){try{await notifyUserSwitch(client);}catch{ /* Other sessions still require invalidation. */ }}
  }
  for(const client of io.sockets.sockets.values()) {
    if(changedSwitchSessions.has(client.guildSyncRoleViewId)||client.guildSyncAuthType==='voice-mute'||client.guildSyncUser?.discord_user_id!==change.discord_user_id)continue;
    if(change.removed||change.user?.role!=='admin'){systemLogLive.revoke(client);systemHealthLive.revoke(client);}
    if(change.removed){client.emit('guildsync:account-removed');client.disconnect(true);}
    else {client.guildSyncUser.role=change.user.role;client.guildSyncUser.display_name=preferredUserName(change.user);await sendCurrentAccountProfile(client);}
  }
  await broadcastUserAdministrationCounts();
}});

async function broadcastUserAdministrationCounts() {
  try {
    const [admins]=await loginDB.execute("SELECT discord_user_id FROM guildsync_users WHERE allowed = 1 AND role = 'admin'");
    if(!admins.length)return;
    const {pending_count}=await userAdministration.pending(admins[0].discord_user_id);
    const ids=new Set(admins.map(row=>row.discord_user_id));
    for(const client of io.sockets.sockets.values())if(client.guildSyncVersionAdmitted&&client.guildSyncAuthenticated&&client.guildSyncAuthType!=='discord-bot'&&client.guildSyncAuthType!=='voice-mute'&&ids.has(client.guildSyncUser?.discord_user_id))client.emit('guildsync:users-changed',{pending_count});
  }catch(error){Log('Could not refresh pending GuildSync account counts: '+error.message);}
}

async function sendCurrentAccountProfile(socket) {
  if(!socket.guildSyncVersionAdmitted)return;
  if(!socket.guildSyncAuthenticated||socket.guildSyncAuthType==='discord-bot'||socket.guildSyncAuthType==='voice-mute'||!socket.guildSyncUser?.discord_user_id)return;
  try {
    const profile=await currentUserSwitchProfile(socket);
    if(profile.discord_user_id!==socket.guildSyncUser.discord_user_id ||
       (profile.user_switch?.revision||0)!==(socket.guildSyncUser.user_switch?.revision||0)) {
      socket.emit('guildsync:user-switch-changed',{user:profile});
      setTimeout(()=>socket.disconnect(true),200);
      return profile;
    }
    socket.guildSyncUser={...socket.guildSyncUser,...profile};
    socket.emit('guildsync:account-profile',profile);
    return profile;
  } catch(error){Log('Could not load current GuildSync account profile: '+error.message);}
}

// One resolution path for the session response, desktop login and live socket pushes.
async function resolveGuildVisibility(discordUserId) {
  try {
    return await guildVisibilityFor(applicationDB, discordUserId, process.env, {log: message => Log.warn(message)});
  } catch(error){Log.warn('Could not resolve GuildSync guild visibility: '+error.message);return null;}
}

// The client hides Guild Chat and the Other deposits section from this payload.
async function sendGuildVisibility(socket) {
  if(!socket.guildSyncVersionAdmitted||!socket.guildSyncAuthenticated||socket.guildSyncAuthType==='discord-bot'||socket.guildSyncAuthType==='voice-mute'||!socket.guildSyncUser?.discord_user_id)return null;
  const visibility=await resolveGuildVisibility(socket.guildSyncUser.discord_user_id);
  if(visibility)socket.emit('guildsync:guild-visibility',visibility);
  return visibility;
}

async function broadcastGuildVisibility() {
  for(const client of io.sockets.sockets.values())await sendGuildVisibility(client);
}

async function currentUserSwitchProfile(socket) {
  const claims=await verifyGuildSyncSession(socket.guildSyncToken);
  const [rows]=await loginDB.execute('SELECT discord_user_id, username, global_name, guild_member_name, email, avatar, role FROM guildsync_users WHERE discord_user_id = ? AND allowed = 1 LIMIT 1',[claims.sub]);
  if(!rows[0])throw Error('Session was logged out.');
  return {...buildGuildSyncUserFromDBUser(rows[0]),role:claims.role,actual_role:claims.actual_role,
    system_admin:await systemAdminCapability(claims),
    ...(claims.user_switch?{user_switch:claims.user_switch}:{})};
}

async function notifyUserSwitch(socket,emit=true) {
  if(!socket.guildSyncVersionAdmitted){socket.disconnect(true);return;}
  try {
    const profile=await currentUserSwitchProfile(socket);
    if(emit)socket.emit('guildsync:user-switch-changed',{user:profile});
    // Keep the old identity stable for already-running handlers and voice cleanup.
    setTimeout(()=>socket.disconnect(true),200);
    return profile;
  } catch(error) {
    if(error.message==='Session was logged out.')socket.emit('guildsync:account-removed');
    socket.disconnect(true);
    throw error;
  }
}

function registerVoiceForSocket(socket){
  registerVoiceMuteSocket(socket,voiceMuteStore,{
    isEnabled:()=>configurationService.view().settings.find(setting=>setting.key==='GUILDSYNC_VOICE_MUTE_ENABLED')?.value===true,
    getBot:async()=>{
      const candidate=io.sockets.sockets.get(discordBotSocketId) || [...io.sockets.sockets.values()].find(s=>s.guildSyncAuthType==='discord-bot');
      const owner=await voiceMuteStore.owner(candidate?.guildSyncBot?.guild_id);
      return io.sockets.sockets.get(owner);
    },
    authorizeUser:current=>!current.guildSyncUser?.user_switch?.active && authorizeVoiceRequester(current,{service:voiceIdentityService,loginDB,roleViews}),log:Log
  });

}
const desktopVersionPolicy=createDesktopVersionPolicy({
  minimum:process.env.GUILDSYNC_MIN_DESKTOP_VERSION,
  latest:CURRENT_GUILDSYNC_CLIENT_VERSION,
  download:getGuildSyncClientDownload,
  fallbackUrl:process.env.GUILDSYNC_DESKTOP_UPDATE_URL
});
io.on('connection',socket=>desktopVersionPolicy.admit(socket,()=>registerGuildSyncConnection(socket)));

const esoAccountRenames=createEsoAccountRenames(applicationDB);
const guildSyncPresence=createGuildSyncPresence();

function broadcastGuildSyncPresence() {
  io.to('GuildSyncClientAuthenticated').emit('guildsync:presence',guildSyncPresence.snapshot());
}

function registerGuildSyncConnection(socket) {
  const authorizeSystemAdmin=()=>authorizeSystemAdminSocket(socket);
  systemHealthRuntime.registerSocket(socket,authorizeSystemAdmin);
  registerSystemLogSocket(socket,{store:systemLogPersistence.store,settings:getSystemLogger().settings,budget:logBudget});
  registerSystemLogAdminSocket(socket,{query:systemLogQuery,authorize:authorizeSystemAdmin,live:systemLogLive});
  registerSystemHealthAdminSocket(socket,{health:systemHealthQuery,authorize:authorizeSystemAdmin,live:systemHealthLive});
  registerSystemDiagnosticsSocket(socket,{getService:()=>systemDiagnosticsAdmin,getEnvironment:()=>diagnosticsSocketEnvironment(),authorizeAdmin:authorizeSystemAdmin});
  registerDesktopDiagnosticsSocket(socket,{ingest:desktopDiagnosticsIngest});
  if(registerVoiceOnlyConnection(socket,registerVoiceForSocket))return;
  registerDiscordGuildOrigin(socket, Log);
  registerUserSwitchGuard(socket,{
    verify:()=>verifyGuildSyncSession(socket.guildSyncToken),
    onIdentityChange:()=>notifyUserSwitch(socket),
    recordOperation:event=>userSwitches.recordOperation(socket,event)
  });
  registerCommunityStatisticsSocket(socket,{
    db:applicationDB,loadBanking:getBankingDataJSON,
    loadWindows:async(db,time)=>(await getActiveRaffleSummary(db,time)).raffles,
    loadBonusPolicies:async db=>({policies:await getRaffleBonusVersions(db),overrides:await getRaffleBonusOverrides(db)}),
    authorizeViewer:async current=>{
      const [rows]=await loginDB.execute('SELECT role,allowed FROM guildsync_users WHERE discord_user_id=? LIMIT 1',[current.guildSyncUser.discord_user_id]);
      const role=roleViews.effective(current.guildSyncRoleViewId,rows[0]?.role)||rows[0]?.role;
      // Return the role that was just read, so a report cannot reuse a stale socket role.
      return Number(rows[0]?.allowed)===1 && ['viewer','user','admin'].includes(role) ? role : false;
    }
  });
  registerFundraisingSocket(socket,{
    db:applicationDB,
    // An admin refresh reads the sheets; every open panel hears about it.
    sync:async(db,options)=>{
      const result=await syncFundraising(db,{...options,log:async message=>Log(message)});
      broadcastFundraisingUpdate('refresh');
      return result;
    },
    log: async message=>Log(message),
    authorizeViewer:async current=>{
      const [rows]=await loginDB.execute('SELECT role,allowed FROM guildsync_users WHERE discord_user_id=? LIMIT 1',[current.guildSyncUser.discord_user_id]);
      const role=roleViews.effective(current.guildSyncRoleViewId,rows[0]?.role)||rows[0]?.role;
      return Number(rows[0]?.allowed)===1 && ['viewer','user','admin'].includes(role) ? role : false;
    }
  });
  registerUserSettingsSocket(socket,{db:loginDB,authorizeUser:async id=>{
    const [rows]=await loginDB.execute('SELECT allowed FROM guildsync_users WHERE discord_user_id = ? LIMIT 1',[id]);
    return Number(rows[0]?.allowed)===1;
  }});
  registerApplicationHistorySocket(socket,{db:applicationDB,loginDB});
  registerEsoAccountRenameSocket(socket,{
    service:esoAccountRenames,loginDB,
    effectiveRole:(current,role)=>roleViews.effective(current.guildSyncRoleViewId,role)||role,
    onRenamed:async result=>{
      Log(`ESO account renamed from @${result.accountName} to @${result.newAccountName}.`);
      await Promise.allSettled([broadcastRosterDataUpdate(),broadcastMemberLinksUpdate(),broadcastBankingDataUpdate()]);
    }
  });
  registerTraderSalesSubscriptionSocket(socket,{db:applicationDB});
  registerDiscordReminderSocket(socket,discordReminders,{authorize:async current=>{
    const [rows]=await loginDB.execute('SELECT role,allowed FROM guildsync_users WHERE discord_user_id=? LIMIT 1',[current.guildSyncUser.discord_user_id]);
    return Number(rows[0]?.allowed)===1 ? (roleViews.effective(current.guildSyncRoleViewId,rows[0]?.role)||rows[0]?.role) : false;
  },officerAccess:async current=>{
    const userId=current.guildSyncUser?.discord_user_id;
    if(!userId)return false;
    const [roles]=await applicationDB.execute('SELECT role_id,role_name FROM discord_roles');
    const [held]=await applicationDB.execute('SELECT role_id FROM discord_member_roles WHERE discord_id = ?',[userId]);
    return hasOfficerRole(roles,held.map(row=>row.role_id));
  },onLinksChanged:()=>Promise.allSettled([broadcastMemberLinksUpdate(),broadcastRosterDataUpdate()])});
  registerRolePermissions(socket,loginDB,roleViews,{authorizeUserSwitch:async current=>{
    if(!current.guildSyncAuthenticated||current.guildSyncAuthType!=='GuildSync user')return false;
    return userSwitches.authorize(current.guildSyncActorId);
  }});
  registerUserSwitchSocket(socket,userSwitches,{
    clearRoleView:key=>roleViews.clear(key),
    afterChange:async source=>{
      const profile=await currentUserSwitchProfile(source);
      for(const client of io.sockets.sockets.values())if(client.guildSyncRoleViewId===source.guildSyncRoleViewId){
        if(client!==source&&client.guildSyncVersionAdmitted)client.emit('guildsync:user-switch-changed',{user:profile});
        setTimeout(()=>client.disconnect(true),200);
      }
      return profile;
    }
  });
  registerRoleViewSocket(socket,roleViews,async()=>{
    let profile;
    for(const client of io.sockets.sockets.values()) if(client.guildSyncRoleViewId === socket.guildSyncRoleViewId) {
      const updated=await sendCurrentAccountProfile(client);if(client === socket)profile=updated;
    }
    return profile;
  });
  registerUserAdministrationSocket(socket,userAdministration);
  void sendCurrentAccountProfile(socket);
  void sendGuildVisibility(socket);
  const authorizeAdminUser = async id => {const [rows]=await loginDB.execute('SELECT role FROM guildsync_users WHERE discord_user_id = ? AND allowed = 1 LIMIT 1',[id]);return rows[0]?.role==='admin';};
  registerSmartChatMsgCapabilitySocket(socket,smartChatMsgCapability,{verify:verifyGuildSyncSession});
  registerSmartChatMsgPublicationSocket(socket,smartChatMsgPublication,{verify:verifyGuildSyncSession});
  registerConfigurationSocket(socket,configurationService,{
    authorizeViewer: async id => {const [rows]=await loginDB.execute('SELECT discord_user_id FROM guildsync_users WHERE discord_user_id = ? AND allowed = 1 LIMIT 1',[id]);return rows.length>0;},
    authorizeAdmin: authorizeAdminUser,
    broadcast: (configuration,payload) => {if(['GUILDSYNC_SMARTCHATMSG_ENABLED','GUILDSYNC_SMARTCHATMSG_PUBLISHER_IDS'].some(key=>Object.hasOwn(payload?.changes||{},key)))io.to('GuildSyncClientAuthenticated').emit('guildsync:smartchatmsg-capability-changed');io.to('GuildSyncDiscordBot').emit('guildsync:configuration-updated',configuration);if(Object.keys(payload?.changes||{}).some(key=>key.startsWith('GUILDSYNC_VOICE_MUTE_')))io.to('GuildSyncClientAuthenticated').to('GuildSyncVoiceClient').emit('guildsync:voice-mute-access-changed');void broadcastGuildVisibility();},
    receiptPreviews: payload => getDepositMailPreviewExamples(applicationDB, {limit: payload?.limit})
  });
  registerSheetsExportQueueSocket(socket, applicationDB, {authorizeAdmin: authorizeAdminUser});
  registerDiscordOnboardingSocket(socket, onboardingService);
  registerMembershipDMSocket(socket,membershipDMService,{guildId:socket.guildSyncBot?.guild_id,
    onLinked:()=>Promise.allSettled([broadcastMemberLinksUpdate(),broadcastRosterDataUpdate()])});
  registerMembershipDMPreferenceSocket(socket,membershipDMService,{resolveGuildId:resolveDiscordGuildId,
    authorize:async current=>{
      const [rows]=await loginDB.execute('SELECT role,allowed FROM guildsync_users WHERE discord_user_id=? LIMIT 1',[current.guildSyncUser.discord_user_id]);
      return Number(rows[0]?.allowed)===1?(roleViews.effective(current.guildSyncRoleViewId,rows[0]?.role)||rows[0]?.role):false;
    },onChanged:()=>Promise.allSettled([broadcastMemberLinksUpdate(),broadcastRosterDataUpdate()])});
  registerVoiceForSocket(socket);
  registerRaffleSocket(socket, applicationDB, getActiveRaffleSummary, getRaffleUserTickets);
  registerArchiveSocket(socket, applicationDB);
  // A selected guild chat range is read here and posted by the bot. The
  // visibility gate is re-checked on every request, not just at login.
  registerGuildChatTranscriptSocket(socket, {
    getDb: () => openAppDataDB(),
    getBot: () => discordBotSocketId ? io.sockets.sockets.get(discordBotSocketId) : null,
    authorize: async current => {
      if (!current.guildSyncAuthenticated || current.guildSyncAuthType === 'discord-bot' || !current.guildSyncUser?.discord_user_id) return null;
      const visibility = await resolveGuildVisibility(current.guildSyncUser.discord_user_id);
      return visibility?.guild_chat ? current.guildSyncUser : null;
    },
    log: message => Log.warn(message)
  });
  registerRaffleManagementSocket(socket, applicationDB, { sheets: sheetsRuntime });
  registerRaffleRefreshSocket(socket, applicationDB, { getRaffleRefreshSelection, getBankingDataJSON,
    historical:createHistoricalRaffles(applicationDB,{currentSelection:()=>getRaffleRefreshSelection()}) });

  const user = socket.guildSyncUser;

  if (socket.guildSyncAuthType !== 'discord-bot') {
    socket.join('GuildSyncClient');

    if (socket.guildSyncAuthenticated && user) {
      socket.join('GuildSyncClientAuthenticated');

      if (user.discord_user_id) {
        socket.join(String(user.discord_user_id));
      }
    } else {
      socket.join('GuildSyncClientUnauthenticated');
    }
  }

  if (socket.guildSyncAuthType === 'discord-bot') {
    Log(`Connection: ${socket.id} => Discord bot`);
    discordBotConnected = true;
    discordBotSocketId = socket.id;
    discordBotConnectedAt = new Date().toISOString();
    socket.join('GuildSyncDiscordBot');

  } else if (socket.guildSyncAuthenticated && user) {
    Log(`Connection: ${socket.id} => ${user.display_name} (${user.discord_user_id}) GuildSync User`);
  } else {
    Log(`Connection: ${socket.id} => Unauthenticated`);
  }

  // Presence follows the live socket: the entry disappears on disconnect, which
  // also covers sign-outs because a logout disconnects that session's sockets.
  if(guildSyncPresence.join(socket))broadcastGuildSyncPresence();
  registerGuildSyncPresenceSocket(socket,guildSyncPresence,{broadcast:broadcastGuildSyncPresence});
  socket.on('disconnect',()=>{if(guildSyncPresence.leave(socket.id))broadcastGuildSyncPresence();});

  socket.on('guildsync:upload-savedvars-raw', async (payload = {}, callback) => {
    try {
      if (!socket.guildSyncAuthenticated || !socket.guildSyncUser || socket.guildSyncAuthType === 'discord-bot') {
        sendSocketResponse(socket, 'guildsync:upload-savedvars-raw-result', callback, {
          ok: false,
          message: 'You must be logged in to upload GuildSync SavedVariables files.'
        });
        return;
      }

      const fileName = path.basename(String(payload.file_name || payload.fileName || '').trim());
      const rawLuaText = String(payload.raw_lua_text || payload.rawLuaText || '').trim();
      const source = String(payload.source || 'web-drag-drop').trim() || 'web-drag-drop';
      const allowedFiles = new Set([
        'GuildSyncBanking.lua',
        'GuildSyncRoster.lua',
        'GuildSyncApplications.lua',
        'GuildSyncTrader.lua',
        'GuildSyncChat.lua',
        'GuildSyncDiscordReminder.lua'
      ]);

      if (!allowedFiles.has(fileName)) {
        sendSocketResponse(socket, 'guildsync:upload-savedvars-raw-result', callback, {
          ok: false,
          message: `Unsupported file: ${fileName || 'unknown file'}. Drop only ${[...allowedFiles].join(', ')}.`
        });
        return;
      }

      if (!rawLuaText) {
        sendSocketResponse(socket, 'guildsync:upload-savedvars-raw-result', callback, {
          ok: false,
          message: `${fileName} did not contain any SavedVariables content.`
        });
        return;
      }

      Log(`Raw SavedVariables upload received from web user ${socket.guildSyncUser.display_name || socket.guildSyncUser.discord_user_id}: ${fileName}.`);

      if (fileName === 'GuildSyncBanking.lua') {
        const data = parseGuildSyncBankingSavedVarsLua(rawLuaText);
        validateEsoGuildImport('banking', data);
        const result = await insertBankingEntries(applicationDB, {
          source: data.table_name || 'GuildSyncBanking',
          uploadedBy: socket.guildSyncUser.display_name || socket.guildSyncUser.username || socket.guildSyncUser.discord_user_id,
          entries: data.entries || []
        });

        await broadcastBankingDataUpdate();

        sendSocketResponse(socket, 'guildsync:upload-savedvars-raw-result', callback, {
          ok: true,
          kind: 'banking',
          file_name: fileName,
          message: `GuildSyncBanking.lua uploaded and processed. Entries: ${result.banking_entries_received}.`,
          ...result
        });
        return;
      }

      if (fileName === 'GuildSyncTrader.lua') {
        const data = parseGuildSyncTraderSavedVarsLua(rawLuaText);
        validateEsoGuildImport('trader', data);
        const result = await insertTraderEntries(applicationDB, {
          source: data.table_name || 'GuildSyncTrader',
          uploadedBy: socket.guildSyncUser.display_name || socket.guildSyncUser.username || socket.guildSyncUser.discord_user_id,
          world: data.world || null,
          guildId: data.guildId || null,
          guildName: data.guildName || null,
          entries: data.entries || []
        });

        sendSocketResponse(socket, 'guildsync:upload-savedvars-raw-result', callback, {
          ok: true,
          kind: 'trader',
          file_name: fileName,
          message: `GuildSyncTrader.lua uploaded and processed. Sales: ${result.trader_entries_received}.`,
          world: data.world || null,
          ...result
        });
        return;
      }

      if (fileName === 'GuildSyncChat.lua') {
        const data = parseGuildSyncChatSavedVarsLua(rawLuaText);
        validateEsoGuildImport('chat', data);
        const result = await ingestGuildChatMessages(applicationDB, {
          uploadedBy: socket.guildSyncUser.display_name || socket.guildSyncUser.username || socket.guildSyncUser.discord_user_id,
          source: 'web-drag-drop',
          entries: data.entries || []
        });

        const {inserted_ids: insertedIds = [], ...chatResult} = result;

        if (insertedIds.length > 0) {
          await broadcastMafiaChatUpdate({inserted: insertedIds.length, ids: insertedIds});
        }

        sendSocketResponse(socket, 'guildsync:upload-savedvars-raw-result', callback, {
          ok: true,
          kind: 'chat',
          file_name: fileName,
          message: `GuildSyncChat.lua uploaded and processed. Entries: ${chatResult.chat_messages_received}, new: ${chatResult.chat_messages_inserted}, duplicate: ${chatResult.chat_messages_duplicates}.`,
          ...chatResult
        });
        return;
      }

      if (fileName === 'GuildSyncDiscordReminder.lua') {
        const data = parseGuildSyncDiscordReminderSavedVarsLua(rawLuaText);

        if (!data.acks.length) {
          sendSocketResponse(socket, 'guildsync:upload-savedvars-raw-result', callback, {
            ok: true,
            kind: 'discord_reminders',
            file_name: fileName,
            message: 'GuildSyncDiscordReminder.lua contains no delivery results to synchronize.',
            acks: 0,
            processed: 0
          });
          return;
        }

        const reminderUserId = socket.guildSyncUser.discord_user_id;
        const [roleRows] = await applicationDB.execute('SELECT role_id, role_name FROM discord_roles');
        const [heldRows] = await applicationDB.execute('SELECT role_id FROM discord_member_roles WHERE discord_id = ?', [reminderUserId]);

        if (!hasOfficerRole(roleRows, (heldRows || []).map(row => row.role_id))) {
          sendSocketResponse(socket, 'guildsync:upload-savedvars-raw-result', callback, {
            ok: false,
            kind: 'discord_reminders',
            file_name: fileName,
            message: 'Only members with the Consigliere or Kingpin role can synchronize Discord reminder results.'
          });
          return;
        }

        // The reminder service caps one acknowledgement call, so the saved
        // results go over in the same batches the desktop client uses.
        let processed = 0;
        for (let offset = 0; offset < data.acks.length; offset += 250) {
          const ackResult = await discordReminders.acknowledge(reminderUserId, data.acks.slice(offset, offset + 250));
          processed += Number(ackResult?.processed) || 0;
        }

        sendSocketResponse(socket, 'guildsync:upload-savedvars-raw-result', callback, {
          ok: true,
          kind: 'discord_reminders',
          file_name: fileName,
          message: `GuildSyncDiscordReminder.lua uploaded and processed. Delivery results: ${data.acks.length}, updated: ${processed}.`,
          acks: data.acks.length,
          processed
        });
        return;
      }

      if (fileName === 'GuildSyncRoster.lua') {
        const data = parseGuildSyncRosterSavedVarsLua(rawLuaText);
        const result = await processRosterData(applicationDB, { data });

        await broadcastRosterDataUpdate();
        await broadcastMemberLinksUpdate();

        sendSocketResponse(socket, 'guildsync:upload-savedvars-raw-result', callback, {
          ok: true,
          kind: 'roster',
          file_name: fileName,
          message: `GuildSyncRoster.lua uploaded and processed. Guild list members: ${result.guildlist_members_received}. Stream events: ${result.stream_events_received}.`,
          ...result
        });
        return;
      }

      if (fileName === 'GuildSyncApplications.lua') {
        const data = parseGuildSyncApplicationsSavedVarsLua(rawLuaText);
        const incomingRecords = collectGuildSyncApplicationRecords({
          source,
          file_name: fileName,
          records: data.records || []
        });

        validateEsoGuildImport('applications', {records: incomingRecords});
        const recordsForGuild = incomingRecords.filter(record => {
          const guildID = String(record.guildId || record.guild_id || '').trim();
          return guildID === GUILDSYNC_APPLICATIONS_GUILD_ID;
        });

        if (!recordsForGuild.length) {
          sendSocketResponse(socket, 'guildsync:upload-savedvars-raw-result', callback, {
            ok: false,
            kind: 'applications',
            file_name: fileName,
            message: `No application records matched guild ID ${GUILDSYNC_APPLICATIONS_GUILD_ID}.`,
            records_received: incomingRecords.length,
            records_skipped: incomingRecords.length
          });
          return;
        }

        const result = await recordGuildSyncApplications(applicationDB, recordsForGuild, {submittedBy:socket.guildSyncUser?.discord_user_id});
        const broadcastResult = await broadcastPendingGuildSyncApplications();

        sendSocketResponse(socket, 'guildsync:upload-savedvars-raw-result', callback, {
          ok: true,
          kind: 'applications',
          file_name: fileName,
          message: `GuildSyncApplications.lua uploaded and processed. Records: ${result.inserted}. Discord broadcasted: ${broadcastResult.sent}.`,
          records_received: incomingRecords.length,
          records_matched_guild: recordsForGuild.length,
          records_recorded: result.inserted,
          records_skipped: result.skipped + (incomingRecords.length - recordsForGuild.length),
          discord_broadcasted: broadcastResult.sent,
          discord_failed: broadcastResult.failed,
          at: new Date().toLocaleString()
        });
      }
    } catch (error) {
      Log.error(`Raw SavedVariables upload failed: ${error.message}`, error);
      sendSocketResponse(socket, 'guildsync:upload-savedvars-raw-result', callback, {
        ok: false,
        message: error.message || 'SavedVariables upload failed.'
      });
    }
  });


  socket.on('guildsync:gsa-post-application', async (payload = {}, callback) => {
    if (socket.guildSyncAuthType !== 'discord-bot') {
      sendSocketResponse(socket, 'guildsync:gsa-post-application-result', callback, {
        ok: false,
        message: 'Only the authenticated Discord bot can request an application repost.',
        at: new Date().toLocaleString()
      });
      return;
    }

    try {
      const applicantSearch = String(payload?.applicant_account || payload?.applicantAccount || payload?.name || '').trim();

      if (!applicantSearch) {
        throw new Error('Applicant account name is required.');
      }

      const records = await getGuildSyncApplicationsByApplicantSearch(applicationDB, applicantSearch);

      if (!records.length) {
        sendSocketResponse(socket, 'guildsync:gsa-post-application-result', callback, {
          ok: false,
          message: `No GuildSync application records were found matching ${applicantSearch}.`,
          applicant_account: applicantSearch,
          match_count: 0,
          posted: 0,
          failed: 0,
          at: new Date().toLocaleString()
        });
        return;
      }

      const botSocket = discordBotSocketId ? io.sockets.sockets.get(discordBotSocketId) : null;

      if (!botSocket?.connected) {
        discordBotConnected = false;
        discordBotSocketId = null;
        throw new Error('The GuildSync Discord bot is not connected. Applications were not posted.');
      }

      Log(`Manual GSA application repost requested for ${records.length} record(s) matching "${applicantSearch}" by Discord bot command.`);

      let posted = 0;
      let failed = 0;
      const postedAccounts = [];
      const failedAccounts = [];

      for (const record of records) {
        const botResponse = await emitToSocketWithAck(
          botSocket,
          'guildsync:eso-guild-application-message',
          {
            source: 'guildsync-backend-server:gsa-command',
            applicantAccount: record.applicant_account,
            capturedAt: record.application_timestamp,
            officerAccount: record.officer_processing,
            action: record.application_action,
            applicationText: record.application_text,
            declineMessage: record.decline_message,
            blacklistMessage: record.blacklist_message,
            returningMember: await getReturningMemberHistory(applicationDB,{...record,submitted_by_discord_id:payload.requested_by}),
            message: buildGuildSyncApplicationDiscordMessage(record)
          },
          30000
        );

        if (botResponse?.ok) {
          await markGuildSyncApplicationRecordBroadcasted(applicationDB, record.applicant_account, record.application_timestamp);
          posted += 1;
          postedAccounts.push(record.applicant_account);
        } else {
          failed += 1;
          failedAccounts.push(record.applicant_account);
          Log.error(`Manual GSA application repost failed for ${record.applicant_account}: ${botResponse?.message || 'Unknown error'}`);
        }
      }

      sendSocketResponse(socket, 'guildsync:gsa-post-application-result', callback, {
        ok: posted > 0,
        message: failed > 0
          ? `Posted ${posted}/${records.length} GuildSync application record(s) matching ${applicantSearch}. Failed: ${failed}.`
          : `Posted ${posted} GuildSync application record(s) matching ${applicantSearch}.`,
        applicant_account: applicantSearch,
        match_count: records.length,
        posted,
        failed,
        posted_accounts: postedAccounts,
        failed_accounts: failedAccounts,
        discord_broadcast: posted > 0 ? 1 : 0,
        at: new Date().toLocaleString()
      });
    } catch (error) {
      Log.error(`Manual GSA application repost failed: ${error.message}`, error);

      sendSocketResponse(socket, 'guildsync:gsa-post-application-result', callback, {
        ok: false,
        message: error.message || 'Manual GSA application repost failed.',
        at: new Date().toLocaleString()
      });
    }
  });

  socket.on('guildsync:eso-guild-application-message', async (payload = {}, callback) => {
    try {
      const source = String(payload?.source || 'unknown source').trim() || 'unknown source';
      const fileName = String(payload?.file_name || payload?.fileName || '').trim();
      const recordKey = String(payload?.recordKey || payload?.record_key || '').trim();
      const incomingRecords = collectGuildSyncApplicationRecords(payload);

      Log(
        `ESO guild application payload received from ${source}${fileName ? ` for ${fileName}` : ''}${recordKey ? ` record ${recordKey}` : ''}. Records: ${incomingRecords.length}.`
      );

      validateEsoGuildImport('applications', {records: incomingRecords});
      const recordsForGuild = incomingRecords.filter(record => {
        const guildID = String(record.guildId || record.guild_id || '').trim();
        return guildID === GUILDSYNC_APPLICATIONS_GUILD_ID;
      });

      Log(
        `ESO guild application records matched guild ${GUILDSYNC_APPLICATIONS_GUILD_ID}: ${recordsForGuild.length}/${incomingRecords.length}.`
      );

      if (!recordsForGuild.length) {
        const skipped = incomingRecords.length;
        const response = {
          ok: false,
          message: `No application records matched guild ID ${GUILDSYNC_APPLICATIONS_GUILD_ID}.`,
          records_received: incomingRecords.length,
          records_skipped: skipped,
          at: new Date().toLocaleString()
        };

        Log(
          `ESO guild application payload rejected. No records matched guild ${GUILDSYNC_APPLICATIONS_GUILD_ID}. Skipped: ${skipped}.`
        );

        sendSocketResponse(socket, 'guildsync:eso-guild-application-message-result', callback, response);
        return;
      }

      const result = await recordGuildSyncApplications(applicationDB, recordsForGuild, {submittedBy:socket.guildSyncUser?.discord_user_id});

      Log(
        `ESO guild application database write complete. Inserted/updated: ${result.inserted}. Skipped: ${result.skipped}.`
      );

      const broadcastResult = await broadcastPendingGuildSyncApplications();

      Log(
        `ESO guild application Discord broadcast pass complete. Broadcasted: ${broadcastResult.sent}. Failed: ${broadcastResult.failed}.`
      );

      const response = {
        ok: true,
        message: 'ESO guild application records processed.',
        records_received: incomingRecords.length,
        records_matched_guild: recordsForGuild.length,
        records_recorded: result.inserted,
        records_skipped: result.skipped + (incomingRecords.length - recordsForGuild.length),
        discord_broadcasted: broadcastResult.sent,
        discord_failed: broadcastResult.failed,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:eso-guild-application-message-result', callback, response);
    } catch (error) {
      Log.error(`ESO guild application processing failed: ${error.message}`, error);

      sendSocketResponse(socket, 'guildsync:eso-guild-application-message-result', callback, {
        ok: false,
        message: error.message || 'ESO guild application processing failed.',
        at: new Date().toLocaleString()
      });
    }
  });

  socket.on('guildsync:sending-discord-roles', async (payload = {}, callback) => {
    if (socket.guildSyncAuthType !== 'discord-bot') {
      const response = {
        ok: false,
        message: 'Only the authenticated Discord bot can send Discord roles.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-roles-result', callback, response);
      return;
    }

    try {
      const result = await upsertDiscordRoles(applicationDB, payload);

      Log(
        `Received Discord roles: ${result.roles_processed} role(s) processed.`
      );

      const response = {
        ok: true,
        message: 'Discord roles received and saved.',
        roles_processed: result.roles_processed,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-roles-result', callback, response);
    } catch (error) {
      Log.error('Failed to process guildsync:sending-discord-roles payload:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to process Discord roles payload.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-roles-result', callback, response);
    }
  });

  socket.on('guildsync:sending-discord-members', async (payload = {}, callback) => {
    if (socket.guildSyncAuthType !== 'discord-bot') {
      const response = {
        ok: false,
        message: 'Only the authenticated Discord bot can send Discord members.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-members-result', callback, response);
      return;
    }

    try {
      const result = await upsertDiscordMembers(applicationDB, {
        ...payload,
        source: payload.source || 'bulk_sync'
      });

      Log(
        `Received Discord members: ${result.members_processed} member(s) processed. ${result.members_removed} member(s) removed.`
      );

      const response = {
        ok: true,
        message: 'Discord members received and saved.',
        members_processed: result.members_processed,
        members_removed: result.members_removed,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-members-result', callback, response);

      await broadcastDiscordMemberDataUpdate();
      await broadcastMemberLinksUpdate();
    } catch (error) {
      Log.error('Failed to process guildsync:sending-discord-members payload:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to process Discord members payload.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-members-result', callback, response);
    }
  });

  socket.on('guildsync:discord-member-upsert', async (payload = {}, callback) => {
    if (socket.guildSyncAuthType !== 'discord-bot') {
      const response = {
        ok: false,
        message: 'Only the authenticated Discord bot can upsert Discord members.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-member-upsert-result', callback, response);
      return;
    }

    try {
      const result = await upsertDiscordMember(applicationDB, {
        ...(payload.member || payload),
        source: payload.source || 'live_event',
        initiator: payload.initiator || payload.member?.initiator || ''
      });

      Log(
        `Discord member upsert received: ${result.members_processed} member(s) processed.`
      );

      const response = {
        ok: true,
        message: 'Discord member saved.',
        members_processed: result.members_processed,
        member_roles_processed: result.member_roles_processed,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-member-upsert-result', callback, response);

      await broadcastDiscordMemberDataUpdate();
      await broadcastMemberLinksUpdate();
    } catch (error) {
      Log.error('Failed to process guildsync:discord-member-upsert payload:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to upsert Discord member.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-member-upsert-result', callback, response);
    }
  });

  socket.on('guildsync:discord-member-last-seen', async (payload = {}, callback) => {
    if (socket.guildSyncAuthType !== 'discord-bot') {
      const response = {
        ok: false,
        message: 'Only the authenticated Discord bot can update Discord member last-seen activity.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-member-last-seen-result', callback, response);
      return;
    }

    try {
      Log(
        `Discord member activity payload received: discord_id=${payload.discord_id || 'missing'}, username=${payload.username || 'missing'}, timestamp=${payload.timestamp || 'missing'}, action=${payload.action || 'missing'}.`
      );

      const result = await updateDiscordMemberLastSeen(applicationDB, payload);

      Log(
        `Discord member activity received: ${payload.username || payload.discord_id || 'unknown'} ${payload.action || 'unknown'} at ${payload.timestamp || 'unknown'}. Updated ${result.updated} row(s).`
      );

      const response = {
        ok: true,
        message: result.updated > 0 ? 'Discord member last-seen activity saved.' : 'Discord member was not found; no last-seen row updated.',
        updated: result.updated,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-member-last-seen-result', callback, response);

      if (result.updated > 0) {
        await broadcastDiscordMemberDataUpdate();
      }
    } catch (error) {
      Log.error('Failed to process guildsync:discord-member-last-seen payload:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to update Discord member last-seen activity.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-member-last-seen-result', callback, response);
    }
  });

  socket.on('guildsync:discord-historical-scan-status', async (payload = {}, callback) => {
    Log.debug(`Discord historical scan status request received from socket ${socket.id}. Auth type: ${socket.guildSyncAuthType || 'unknown'}.`);

    if (socket.guildSyncAuthType !== 'discord-bot') {
      const response = {
        ok: false,
        message: 'Only the authenticated Discord bot can request Discord historical scan status.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-historical-scan-status-result', callback, response);
      return;
    }

    try {
      const status = await getDiscordHistoricalScanStatus(applicationDB);

      Log(
        `Discord historical scan status returned to bot: completed=${status.completed ? 'yes' : 'no'}, completed_at=${status.completed_at || 'not set'}.`
      );

      sendSocketResponse(socket, 'guildsync:discord-historical-scan-status-result', callback, {
        ok: true,
        ...status,
        at: new Date().toLocaleString()
      });
    } catch (error) {
      Log.error('Failed to process guildsync:discord-historical-scan-status:', error);

      sendSocketResponse(socket, 'guildsync:discord-historical-scan-status-result', callback, {
        ok: false,
        message: error.message || 'Failed to get Discord historical scan status.',
        at: new Date().toLocaleString()
      });
    }
  });

  socket.on('guildsync:discord-historical-scan-complete', async (payload = {}, callback) => {
    Log(
      `Discord historical scan completion received from socket ${socket.id}. Messages checked: ${payload.message_count ?? 'unknown'}. Members updated: ${payload.member_count ?? 'unknown'}.`
    );

    if (socket.guildSyncAuthType !== 'discord-bot') {
      const response = {
        ok: false,
        message: 'Only the authenticated Discord bot can mark Discord historical scan complete.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-historical-scan-complete-result', callback, response);
      return;
    }

    try {
      const result = await markDiscordHistoricalScanComplete(applicationDB, payload);

      Log(
        `Discord historical scan marked complete in database. Completed at: ${result.completed_at || 'unknown'}. Messages checked: ${result.message_count ?? payload.message_count ?? 'unknown'}. Members updated: ${result.member_count ?? payload.member_count ?? 'unknown'}.`
      );

      sendSocketResponse(socket, 'guildsync:discord-historical-scan-complete-result', callback, {
        ok: true,
        message: 'Discord historical scan marked complete.',
        ...result,
        at: new Date().toLocaleString()
      });

      await broadcastDiscordMemberDataUpdate();
    } catch (error) {
      Log.error('Failed to process guildsync:discord-historical-scan-complete:', error);

      sendSocketResponse(socket, 'guildsync:discord-historical-scan-complete-result', callback, {
        ok: false,
        message: error.message || 'Failed to mark Discord historical scan complete.',
        at: new Date().toLocaleString()
      });
    }
  });

  socket.on('guildsync:discord-member-delete', async (payload = {}, callback) => {
    if (socket.guildSyncAuthType !== 'discord-bot') {
      const response = {
        ok: false,
        message: 'Only the authenticated Discord bot can delete Discord members.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-member-delete-result', callback, response);
      return;
    }

    try {
      const result = await deleteDiscordMember(applicationDB, {
        discord_id: payload.discord_id || payload.id,
        source: payload.source || 'live_event'
      });

      Log(
        `Discord member delete received: ${result.members_removed} member(s) removed.`
      );

      const response = {
        ok: true,
        message: 'Discord member deleted.',
        members_removed: result.members_removed,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-member-delete-result', callback, response);

      await broadcastDiscordMemberDataUpdate();
    } catch (error) {
      Log.error('Failed to process guildsync:discord-member-delete payload:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to delete Discord member.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-member-delete-result', callback, response);
    }
  });

  socket.on('guildsync:discord-role-upsert', async (payload = {}, callback) => {
    if (socket.guildSyncAuthType !== 'discord-bot') {
      const response = {
        ok: false,
        message: 'Only the authenticated Discord bot can upsert Discord roles.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-role-upsert-result', callback, response);
      return;
    }

    try {
      const result = await upsertDiscordRole(applicationDB, payload.role || payload);

      Log(
        `Discord role upsert received: ${result.roles_processed} role(s) processed.`
      );

      const response = {
        ok: true,
        message: 'Discord role saved.',
        roles_processed: result.roles_processed,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-role-upsert-result', callback, response);

      await broadcastDiscordMemberDataUpdate();
    } catch (error) {
      Log.error('Failed to process guildsync:discord-role-upsert payload:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to upsert Discord role.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-role-upsert-result', callback, response);
    }
  });

  socket.on('guildsync:discord-role-delete', async (payload = {}, callback) => {
    if (socket.guildSyncAuthType !== 'discord-bot') {
      const response = {
        ok: false,
        message: 'Only the authenticated Discord bot can delete Discord roles.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-role-delete-result', callback, response);
      return;
    }

    try {
      const result = await deleteDiscordRole(applicationDB, payload.role_id || payload.id);

      Log(
        `Discord role delete received: ${result.roles_removed} role(s) removed.`
      );

      const response = {
        ok: true,
        message: 'Discord role deleted.',
        roles_removed: result.roles_removed,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-role-delete-result', callback, response);

      await broadcastDiscordMemberDataUpdate();
    } catch (error) {
      Log.error('Failed to process guildsync:discord-role-delete payload:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to delete Discord role.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-role-delete-result', callback, response);
    }
  });

  socket.on('guildsync:sending-banking-data', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      const response = {
        ok: false,
        message: 'You must be logged in to send banking data.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:banking-data-result', callback, response);

      await broadcastBankingDataUpdate();
      return;
    }

    try {
      validateEsoGuildImport('banking', payload);
      const authenticatedUsername = String(
        socket.guildSyncUser.display_name ||
        socket.guildSyncUser.guild_member_name ||
        socket.guildSyncUser.username ||
        socket.guildSyncUser.discord_user_id ||
        ''
      ).trim();

      const entries = Array.isArray(payload?.data?.entries)
        ? payload.data.entries
        : Array.isArray(payload.entries)
          ? payload.entries
          : Array.isArray(payload.data)
            ? payload.data
            : [];

      const fileName = String(payload.file_name || '').trim();

      const dataSource = String(
        payload?.data?.table_name ||
        payload.source ||
        'GuildSyncBanking'
      ).trim();

      Log(
        `Banking data received from ${authenticatedUsername || 'unknown user'}${fileName ? ` for ${fileName}` : ''}. Entries: ${entries.length}.`
      );

      const applicationDB = await openAppDataDB();

      const result = await insertBankingEntries(applicationDB, {
        source: dataSource,
        uploadedBy: authenticatedUsername,
        entries
      });

      const response = {
        ok: true,
        message: 'Banking data processed by GuildSync backend.',
        received: true,
        received_from: authenticatedUsername,
        file_name: fileName || null,
        data_source: dataSource,
        entries_count: entries.length,
        ...result,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:banking-data-result', callback, response);
    } catch (error) {
      Log.error(`Banking data processing failed: ${error.message}`, error);

      const response = {
        ok: false,
        message: error.code === 'ESO_GUILD_ORIGIN' ? error.message : 'Banking data processing failed.',
        error: error.message,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:banking-data-result', callback, response);
    }
  });

  socket.on('guildsync:sending-trader-data', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      const response = {
        ok: false,
        message: 'You must be logged in to send trader data.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:trader-data-result', callback, response);
      return;
    }

    try {
      const authenticatedUsername = String(
        socket.guildSyncUser.display_name ||
        socket.guildSyncUser.guild_member_name ||
        socket.guildSyncUser.username ||
        socket.guildSyncUser.discord_user_id ||
        ''
      ).trim();

      const data = payload?.data && typeof payload.data === 'object'
        ? payload.data
        : payload;

      validateEsoGuildImport('trader', payload);

      const entries = Array.isArray(data?.entries) ? data.entries : [];
      const fileName = String(payload.file_name || '').trim();
      const dataSource = String(data?.table_name || payload.source || 'GuildSyncTrader').trim();

      Log(
        `Trader data received from ${authenticatedUsername || 'unknown user'}${fileName ? ` for ${fileName}` : ''}. Sales: ${entries.length}.`
      );

      const { insertedEntries, ...result } = await insertTraderEntries(applicationDB, {
        source: dataSource,
        uploadedBy: authenticatedUsername,
        world: data?.world || null,
        guildId: data?.guildId || null,
        guildName: data?.guildName || null,
        entries
      });

      void notifyTraderSaleSubscribers(insertedEntries);
      if (insertedEntries.length) broadcastFundraisingUpdate('trader');

      sendSocketResponse(socket, 'guildsync:trader-data-result', callback, {
        ok: true,
        message: 'Trader data processed by GuildSync backend.',
        received: true,
        received_from: authenticatedUsername,
        file_name: fileName || null,
        data_source: dataSource,
        world: data?.world || null,
        entries_count: entries.length,
        ...result,
        at: new Date().toLocaleString()
      });
    } catch (error) {
      Log.error(`Trader data processing failed: ${error.message}`, error);

      sendSocketResponse(socket, 'guildsync:trader-data-result', callback, {
        ok: false,
        message: error.code === 'ESO_GUILD_ORIGIN' ? error.message : 'Trader data processing failed.',
        error: error.message,
        at: new Date().toLocaleString()
      });
    }
  });

  socket.on('guildsync:sending-chat-data', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      const response = {
        ok: false,
        message: 'You must be logged in to send guild chat.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:chat-data-result', callback, response);
      return;
    }

    try {
      validateEsoGuildImport('chat', payload);

      const authenticatedUsername = String(
        socket.guildSyncUser.display_name ||
        socket.guildSyncUser.guild_member_name ||
        socket.guildSyncUser.username ||
        socket.guildSyncUser.discord_user_id ||
        ''
      ).trim();

      const data = payload?.data && typeof payload.data === 'object' ? payload.data : payload;
      const entries = Array.isArray(data?.entries) ? data.entries : [];
      const fileName = String(payload.file_name || '').trim();
      const dataSource = String(data?.table_name || payload.source || 'GuildSyncChat').trim();

      Log(
        `Guild chat data received from ${authenticatedUsername || 'unknown user'}${fileName ? ` for ${fileName}` : ''}. Messages: ${entries.length}.`
      );

      const applicationDB = await openAppDataDB();
      const result = await ingestGuildChatMessages(applicationDB, {
        guildId: data?.guildId || null,
        guildName: data?.guildName || null,
        uploadedBy: authenticatedUsername,
        source: dataSource,
        entries
      });

      const {inserted_ids: insertedIds = [], ...chatResult} = result;

      if (insertedIds.length > 0) {
        await broadcastMafiaChatUpdate({inserted: insertedIds.length, ids: insertedIds});
      }

      sendSocketResponse(socket, 'guildsync:chat-data-result', callback, {
        ok: true,
        message: `Guild chat processed: ${chatResult.chat_messages_inserted} new, ${chatResult.chat_messages_duplicates} duplicate${chatResult.chat_messages_duplicates === 1 ? '' : 's'} skipped${chatResult.chat_messages_skipped ? `, ${chatResult.chat_messages_skipped} invalid skipped` : ''}.`,
        received: true,
        received_from: authenticatedUsername,
        file_name: fileName || null,
        data_source: dataSource,
        entries_count: entries.length,
        ...chatResult,
        at: new Date().toLocaleString()
      });
    } catch (error) {
      Log.error(`Guild chat processing failed: ${error.message}`, error);

      sendSocketResponse(socket, 'guildsync:chat-data-result', callback, {
        ok: false,
        message: error.code === 'ESO_GUILD_ORIGIN' ? error.message : 'Guild chat processing failed.',
        error: error.message,
        at: new Date().toLocaleString()
      });
    }
  });

  socket.on('guildsync:sending-roster-data', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      const response = {
        ok: false,
        message: 'You must be logged in to send roster data.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:roster-data-result', callback, response);
      return;
    }

    try {
      const authenticatedUsername = String(
        socket.guildSyncUser.display_name ||
        socket.guildSyncUser.guild_member_name ||
        socket.guildSyncUser.username ||
        socket.guildSyncUser.discord_user_id ||
        ''
      ).trim();

      let data = payload?.data && typeof payload.data === 'object'
        ? payload.data
        : payload;

      if (payload?.raw_lua_text) {
        data = parseGuildSyncRosterSavedVarsLua(String(payload.raw_lua_text || ''));
      }

      const guildMembers = data?.guildList?.guildListMembers && typeof data.guildList.guildListMembers === 'object'
        ? Object.keys(data.guildList.guildListMembers).length
        : 0;

      const rosterEvents = data?.rosterEvents && typeof data.rosterEvents === 'object'
        ? Object.keys(data.rosterEvents).length
        : 0;

      const fileName = String(payload.file_name || '').trim();

      Log(
        `Roster data received from ${authenticatedUsername || 'unknown user'}${fileName ? ` for ${fileName}` : ''}. Guild list members: ${guildMembers}. Stream events: ${rosterEvents}.`
      );

      const applicationDB = await openAppDataDB();
      const result = await processRosterData(applicationDB, { data });

      const response = {
        ok: true,
        message: 'Roster data processed by GuildSync backend.',
        received: true,
        received_from: authenticatedUsername,
        file_name: fileName || null,
        ...result,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:roster-data-result', callback, response);
      await broadcastRosterDataUpdate();
      await broadcastMemberLinksUpdate();
    } catch (error) {
      Log.error(`Roster data processing failed: ${error.message}`, error);

      const response = {
        ok: false,
        message: error.code === 'ESO_GUILD_ORIGIN' ? error.message : 'Roster data processing failed.',
        error: error.message,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:roster-data-result', callback, response);
    }
  });



  socket.on('guildsync:client-version', (payload = {}) => {
    const compatibility=desktopVersionPolicy.status({...payload,client_type:['discord-bot','voice-mute'].includes(socket.guildSyncAuthType)?'web':socket.guildSyncClientIdentity?.client_type || payload.client_type});
    if(!compatibility.supported)return desktopVersionPolicy.reject(socket,compatibility);
    const clientVersion = String(payload.version || '').trim();
    const clientPlatform = normalizeClientPlatform(payload.platform || payload.os || payload.operating_system);
    const download = getGuildSyncClientDownload(clientPlatform);
    const updateRequired = Boolean(download) && isVersionLower(clientVersion, download.version);

    socket.emit('guildsync:version-status', {
      ok: true,
      supported: true,
      minimum_desktop_version: compatibility.minimum_desktop_version,
      client_version: clientVersion,
      latest_version: download?.version || null,
      release_version: CURRENT_GUILDSYNC_CLIENT_VERSION,
      download_available: Boolean(download),
      update_required: updateRequired,
      platform: clientPlatform,
      download,
      download_url: download?.url || '',
      download_file_name: download?.file_name || '',
      message: !download
        ? `GuildSync ${CURRENT_GUILDSYNC_CLIENT_VERSION} download is not currently available for ${clientPlatform}.`
        : updateRequired
        ? `GuildSync ${clientVersion || 'unknown'} is out of date. Latest version is ${CURRENT_GUILDSYNC_CLIENT_VERSION}.`
        : `GuildSync ${clientVersion || 'unknown'} is current.`
    });
  });

  socket.on('guildsync:request-discord-data-refresh', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      const response = {
        ok: false,
        message: 'You must be logged in to refresh Discord data.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-data-refresh-result', callback, response);
      return;
    }

    if (!discordBotSocketId) {
      const response = {
        ok: false,
        message: 'The GuildSync Discord bot is not connected, so Discord data cannot be refreshed.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-data-refresh-result', callback, response);
      return;
    }

    const botSocket = io.sockets.sockets.get(discordBotSocketId);

    if (!botSocket?.connected) {
      discordBotConnected = false;
      discordBotSocketId = null;

      const response = {
        ok: false,
        message: 'The GuildSync Discord bot connection is no longer active.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-data-refresh-result', callback, response);
      return;
    }

    try {
      const requestorName = socket.guildSyncUser.display_name || socket.guildSyncUser.username || socket.guildSyncUser.discord_user_id;

      Log(
        `Discord data refresh requested by ${requestorName}. Forwarding request to Discord bot.`
      );

      emitDiscordRefreshStatus(
        `Discord data refresh requested by ${requestorName}. Waiting for the Discord bot to sync roles and members.`
      );

      const botResponse = await emitToSocketWithAck(
        botSocket,
        'guildsync:request-discord-sync',
        {
          requested_by: socket.guildSyncUser.discord_user_id,
          requested_by_name: socket.guildSyncUser.display_name || socket.guildSyncUser.username || '',
          requested_at: new Date().toISOString()
        },
        180000
      );

      if (!botResponse?.ok) {
        throw new Error(botResponse?.message || 'The Discord bot failed to refresh Discord data.');
      }

      emitDiscordRefreshStatus(
        `Discord bot sync completed. Roles: ${botResponse.roles_processed || 0}, Members: ${botResponse.members_processed || 0}, Removed: ${botResponse.members_removed || 0}. Loading updated data.`
      );

      const response = {
        ok: true,
        message: 'Discord data refresh completed.',
        roles_processed: botResponse.roles_processed || 0,
        members_processed: botResponse.members_processed || 0,
        members_removed: botResponse.members_removed || 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-data-refresh-result', callback, response);
    } catch (error) {
      Log.error('Failed to process guildsync:request-discord-data-refresh:', error);

      emitDiscordRefreshStatus(
        error.message || 'Discord data refresh failed.'
      );

      const response = {
        ok: false,
        message: error.message || 'Failed to refresh Discord data.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-data-refresh-result', callback, response);
    }
  });

  socket.on('guildsync:request-discord-data-date', async (payload = {}, callback) => {
    try {
      const result = await getDiscordDataDate(applicationDB);

      const response = {
        ok: true,
        message: 'Discord refresh date retrieved.',
        data: result?.data || 'discord_refresh',
        value: result?.value || null,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-data-date-result', callback, response);
    } catch (error) {
      Log.error('Failed to process guildsync:request-discord-data-date:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to retrieve Discord refresh date.',
        data: 'discord_refresh',
        value: null,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-data-date-result', callback, response);
    }
  });


  socket.on('guildsync:request-banking-data', async (payload = {}, callback) => {
    try {
      await releaseExpiredDepositMailCheckouts(applicationDB);
      const bonusSettings = await getRaffleBonusSettings(applicationDB);
      const bonusVersions = await getRaffleBonusVersions(applicationDB);
      const [entries, refreshDate, bonusRaffles] = await Promise.all([
        getBankingDataJSON(applicationDB, bonusVersions),
        getBankingDataDate(applicationDB),
        getRaffleBonusChoices(applicationDB, bonusVersions)
      ]);

      const response = {
        ok: true,
        message: 'Banking data retrieved.',
        entries,
        bonusSettings,
        bonusRaffles,
        entries_returned: entries.length,
        last_refresh: refreshDate?.value || null,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:banking-data-request-result', callback, response);
    } catch (error) {
      Log.error('Failed to process guildsync:request-banking-data:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to retrieve banking data.',
        entries: [],
        entries_returned: 0,
        last_refresh: null,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:banking-data-request-result', callback, response);
    }
  });

  socket.on('guildsync:save-raffle-bonus-settings', async (payload = {}, callback) => {
    try {
      if (!socket.guildSyncAuthenticated || !socket.guildSyncUser?.discord_user_id ||
          socket.guildSyncAuthType === 'discord-bot') {
        throw new Error('Admin access is required to change raffle bonuses.');
      }
      const [admins] = await loginDB.execute(
        'SELECT role FROM guildsync_users WHERE discord_user_id = ? AND allowed = 1 LIMIT 1',
        [socket.guildSyncUser.discord_user_id]
      );
      if (admins[0]?.role !== 'admin') {
        throw new Error('Admin access is required to change raffle bonuses.');
      }
      let warning = '';
      if (payload.raffleType) {
        await saveRaffleBonusOverride(applicationDB, payload);
      } else {
        warning = (await saveRaffleBonusSettings(applicationDB, payload))?.warning || '';
      }
      const bonusSettings = await getRaffleBonusSettings(applicationDB);
      sendSocketResponse(socket, 'guildsync:raffle-bonus-settings-result', callback, { ok: true, bonusSettings, ...(warning ? { warning } : {}) });
      await broadcastBankingDataUpdate();
    } catch (error) {
      sendSocketResponse(socket, 'guildsync:raffle-bonus-settings-result', callback,
        { ok: false, message: error.message || 'Could not save raffle bonus settings.' });
    }
  });


  socket.on('guildsync:checkout-deposit-mail', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser || socket.guildSyncAuthType === 'discord-bot') {
      const response = {
        ok: false,
        message: 'You must be logged in from the GuildSync desktop client to check out deposit mail.',
        records: [],
        records_checked_out: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:checkout-deposit-mail-result', callback, response);
      return;
    }

    try {
      const checkedOutBy = String(
        socket.guildSyncUser.discord_user_id ||
        socket.guildSyncUser.display_name ||
        socket.guildSyncUser.username ||
        ''
      ).trim();

      const checkedOutByName = String(
        socket.guildSyncUser.display_name ||
        socket.guildSyncUser.username ||
        socket.guildSyncUser.discord_user_id ||
        ''
      ).trim();

      Log(`Deposit mail checkout requested by ${checkedOutByName || checkedOutBy || 'unknown user'}.`);

      const result = await checkoutDepositMail(applicationDB, {
        ...payload,
        checked_out_by: checkedOutBy
      });

      const response = {
        ok: true,
        message: result.records_checked_out > 0
          ? `Checked out ${result.records_checked_out} deposit mail record(s).${Number(payload.handoff_protocol) === 1 ? ` Unwritten checkouts expire after ${result.checkout_minutes} minutes.` : ''}`
          : 'No unsent deposit mail records are available to check out.',
        ...result,
        checked_out_by_name: checkedOutByName || null,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:checkout-deposit-mail-result', callback, response);
      await broadcastBankingDataUpdate();
    } catch (error) {
      Log.error('Failed to process guildsync:checkout-deposit-mail:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to check out deposit mail.',
        records: [],
        records_checked_out: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:checkout-deposit-mail-result', callback, response);
    }
  });

  socket.on('guildsync:mark-deposit-mail-written-to-eso', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser || socket.guildSyncAuthType === 'discord-bot') {
      const response = {
        ok: false,
        message: 'You must be logged in from the GuildSync desktop client to mark deposit mail written to ESO.',
        records: [],
        records_written_to_eso: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:mark-deposit-mail-written-to-eso-result', callback, response);
      return;
    }

    try {
      const checkedOutBy = String(
        socket.guildSyncUser.discord_user_id ||
        socket.guildSyncUser.display_name ||
        socket.guildSyncUser.username ||
        ''
      ).trim();

      const checkedOutByName = String(
        socket.guildSyncUser.display_name ||
        socket.guildSyncUser.username ||
        socket.guildSyncUser.discord_user_id ||
        ''
      ).trim();

      Log(`Deposit mail SavedVariables handoff authorization requested by ${checkedOutByName || checkedOutBy || 'unknown user'}.`);

      const result = await markDepositMailWrittenToESO(applicationDB, {
        ...payload,
        checked_out_by: checkedOutBy
      });

      const response = {
        ok: true,
        message: result.records_written_to_eso > 0
          ? `Reserved ${result.records_written_to_eso} deposit mail record(s) for the ESO SavedVariables handoff.`
          : 'No checked out deposit mail records were updated.',
        ...result,
        checked_out_by_name: checkedOutByName || null,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:mark-deposit-mail-written-to-eso-result', callback, response);
      await broadcastBankingDataUpdate();
    } catch (error) {
      Log.error('Failed to process guildsync:mark-deposit-mail-written-to-eso:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to mark deposit mail written to ESO.',
        records: [],
        records_written_to_eso: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:mark-deposit-mail-written-to-eso-result', callback, response);
    }
  });


  socket.on('guildsync:mark-deposit-mail-sent', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser || socket.guildSyncAuthType === 'discord-bot') {
      const response = {
        ok: false,
        message: 'You must be logged in from the GuildSync desktop client to mark deposit mail sent.',
        records: [],
        records_marked_sent: 0,
        records_confirmed_sent: 0,
        mail_request_ids: [],
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:mark-deposit-mail-sent-result', callback, response);
      return;
    }

    try {
      const checkedOutBy = String(
        socket.guildSyncUser.discord_user_id ||
        socket.guildSyncUser.display_name ||
        socket.guildSyncUser.username ||
        ''
      ).trim();

      const checkedOutByName = String(
        socket.guildSyncUser.display_name ||
        socket.guildSyncUser.username ||
        socket.guildSyncUser.discord_user_id ||
        ''
      ).trim();

      Log(`Deposit mail sent acknowledgement received from ${checkedOutByName || checkedOutBy || 'unknown user'}.`);

      const result = await markDepositMailSent(applicationDB, {
        ...payload,
        checked_out_by: checkedOutBy
      });

      const response = {
        ok: true,
        message: result.records_confirmed_sent > 0
          ? `Confirmed ${result.records_confirmed_sent} deposit mail acknowledgement(s) as sent.`
          : 'No matching checked_out, written_to_eso, or already sent deposit mail acknowledgements were confirmed.',
        ...result,
        checked_out_by_name: checkedOutByName || null,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:mark-deposit-mail-sent-result', callback, response);
      await broadcastBankingDataUpdate();
    } catch (error) {
      Log.error('Failed to process guildsync:mark-deposit-mail-sent:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to mark deposit mail sent.',
        records: [],
        records_marked_sent: 0,
        records_confirmed_sent: 0,
        mail_request_ids: [],
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:mark-deposit-mail-sent-result', callback, response);
    }
  });


  socket.on('guildsync:add-manual-biweekly-ticket-entry', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      const response = {
        ok: false,
        message: 'You must be logged in to add manual ticket entries.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:manual-biweekly-ticket-result', callback, response);
      return;
    }

    try {
      const addedBy = socket.guildSyncUser.display_name
        || socket.guildSyncUser.global_name
        || socket.guildSyncUser.username
        || socket.guildSyncUser.discord_user_id
        || 'Unknown';

      const result = await addManualBiweeklyTicketEntry(applicationDB, {
        ...payload,
        addedBy
      });

      await broadcastBankingDataUpdate();

      const response = {
        ok: true,
        message: 'Manual ticket entry added.',
        ...result,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:manual-biweekly-ticket-result', callback, response);
    } catch (error) {
      Log.error('Failed to process guildsync:add-manual-biweekly-ticket-entry:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to add manual ticket entry.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:manual-biweekly-ticket-result', callback, response);
    }
  });


  socket.on('guildsync:move-banking-entry', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      const response = {
        ok: false,
        message: 'You must be logged in to move banking entries.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:move-banking-entry-result', callback, response);
      return;
    }

    try {
      const movedBy = socket.guildSyncUser.display_name
        || socket.guildSyncUser.global_name
        || socket.guildSyncUser.username
        || socket.guildSyncUser.discord_user_id
        || 'Unknown';

      const result = await moveBankingEntry(applicationDB, {
        ...payload,
        movedBy
      });

      // The move itself is durable already. A Google failure stays queued and
      // must not turn a committed move into a client-visible failed transaction.
      void sheetsMoveRecovery.tick().catch(error => Log('Spreadsheet move remains queued: ' + error.message));

      await broadcastBankingDataUpdate();

      const response = {
        ok: true,
        message: 'Banking entry moved.',
        ...result,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:move-banking-entry-result', callback, response);
    } catch (error) {
      Log.error('Failed to process guildsync:move-banking-entry:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to move banking entry.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:move-banking-entry-result', callback, response);
    }
  });

  socket.on('guildsync:request-associate-ticket-report', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      const response = {
        ok: false,
        message: 'You must be logged in to run this report.',
        rows: [],
        rows_returned: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:associate-ticket-report-result', callback, response);
      return;
    }

    try {
      const rows = await getAssociateTicketReport(applicationDB);
      const response = {
        ok: true,
        message: 'Associates promotion eligible report complete.',
        rows,
        rows_returned: rows.length,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:associate-ticket-report-result', callback, response);
    } catch (error) {
      Log.error('Failed to process guildsync:request-associate-ticket-report:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to run Associate Members Eligible for Promotion report.',
        rows: [],
        rows_returned: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:associate-ticket-report-result', callback, response);
    }
  });


  socket.on('guildsync:request-discord-rank-audit-report', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      const response = {
        ok: false,
        message: 'You must be logged in to run this report.',
        rows: [],
        rows_returned: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-rank-audit-report-result', callback, response);
      return;
    }

    try {
      // Running the audit also settles the members it leaves out: a link whose ESO
      // account has left the roster is marked as not playing ESO, and a mark whose
      // account is back on the roster clears itself.
      try { await reconcileOffRosterMemberMarks(applicationDB); }
      catch (error) { Log.error('Failed to reconcile off-roster membership marks:', error); }
      const rows = await excludeOptedOutDiscordRankAuditRows(
        applicationDB,
        await getDiscordRankAuditReport(applicationDB)
      );
      const response = {
        ok: true,
        message: 'Discord rank audit report complete.',
        rows,
        rows_returned: rows.length,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-rank-audit-report-result', callback, response);
    } catch (error) {
      Log.error('Failed to process guildsync:request-discord-rank-audit-report:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to run Discord Rank Audit report.',
        rows: [],
        rows_returned: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-rank-audit-report-result', callback, response);
    }
  });


  socket.on('guildsync:request-roster-data', async (payload = {}, callback) => {
    try {
      // The freshness poll only needs the stored timestamp: roster imports are pushed
      // to every client, so a client that missed a broadcast can compare this value
      // with its loaded snapshot and ask for the roster only when it is behind.
      if (payload?.version_only === true) {
        const refreshDate = await getRosterDataDate(applicationDB);
        sendSocketResponse(socket, 'guildsync:roster-data-request-result', callback, {
          ok: true,
          version_only: true,
          last_refresh: refreshDate?.value || null,
          at: new Date().toLocaleString()
        });
        return;
      }

      const [members, refreshDate] = await Promise.all([
        getRosterDataJSON(applicationDB).then(members=>discordReminders.decorate(members)).then(members=>rosterNoteAccess.decorate(socket,members)),
        getRosterDataDate(applicationDB)
      ]);

      const response = {
        ok: true,
        message: 'Roster data retrieved.',
        members,
        members_returned: members.length,
        last_refresh: refreshDate?.value || null,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:roster-data-request-result', callback, response);
    } catch (error) {
      Log.error('Failed to process guildsync:request-roster-data:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to retrieve roster data.',
        members: [],
        members_returned: 0,
        last_refresh: null,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:roster-data-request-result', callback, response);
    }
  });


  socket.on('guildsync:request-roster-member-notes', async (payload = {}, callback) => {
    try {
      const accountName = String(payload.account_name || payload.accountName || '').trim();
      const notes = await rosterNoteAccess.read(socket, accountName);

      const response = {
        ok: true,
        message: 'Roster member notes retrieved.',
        account_name: accountName,
        notes,
        notes_returned: notes.length,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:roster-member-notes-result', callback, response);
    } catch (error) {
      Log.error('Failed to process guildsync:request-roster-member-notes:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to retrieve roster member notes.',
        account_name: String(payload.account_name || payload.accountName || '').trim(),
        notes: [],
        notes_returned: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:roster-member-notes-result', callback, response);
    }
  });

  socket.on('guildsync:add-roster-member-note', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      const response = {
        ok: false,
        message: 'You must be logged in to add roster member notes.',
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:roster-member-note-added', callback, response);
      return;
    }

    try {
      const note = await rosterNoteAccess.add(socket, {
        accountName: payload.account_name || payload.accountName || '',
        note: payload.note || payload.note_text || payload.noteText || ''
      });

      const response = {
        ok: true,
        message: 'Roster member note saved.',
        account_name: note.account_name,
        note,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:roster-member-note-added', callback, response);
      await broadcastRosterDataUpdate();
    } catch (error) {
      Log.error('Failed to process guildsync:add-roster-member-note:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to save roster member note.',
        account_name: String(payload.account_name || payload.accountName || '').trim(),
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:roster-member-note-added', callback, response);
    }
  });


  socket.on('guildsync:request-banking-history-matches', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      const response = {
        ok: false,
        message: 'You must be logged in to search banking history.',
        matches: [],
        matches_returned: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:banking-history-matches-result', callback, response);
      return;
    }

    try {
      const matches = await getBankingHistoryMatches(applicationDB, payload?.query || '');
      const response = {
        ok: true,
        message: 'Banking history search complete.',
        matches,
        matches_returned: matches.length,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:banking-history-matches-result', callback, response);
    } catch (error) {
      Log.error('Failed to process guildsync:request-banking-history-matches:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to search banking history.',
        matches: [],
        matches_returned: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:banking-history-matches-result', callback, response);
    }
  });

  socket.on('guildsync:request-banking-history-records', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      const response = {
        ok: false,
        message: 'You must be logged in to retrieve banking history.',
        records: [],
        records_returned: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:banking-history-records-result', callback, response);
      return;
    }

    try {
      const records = await getBankingHistoryForAccount(applicationDB, payload?.account_name || payload?.accountName || '');
      const response = {
        ok: true,
        message: 'Banking history loaded.',
        account_name: payload?.account_name || payload?.accountName || '',
        records,
        records_returned: records.length,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:banking-history-records-result', callback, response);
    } catch (error) {
      Log.error('Failed to process guildsync:request-banking-history-records:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to retrieve banking history.',
        account_name: String(payload?.account_name || payload?.accountName || '').trim(),
        records: [],
        records_returned: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:banking-history-records-result', callback, response);
    }
  });

  socket.on('guildsync:request-roster-rank-history', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      const response = {
        ok: false,
        message: 'You must be logged in to search roster rank history.',
        matches: [],
        matches_returned: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:roster-rank-history-result', callback, response);
      return;
    }

    try {
      const matches = await getRosterRankHistoryMatches(applicationDB, payload?.query || '');
      const response = {
        ok: true,
        message: 'Roster rank history search complete.',
        matches,
        matches_returned: matches.length,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:roster-rank-history-result', callback, response);
    } catch (error) {
      Log.error('Failed to process guildsync:request-roster-rank-history:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to search roster rank history.',
        matches: [],
        matches_returned: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:roster-rank-history-result', callback, response);
    }
  });

  socket.on('guildsync:request-roster-stream-history', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      const response = {
        ok: false,
        message: 'You must be logged in to retrieve roster stream history.',
        events: [],
        events_returned: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:roster-stream-history-result', callback, response);
      return;
    }

    try {
      const events = await getRosterStreamHistoryForAccount(applicationDB, payload?.account_name || payload?.accountName || '');
      const response = {
        ok: true,
        message: 'Roster stream history retrieved.',
        events,
        events_returned: events.length,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:roster-stream-history-result', callback, response);
    } catch (error) {
      Log.error('Failed to process guildsync:request-roster-stream-history:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to retrieve roster stream history.',
        events: [],
        events_returned: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:roster-stream-history-result', callback, response);
    }
  });



  socket.on('guildsync:request-discord-member-history', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      const response = {
        ok: false,
        message: 'You must be logged in to search Discord member history.',
        matches: [],
        matches_returned: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-member-history-result', callback, response);
      return;
    }

    try {
      const matches = await getDiscordMemberHistoryMatches(applicationDB, payload?.query || '');
      const response = {
        ok: true,
        message: 'Discord member history search complete.',
        matches,
        matches_returned: matches.length,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-member-history-result', callback, response);
    } catch (error) {
      Log.error('Failed to process guildsync:request-discord-member-history:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to search Discord member history.',
        matches: [],
        matches_returned: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-member-history-result', callback, response);
    }
  });

  socket.on('guildsync:request-discord-member-history-events', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      const response = {
        ok: false,
        message: 'You must be logged in to retrieve Discord member history.',
        events: [],
        events_returned: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-member-history-events-result', callback, response);
      return;
    }

    try {
      const events = await getDiscordMemberHistoryForMember(applicationDB, payload?.discord_id || payload?.discordID || '');
      const response = {
        ok: true,
        message: 'Discord member history retrieved.',
        events,
        events_returned: events.length,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-member-history-events-result', callback, response);
    } catch (error) {
      Log.error('Failed to process guildsync:request-discord-member-history-events:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to retrieve Discord member history.',
        events: [],
        events_returned: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-member-history-events-result', callback, response);
    }
  });


  socket.on('guildsync:request-member-links', async (payload = {}, callback) => {
    try {
      const links = await getMemberLinks(applicationDB);
      sendSocketResponse(socket, 'guildsync:member-links-result', callback, {
        ok: true,
        message: 'Member links retrieved.',
        links,
        links_returned: links.length,
        at: new Date().toLocaleString()
      });
    } catch (error) {
      Log.error('Failed to process guildsync:request-member-links:', error);
      sendSocketResponse(socket, 'guildsync:member-links-result', callback, {
        ok: false,
        message: error.message || 'Failed to retrieve member links.',
        links: [],
        at: new Date().toLocaleString()
      });
    }
  });

  // The history names the officer who made the change, so the payload carries the
  // signed-in identity from the socket rather than trusting the client to send it.
  function getMemberLinkHistoryActor(activeSocket) {
    const user = activeSocket.guildSyncUser || {};
    return {
      actorName: user.display_name || user.guild_member_name || user.username || '',
      actorUserId: user.discord_user_id || ''
    };
  }

  socket.on('guildsync:request-member-link-history', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      sendSocketResponse(socket, 'guildsync:member-link-history-result', callback, {
        ok: false,
        message: 'You must be logged in to read link history.',
        events: [],
        at: new Date().toLocaleString()
      });
      return;
    }

    try {
      const events = await getMemberLinkHistory(applicationDB, payload || {});
      sendSocketResponse(socket, 'guildsync:member-link-history-result', callback, {
        ok: true,
        message: 'Member link history retrieved.',
        events,
        events_returned: events.length,
        at: new Date().toLocaleString()
      });
    } catch (error) {
      Log.error('Failed to process guildsync:request-member-link-history:', error);
      sendSocketResponse(socket, 'guildsync:member-link-history-result', callback, {
        ok: false,
        message: error.message || 'Failed to retrieve member link history.',
        events: [],
        events_returned: 0,
        at: new Date().toLocaleString()
      });
    }
  });

  socket.on('guildsync:request-member-link-diagnostics', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      sendSocketResponse(socket, 'guildsync:member-link-diagnostics-result', callback, {
        ok: false,
        message: 'You must be logged in to read match diagnostics.',
        at: new Date().toLocaleString()
      });
      return;
    }

    try {
      const diagnostics = await getMemberLinkMatchDiagnostics(applicationDB, payload || {});
      sendSocketResponse(socket, 'guildsync:member-link-diagnostics-result', callback, {
        ok: true,
        message: 'Match diagnostics retrieved.',
        diagnostics,
        at: new Date().toLocaleString()
      });
    } catch (error) {
      Log.error('Failed to process guildsync:request-member-link-diagnostics:', error);
      sendSocketResponse(socket, 'guildsync:member-link-diagnostics-result', callback, {
        ok: false,
        message: error.message || 'Failed to retrieve match diagnostics.',
        at: new Date().toLocaleString()
      });
    }
  });

  socket.on('guildsync:request-member-link-options', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      sendSocketResponse(socket, 'guildsync:member-link-options-result', callback, {
        ok: false,
        message: 'You must be logged in to retrieve link options.',
        options: [],
        at: new Date().toLocaleString()
      });
      return;
    }

    try {
      const options = await getMemberLinkOptions(applicationDB, payload || {});
      sendSocketResponse(socket, 'guildsync:member-link-options-result', callback, {
        ok: true,
        message: 'Member link options retrieved.',
        options,
        options_returned: options.length,
        at: new Date().toLocaleString()
      });
    } catch (error) {
      Log.error('Failed to process guildsync:request-member-link-options:', error);
      sendSocketResponse(socket, 'guildsync:member-link-options-result', callback, {
        ok: false,
        message: error.message || 'Failed to retrieve member link options.',
        options: [],
        at: new Date().toLocaleString()
      });
    }
  });

  socket.on('guildsync:accept-member-link-candidate', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      sendSocketResponse(socket, 'guildsync:member-link-update-result', callback, {
        ok: false,
        message: 'You must be logged in to accept link candidates.',
        at: new Date().toLocaleString()
      });
      return;
    }

    try {
      await acceptMemberLinkCandidate(applicationDB, { ...(payload || {}), ...getMemberLinkHistoryActor(socket) });
      const links = await getMemberLinks(applicationDB);
      await broadcastMemberLinksUpdate(links);
      sendSocketResponse(socket, 'guildsync:member-link-update-result', callback, {
        ok: true,
        message: 'Candidate accepted as a confirmed link.',
        links,
        at: new Date().toLocaleString()
      });
    } catch (error) {
      Log.error('Failed to process guildsync:accept-member-link-candidate:', error);
      sendSocketResponse(socket, 'guildsync:member-link-update-result', callback, {
        ok: false,
        message: error.message || 'Failed to accept link candidate.',
        at: new Date().toLocaleString()
      });
    }
  });

  socket.on('guildsync:manual-link-member', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      sendSocketResponse(socket, 'guildsync:member-link-update-result', callback, {
        ok: false,
        message: 'You must be logged in to link members.',
        at: new Date().toLocaleString()
      });
      return;
    }

    try {
      await manualLinkMember(applicationDB, { ...(payload || {}), ...getMemberLinkHistoryActor(socket) });
      const links = await getMemberLinks(applicationDB);
      await broadcastMemberLinksUpdate(links);
      // A manual link clears the member's roster "does not use Discord" answer, so the
      // roster rows have to be re-decorated before the dialog shows them as connected.
      await broadcastRosterDataUpdate();
      sendSocketResponse(socket, 'guildsync:member-link-update-result', callback, {
        ok: true,
        message: 'Member link saved.',
        links,
        at: new Date().toLocaleString()
      });
    } catch (error) {
      Log.error('Failed to process guildsync:manual-link-member:', error);
      sendSocketResponse(socket, 'guildsync:member-link-update-result', callback, {
        ok: false,
        message: error.message || 'Failed to link members.',
        at: new Date().toLocaleString()
      });
    }
  });

  socket.on('guildsync:manual-unlink-member', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      sendSocketResponse(socket, 'guildsync:member-link-update-result', callback, {
        ok: false,
        message: 'You must be logged in to unlink members.',
        at: new Date().toLocaleString()
      });
      return;
    }

    try {
      const unlinkResult = await manualUnlinkMember(applicationDB, { ...(payload || {}), ...getMemberLinkHistoryActor(socket) });
      const links = await getMemberLinks(applicationDB);
      await broadcastMemberLinksUpdate(links);
      sendSocketResponse(socket, 'guildsync:member-link-update-result', callback, {
        ok: true,
        message: unlinkResult?.blocked
          ? 'Exact automatic link removed and blocked. Manual linking is still available.'
          : 'Member link removed. Automatic/fuzzy matching was refreshed.',
        links,
        at: new Date().toLocaleString()
      });
    } catch (error) {
      Log.error('Failed to process guildsync:manual-unlink-member:', error);
      sendSocketResponse(socket, 'guildsync:member-link-update-result', callback, {
        ok: false,
        message: error.message || 'Failed to unlink members.',
        at: new Date().toLocaleString()
      });
    }
  });


  socket.on('guildsync:unblock-member-auto-link', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      sendSocketResponse(socket, 'guildsync:member-link-update-result', callback, {
        ok: false,
        message: 'You must be logged in to unblock member auto-link matches.',
        at: new Date().toLocaleString()
      });
      return;
    }

    try {
      const unblockResult = await unblockMemberAutoLink(applicationDB, { ...(payload || {}), ...getMemberLinkHistoryActor(socket) });
      const autoLinkResult = await runMemberAutoLinking(applicationDB);
      const links = await getMemberLinks(applicationDB);
      await broadcastMemberLinksUpdate(links);
      sendSocketResponse(socket, 'guildsync:member-link-update-result', callback, {
        ok: true,
        message: unblockResult?.removed
          ? 'Auto-link block removed. The blocked record was deleted and auto-linking was refreshed.'
          : 'No blocked auto-link record was found for that ESO/Discord pair.',
        result: { ...unblockResult, autoLink: autoLinkResult },
        links,
        at: new Date().toLocaleString()
      });
    } catch (error) {
      Log.error('Failed to process guildsync:unblock-member-auto-link:', error);
      sendSocketResponse(socket, 'guildsync:member-link-update-result', callback, {
        ok: false,
        message: error.message || 'Failed to remove auto-link block.',
        at: new Date().toLocaleString()
      });
    }
  });

  socket.on('guildsync:run-member-auto-linking', async (payload = {}, callback) => {
    if (!socket.guildSyncAuthenticated || !socket.guildSyncUser) {
      sendSocketResponse(socket, 'guildsync:member-auto-link-result', callback, {
        ok: false,
        message: 'You must be logged in to run member auto-linking.',
        at: new Date().toLocaleString()
      });
      return;
    }

    try {
      const result = await runMemberAutoLinking(applicationDB);
      const links = await getMemberLinks(applicationDB);
      await broadcastMemberLinksUpdate(links);
      sendSocketResponse(socket, 'guildsync:member-auto-link-result', callback, {
        ok: true,
        message: `Auto-linking complete. Linked ${result.linked || 0}; candidates ${result.candidates || 0}.`,
        result,
        links,
        at: new Date().toLocaleString()
      });
    } catch (error) {
      Log.error('Failed to process guildsync:run-member-auto-linking:', error);
      sendSocketResponse(socket, 'guildsync:member-auto-link-result', callback, {
        ok: false,
        message: error.message || 'Failed to run member auto-linking.',
        at: new Date().toLocaleString()
      });
    }
  });

  socket.on('guildsync:request-discord-member-dataJSON', async (payload = {}, callback) => {
    try {
      const [members, roles] = await Promise.all([
        getDiscordMemberDataJSON(applicationDB),
        getDiscordRoleDataJSON(applicationDB)
      ]);

      const response = {
        ok: true,
        message: 'Discord member data retrieved.',
        members,
        roles,
        members_returned: members.length,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-member-data-result', callback, response);
    } catch (error) {
      Log.error('Failed to process guildsync:request-discord-member-data:', error);

      const response = {
        ok: false,
        message: error.message || 'Failed to retrieve Discord member data.',
        members: [],
        roles: [],
        members_returned: 0,
        at: new Date().toLocaleString()
      };

      sendSocketResponse(socket, 'guildsync:discord-member-data-result', callback, response);
    }
  });


  socket.on('disconnect', (reason) => {
    let name = 'unauthenticated';

    if (socket.guildSyncAuthType === 'discord-bot') {
      name = 'Discord Bot';
      if(discordBotSocketId===socket.id) {
        discordBotConnected = false;
        discordBotSocketId = null;
        discordBotConnectedAt = null;
      }
    } else if (user?.display_name) {
      name = user.display_name + ' GuildSync User';
    }

    Log(`Disconnected: ${socket.id} => ${name} ${reason}`);
  });
}

async function notifyTraderSaleSubscribers(entries = []) {
  try {
    if (!entries.length) return;

    const planned = await planTraderSaleNotices(applicationDB, entries);
    if (!planned.length) return;

    // Each sale is recorded per recipient first: a retried import cannot announce
    // it twice, and a notice the bot never takes stays pending for its reconnect.
    const notices = await announceTraderSaleNotices(applicationDB, planned);
    if (!notices.length) {
      Log('Trader sales: every sale in this import was already announced.');
      return;
    }

    const botSocket = discordBotSocketId ? io.sockets.sockets.get(discordBotSocketId) : null;
    if (!botSocket?.connected) {
      reportHealth('trader-notifications',{state:'Warning',pendingWorkCount:notices.length,reason:'Delivery is waiting for the bot connection.'});
      Log(`Trader sales: ${notices.length} notification(s) kept for the next bot connection because the Discord bot is offline.`);
      return;
    }

    // The bot acknowledges a notice once it has sent (or tried to send) the DM, and
    // only then is it marked delivered, so a drop is retried rather than lost.
    for (const notice of notices) {
      botSocket.emit('guildsync:trader-sale-notice', notice, () => {
        markTraderSaleNoticesDelivered(applicationDB, notice.notice_ids)
          .catch((error) => Log.error(`Trader sale delivery mark failed: ${error.message}`, error));
      });
    }
    reportHealth('trader-notifications',{state:'Operational',lastSuccessfulOperation:new Date().toISOString(),functionalEvidence:'dispatched-to-bot; DM delivery is reported by bot',pendingWorkCount:0});
    Log(`Trader sales: sent ${notices.length} Discord notification(s).`);
  } catch (error) {
    healthFailure('trader-notifications',error);
    Log.error(`Trader sale notifications failed: ${error.message}`, error);
  }
}

// Expired deposit mail leases return to the pool on their own, so an abandoned
// checkout does not wait for a connected client to ask for banking data.
depositMailSweep = startDepositMailSweep(applicationDB, {
  notify: (released) => broadcastDepositMailAvailability(released),
  log: message => Log.error(message)
});

stopLogProducers=async()=>{
  depositMailSweep?.stop();fundraisingSync?.stop();sheetsMoveRecovery?.stop();sheetsExportRecovery?.stop();sheetsRuntime?.stop();
};

mafiaServer.listen(MAFIA_PORT, HOST, () => {
  systemHealthRuntime.listener('mafia-api',true);
  Log(`Mafia guild chat site listening at http://${HOST}:${MAFIA_PORT}`);
});

server.listen(PORT, HOST, () => {
  systemHealthRuntime.listener('guildsync-api',true);
  void initializeOptionalDiagnosticsAdmin({
   create:()=>{
    // Keep failure and connection timeouts off the primary application pool.
    const db=systemLogPersistence.database;
    if(!db)throw Error('Diagnostics database is unavailable.');
    return createSystemDiagnosticsAdmin({configurationService,logger:getSystemLogger(),store:systemLogPersistence.store,healthRuntime:systemHealthRuntime,
     db,root:__dirname,onApplied:payload=>io.to('GuildSyncDiscordBot').emit('guildsync:system-diagnostics-settings',payload)});
   },
   onUnavailable:()=>Log.warn('System Diagnostics Settings are unavailable; GuildSync is continuing with core services.')
  }).then(admin=>{systemDiagnosticsAdmin=admin;});
  Log(`GuildSync auth server listening at http://${HOST}:${PORT}`);
  Log(`Discord redirect URI: ${DISCORD_REDIRECT_URI}`);
  Log(`Current GuildSync client version: ${CURRENT_GUILDSYNC_CLIENT_VERSION}`);
});


// The fundraising report mixes the two workbooks with the banking and trader
// tables. Every writer of those data sets says so here, so an open panel refetches
// on its own instead of waiting for a Refresh click.
const fundraisingUpdates = createFundraisingUpdates(io);
function broadcastFundraisingUpdate(reason) { return fundraisingUpdates.broadcast(reason); }

async function broadcastBankingDataUpdate() {
  try {
    await releaseExpiredDepositMailCheckouts(applicationDB);
    const bonusSettings = await getRaffleBonusSettings(applicationDB);
    const bonusVersions = await getRaffleBonusVersions(applicationDB);
    const [entries, refreshDate, bonusRaffles] = await Promise.all([
      getBankingDataJSON(applicationDB, bonusVersions),
      getBankingDataDate(applicationDB),
      getRaffleBonusChoices(applicationDB, bonusVersions)
    ]);

    io.to('GuildSyncClient').emit('guildsync:banking-data-updated', {
      ok: true,
      message: 'Banking data updated.',
      entries,
      bonusSettings,
      bonusRaffles,
      entries_returned: entries.length,
      last_refresh: refreshDate?.value || null,
      at: new Date().toLocaleString()
    });
    // Raffle revenue comes straight from these banking rows.
    broadcastFundraisingUpdate('banking');

    // Wake only the authenticated bot room; it checks the purchase revision before posting.
    io.to('GuildSyncDiscordBot').emit('guildsync:raffle-purchases-updated');
    Log(`Broadcast banking data update to GuildSync clients. Entries: ${entries.length}`);
  } catch (error) {
    Log.error('Failed to broadcast banking data update:', error);
  }
}

function broadcastDepositMailAvailability(released) {
  const count = Number(released) || 0;
  if (count <= 0) return;

  io.to('GuildSyncClient').emit('guildsync:deposit-mail-availability-changed', {
    ok: true,
    released: count,
    message: `${count} deposit mail batch${count === 1 ? '' : 'es'} became available again.`,
    at: new Date().toLocaleString()
  });
  Log(`Deposit mail sweep released ${count} expired checkout${count === 1 ? '' : 's'}.`);
}

function emitDiscordRefreshStatus(message) {
  io.to('GuildSyncClient').emit('guildsync:discord-refresh-status', {
    ok: true,
    message,
    at: new Date().toLocaleString()
  });
}



function collectGuildSyncApplicationRecords(payload = {}) {
  const rawRecords = [];

  if (Array.isArray(payload.records)) {
    rawRecords.push(...payload.records);
  } else if (Array.isArray(payload.applications)) {
    rawRecords.push(...payload.applications);
  } else if (payload.record && typeof payload.record === 'object') {
    rawRecords.push(payload.record);
  } else if (payload && typeof payload === 'object') {
    rawRecords.push(payload);
  }

  return rawRecords.filter(record => record && typeof record === 'object');
}

function buildGuildSyncApplicationDiscordMessage(record = {}) {
  const timestamp = Math.floor(Number(record.application_timestamp || record.capturedAt || Math.floor(Date.now() / 1000)));
  const officer = String(record.officer_processing || record.officerAccount || 'Unknown officer').trim() || 'Unknown officer';
  const action = String(record.application_action || record.action || 'processed').trim() || 'processed';
  const applicant = String(record.applicant_account || record.applicantAccount || 'Unknown applicant').trim() || 'Unknown applicant';
  const applicationText = String(record.application_text || record.applicationText || '_No application text captured._').trim() || '_No application text captured._';
  const declineMessage = String(record.decline_message || record.declineMessage || '').trim();
  const blacklistMessage = String(record.blacklist_message || record.blacklistMessage || '').trim();

  const lines = [
    `📝 <t:${timestamp}:F>`,
    `**${officer}** ${action} an application from **${applicant}**.`,
    '',
    '**Application text:**',
    '```',
    applicationText.slice(0, 1500),
    '```'
  ];

  if (declineMessage) {
    lines.push('', '**Decline message:**', '```', declineMessage.slice(0, 1000), '```');
  }

  if (blacklistMessage) {
    lines.push('', '**Blacklist message:**', '```', blacklistMessage.slice(0, 1000), '```');
  }

  return lines.join('\n');
}

async function broadcastPendingGuildSyncApplications() {
  const pending = await getPendingGuildSyncApplicationBroadcasts(applicationDB);

  if (!pending.length) {
    return { sent: 0, failed: 0 };
  }

  const botSocket = discordBotSocketId ? io.sockets.sockets.get(discordBotSocketId) : null;

  if (!botSocket?.connected) {
    discordBotConnected = false;
    discordBotSocketId = null;
    throw new Error('The GuildSync Discord bot is not connected. Applications were recorded but not broadcast.');
  }

  let sent = 0;
  let failed = 0;

  for (const record of pending) {
    const botResponse = await emitToSocketWithAck(
      botSocket,
      'guildsync:eso-guild-application-message',
      {
        source: 'guildsync-backend-server',
        applicantAccount: record.applicant_account,
        capturedAt: record.application_timestamp,
        officerAccount: record.officer_processing,
        action: record.application_action,
        applicationText: record.application_text,
        declineMessage: record.decline_message,
        blacklistMessage: record.blacklist_message,
        returningMember: await getReturningMemberHistory(applicationDB,record),
        message: buildGuildSyncApplicationDiscordMessage(record)
      },
      30000
    );

    if (botResponse?.ok) {
      await markGuildSyncApplicationRecordBroadcasted(applicationDB, record.applicant_account, record.application_timestamp);
      sent += 1;
    } else {
      failed += 1;
      Log.error(`ESO guild application Discord broadcast failed for ${record.applicant_account}: ${botResponse?.message || 'Unknown error'}`);
    }
  }

  return { sent, failed };
}

async function broadcastMemberLinksUpdate(existingLinks = null) {
  try {
    const links = Array.isArray(existingLinks) ? existingLinks : await getMemberLinks(applicationDB);

    io.to('GuildSyncClient').emit('guildsync:member-links-updated', {
      ok: true,
      message: 'Member links updated.',
      links,
      links_returned: links.length,
      at: new Date().toLocaleString()
    });

    Log(`Broadcast member link update to GuildSync clients. Links: ${links.length}`);
    await broadcastGuildVisibility();
  } catch (error) {
    Log.error('Failed to broadcast member link update:', error);
  }
}

async function broadcastRosterDataUpdate() {
  try {
    const [members, refreshDate] = await Promise.all([
      getRosterDataJSON(applicationDB).then(members=>discordReminders.decorate(members)),
      getRosterDataDate(applicationDB)
    ]);

    for (const id of io.sockets.adapter.rooms.get('GuildSyncClient') || []) {
      const client=io.sockets.sockets.get(id);
      if(!client)continue;
      const visibleMembers=await rosterNoteAccess.decorate(client,members);
      client.emit('guildsync:roster-data-updated', {
      ok: true,
      message: 'Roster data updated.',
      members:visibleMembers,
      members_returned: visibleMembers.length,
      last_refresh: refreshDate?.value || null,
      at: new Date().toLocaleString()
      });
    }

    await broadcastGuildVisibility();
    Log(`Broadcast roster data update to GuildSync clients. Members: ${members.length}`);
  } catch (error) {
    Log.error('Failed to broadcast roster data update:', error);
  }
}

async function broadcastDiscordMemberDataUpdate() {
  try {
    const [members, roles, refreshDate] = await Promise.all([
      getDiscordMemberDataJSON(applicationDB),
      getDiscordRoleDataJSON(applicationDB),
      getDiscordDataDate(applicationDB)
    ]);

    io.to('GuildSyncClient').emit('guildsync:discord-member-data-updated', {
      ok: true,
      message: 'Discord member data updated.',
      members,
      roles,
      members_returned: members.length,
      last_refresh: refreshDate?.value || null,
      at: new Date().toLocaleString()
    });

    await broadcastRosterDataUpdate();
    Log(`Broadcast Discord member data update to GuildSync clients. Members: ${members.length}`);
  } catch (error) {
    Log.error('Failed to broadcast Discord member data update:', error);
  }
}

function emitToSocketWithAck(targetSocket, eventName, payload = {}, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    if (!targetSocket?.connected) {
      reject(new Error('Target websocket is not connected.'));
      return;
    }

    const timeout = setTimeout(() => {
      reject(new Error(`${eventName} did not respond within ${timeoutMs}ms.`));
    }, timeoutMs);

    targetSocket.emit(eventName, payload, (response) => {
      clearTimeout(timeout);
      resolve(response);
    });
  });
}

function sendSocketResponse(socket, eventName, callback, response) {
  if (typeof callback === 'function') {
    callback(response);
    return;
  }

  socket.emit(eventName, response);
}


function buildGuildSyncUserFromDBUser(dbUser = {}) {
  return {
    discord_user_id: dbUser.discord_user_id,
    username: dbUser.username || '',
    global_name: dbUser.global_name || '',
    display_name: preferredUserName(dbUser),
    avatar: dbUser.avatar || '',
    avatar_url: discordAvatarURL(dbUser.discord_user_id, dbUser.avatar),
    email: dbUser.email || '',
    guild_member_name: dbUser.guild_member_name || '',
    role: dbUser.role || 'user'
  };
}

async function createGuildSyncJWT(guildSyncUser = {}) {
  const sessionId = randomUUID();
  await loginDB.execute('INSERT INTO guildsync_login_sessions (session_id, discord_user_id) VALUES (?, ?)',
    [sessionId, guildSyncUser.discord_user_id]);
  return jwt.sign(
    {
      sub: guildSyncUser.discord_user_id,
      username: guildSyncUser.username,
      global_name: guildSyncUser.global_name,
      display_name: guildSyncUser.display_name,
      avatar_url: guildSyncUser.avatar_url,
      role: guildSyncUser.role,
      jti: sessionId
    },
    GUILDSYNC_JWT_SECRET,
    {
      issuer: 'guildsync-auth-server',
      audience: 'guildsync-desktop'
    }
  );
}

async function verifyGuildSyncSession(token) {
  const claims = jwt.verify(token, GUILDSYNC_JWT_SECRET, {
    issuer: 'guildsync-auth-server', audience: 'guildsync-desktop'
  });
  const [rows] = claims.jti ? await loginDB.execute(
    `SELECT users.role FROM guildsync_login_sessions AS sessions
     JOIN guildsync_users AS users ON users.discord_user_id = sessions.discord_user_id
     WHERE sessions.session_id = ? AND sessions.discord_user_id = ? AND users.allowed = 1 LIMIT 1`,
    [claims.jti, claims.sub]) : await loginDB.execute('SELECT role, requested_at FROM guildsync_users WHERE discord_user_id = ? AND allowed = 1 LIMIT 1',[claims.sub]);
  // A recreated account must never revive an older legacy token. Persistent sessions use their session ID.
  const recreatedLegacyAccount = !claims.jti && rows.length &&
    (!Number.isFinite(claims.iat) || claims.iat * 1000 < Date.parse(rows[0].requested_at));
  if (!rows.length || recreatedLegacyAccount) {
    for (const socket of io.sockets.sockets.values()) {
      if(socket.guildSyncAuthType==='voice-mute')continue;
      if (claims.jti ? socket.guildSyncSessionId === claims.jti : (socket.guildSyncActorId || socket.guildSyncUser?.discord_user_id) === claims.sub) socket.disconnect(true);
    }
    throw new Error('Session was logged out.');
  }
  claims.actual_role = rows[0].role || 'viewer';
  const effective = await userSwitches.resolve(claims);
  effective.role = roleViews.effective(roleViewSessionKey(effective),effective.actual_role);
  return effective;
}

function getBearerToken(req) {
  const authorization = String(req.headers.authorization || '').trim();
  if (!authorization.toLowerCase().startsWith('bearer ')) {
    return '';
  }
  return authorization.slice(7).trim();
}

const SYSTEM_ADMIN_REQUIRED = 'System administrator access is required to view system diagnostics.';

// Clients hide the diagnostics destinations unless this account may use them. The
// value is advisory only: every request and live subscription re-runs the check.
const systemAdminCapability = claims => systemAdminAccess.capability(claims, roleViewSessionKey(claims || {}));

async function authorizeSystemAdminSocket(socket) {
  const deny = message => Object.assign(Error(message || SYSTEM_ADMIN_REQUIRED), { status: 403 });
  if (!socket.guildSyncAuthenticated || socket.guildSyncAuthType !== 'GuildSync user' || !socket.guildSyncUser?.discord_user_id) throw deny();
  if (socket.guildSyncUser.user_switch?.active) throw deny('System diagnostics are unavailable while another account is in use.');
  let claims;
  try { claims = await verifyGuildSyncSession(socket.guildSyncToken); }
  catch { throw deny('System administrator access could not be verified.'); }
  return systemAdminAccess.authorize({ userId: socket.guildSyncUser.discord_user_id, claims, roleViewId: socket.guildSyncRoleViewId, switched: Boolean(claims.user_switch?.active) });
}

async function requireSystemAdminUser(req, res, next) {
  const token = getBearerToken(req);
  if (!token) return res.status(401).json({ ok: false, message: 'You must be logged in to view system diagnostics.' });
  let claims;
  try { claims = await verifyGuildSyncSession(token); }
  catch { return res.status(401).json({ ok: false, message: 'Invalid or expired GuildSync session.' }); }
  try {
    await systemAdminAccess.authorize({ userId: claims.sub, claims, roleViewId: roleViewSessionKey(claims), switched: Boolean(claims.user_switch?.active) });
  } catch (error) {
    return res.status(403).json({ ok: false, message: error.message || SYSTEM_ADMIN_REQUIRED });
  }
  req.guildSyncUser = claims;
  return next();
}

async function requireGuildSyncWebUser(req, res, next) {
  try {
    const token = getBearerToken(req);
    if (!token) {
      return res.status(401).json({ ok: false, message: 'You must be logged in to upload SavedVariables files.' });
    }

    const claims = await verifyGuildSyncSession(token);

    req.guildSyncUser = claims;
    if (!canIngestGuildSyncRole(claims.role)) {
      return res.status(403).json({ok:false,message:'Approved GuildSync access is required to upload SavedVariables files.'});
    }
    return next();
  } catch {
    return res.status(401).json({ ok: false, message: 'Invalid or expired GuildSync session.' });
  }
}

function renderWebAuthResultPage(result = {}) {
  const safePayload = JSON.stringify({
    ok: result.ok === true,
    token: result.token || '',
    user: result.user || null,
    message: result.message || ''
  }).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>GuildSync Login</title>
</head>
<body>
  <script>
    const result = ${safePayload};
    if (result.ok && result.token) {
      const session = {
        logged_in: true,
        allowed: true,
        token: result.token,
        user: result.user,
        discord_user_id: result.user?.discord_user_id || '',
        username: result.user?.username || '',
        global_name: result.user?.global_name || '',
        display_name: result.user?.display_name || result.user?.global_name || result.user?.username || '',
        avatar_url: result.user?.avatar_url || '',
        role: result.user?.role || 'user',
        status_message: result.message || 'Logged in.'
      };
      localStorage.setItem('guildsync-web-session', JSON.stringify(session));
      localStorage.setItem('guildsync-web-token', result.token);
      window.location.replace('/');
    } else {
      document.body.innerHTML = '<main style="font-family: sans-serif; max-width: 720px; margin: 4rem auto; line-height: 1.5;"><h1>GuildSync Login</h1><p>'
        + (result.message || 'Login failed.')
        + '</p><p><a href="/">Return to GuildSync</a></p></main>';
    }
  </script>
</body>
</html>`;
}

async function exchangeCodeWithDiscord(code, redirectURI) {
  const body = new URLSearchParams({
    client_id: DISCORD_CLIENT_ID,
    client_secret: DISCORD_CLIENT_SECRET,
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectURI
  });

  const response = await fetch('https://discord.com/api/v10/oauth2/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body
  });

  const text = await response.text();

  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Discord token endpoint returned invalid JSON: ${text}`);
  }

  if (!response.ok) {
    throw new Error(`Discord token exchange failed: ${JSON.stringify(json)}`);
  }

  if (!json.access_token) {
    throw new Error('Discord did not return an access token.');
  }

  return json;
}

async function fetchDiscordUser(accessToken) {
  const response = await fetch('https://discord.com/api/v10/users/@me', {
    headers: {
      Authorization: `Bearer ${accessToken}`
    }
  });

  const text = await response.text();

  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Discord user endpoint returned invalid JSON: ${text}`);
  }

  if (!response.ok) {
    throw new Error(`Discord user lookup failed: ${JSON.stringify(json)}`);
  }

  return json;
}

function toGuildSyncUser(discordUser, allowedUser) {
  return {
    discord_user_id: discordUser.id,
    username: discordUser.username,
    global_name: discordUser.global_name,
    avatar: discordUser.avatar || '',
    avatar_url: discordAvatarURL(discordUser.id, discordUser.avatar),
    email: allowedUser ? allowedUser.email || '' : discordUser.email || '',
    guild_member_name: allowedUser?.guild_member_name || '',
    role: allowedUser?.role || 'user'
  };
}

function discordAvatarURL(discordUserID, avatarHash) {
  const userID = String(discordUserID || '').trim();
  const avatar = String(avatarHash || '').trim();

  if (!userID || !avatar) {
    return '';
  }

  if (avatar.startsWith('http://') || avatar.startsWith('https://')) {
    return avatar;
  }

  const extension = avatar.startsWith('a_') ? 'gif' : 'png';

  return `https://cdn.discordapp.com/avatars/${encodeURIComponent(userID)}/${encodeURIComponent(avatar)}.${extension}?size=128`;
}

function preferredUserName(user) {
  const guild_member_name = String(user.guild_member_name || '').trim();
  if (guild_member_name) {
    return guild_member_name;
  }

  const global_name = String(user.global_name || '').trim();
  if (global_name) {
    return global_name;
  }

  const username = String(user.username || '').trim();
  if (username) {
    return username;
  }

  return 'Unknown User';
}

function normalizeClientPlatform(value) {
  const platform = String(value || '').trim().toLowerCase();

  if (platform.includes('mac') || platform.includes('darwin') || platform.includes('osx')) {
    return 'macos';
  }

  if (platform.includes('linux')) {
    return 'linux';
  }

  if (platform.includes('win')) {
    return 'windows';
  }

  return 'windows';
}

function getGuildSyncClientDownload(platform) {
  const normalizedPlatform = normalizeClientPlatform(platform);
  const fileName = findLatestGuildSyncClientDownloadFile(normalizedPlatform);

  if (!fileName) {
    return null;
  }

  const labelMap = {
    windows: 'Windows',
    macos: 'macOS',
    linux: 'Linux'
  };

  return {
    platform: normalizedPlatform,
    label: labelMap[normalizedPlatform] || 'Windows',
    version: CURRENT_GUILDSYNC_CLIENT_VERSION,
    file_name: fileName,
    url: buildPublicDownloadUrl(`/downloads/${fileName}`)
  };
}

function findLatestGuildSyncClientDownloadFile(platform) {
  const normalizedPlatform = normalizeClientPlatform(platform);
  const suffixes = { windows: 'Windows', macos: 'macOS', linux: 'Linux-x86_64' };
  const expected = `GuildSync-Setup-${CURRENT_GUILDSYNC_CLIENT_VERSION}-${suffixes[normalizedPlatform]}.zip`;
  try {
    const entries = fs.readdirSync(GUILDSYNC_DOWNLOADS_DIR, { withFileTypes: true });
    return entries.find(entry => entry.isFile() && entry.name === expected)?.name || null;
  } catch (error) {
    Log(`Download directory unavailable: ${error.message}`);
    return null;
  }
}

function compareVersionStrings(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  const length = Math.max(left.length, right.length);

  for (let i = 0; i < length; i += 1) {
    const leftPart = left[i] || 0;
    const rightPart = right[i] || 0;

    if (leftPart > rightPart) {
      return 1;
    }

    if (leftPart < rightPart) {
      return -1;
    }
  }

  return 0;
}

function buildPublicDownloadUrl(downloadPath) {
  const base = String(GUILDSYNC_WEB_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  const cleanPath = String(downloadPath || '').trim().replace(/^\/+/, '');

  if (!base) {
    return `/${cleanPath}`;
  }

  return `${base}/${cleanPath}`;
}

function isVersionLower(clientVersion, serverVersion) {
  const client = parseVersion(clientVersion);
  const server = parseVersion(serverVersion);

  for (let i = 0; i < Math.max(client.length, server.length); i += 1) {
    const clientPart = client[i] || 0;
    const serverPart = server[i] || 0;

    if (clientPart < serverPart) {
      return true;
    }

    if (clientPart > serverPart) {
      return false;
    }
  }

  return false;
}

function parseVersion(version) {
  return String(version || '')
    .trim()
    .replace(/^v/i, '')
    .split('.')
    .map((part) => {
      const match = part.match(/\d+/);
      return match ? Number(match[0]) : 0;
    });
}

function requiredEnv(name) {
  const value = process.env[name];

  if (!value) {
    getSystemLogger().emergency(new Error(`Missing required environment variable: ${name}`));
    Log('Copy .env.example to .env and fill in the values.');
    process.exit(1);
  }

  return value;
}

export {Log};
