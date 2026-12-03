import {withHealth,reportHealth,healthFailure,healthSuccess} from './system-health-hooks.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { sendRaffleAnnouncement } from './raffle-announcements.js';

export function parseArchiveChannels(value = '') {
  const ids = [...new Set(value.split(',').map(id => id.trim()).filter(Boolean))];
  if (ids.some(id => !/^\d+$/.test(id))) throw Error('Archive channel IDs must be comma-separated numeric IDs.');
  return ids;
}

export async function deliverArchives({ archives, channels, state, save, send }) {
  const errors = [];
  for (const archive of archives) {
    const content = archive.message || '**Raffle archive completed**\n' +
      '[' + archive.name + '](https://docs.google.com/spreadsheets/d/' + encodeURIComponent(archive.archiveId) + '/edit)\n' +
      'Both current raffle sheets have been reset and reloaded from the database. The current spreadsheet link is unchanged.';
    const pendingChannels=Object.entries(state).filter(([key,item])=>key.endsWith(':'+archive.archiveId)&&!item.sent).map(([key])=>key.slice(0,key.lastIndexOf(':')));
    for (const channel of new Set([...channels,...pendingChannels])) {
      const key = channel + ':' + archive.archiveId;
      if (state[key]?.sent) continue;
      try {
        const reconcile = Boolean(state[key]);
        if (!state[key]) {
          state[key] = { createdAt: Date.now() / 1000, content };
          await save(state);
        }
        const recordedContent=state[key].content || content;
        await send(channel, recordedContent, {
          id: createHash('sha256').update(key).digest('hex').slice(0, 24),
          createdAt: state[key].createdAt, reconcile, content:recordedContent
        });
        state[key].sent = true;
        try { await save(state); } catch (error) { state[key].sent = false; throw error; }
      } catch (error) { errors.push(error); }
    }
  }
  if (errors.length) throw Error(errors.map(error => error.message).join('; '));
}

export function startArchiveAnnouncements(client, socket, log, env = process.env) {
  let channels;
  try { channels = parseArchiveChannels(env.GUILDSYNC_RAFFLE_ARCHIVE_CHANNEL_IDS); }
  catch (error) { log(error.message); return; }
  if (!channels.length || String(env.GUILDSYNC_RAFFLE_ARCHIVE_ANNOUNCEMENTS_ENABLED || 'true').toLowerCase()==='false') return;
  const statePath = path.resolve(fileURLToPath(new URL('../', import.meta.url)),
    env.GUILDSYNC_RAFFLE_ARCHIVE_STATE_FILE || 'data/raffle-archive-announcements.json');
  let running = false,stopped=false;const drain=[];
  const tickOperation = async () => {
    if (stopped || running || !client.isReady() || !socket.connected) return;
    running = true;
    try {
      const result = await new Promise((resolve, reject) => {
        socket.timeout(30000).emit('guildsync:request-raffle-archives', {}, (error, result) =>
          error ? reject(error) : resolve(result));
      });
      if (!result?.ok || !Array.isArray(result.archives)) throw Error('Could not load completed raffle archives.');
      let state;
      try { state = JSON.parse(await fs.readFile(statePath, 'utf8')); }
      catch (error) { if (error.code !== 'ENOENT') throw error; state = {}; }
      if (!state || Array.isArray(state) || typeof state !== 'object') throw Error('Invalid archive delivery state.');
      await deliverArchives({ archives: result.archives, channels, state,
        save: async value => {
          await fs.mkdir(path.dirname(statePath), { recursive: true });
          await fs.writeFile(statePath + '.tmp', JSON.stringify(value), 'utf8');
          await fs.rename(statePath + '.tmp', statePath);
        },
        send: (channel, content, delivery) => sendRaffleAnnouncement(client, channel, env.DISCORD_GUILD_ID, null, {...delivery,healthComponent:'archive-announcements'})
      });
    } catch (error) { healthFailure('archive-announcements',error);log('Archive announcement failed: ' + error.message); }
    finally { running = false;for(const resolve of drain.splice(0))resolve(); }
  };
  const tick=()=>withHealth('archive-announcements',tickOperation,{check:true,workCount:()=>0});
  const timer = setInterval(tick, 60000); timer.unref();
  socket.on('connect', tick); void tick();
  return async () => { stopped=true;clearInterval(timer); socket.off('connect', tick);if(running)await new Promise(resolve=>drain.push(resolve)); };
}
