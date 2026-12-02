# Community Highlights smoke test

A manual pass over scheduled highlight posts against a real bot and backend. Everything below is checked in three places: the bot console, the Discord test channel, and `data/community-highlights.json` (relative to the bot directory, or wherever `GUILDSYNC_HIGHLIGHTS_STATE_FILE` points).

**Timings to expect.** The first check runs immediately on start and on socket reconnect, then every 60 seconds. An unresolved message is retried after 30 seconds; anything unresolved for more than 5 minutes is stopped visibly. A normal failure waits 15 minutes.

**One behaviour to know before starting.** The worker adopts a newly added or edited schedule at its latest past slot *without posting*. Turning the master switch on, editing the time, or re-enabling a row therefore waits for the next real slot, so schedule the test slot 2 to 3 minutes ahead.

## Before you start

- [ ] Administrator Configuration: master switch **on**, movement **on**, one schedule row — test channel, card **all**, daily, time = **now + 3 minutes Eastern**.
- [ ] Note the schedule id that appears under `schedules` in the state file.
- [ ] Confirm the `GUILDSYNC_HIGHLIGHTS_*` values in the bot `.env` are irrelevant now: leave them `false` or absent and let the admin row drive everything.

## 1. Scheduling

- [ ] Save the row. Nothing posts immediately — that is correct, the slot is still in the future.
- [ ] Watch the state file: `complete: true` with `key` set to yesterday's slot.
- [ ] When the Eastern clock passes the scheduled time, within about a minute the channel gets the digest and the console logs `Community highlights schedule <id> posted to <channel id>.`
- [ ] State now reads `complete: true`, `sent` equal to the number of messages, `pending: null`, `interrupted: false`, and `key` is today's slot.
- [ ] Restart the bot. It must not re-post the same occurrence.

## 2. Partial-digest retry

Do this within the same day as step 1, so `key` is still today's slot.

- [ ] Stop the bot **process**. A config change alone does not re-read the file, because the state is cached per process.
- [ ] In the state file set the schedule to `"complete": false, "sent": 1, "pending": 1, "pendingAt": <now in epoch milliseconds>`, leaving `key` and `fingerprint` untouched.
- [ ] Start the bot. Within 30 seconds the remaining messages appear, the console logs `posted to`, and the state ends `complete: true, sent: <all>, pending: null`.
- [ ] In the channel: no duplicate of message 1, and the digest is complete. Both outcomes of the resumed message are fine — Discord returns the existing message if it had already been created, or creates it if it had not. What must never happen is a second copy.

## 3. Interrupted delivery

- [ ] Stop the bot again, and set `"complete": false, "sent": 1, "pending": 1, "pendingAt": <epoch milliseconds 6 minutes ago>`.
- [ ] Start the bot. Within about a minute: `Community highlights schedule <id> was marked interrupted: unresolved message 2 of <n> is older than Discord's nonce-deduplication window, so it was not resent; review the channel and the state file before posting again.`
- [ ] Nothing new appears in the channel, and the state reads `complete: true, interrupted: true` with `sent: 1`.
- [ ] Leave it alone for 15 minutes: it must stay stopped, not retry in a loop.

## 4. Quick extras

- [ ] **Admin authority:** put `GUILDSYNC_HIGHLIGHTS_ENABLED=true` and a schedule in the bot `.env`, keep the admin master switch off, and restart. Nothing posts and the admin panel shows the switch off.
- [ ] **Movement:** with movement on, post the same card twice. The second post shows `moved up N places` or `new entry`, plus `Movement since <timestamp>`.
- [ ] **Private reply:** run `/highlights` where only you see the reply. It shows no movement markers, and the next public post's markers are unchanged because a private reply never moves the baseline.
- [ ] **A failed save blocks the send:** stop the bot, `mkdir data/community-highlights.json.tmp`, set the schedule to `"complete": false, "sent": 0, "pending": null` on today's key, and start it. The console shows `Community highlights state could not be saved: …` then `schedule <id> failed: …`, and **no message is sent**. Remove the `.tmp` directory and restart to recover.

## Pass criteria

Scheduling fires once per slot with no catch-up posts on restart; a resumed digest completes without duplicate messages; an ambiguous delivery older than the nonce window is recorded as `interrupted` and reported in the log instead of being resent; and no send ever happens without a successful state write.

If any step differs, keep the console lines and the `schedules` block from the state file. Those two are enough to reconstruct what the worker saw.
