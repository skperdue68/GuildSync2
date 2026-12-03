import {withHealth,reportHealth,healthFailure,healthSuccess} from './system-health-hooks.js';
import { createHash } from 'node:crypto';
import { PermissionFlagsBits } from 'discord.js';
import { requestCommunityHighlights, buildHighlightCards } from './community-highlights.js';
import {
  configureHighlightsAutomation, prepareHighlightsPost, highlightsState
} from './community-highlights-automation.js';
import {
  latestScheduleOccurrence, parseHighlightsSchedules, scheduleFingerprint
} from './community-highlights-schedules.js';

// One minute keeps a wall-clock time accurate without a busy loop. Failures wait
// longer, so an unavailable channel or backend does not fill the log every minute.
const CHECK_INTERVAL_MS = 60 * 1000;
const FAILURE_RETRY_MS = 15 * 60 * 1000;
// Retry an ambiguous message quickly, while Discord's nonce-deduplication window is
// still open. An unresolved message older than the window is stopped visibly instead
// of being resent blindly.
const PENDING_RETRY_MS = 30 * 1000;
const NONCE_RECOVERY_MS = 5 * 60 * 1000;
const NONCE_LENGTH = 25;

const enabled = value => ['true', '1', 'yes', 'on'].includes(String(value ?? '').toLowerCase());
const shortNameFor = (report, cardId) => buildHighlightCards(report).find(card => card.id === cardId)?.shortName || '';

// Discord caps a nonce at 25 characters and returns the existing message when the same
// author sends the same nonce with enforce_nonce inside its short deduplication window.
// A deterministic nonce makes a retry after a crash or a lost response safe.
function highlightMessageNonce(schedule, occurrence, index) {
  return createHash('sha256')
    .update([schedule?.id, scheduleFingerprint(schedule), occurrence?.key, index].join('|'))
    .digest('base64url').slice(0, NONCE_LENGTH);
}

// Every finished occurrence shares this shape, so a completed record can never keep a
// pending marker or a previous interruption flag.
const completeRecord = (schedule, occurrence, extra = {}) => ({
  key: occurrence.key, fingerprint: scheduleFingerprint(schedule), complete: true,
  pending: null, pendingAt: null, interrupted: false, ...extra
});

const hasPendingDelivery = (saved, occurrence) => saved?.key === occurrence.key && Number.isInteger(saved.pending);

// Mark a schedule as seen at its latest occurrence. A changed schedule (time, card,
// channel or enabled state) adopts the latest slot instead of posting a catch-up.
const advance = (state, schedule, occurrence = latestScheduleOccurrence(schedule)) => {
  if (!occurrence) return false;
  const saved = state.schedule(schedule.id);
  if (saved?.key === occurrence.key && saved?.fingerprint === scheduleFingerprint(schedule) && saved?.complete) return false;
  state.setSchedule(schedule.id, completeRecord(schedule, occurrence));
  return true;
};

// Admin-owned schedules replace the old single-channel digest. Nothing is posted
// unless the master switch is on and a schedule row is enabled. The worker always
// configures the shared movement runtime, even when scheduling is off, so manual
// public /highlights posts still get their baselines.
export function startCommunityHighlightsAnnouncements(client, socket, log = console.warn, env = process.env, {
  checkIntervalMs = CHECK_INTERVAL_MS, failureRetryMs = FAILURE_RETRY_MS
} = {}) {
  configureHighlightsAutomation({ env, log });
  const schedules = parseHighlightsSchedules(env.GUILDSYNC_HIGHLIGHTS_SCHEDULES);
  if (!enabled(env.GUILDSYNC_HIGHLIGHTS_ENABLED) || !schedules.length) {
    // Keep disabled schedules from catching up when automation is turned back on.
    if (schedules.length) {
      const state = highlightsState();
      void state.load().then(async () => {
        let changed = false;
        for (const schedule of schedules) if (advance(state, schedule)) changed = true;
        if (changed) await state.save();
      }).catch(error => log(`Community highlights state could not be advanced: ${error.message}`));
    }
    return async () => {};
  }

  const state = highlightsState();
  const retryAt = new Map();
  let stopped = false, running = false, started = false;

  const load = async () => {
    if (started) return;
    started = true;
    await state.load();
    let changed = false;
    for (const schedule of schedules) {
      const saved = state.schedule(schedule.id);
      if (saved?.fingerprint === scheduleFingerprint(schedule) && saved.key) {
        // A state file from before per-message progress has no complete marker; the
        // occurrence was already handled, so do not post it again.
        if (saved.complete === undefined) {
          state.setSchedule(schedule.id, { ...saved, complete: true, pending: null, pendingAt: null, interrupted: false });
          changed = true;
        }
        continue;
      }
      // A newly added or edited schedule starts with the latest occurrence, not a
      // catch-up post.
      if (advance(state, schedule)) changed = true;
    }
    if (changed) await state.save();
  };

  let reportPromise = null;
  const report = () => {
    if (!reportPromise) reportPromise = requestCommunityHighlights(socket).finally(() => { reportPromise = null; });
    return reportPromise;
  };

  const findChannel = async channelId => {
    const channel = await client.channels.fetch(channelId);
    if (!channel?.isTextBased() || typeof channel.send !== 'function'
      || (env.DISCORD_GUILD_ID && channel.guildId !== env.DISCORD_GUILD_ID)
      || !channel.permissionsFor(client.user)?.has([PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles])) {
      throw new Error('The scheduled channel must be a text channel in the configured server where the bot can post messages, embeds and files.');
    }
    return channel;
  };

  // Remaining messages that cannot be sent close the occurrence visibly. The state
  // file then says what happened, instead of hiding it or resending blindly.
  const interrupt = async (schedule, occurrence, reason, sent) => {
    log(`Community highlights schedule ${schedule.id} was marked interrupted: ${reason}`);
    state.setSchedule(schedule.id, completeRecord(schedule, occurrence, { interrupted: true, sent }));
    await state.save();
    return 'interrupted';
  };

  const post = async (schedule, occurrence, saved) => {
    const channel = await findChannel(schedule.channelId);
    const current = await report();
    const shortName = schedule.card === 'all' ? '' : shortNameFor(current, schedule.card);
    const missingCard = schedule.card !== 'all' && !shortName;
    const prepared = missingCard ? null : await prepareHighlightsPost(current, shortName, { channelId: schedule.channelId, public: true });
    if (!prepared?.messages.length) {
      const reason = missingCard ? `${schedule.card} is not in the current report` : `no records for ${schedule.card}`;
      if (hasPendingDelivery(saved, occurrence)) {
        return interrupt(schedule, occurrence, `${reason}, so its unresolved delivery cannot be finished.`, Number(saved.sent) || 0);
      }
      log(`Community highlights schedule ${schedule.id} skipped: ${reason}.`);
      return 'consumed';
    }
    const fingerprint = scheduleFingerprint(schedule);
    const sameOccurrence = saved?.key === occurrence.key;
    const sent = sameOccurrence ? Math.min(prepared.messages.length, Math.max(0, Number(saved.sent) || 0)) : 0;
    const pending = sameOccurrence && Number.isInteger(saved.pending) ? saved.pending : null;
    if (pending !== null) {
      const age = Date.now() - Number(saved.pendingAt || 0);
      if (!(age >= 0 && age <= NONCE_RECOVERY_MS)) {
        return interrupt(schedule, occurrence,
          `unresolved message ${pending + 1} of ${prepared.messages.length} is older than Discord's nonce-deduplication window, so it was not resent; review the channel and the state file before posting again.`,
          sent);
      }
    }
    const inFlight = patch => ({
      key: occurrence.key, fingerprint, complete: false, interrupted: false, ...patch
    });
    // Persist the intent before sending, then the completion after. A retry uses the
    // same nonce, so Discord returns the already-created message instead of posting a
    // second copy. A failed write stops before the network call.
    for (let index = pending ?? sent; index < prepared.messages.length; index++) {
      state.setSchedule(schedule.id, inFlight({ sent: index, pending: index, pendingAt: Date.now() }));
      await state.save();
      await withHealth('community-highlights',()=>channel.send({
        ...prepared.messages[index], allowedMentions: { parse: [] },
        nonce: highlightMessageNonce(schedule, occurrence, index), enforceNonce: true
      }));
      state.setSchedule(schedule.id, inFlight({ sent: index + 1, pending: null, pendingAt: null }));
      await state.save();
    }
    // Baseline cards and the completed occurrence share one final state write.
    await prepared.record({ save: false });
    state.setSchedule(schedule.id, completeRecord(schedule, occurrence, { sent: prepared.messages.length }));
    await state.save();
    return 'posted';
  };

  const tickOperation = async () => {
    if (stopped || running || !client.isReady() || !socket.connected) return;
    running = true;
    try {
      await load();
      const now = Date.now();
      let changed = false;
      for (const schedule of schedules) {
        const occurrence = latestScheduleOccurrence(schedule, now);
        if (!occurrence) continue;
        const saved = state.schedule(schedule.id);
        if (!schedule.enabled) {
          if (advance(state, schedule, occurrence)) changed = true;
          continue;
        }
        if (saved?.key === occurrence.key && saved.complete) continue;
        if ((retryAt.get(schedule.id) || 0) > now) continue;
        try {
          const result = await post(schedule, occurrence, saved);
          if (result === 'consumed') {
            state.setSchedule(schedule.id, completeRecord(schedule, occurrence, { sent: 0 }));
            changed = true;
          } else if (result === 'posted') {
            log(`Community highlights schedule ${schedule.id} posted to ${schedule.channelId}.`);
          }
          retryAt.delete(schedule.id);
        } catch (error) {
          const hasPending = Number.isInteger(state.schedule(schedule.id)?.pending);
          retryAt.set(schedule.id, Date.now() + (hasPending ? Math.min(failureRetryMs, PENDING_RETRY_MS) : failureRetryMs));
          healthFailure('community-highlights',error,{retry:true});log(`Community highlights schedule ${schedule.id} failed: ${error.message}`);
        }
      }
      if (changed) await state.save();
    } catch (error) {
      healthFailure('community-highlights',error);log(`Community highlights scheduling failed: ${error.message}`);
    } finally {
      running = false;
    }
  };

  const tick=()=>withHealth('community-highlights',tickOperation,{check:true,workCount:()=>0});
  const timer = setInterval(() => void tick(), checkIntervalMs);
  timer.unref();
  socket.on('connect', tick);
  void tick();
  return async () => {
    stopped = true;
    clearInterval(timer);
    socket.off('connect', tick);
  };
}
