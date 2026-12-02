import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildHighlightCards, selectHighlightCards, chunkHighlightCards, highlightMessagePayloads,
  highlightAltText
} from './community-highlights.js';
import { createHighlightsState } from './community-highlights-state.js';
import { formatEasternStamp } from './community-highlights-schedules.js';

const botRoot = fileURLToPath(new URL('../', import.meta.url));
const stateFile = env => path.resolve(botRoot, env.GUILDSYNC_HIGHLIGHTS_STATE_FILE || 'data/community-highlights.json');

let settings = { movementEnabled: false, statePath: stateFile(process.env) };
const stores = new Map();

const enabled = value => ['true', '1', 'yes', 'on'].includes(String(value ?? '').toLowerCase());

// The worker and the /highlights command share this runtime, so a manual public post
// moves the same baseline the next scheduled post will compare against.
export function configureHighlightsAutomation({ env = process.env, movementEnabled, log } = {}) {
  const statePath = stateFile(env);
  settings = {
    movementEnabled: movementEnabled === undefined ? enabled(env.GUILDSYNC_HIGHLIGHTS_MOVEMENT_ENABLED) : Boolean(movementEnabled),
    statePath
  };
  if (!stores.has(statePath)) stores.set(statePath, createHighlightsState(statePath, { log }));
  return settings;
}

export function highlightsState() {
  if (!stores.has(settings.statePath)) stores.set(settings.statePath, createHighlightsState(settings.statePath));
  return stores.get(settings.statePath);
}

function markMovement(card, baseline) {
  const previous = new Map(baseline.rows.map((row, index) => [row.label, index]));
  for (const [index, row] of card.rows.entries()) {
    const before = previous.get(row.label);
    if (before === undefined) row.movement = { kind: 'new' };
    else if (before > index) row.movement = { kind: 'up', places: before - index };
    else if (before < index) row.movement = { kind: 'down', places: index - before };
  }
}

/**
 * Build the Discord payloads for a card or the whole digest and prepare the movement
 * baseline update. A private command reply never reads or writes a baseline because
 * nothing public was shown. Call `record()` only after every message was sent.
 */
export async function prepareHighlightsPost(report, shortName, { channelId, public: isPublic } = {}) {
  const state = highlightsState();
  await state.load();
  const cards = selectHighlightCards(buildHighlightCards(report), shortName);
  const postedAt = Date.now();

  if (isPublic && settings.movementEnabled) {
    for (const card of cards) {
      if (!card.numbered) continue;
      const baseline = state.baseline(channelId, card.id);
      if (!baseline || !Array.isArray(baseline.rows) || !baseline.rows.length
        || !(Number(baseline.postedAt) > 0) || baseline.periodKey !== card.periodKey) continue;
      markMovement(card, baseline);
      card.sinceLabel = formatEasternStamp(baseline.postedAt);
      card.alt = highlightAltText(card.title, card.subtitle, card.rows, card.sinceLabel);
    }
  }

  const messages = await highlightMessagePayloads(chunkHighlightCards(cards));

  return {
    messages,
    async record({ save = true } = {}) {
      if (!isPublic) return;
      for (const card of cards) {
        if (!card.numbered) continue;
        state.recordBaseline(channelId, card.id, {
          postedAt,
          periodKey: card.periodKey,
          rows: card.rows.map(row => ({ label: row.label, value: row.value }))
        });
      }
      // The scheduler passes save:false so its occurrence key and these baselines
      // share one write; a manual post saves them on their own.
      if (save) await state.save();
    }
  };
}
