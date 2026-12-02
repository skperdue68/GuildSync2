// The fundraising panel mixes two Google Sheets workbooks with the banking and
// trader tables. Whoever writes those rows calls this, so an open panel refetches
// what it is showing instead of waiting for someone to press Refresh.
export const FUNDRAISING_UPDATED_EVENT = 'guildsync:fundraising-updated';
export const FUNDRAISING_CLIENT_ROOM = 'GuildSyncClient';

export function createFundraisingUpdates(io) {
  return {
    // Returns false instead of throwing when the socket server is gone, so a
    // closing process can never fail a database write over a notification.
    broadcast(reason = '') {
      if (!io || typeof io.to !== 'function') return false;
      io.to(FUNDRAISING_CLIENT_ROOM).emit(FUNDRAISING_UPDATED_EVENT, {
        ok: true,
        reason: String(reason || ''),
        at: new Date().toISOString()
      });
      return true;
    }
  };
}
