import './profile-menu-web.css';

window.GUILDSYNC_WEB = true;

const SESSION_STORAGE_KEY = 'guildsync-web-session';

function readStoredSession() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_STORAGE_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function writeStoredSession(session) {
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session || {}));
}

function clearStoredSession() {
  localStorage.removeItem(SESSION_STORAGE_KEY);
}

function restoreSessionDuringOutage(token, stored) {
  let expiresAt = 0;
  let persistentSession = false;
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    expiresAt = Number(payload.exp) * 1000;
    persistentSession = Boolean(payload.jti && payload.sub && !payload.exp);
  } catch {
    // A malformed token cannot be restored.
  }
  if (expiresAt > Date.now() || persistentSession) {
    return { ...stored, token, logged_in: true, allowed: true,
      status_message: 'Reconnecting to GuildSync. Your login is saved.' };
  }
  clearStoredSession();
  localStorage.removeItem('guildsync-web-token');
  return { logged_in: false, allowed: false, status_message: 'Session expired. Please log in again.' };
}

export async function ShowMainWindow() { return true; }
export async function SaveWindowState() { return true; }
export async function MaximizeWindow() { return true; }
export async function MinimizeWindow() { return true; }
export async function CloseWindow() { return true; }

export async function StartDiscordLogin() {
  window.location.assign('/api/auth/discord/web-login');
  return true;
}

export async function GetGuildSyncSession() {
  const stored = readStoredSession();
  const token = stored.token || localStorage.getItem('guildsync-web-token') || '';

  if (!token) {
    return {
      logged_in: false,
      allowed: false,
      status_message: 'Not logged in.'
    };
  }

  let response;
  try {
    response = await fetch('/api/auth/session', {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });
  } catch (error) {
    // A server restart is a temporary connection failure, not a logout.
    return restoreSessionDuringOutage(token, stored);
  }

  if (response.status >= 500) {
    return restoreSessionDuringOutage(token, stored);
  }

  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok === false) {
    clearStoredSession();
    localStorage.removeItem('guildsync-web-token');
    return {
      logged_in: false,
      allowed: false,
      status_message: result.message || 'Session expired. Please log in again.'
    };
  }

  const session = {
    logged_in: true,
    allowed: true,
    token,
    guild_visibility: result.guild_visibility || null,
    user: result.user,
    discord_user_id: result.user?.discord_user_id || '',
    username: result.user?.username || '',
    global_name: result.user?.global_name || '',
    display_name: result.user?.display_name || result.user?.global_name || result.user?.username || '',
    avatar_url: result.user?.avatar_url || '',
    role: result.user?.role || 'user',
    status_message: 'Logged in.'
  };

  writeStoredSession(session);
  return session;
}

export async function LogoutGuildSync() {
  const token = readStoredSession().token || localStorage.getItem('guildsync-web-token');
  if (token) {
    const response = await fetch('/api/auth/logout', {
      method: 'POST', headers: { Authorization: `Bearer ${token}` }
    });
    if (!response.ok && response.status !== 401) {
      throw new Error('Could not log out on the server. Please try again.');
    }
  }
  clearStoredSession();
  localStorage.removeItem('guildsync-web-token');
  return {
    logged_in: false,
    allowed: false,
    status_message: 'Logged out.'
  };
}

export async function StartGuildSyncFileWatcher() {
  return GetGuildSyncFileWatcherStatus();
}

export async function StopGuildSyncFileWatcher() {
  return GetGuildSyncFileWatcherStatus();
}

export async function GetGuildSyncFileWatcherStatus() {
  // The web client has no SavedVariables watcher. The list mirrors every file
  // the desktop client watches so the profile menu can name them for web users,
  // and every entry is read-only because only the desktop client can watch them.
  const filePath = 'Desktop client only. Drop this file onto the GuildSync web window to upload it.';
  return {
    watching: false,
    read_only: true,
    directory: 'Web upload mode',
    files: [
      { key: 'banking', fileName: 'GuildSyncBanking.lua', enabled: true, filePath },
      { key: 'roster', fileName: 'GuildSyncRoster.lua', enabled: true, filePath },
      { key: 'applications', fileName: 'GuildSyncApplications.lua', enabled: true, filePath },
      { key: 'trader', fileName: 'GuildSyncTrader.lua', enabled: true, filePath },
      { key: 'chat', fileName: 'GuildSyncChat.lua', enabled: true, filePath },
      { key: 'discord_reminders', fileName: 'GuildSyncDiscordReminder.lua', enabled: true, filePath }
    ]
  };
}

export async function SetGuildSyncSavedVarsWatchFileEnabled() {
  return GetGuildSyncFileWatcherStatus();
}

// The folder is stored with the GuildSync account, so the web profile menu can set it
// for the desktop client even though the browser never reads local files.
export async function GetSavedVarsDirSetting() {
  return {
    savedVarsDir: '',
    defaultSavedVarsDir: '',
    legacySavedVarsDir: '',
    configured: false,
    readOnly: true
  };
}

export async function SetSavedVarsDirSetting() {
  return GetSavedVarsDirSetting();
}

export async function CollectGuildSyncBankingData() {
  throw new Error('File watching is not available in the web interface. Drag and drop GuildSync SavedVariables files onto the GuildSync web window.');
}

export async function CommitGuildSyncBankingData() {
  return { ok: true };
}

export async function CollectGuildSyncRosterData() {
  throw new Error('File watching is not available in the web interface. Drag and drop GuildSync SavedVariables files onto the GuildSync web window.');
}

export async function CommitGuildSyncRosterData() {
  return { ok: true };
}

export async function BrowserOpenURL(url) {
  if (url) {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  return true;
}

export async function GetESORunningStatus() {
  return {
    running: false,
    message: 'ESO process detection is only available in the desktop client.'
  };
}

export async function WriteDepositMailToGuildSyncBanking() {
  throw new Error('Deposit mail sending is disabled in the web client. Use the GuildSync desktop client for ESO mail queue writes.');
}

export async function CollectDepositMailAckFromGuildSyncBanking() {
  return { ok: true, acknowledgements: [], records: [] };
}

export async function CleanupDepositMailAckFromGuildSyncBanking() {
  return { ok: true };
}

export async function FlushPendingDepositMailAckCleanup() {
  return { ok: true };
}

export async function CollectGuildSyncApplicationsData() {
  throw new Error('File watching is not available in the web interface. Drag and drop GuildSyncApplications.lua onto the GuildSync web window.');
}

export async function CommitGuildSyncApplicationsData() {
  return { ok: true };
}
