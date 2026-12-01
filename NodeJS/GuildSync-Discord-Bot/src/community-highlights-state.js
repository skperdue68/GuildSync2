import fs from 'node:fs/promises';
import path from 'node:path';

const emptyState = () => ({ version: 2, schedules: {}, baselines: {} });

// On Windows an antivirus scanner or the search indexer can hold a just-written file
// for a moment, so replacing it fails with a transient sharing error. Retrying briefly
// keeps a scheduled post from being skipped over a temporary lock.
const transient = new Set(['EPERM', 'EACCES', 'EBUSY']);
const replaceFile = async (from, to, rename) => {
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      if (attempt >= 5 || !transient.has(error.code)) throw error;
      await new Promise(resolve => setTimeout(resolve, 10 * 2 ** attempt));
    }
  }
};

// The baselines are keyed by channel and card, not by schedule, so two schedules that
// post the same card to the same channel share one "last shown" point. Schedule keys
// remember which occurrence went out and how many messages were delivered, so a
// restart can finish a partial digest without repeating its first messages.
export function createHighlightsState(filePath, { log = () => {}, rename = fs.rename } = {}) {
  let state = emptyState();
  let loaded;
  let writes = Promise.resolve();

  const load = async () => {
    if (loaded) return loaded;
    loaded = (async () => {
      try {
        const saved = JSON.parse(await fs.readFile(filePath, 'utf8'));
        if (saved && typeof saved === 'object') {
          state = {
            version: 2,
            schedules: saved.schedules && typeof saved.schedules === 'object' ? { ...saved.schedules } : {},
            baselines: saved.baselines && typeof saved.baselines === 'object' ? { ...saved.baselines } : {}
          };
        }
      } catch (error) {
        if (error.code !== 'ENOENT') log(`Community highlights state could not be read: ${error.message}`);
      }
      return state;
    })();
    return loaded;
  };

  const save = async () => {
    await load();
    const write = async () => {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(`${filePath}.tmp`, JSON.stringify(state, null, 2), 'utf8');
      await replaceFile(`${filePath}.tmp`, filePath, rename);
    };
    // Keep the write chain usable after a failure, but report the failure to the
    // caller. Sending a message without a durable delivery record is unsafe.
    writes = writes.then(write, write);
    return writes.catch(error => {
      log(`Community highlights state could not be saved: ${error.message}`);
      throw error;
    });
  };

  const baselineKey = (channelId, cardId) => `${channelId}|${cardId}`;

  return {
    load,
    save,
    baseline(channelId, cardId) {
      return state.baselines[baselineKey(channelId, cardId)] || null;
    },
    recordBaseline(channelId, cardId, { postedAt, periodKey, rows }) {
      state.baselines[baselineKey(channelId, cardId)] = {
        postedAt: Number(postedAt) || Date.now(),
        periodKey: String(periodKey || ''),
        rows: Array.isArray(rows) ? rows.map(row => ({ label: String(row.label ?? ''), value: String(row.value ?? '') })) : []
      };
    },
    schedule(id) {
      return state.schedules[id] || null;
    },
    setSchedule(id, value) {
      state.schedules[id] = { ...(state.schedules[id] || {}), ...value };
    }
  };
}
