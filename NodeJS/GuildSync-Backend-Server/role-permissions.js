export const GUILDSYNC_ROLES = ['viewer', 'user', 'admin'];
export const canEditGuildSyncRole = role => role === 'user' || role === 'admin';
export const canIngestGuildSyncRole = role => GUILDSYNC_ROLES.includes(role);
// ESO/Discord links stay visible to every approved role; approving, unlinking
// and unblocking them is an administrator action.
export const canManageGuildSyncLinksRole = role => role === 'admin';

const adminEvents = new Set([
  'guildsync:request-system-health','guildsync:request-system-health-history',
  // System diagnostics are additionally restricted to configured system administrators
  // by each handler; keeping them out of the read allowlist denies ordinary viewers here.
  'guildsync:request-system-health-summary','guildsync:request-system-health-service',
  'guildsync:request-system-health-instances','guildsync:request-system-health-transitions',
  'guildsync:request-system-health-events','guildsync:subscribe-system-health','guildsync:unsubscribe-system-health',
  'guildsync:request-system-logs','guildsync:request-system-log','guildsync:request-system-log-statistics',
  'guildsync:request-system-log-series','guildsync:request-system-log-filters','guildsync:request-system-log-export',
  'guildsync:subscribe-system-logs','guildsync:unsubscribe-system-logs',
  'guildsync:request-users','guildsync:request-pending-users','guildsync:change-user',
  'guildsync:save-admin-configuration','guildsync:save-raffle-bonus-settings',
  'guildsync:request-sheets-export-queue','guildsync:sheets-export-queue-action',
  'guildsync:manual-link-member','guildsync:manual-unlink-member',
  'guildsync:accept-member-link-candidate','guildsync:unblock-member-auto-link'
]);
// Every approved account owns its own preferences, so a viewer can keep a SavedVariables
// folder ready for a later promotion without gaining any data-editing rights.
const selfServiceEvents = new Set([
  'guildsync:request-user-settings','guildsync:save-user-settings'
]);
const ingestionEvents = new Set([
  'guildsync:upload-savedvars-raw','guildsync:sending-banking-data','guildsync:sending-roster-data','guildsync:sending-trader-data',
  'guildsync:gsa-post-application','guildsync:eso-guild-application-message',
  'guildsync:run-member-auto-linking','guildsync:request-discord-data-refresh'
]);
export function canPerformGuildSyncEvent(role,event) {
  if (!GUILDSYNC_ROLES.includes(role)) return false;
  if (selfServiceEvents.has(event)) return true;
  if (event==='guildsync:voice-mute-access'||event==='guildsync:voice-mute-hotkey')return true;
  if (isReadOnlyGuildSyncEvent(event) || ingestionEvents.has(event)) return true;
  if (adminEvents.has(event)) return role === 'admin';
  return canEditGuildSyncRole(role);
}

// Explicit read allowlist: new operations are never implicitly available to viewers.
const readEvents = new Set([
  'guildsync:client-version',
  'guildsync:request-discord-data-date',
  'guildsync:request-discord-member-dataJSON',
  'guildsync:request-banking-data',
  'guildsync:request-roster-data',
  'guildsync:request-roster-member-notes',
  'guildsync:request-banking-history-matches',
  'guildsync:request-banking-history-records',
  'guildsync:request-application-history',
  'guildsync:request-roster-rank-history',
  'guildsync:request-roster-stream-history',
  'guildsync:request-discord-member-history',
  'guildsync:request-discord-member-history-events',
  'guildsync:request-community-statistics',
  'guildsync:request-associate-ticket-report',
  'guildsync:request-discord-rank-audit-report',
  'guildsync:request-member-links',
  'guildsync:membership-dm-preferences',
  'guildsync:request-member-link-options',
  'guildsync:request-admin-configuration',
  'guildsync:request-active-raffles',
  'guildsync:request-raffle-archives',
  // Presence is a read-only snapshot of who is connected, plus a client's own
  // ESO state; every approved role may take part.
  'guildsync:presence-request',
  'guildsync:report-eso-status'
]);
export const isReadOnlyGuildSyncEvent = event => readEvents.has(event);
