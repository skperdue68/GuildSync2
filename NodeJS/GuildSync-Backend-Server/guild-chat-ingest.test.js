import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// The SavedVariables parsers live beside the database helpers, which read their
// connection settings from the environment at import time.
process.env.MARIADB_USER ||= 'test';
process.env.MARIADB_PASSWORD ||= 'test';

import {
  ensureGuildChatSchema,
  normalizeGuildChatSender,
  normalizeGuildChatText,
  guildChatMessageHash,
  ingestGuildChatMessages
} from './guild-chat-ingest.js';

function memoryDB() {
  const rows = [];
  const schema = [];
  const connection = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    async execute(sql, params = []) {
      if (sql.includes('SELECT id FROM guildsync_guild_chat_messages')) {
        const [hash, from, to] = params;
        const matches = rows
          .filter((row) => row.hash === hash && (params.length === 1 || row.timestamp >= from && row.timestamp <= to))
          .map((row) => ({ id: row.id }));
        return [matches];
      }

      if (sql.includes('INSERT INTO guildsync_guild_chat_messages')) {
        // The insert names one column per value; a missing placeholder is a SQL
        // error MariaDB rejects ("Column count doesn't match value count"), so
        // the fake database refuses it the same way instead of storing the row.
        const columnNames = sql.slice(sql.indexOf('(') + 1, sql.indexOf(')')).split(',').map((name) => name.trim()).filter(Boolean);
        assert.equal(columnNames.length, params.length, `INSERT names ${columnNames.length} columns but supplies ${params.length} values`);

        rows.push({
          id: rows.length + 1,
          hash: params[0],
          guild: params[1],
          channel: params[2],
          sender: params[3],
          text: params[4],
          timestamp: params[5],
          source: params[7],
          uploadedBy: params[8]
        });
        return [{ affectedRows: 1 }];
      }

      return [{}];
    }
  };

  return {
    rows,
    schema,
    async query(sql) {
      schema.push(sql);
    },
    // The column probe runs before the table can be altered; reporting the
    // column missing exercises the migration on every test run.
    async execute() {
      return [[{present: 0}]];
    },
    async getConnection() {
      return connection;
    }
  };
}

test('guild chat normalization strips ESO color codes and link markup', () => {
  assert.equal(normalizeGuildChatSender('  @EvaInEFaye  '), '@evainefaye');
  assert.equal(
    normalizeGuildChatText('|cFFAA00Hello|r   Mafia,\r\n look at |H1:item:12345:0:0:0:0:0:0:0:0:0:0:0:0:0:0:0:0:0:0:0|h[Dreugh Wax]|h'),
    'Hello Mafia, look at [Dreugh Wax]'
  );
  assert.equal(
    normalizeGuildChatText('Icon link |H1:item:99:0:0:0:0:0:0:0:0:0:0:0:0:0:0:0:0:0:0:0|h|h here'),
    'Icon link here'
  );
});

test('guild chat hash ignores timestamp and reporter formatting', () => {
  const first = guildChatMessageHash({
    guild: '761817',
    sender: ' @EvaInEFaye ',
    text: '|c88CCFFHi|r  Lamb!'
  });
  const second = guildChatMessageHash({
    guild: '761817',
    sender: '@evainefaye',
    text: 'Hi Lamb!'
  });
  const otherGuild = guildChatMessageHash({ guild: '999', sender: '@evainefaye', text: 'Hi Lamb!' });
  const otherText = guildChatMessageHash({ guild: '761817', sender: '@evainefaye', text: 'Hi Lamb?' });

  assert.equal(first, second);
  assert.notEqual(first, otherGuild);
  assert.notEqual(first, otherText);
  assert.match(first, /^[0-9a-f]{64}$/);
});

test('guild chat ingestion dedupes reporters within 30 seconds but keeps a later repeat', async () => {
  const db = memoryDB();
  const payload = {
    guildId: '761817',
    uploadedBy: 'Eva',
    source: 'GuildSyncChat',
    entries: [
      { sender: '@TheLamb_Sauce', timestamp: 1795636949, text: 'Howdy Mafia!' },
      { sender: '@evainefaye', timestamp: 1795636954, text: '|c88CCFFHi|r Lamb!' }
    ]
  };

  const first = await ingestGuildChatMessages(db, payload);
  assert.equal(first.chat_messages_received, 2);
  assert.equal(first.chat_messages_inserted, 2);
  assert.equal(first.chat_messages_duplicates, 0);
  assert.equal(db.rows[0].uploadedBy, 'Eva', 'the submitting GuildSync user is recorded');
  assert.equal(db.rows[0].guild, '761817');
  assert.equal(db.rows[0].timestamp, 1795636949);
  assert.equal(db.rows[0].channel, 'guild', 'a report without a channel is guild chat');

  const secondReport = await ingestGuildChatMessages(db, {
    guildId: '761817',
    uploadedBy: 'Lamb',
    entries: [
      { sender: ' @THELAMB_SAUCE ', timestamp: 1795636961, text: 'Howdy  Mafia!' },
      { sender: '@evainefaye', timestamp: 1795636930, text: 'Hi Lamb!' }
    ]
  });
  assert.equal(secondReport.chat_messages_inserted, 0);
  assert.equal(secondReport.chat_messages_duplicates, 2, 'both messages were already reported inside the window');
  assert.equal(db.rows.length, 2, 'duplicate reports are not stored again');

  const laterRepeat = await ingestGuildChatMessages(db, {
    guildId: '761817',
    uploadedBy: 'Eva',
    entries: [{ sender: '@TheLamb_Sauce', timestamp: 1795636989, text: 'Howdy Mafia!' }]
  });
  assert.equal(laterRepeat.chat_messages_inserted, 1, 'a repeated message sent later is a new record');
  assert.equal(db.rows.length, 3);

  const invalid = await ingestGuildChatMessages(db, {
    guildId: '761817',
    uploadedBy: 'Eva',
    entries: [
      { sender: '', timestamp: 1795637000, text: 'missing sender' },
      { sender: '@Eva', timestamp: 0, text: 'missing timestamp' },
      { sender: '@Eva', timestamp: 1795637000, text: '   ' }
    ]
  });
  assert.equal(invalid.chat_messages_skipped, 3);
  assert.equal(invalid.chat_messages_inserted, 0);
  assert.equal(db.schema.length, 0, 'an upload never runs schema changes');
});

test('the chat insert supplies one value for every column', () => {
  // This insert broke in production with "Column count doesn't match value
  // count" because channel was added to the column list without a placeholder.
  const source = fs.readFileSync(new URL('./guild-chat-ingest.js', import.meta.url), 'utf8');
  const insertAt = source.indexOf('INSERT INTO guildsync_guild_chat_messages');
  const columnsEnd = source.indexOf(')', insertAt);
  const columnCount = source
    .slice(source.indexOf('(', insertAt) + 1, columnsEnd)
    .split(',')
    .filter((name) => name.trim()).length;

  const valuesAt = source.indexOf('VALUES', columnsEnd);
  const valuesEnd = source.indexOf('`', valuesAt);
  const valueCount = (source.slice(valuesAt, valuesEnd).match(/\?/g) || []).length;

  assert.ok(columnCount > 0 && valueCount > 0);
  assert.equal(valueCount, columnCount, `the insert names ${columnCount} columns but binds ${valueCount} values`);
  assert.ok(source.slice(insertAt, columnsEnd).includes('channel'), 'the officer chat column is stored');
});

test('the officer chat column is added at startup and a failure is loud', async () => {
  const db = memoryDB();
  const logs = [];

  await ensureGuildChatSchema(db, {log: (message) => logs.push(message)});

  assert.equal(db.schema.length, 2);
  assert.ok(db.schema[0].includes('CREATE TABLE IF NOT EXISTS guildsync_guild_chat_messages'));
  assert.ok(db.schema[0].includes("channel VARCHAR(16) NOT NULL DEFAULT 'guild'"));
  assert.ok(db.schema[1].includes('ADD COLUMN channel'));
  assert.deepEqual(logs, [], 'a successful migration is quiet');

  // The startup pass is once per database, not once per upload.
  await ensureGuildChatSchema(db, {log: (message) => logs.push(message)});
  assert.equal(db.schema.length, 2);

  // A duplicate column means the migration already ran on an existing table.
  const duplicate = {
    async query(sql) {
      if (sql.includes('ADD COLUMN')) throw Object.assign(new Error("Duplicate column name 'channel'"), {errno: 1060});
    }
  };
  await ensureGuildChatSchema(duplicate);

  const failing = {
    async query(sql) {
      if (sql.includes('ADD COLUMN')) {
        throw Object.assign(new Error('ALTER command denied to user'), {code: 'ER_TABLEACCESS_DENIED_ERROR'});
      }
    }
  };

  await assert.rejects(
    ensureGuildChatSchema(failing, {log: (message) => logs.push(message)}),
    /Guild chat schema migration failed: the officer chat column could not be added \[ER_TABLEACCESS_DENIED_ERROR\] \(ALTER command denied to user\)/
  );
  assert.ok(logs.some((message) => /officer chat column could not be added/.test(message)), 'the failure is logged, not swallowed');
});

test('officer chat is stored as officer chat and never deduped against guild chat', async () => {
  const db = memoryDB();

  const officer = await ingestGuildChatMessages(db, {
    guildId: '761817',
    uploadedBy: 'Eva',
    entries: [
      { sender: '@Officer', timestamp: 1795637000, text: 'Raid at 8', channel: 'officer' },
      { sender: '@Officer', timestamp: 1795637000, text: 'Raid at 8', channel: 'guild' },
      { sender: '@Officer', timestamp: 1795637001, text: 'Officer only', channel: 'OFFICER' },
      { sender: '@Officer', timestamp: 1795637002, text: 'Unknown channel', channel: 'whisper' }
    ]
  });

  assert.equal(officer.chat_messages_inserted, 4, 'a channel change is a different message');
  assert.deepEqual(db.rows.map(row => row.channel), ['officer', 'guild', 'officer', 'guild']);
  assert.notEqual(db.rows[0].hash, db.rows[1].hash, 'the hash includes the channel');
});

test('a dropped GuildSyncChat file parses every message and channel', async () => {
  const {parseGuildSyncChatSavedVarsLua} = await import('./guildsync-database-actions.js');

  // The shape ESO writes, including the older messages that carry guild instead
  // of channel and the newer ones that carry channel.
  const data = parseGuildSyncChatSavedVarsLua(`GuildSyncChat =
{
    ["Default"] =
    {
        ["@evainefaye"] =
        {
            ["$AccountWide"] =
            {
                ["NA Megaserver"] =
                {
                    ["version"] = 1,
                    ["debugChat"] = false,
                    ["messages"] =
                    {
                        [1] =
                        {
                            ["text"] = "first line",
                            ["timestamp"] = 1795650771,
                            ["sender"] = "@lesidhe",
                            ["guild"] = "alphabet_mafia",
                        },
                        [2] =
                        {
                            ["text"] = "Yall are being waay too talkative tonight :)",
                            ["timestamp"] = 1795652978,
                            ["sender"] = "@evainefaye",
                            ["channel"] = "officer",
                        },
                        [3] =
                        {
                            ["text"] = "Hi hello :3",
                            ["timestamp"] = 1795653002,
                            ["sender"] = "@RainStarlight",
                            ["channel"] = "guild",
                        },
                        [4] =
                        {
                            ["text"] = "",
                            ["timestamp"] = 1795653010,
                            ["sender"] = "@Vatrys",
                        },
                    },
                },
            },
        },
    },
}
`);

  assert.equal(data.account_names[0], '@evainefaye');
  assert.equal(data.entries_count, 3, 'an empty message is skipped');
  assert.deepEqual(data.entries.map((entry) => entry.channel), ['guild', 'officer', 'guild']);
  assert.deepEqual(data.entries.map((entry) => entry.timestamp), [1795650771, 1795652978, 1795653002]);
  assert.equal(data.entries[1].text, 'Yall are being waay too talkative tonight :)');
});

test('the reported 16 message GuildSyncChat file ingests with two officer messages', async () => {
  const {parseGuildSyncChatSavedVarsLua} = await import('./guildsync-database-actions.js');
  const db = memoryDB();

  const data = parseGuildSyncChatSavedVarsLua(`GuildSyncChat =
{
    ["Default"] =
    {
        ["@evainefaye"] =
        {
            ["$AccountWide"] =
            {
                ["NA Megaserver"] =
                {
                    ["version"] = 1,
                    ["debugChat"] = false,
                    ["messages"] =
                    {
                        [1] = { ["text"] = "now that i set my steam deck to default controls, every time i press (A) button, i risk opening some screen-filling web page...", ["timestamp"] = 1795650771, ["sender"] = "@lesidhe", ["guild"] = "alphabet_mafia" },
                        [2] = { ["text"] = "can you disable that function in the setting?", ["timestamp"] = 1795652137, ["sender"] = "@amyrain", ["guild"] = "alphabet_mafia" },
                        [3] = { ["text"] = "Yall are being waay too talkative tonight :) ", ["timestamp"] = 1795652978, ["sender"] = "@evainefaye", ["channel"] = "officer" },
                        [4] = { ["text"] = "Hi hello :3", ["timestamp"] = 1795653002, ["sender"] = "@RainStarlight", ["channel"] = "guild" },
                        [5] = { ["text"] = "Hey Rain :)", ["timestamp"] = 1795653006, ["sender"] = "@evainefaye", ["channel"] = "guild" },
                        [6] = { ["text"] = "awoooooooooo", ["timestamp"] = 1795653009, ["sender"] = "@Vatrys", ["channel"] = "guild" },
                        [7] = { ["text"] = "hey was busy reading up HoF trial for tonight :P", ["timestamp"] = 1795653019, ["sender"] = "@Merlin6990", ["channel"] = "guild" },
                        [8] = { ["text"] = "good evening mafia!", ["timestamp"] = 1795653024, ["sender"] = "@goatsoap", ["channel"] = "guild" },
                        [9] = { ["text"] = "Looks like we are down two dps for tonights beginner friendly trial its a good chaance to slide in there and put your name ont he roster :)", ["timestamp"] = 1795653062, ["sender"] = "@evainefaye", ["channel"] = "officer" },
                        [10] = { ["text"] = "dlc trial? if so i couldnt", ["timestamp"] = 1795653077, ["sender"] = "@Vatrys", ["channel"] = "guild" },
                        [11] = { ["text"] = "So I'm actually remote, I'm using Steam link to play", ["timestamp"] = 1795653089, ["sender"] = "@RainStarlight", ["channel"] = "guild" },
                        [12] = { ["text"] = "im looking forward to the trial tonight", ["timestamp"] = 1795653092, ["sender"] = "@amyrain", ["channel"] = "guild" },
                        [13] = { ["text"] = "I think we re in Halls of Fabrication tongiht.", ["timestamp"] = 1795653103, ["sender"] = "@evainefaye", ["channel"] = "guild" },
                        [14] = { ["text"] = "And I've got a little latency, but I promise to try to do a good trial job tonight :3", ["timestamp"] = 1795653123, ["sender"] = "@RainStarlight", ["channel"] = "guild" },
                        [15] = { ["text"] = "Which I think is considered base game these days,, I can't keep track", ["timestamp"] = 1795653135, ["sender"] = "@evainefaye", ["channel"] = "guild" },
                        [16] = { ["text"] = "brb", ["timestamp"] = 1795653139, ["sender"] = "@evainefaye", ["channel"] = "guild" },
                    },
                },
            },
        },
    },
}
`);

  assert.equal(data.entries_count, 16);

  const result = await ingestGuildChatMessages(db, {
    guildId: '761817',
    uploadedBy: 'evainefaye',
    source: 'web-drag-drop',
    entries: data.entries
  });

  assert.equal(result.chat_messages_received, 16);
  assert.equal(result.chat_messages_inserted, 16);
  assert.equal(result.chat_messages_skipped, 0);
  assert.equal(result.chat_messages_duplicates, 0);
  assert.equal(db.rows.length, 16);

  const officer = db.rows.filter((row) => row.channel === 'officer');
  assert.equal(officer.length, 2);
  assert.deepEqual(officer.map((row) => row.sender), ['@evainefaye', '@evainefaye']);
  assert.deepEqual(officer.map((row) => row.text), [
    'Yall are being waay too talkative tonight :)',
    'Looks like we are down two dps for tonights beginner friendly trial its a good chaance to slide in there and put your name ont he roster :)'
  ]);

  assert.equal(db.rows.filter((row) => row.channel === 'guild').length, 14);
  assert.equal(db.rows[0].sender, '@lesidhe', 'the oldest message is stored first');
  assert.equal(db.rows[15].text, 'brb');
});

test('a dropped reminder file parses its delivery results', async () => {
  const {parseGuildSyncDiscordReminderSavedVarsLua} = await import('./guildsync-database-actions.js');

  const data = parseGuildSyncDiscordReminderSavedVarsLua(`GuildSyncDiscordReminder =
{
    ["NA Megaserver"] =
    {
        ["@evainefaye"] =
        {
            ["$AccountWide"] =
            {
                ["mailAck"] =
                {
                    ["req-1"] =
                    {
                        ["requestId"] = "req-1",
                        ["batchId"] = "batch-1",
                        ["guildId"] = "761817",
                        ["sendingAccount"] = "@evainefaye",
                        ["worldName"] = "NA Megaserver",
                        ["status"] = "sent",
                        ["sentAt"] = 1795650771,
                    },
                    ["req-2"] =
                    {
                        ["requestId"] = "req-2",
                        ["batchId"] = "batch-1",
                        ["guildId"] = "761817",
                        ["sendingAccount"] = "@evainefaye",
                        ["worldName"] = "NA Megaserver",
                        ["status"] = "failed",
                        ["detail"] = "Mailbox full",
                    },
                },
            },
        },
    },
}
`);

  assert.equal(data.acks_count, 2);
  assert.deepEqual(data.acks.map((ack) => ack.status), ['sent', 'failed']);
  assert.equal(data.acks[0].sentAt, 1795650771);
  assert.equal(data.acks[1].detail, 'Mailbox full');
});

test('recorder session events deduplicate by stable identity without collapsing fast character switches', async () => {
 const db=memoryDB();const session=(sessionId,eventId,action,timestamp)=>({sender:'@Recorder',timestamp,text:'ignored supplied text',channel:'guild',kind:'recorder_session',sessionId,eventId,action});
 const events=[session('s1','s1-login','login',1000),session('s1','s1-logout','logout',1005),session('s2','s2-login','login',1006),session('s2','s2-logout','logout',1010)];
 const first=await ingestGuildChatMessages(db,{guildId:'761817',entries:events});
 assert.equal(first.chat_messages_inserted,4);
 assert.deepEqual(db.rows.map(row=>row.text),['logged in (chat recording started)','logged out (chat recording stopped)','logged in (chat recording started)','logged out (chat recording stopped)']);
 assert.ok(db.rows.every(row=>row.source==='GuildSyncChatSession'&&row.channel==='guild'));
 const repeat=await ingestGuildChatMessages(db,{guildId:'761817',entries:events.map(e=>({...e,timestamp:e.timestamp+500}))});
 assert.equal(repeat.chat_messages_duplicates,4,'the same saved event remains deduplicated after delayed replay');
 assert.equal(db.rows.length,4);
});
test('invalid recorder metadata is rejected and ordinary matching chat text remains a separate line', async()=>{
 const db=memoryDB();const base={sender:'@Recorder',timestamp:1000,text:'logged in (chat recording started)',channel:'guild',kind:'recorder_session',sessionId:'s',eventId:'s-login',action:'login'};
 const result=await ingestGuildChatMessages(db,{guildId:'761817',entries:[base,{...base,kind:undefined},{...base,eventId:''},{...base,action:'invalid'},{...base,sessionId:'x'.repeat(129)}]});
 assert.equal(result.chat_messages_inserted,2);assert.equal(result.chat_messages_skipped,3);assert.notEqual(db.rows[0].hash,db.rows[1].hash);
});


test('manual SavedVariables upload retains recorder identities just like the desktop collector',async()=>{
 const {parseGuildSyncChatSavedVarsLua}=await import('./guildsync-database-actions.js');
 const parsed=parseGuildSyncChatSavedVarsLua(`GuildSyncChat = { ["Default"] = { ["@Recorder"] = { ["$AccountWide"] = { ["NA Megaserver"] = { ["messages"] = { [1] = { ["sender"] = "@Recorder", ["timestamp"] = 1000, ["text"] = "logged in (chat recording started)", ["channel"] = "guild", ["kind"] = "recorder_session", ["action"] = "login", ["eventId"] = "s-login", ["sessionId"] = "s" } } } } } } }`);
 assert.equal(parsed.entries.length,1);assert.equal(parsed.entries[0].kind,'recorder_session');assert.equal(parsed.entries[0].eventId,'s-login');assert.equal(parsed.entries[0].sessionId,'s');
 const db=memoryDB();assert.equal((await ingestGuildChatMessages(db,{guildId:'761817',entries:parsed.entries})).chat_messages_inserted,1);assert.equal(db.rows[0].source,'GuildSyncChatSession');
});
