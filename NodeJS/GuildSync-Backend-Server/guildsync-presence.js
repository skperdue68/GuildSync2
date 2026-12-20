// Tracks which approved people currently hold a websocket to GuildSync, and
// whether the client on each connection reports ESO running. Records are tied to
// a live socket, so a dropped connection or a sign-out (which disconnects the
// session's sockets) removes that person from the list immediately.
//
// One person may hold two connections (the desktop client and a browser tab), so
// the snapshot groups by Discord user id and reports the set of client types. Each
// connection also carries the GuildSync version its client sent, because two of a
// person's clients can be on different releases.

const TRACKED_AUTH_TYPE = 'GuildSync user';

export function normalizePresenceClientType(value) {
  const type = String(value || '').trim().toLowerCase();
  if (type === 'web') return 'web';
  // The desktop client hands over 'wails'; unknown clients are desktop builds.
  return 'desktop';
}

export function normalizePresenceClientVersion(value) {
  // Older clients report no version, and a client that identifies itself only
  // after connecting has none at join time; the tooltip then shows the type alone
  // instead of an empty version.
  return String(value || '').trim().slice(0, 40);
}

export function isTrackedPresenceSocket(socket) {
  return Boolean(socket?.guildSyncAuthenticated)
    && socket.guildSyncAuthType === TRACKED_AUTH_TYPE
    && Boolean(socket.guildSyncUser?.discord_user_id);
}

export function createGuildSyncPresence() {
  const connections = new Map();

  function join(socket) {
    if (!isTrackedPresenceSocket(socket) || connections.has(socket.id)) {
      return false;
    }

    const user = socket.guildSyncUser;
    const userId = String(user.discord_user_id);

    connections.set(socket.id, {
      user_id: userId,
      name: String(user.display_name || user.username || userId),
      login: user.username ? `@${String(user.username)}` : '',
      client_type: normalizePresenceClientType(socket.guildSyncClientType),
      // An older client is held by the version gate until it reports, so the gate's
      // identity is the one source that always carries a version at join time.
      client_version: normalizePresenceClientVersion(socket.guildSyncClientIdentity?.version || socket.guildSyncClientVersion),
      eso_running: Boolean(socket.guildSyncEsoRunning)
    });

    return true;
  }

  function leave(socketId) {
    if (socketId === undefined || socketId === null) return false;
    return connections.delete(String(socketId));
  }

  function setEsoRunning(socketId, running, known = true) {
    const record = connections.get(String(socketId));
    if (!record) return false;

    const next = Boolean(running);
    if (record.eso_running === next && (record.eso_status_known !== false) === Boolean(known)) return false;

    record.eso_running = next;
    record.eso_status_known = Boolean(known);
    return true;
  }

  function setClientVersion(socketId, version) {
    const record = connections.get(String(socketId));
    if (!record) return false;

    const next = normalizePresenceClientVersion(version);
    if (!next || record.client_version === next) return false;

    record.client_version = next;
    return true;
  }

  function snapshot() {
    const people = new Map();

    for (const record of connections.values()) {
      const person = people.get(record.user_id);

      if (!person) {
        people.set(record.user_id, {
          user_id: record.user_id,
          name: record.name,
          login: record.login,
          eso_running: record.eso_running,
          clients: [{type: record.client_type, version: record.client_version}]
        });
        continue;
      }

      // A person counts as running ESO if either of their connections reports it.
      person.eso_running = person.eso_running || record.eso_running;

      // The version belongs to the connection, not the person: a desktop build and
      // a browser tab can sit on different releases, and the tooltip names both.
      const client = person.clients.find(entry => entry.type === record.client_type);
      if (!client) {
        person.clients.push({type: record.client_type, version: record.client_version});
      } else if (!client.version) {
        client.version = record.client_version;
      }
    }

    for (const person of people.values()) {
      // A browser cannot turn a desktop detector failure into confirmed closure.
      if ([...connections.values()].some(record => record.user_id === person.user_id
          && record.client_type === 'desktop' && record.eso_status_known === false)) {
        person.eso_status_known = false;
      }
      // Desktop first, so the pill order does not depend on which socket arrived first.
      person.clients.sort((left, right) => (
        Number(right.type === 'desktop') - Number(left.type === 'desktop') || left.type.localeCompare(right.type)
      ));
      person.client_types = person.clients.map(client => client.type);
    }

    const users = [...people.values()].sort((left, right) => (
      left.name.localeCompare(right.name) || left.user_id.localeCompare(right.user_id)
    ));

    return {
      users,
      total: users.length,
      eso_running: users.filter(user => user.eso_running).length
    };
  }

  return {
    join,
    leave,
    setEsoRunning,
    setClientVersion,
    snapshot,
    connections: () => connections.size
  };
}

export function registerGuildSyncPresenceSocket(socket, presence, { broadcast } = {}) {
  socket.on('guildsync:report-eso-status', payload => {
    if (!isTrackedPresenceSocket(socket)) return;
    if (presence.setEsoRunning(socket.id, Boolean(payload?.running), payload?.known !== false)) broadcast?.();
  });

  socket.on('guildsync:presence-request', () => {
    if (!isTrackedPresenceSocket(socket)) return;
    socket.emit('guildsync:presence', presence.snapshot());
  });

  // A client that identifies itself only after connecting (an older build) still
  // reaches the list with its version instead of the client type alone.
  socket.on('guildsync:client-version', payload => {
    if (!isTrackedPresenceSocket(socket)) return;
    if (presence.setClientVersion(socket.id, payload?.version)) broadcast?.();
  });
}
