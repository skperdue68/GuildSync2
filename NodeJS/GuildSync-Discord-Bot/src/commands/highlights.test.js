import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MessageFlags } from 'discord.js';
import { execute } from './highlights.js';
import { configureHighlightsAutomation } from '../community-highlights-automation.js';

const report = {
  highlights: [{
    id: 'discord-posts', title: 'Most Posts', unit: 'posts',
    rows: [{ name: 'Alice', value: 12 }]
  }]
};

const interactionFor = ({ isPublic = true, card = 'posts', value = report } = {}) => {
  const calls = { deferred: [], followUps: [], edits: [], deletes: 0 };
  const interaction = {
    guildId: 'guild',
    channelId: 'channel',
    options: {
      getBoolean: name => (name === 'public' ? isPublic : undefined),
      getString: name => (name === 'card' ? card : undefined)
    },
    deferReply: async options => calls.deferred.push(options),
    followUp: async payload => calls.followUps.push(payload),
    editReply: async payload => calls.edits.push(payload),
    deleteReply: async () => { calls.deletes += 1; }
  };
  const socket = {
    connected: true,
    timeout: () => ({ emit: (event, payload, callback) => callback(null, { ok: true, report: value }) })
  };
  return { interaction, socket, calls };
};

const withStateFile = async run => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'highlights-command-'));
  configureHighlightsAutomation({ env: { GUILDSYNC_HIGHLIGHTS_STATE_FILE: path.join(dir, 'state.json') } });
  try {
    await run();
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
};

test('a public card is sent as a follow-up so its attachment-backed embed renders', async () => {
  await withStateFile(async () => {
    const { interaction, socket, calls } = interactionFor();
    await execute(interaction, socket, () => {});
    assert.deepEqual(calls.deferred, [{}]);
    assert.equal(calls.followUps.length, 1);
    const [payload] = calls.followUps;
    assert.equal(payload.embeds[0].image.url, 'attachment://highlights-posts.jpg');
    assert.equal(payload.files[0].name, 'highlights-posts.jpg');
    assert.equal(payload.flags, undefined);
    assert.deepEqual(payload.allowedMentions, { parse: [] });
    // The deferred placeholder is removed rather than left behind above the card.
    assert.equal(calls.deletes, 1);
    assert.deepEqual(calls.edits, []);
  });
});

test('a private card keeps every follow-up ephemeral', async () => {
  await withStateFile(async () => {
    const { interaction, socket, calls } = interactionFor({ isPublic: false });
    await execute(interaction, socket, () => {});
    assert.deepEqual(calls.deferred, [{ flags: MessageFlags.Ephemeral }]);
    assert.equal(calls.followUps.length, 1);
    assert.equal(calls.followUps[0].flags, MessageFlags.Ephemeral);
    assert.equal(calls.deletes, 1);
  });
});

test('an empty report still answers through the deferred reply', async () => {
  const { interaction, socket, calls } = interactionFor({ card: '', value: { highlights: [] } });
  await execute(interaction, socket, () => {});
  assert.equal(calls.followUps.length, 0);
  assert.equal(calls.deletes, 0);
  assert.equal(calls.edits.length, 1);
  assert.match(calls.edits[0].content, /No community highlights are available yet/);
});
