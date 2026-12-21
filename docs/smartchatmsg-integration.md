# SmartChatMsg integration: publication and safe distribution

The published, versioned database catalog is the authority for shared guild messages. Explicitly designated officers/admins publish updates through the step 5 review/confirmation flow; local user edits do not automatically become publications. Each user's enabled/disabled choices will remain local, including when published content changes. Manual Apply and optional automatic distribution use the same verified local merge/write path. Automatic distribution never uploads subscriber changes.

## Step 3 behavior

Integration defaults off. Admin > Configuration > SmartChatMsg integration controls the server opt-in. Backend startup settings `GUILDSYNC_SMARTCHATMSG_API_URL` and `GUILDSYNC_SMARTCHATMSG_SERVICE_TOKEN` configure server-to-server access; the service token never goes to a browser or desktop client. Restart the backend after changing those connection settings.

GuildSync checks its existing `eso_guild_id` database binding. This is the numeric ESO guild ID as a decimal string, not a Discord ID or a player's guild slot. Missing binding, inaccessible database, unavailable API, wrong-guild authorization, disabled integration, or an unprotected legacy API leave access unavailable. SmartChatMsg-Web PRs #75, #76 and #77 supply the prerequisite protected API and versioned publication behavior; GuildSync can merge independently while disabled.

The availability check uses HEAD requests, first requiring an unauthenticated Bearer challenge and then a successful authorized response (or authorized JSON 404 for an empty catalog). It does not retrieve message definitions. Requests time out and do not follow redirects. HTTPS is required except for loopback development. Remote checks are shared and cached briefly.

User Settings shows integration status in both clients. Only a desktop with confirmed capability offers **Allow SmartChatMsg file access on this desktop**. This local opt-in defaults off and is saved by user ID and ESO guild ID in the OS configuration folder, `GuildSync/smartchatmsg-access.json`. This is a GuildSync preference file, not ESO SavedVariables. Losing capability preserves the preference but stops granting access.

Native Go code independently verifies capability using the saved GuildSync session; passing a boolean from JavaScript cannot grant it. Capability expires after 15 seconds; CHECK AVAILABILITY checks again. Logout, disconnect, account switching, and configuration changes cancel pending requests. Viewing another user's account cannot grant access. Every future native file operation must refresh capability and check the native gate immediately before use.

## Step 4: read-only local preview

In desktop User Settings, select CHECK AVAILABILITY, opt in to file access, then select PREVIEW LOCAL DATA. If the file contains several ESO accounts, choosing an account loads its preview immediately. The choice survives status redraws. Preview freshly checks availability and file permission, including after the short UI lease expires. The web client displays status but cannot read files. The only permitted target is `SmartChatMsg.lua` in the configured ESO SavedVariables folder; callers cannot supply arbitrary paths. No SmartChatMsg watcher is registered.

Each preview freshly verifies backend capability and the saved, per-user/per-guild opt-in before accessing the file. The reader accepts a regular file up to 8 MiB, rejects symlinks and detected concurrent changes, and parses serialized values without executing Lua. Limits on depth, node count and definition counts bound resource use. Lua decimal string escapes and UTF-8 are handled; unsupported/malformed input fails safely rather than being rewritten. Numeric guild IDs remain exact decimal strings, including values beyond JavaScript's safe integer range.

Guild selection requires a unique matching numeric `guildRoster[].guildId`, plus a consistent guild name and local slot. A guild name or slot alone cannot establish the backend guild. The preview includes only that account's matching command settings and messages. Conflicting slot/name/ID evidence fails rather than mixing guilds. Older files without saved guild IDs require an updated add-on and a new ESO save; no ID is guessed.

Shared definitions retain command/message IDs and message order. `localChoices` separately retains command and guild enabled/paused flags, scheduled-sending state, schedule/reminder enabled/paused flags, and message enabled/paused flags. Explicit false remains false; null/absent means not explicitly set and is not converted into a user preference. Unrelated account data, other guild messages, usage counts and cooldowns are excluded. The structured preview shows the extracted definitions and separate local flags; no local definition is treated as a published database revision.

Completed previews are memory-only and may remain visible when the short access lease expires, but expiry cancels access and unfinished reads. Closing Settings, changing accounts, disconnecting, or a configuration change clears preview data. Every preview checks capability again; viewing previously read data grants no ongoing file access.

**Nothing is uploaded, automatically published, watched, synchronized or written to SavedVariables in step 4.** ESO can be running for this read-only preview. Existing server-library workflows and other file watchers are unchanged. The publication and distribution workflows below are separate explicit opt-ins. Distribution must preserve existing users' local choices, enable genuinely new commands/messages by default, and defer every SavedVariables write until ESO is closed.


## Step 5: explicit designated-officer/admin publishing

Publishing starts disabled for everyone. In **Admin > Administrator Configuration > SmartChatMsg integration**, enter the designated officers/admins' Discord account IDs in **Designated officer/admin Discord IDs** (`GUILDSYNC_SMARTCHATMSG_PUBLISHER_IDS`). The default is empty, including for administrators. Each designated account must currently have approved User or Admin access and be using its own account; Viewer access and switched/preview accounts cannot publish. Designation is an administrator decision, not inferred from Discord names. Removing designation or disabling integration invalidates pending authorization.

The companion SmartChatMsg-Web publication-protocol change must also be deployed after PRs75–77. Authorized guild command responses must advertise `X-SmartChatMsg-Publication-Version: 1`; GuildSync refuses to prepare or publish against older endpoints. This also protects the first publication into an empty catalog. Service credentials stay backend-only.

A designated publisher uses desktop **User Settings > SmartChatMsg integration**:

1. Check availability, opt in, and **PREVIEW LOCAL DATA**. Select the correct ESO account if prompted.
2. Expand the commands you intend to update, select **Include this command definition in publication**, then select **REVIEW FOR PUBLICATION**. No commands are selected automatically. Only the scoped shared definitions are sent to GuildSync; enabled/disabled/paused choices, usage and cooldowns are stripped before transmission. No whole SavedVariables file or other guild/account definitions are uploaded.
3. Review the current database definition and proposed replacement, including added/changed/removed messages for every command. Commands absent from the proposal stay unchanged; each supplied command's published message list is replaced. Complete command deletion is not part of this API. Review expires after ten minutes. The short file-access lease can expire while reading the preview; publication review remains usable because every review/confirmation separately reauthorizes the publisher on the backend.
4. Select **PUBLISH REVIEWED UPDATE** only when the proposal is correct, or **CANCEL**. There is no automatic publication. The server uses its frozen proposal, bound guild, current database revision and publication ID; the client cannot substitute another body at confirmation.

A concurrent database revision change requires cancelling and reviewing the latest catalog again. If a response is lost, **RETRY SAME UPDATE** reuses the same publication ID and body so the database's idempotent receipt prevents duplicate changes. Do not create a replacement publication while the outcome is uncertain. Closing Settings or disconnecting clears the local review; a request already sent to SmartChatMsg may still finish. Cancel does not undo an already committed publication. After reconnecting or restarting a service, read the latest database catalog through a new review before deciding what to publish. Review bodies are bounded, memory-only and not retained through backend restarts; the authoritative catalog and publication receipts remain in the SmartChatMsg database.

Successful publication reports the committed revision and records publisher ID, guild ID, publication ID and revision in centralized backend logging, without message text or credentials. Local enabled/disabled/paused choices and SavedVariables are unchanged. Existing commands/messages are identified by stable IDs, not renamed to bypass conflicts. The preview is a proposal and never overrides the database without this explicit, authorized confirmation.

This MVP limits each proposal to 1 MiB, 100 commands and 2,000 messages, and bounds pending review storage (20 reviews, 8 MiB total, four simultaneous preparations). The web client remains status-only. The workflows below retrieve versioned catalogs and preserve local choices. Every SavedVariables write requires confirmed ESO closure.


## Step 7: manual Apply with ESO closed

GuildSync PRs #267–270 and SmartChatMsg-Web #75–78 have been merged. The current distribution successor reconciles the reviewed manual Apply implementation with that foundation and replaces the earlier independent automatic writer. Both modes now share preparation, fresh file reads, merge, backup, final checks and installed-file verification. The desktop and backend both need the current code. The browser cannot apply local files. Automatic revision checks additionally require the companion revision-HEAD API update in SmartChatMsg-Web.

### Use the manual workflow

1. In desktop **User Settings > SmartChatMsg integration**, check availability and allow local file access. Preview local data and select the intended ESO account if several exist.
2. Select **CHECK PUBLISHED UPDATE**. GuildSync fetches the bound guild's published catalog and validates a local merge without writing. Review the ESO account, guild ID, published revision and command/message add/change/remove summary. The opaque merge plan expires after ten minutes.
3. Fully quit the main ESO client; the launcher may remain open. Character logout or character selection is not sufficient. Running ESO or unknown detection blocks Apply.
4. Select **APPLY UPDATE**. GuildSync refetches the catalog and freshly checks integration, authentication, own-account context, guild, file access and selected folder. A changed publication requires a new review. Apply rereads the actual SavedVariables file and recomputes the merge, so recent local choices/private edits survive; it does not replay the stale review snapshot.
5. A successful operation reports the **verified installed revision**. If ESO was running or another guard blocked the operation, nothing is queued. Quit ESO or resolve the reported conflict, then explicitly try again. **CANCEL**, closing Settings, account/config changes, disconnection, logout and shutdown discard/cancel the plan; cancellation cannot undo a replacement that already committed.

CHECK can validate a manual plan while ESO is running. Manual Apply writes only after closure is confirmed; the manual action itself does not queue a write. The optional subscription below manages its own durable pending updates. An expired short file-access lease does not grant continuing access: Apply independently reauthorizes the plan with the backend.

### Preservation and scope

The database is the authority for shared definitions. Stable command/message/reminder IDs match updates; existing enabled/disabled/paused, `disabledMessageIds` and retained runtime/history remain local. Genuinely new commands/messages default enabled, without overriding existing account-wide or command-level disabled controls. Local choices for removed/reintroduced stable IDs are remembered.

Only selected-account/bound-guild tables are patched. Other accounts/guilds, unmanaged private definitions, extra fields and numeric-versus-quoted key types are preserved. GuildSync never substitutes another player's configuration for the whole file. Conflicting private dependencies, locks, cross-guild collisions, invalid formats and backward revisions stop the operation for review.

A local `guildSyncPublications` table tracks revision, managed IDs and remembered choices per numeric ESO guild ID. It is committed with the definitions, not before replacement. Only formerly managed removed definitions are eligible for removal. This metadata never becomes a shared publication. Banking files and behavior are unchanged.

### Commit checks and recovery

Apply stages a same-directory temporary file, flushes it and verifies its bytes, parsed data and expected revision before replacement. It preserves file mode, requires a preimage backup, checks the current file against its reread snapshot, and rechecks ESO, authorization, plan expiry, cancellation, folder and file identity immediately before rename. Concurrent edits during preparation produce a conflict rather than overwriting them. Original bytes are backed up from the current file, not the earlier review snapshot.

After replacement, GuildSync rereads and verifies the installed bytes and revision before reporting success. If an external edit or I/O failure prevents that read-back proof, it reports **unconfirmed**, with no confirmed installed revision, and does not attempt a blind rollback over an external edit or a newly running ESO client. Inspect the file/backup before another explicit attempt. The atomic payload may already be on disk in this case; an uncertain result is not an assurance that nothing changed.

Preimage backups use `SavedVariables/GuildSyncBackups/SmartChatMsg/SmartChatMsg.lua.sync-backup-*`, retaining at most five managed backups. Other backup files are not pruned. `.GuildSync-SmartChatMsg.lock` coordinates writers for this folder; a foreign lock is never removed. If a crash leaves a stale lock, close all GuildSync instances and ESO before inspecting/removing only that stale lock.

Limits are 8 MiB for SavedVariables/output and 2 MiB for a catalog, plus bounded definition/parser complexity. Malformed, missing, symlink and read-only files fail safely. Final process commands have timeouts and reuse GuildSync's Windows/macOS/Linux detection logic without changing Banking. ESO launching, external file edits and a filesystem rename cannot form one cross-process transaction; avoid launching ESO or editing the file during the brief commit itself.


## Automatic distribution

Automatic distribution requires three independent opt-ins: enabled backend integration, this desktop’s file-access permission, and an enabled subscription for the selected ESO account and bound numeric ESO guild. It does not grant publishing permissions. The existing server-library workflow remains separate.

1. Open desktop **User Settings > SmartChatMsg integration**, check availability, allow local file access and preview the intended ESO account.
2. Set the check interval, then enable **Automatically apply published updates on this desktop**. The default is 60 seconds; values are bounded to 30–3,600 seconds. To change the interval, disable the subscription, change it and enable again. Existing subscriptions from the earlier implementation require re-enabling once to confirm the account and SavedVariables folder.
3. GuildSync checks the published revision on an admitted connection/reconnection and at the configured interval. The backend uses authenticated, bound-guild HEAD metadata; it does not download all messages for each check. A full catalog is downloaded only when a newer revision than the last known installed revision needs applying. Missing or older metadata APIs fail closed; there is no fallback to repeated full downloads.
4. **Waiting for ESO to close** means a newer update is durably pending. Unknown process detection also keeps it pending without consuming retries. GuildSync checks local process state about every five seconds while pending and rechecks the remote revision after closure before preparing an update.
5. **Applying** uses the exact manual preparation and Apply implementation. It rereads the actual file, preserves recent local enabled/disabled choices and private data, verifies current authorization/account/guild/folder, backs up and atomically replaces the file, then confirms the installed bytes and revision. A changed publication during preparation is a conflict requiring review.

The status panel shows **Up to date**, **Update available**, **Waiting for ESO to close**, **Applying**, or **Needs review**. A manual review is never overwritten by the worker: finish or cancel it first. Opening/closing Settings and its short UI capability lease do not stop an automatic write; lifecycle and permission changes do.

One native worker owns the queue. `GuildSync/smartchatmsg-sync.json` in the operating system’s user configuration folder stores bounded account/guild subscriptions, the pinned local file path, pending/installed revisions, retry counters/times and review state. It contains no service/session tokens, catalog bodies or prepared file snapshots. Pending updates survive restart but are freshly authorized and prepared after reconnecting. Confirmed installed revision advances only after successful verified Apply; a failed state save stops further automatic work. Existing local choices remain local, and new commands/messages start enabled subject to existing broader disabled controls.

Transient network/storage-operation failures use bounded exponential backoff (15, 30, 60 and 120 seconds), with at most five failed attempts before **Needs review**. CHECK FOR UPDATES does not bypass the backoff or clear a conflict. Conflicts, backward revisions, unsafe files and uncertain read-back results stop automatic application. Review the issue, use the manual workflow if needed, then select **RESUME AFTER REVIEW**. Persisted review state is not silently cleared on reconnect.

Disabling the subscription, integration or file access, logging out, switching GuildSync accounts, losing authorization, disconnecting, or shutting down cancels the worker/in-flight request. A changed SavedVariables folder stops the worker and requires confirmation of the new target. Saved consent and pending metadata remain scoped to their owner and guild; they never authorize another account. Cancellation cannot undo an already committed replacement. No SmartChatMsg file watcher is installed, and no self-written event calls publication, so distribution cannot create upload/publication loops.

### Deployment order

Deploy the SmartChatMsg-Web revision-HEAD companion first, then the GuildSync backend and desktop distribution update. The companion retains existing GET/PUT semantics and service/guild authorization; authorized HEAD responses add `X-SmartChatMsg-Guild-Id` and `X-SmartChatMsg-Revision`, with status 200 for an existing catalog and 404/revision 0 when absent. Server integration and new local subscriptions remain off by default. No automatic subscriber publication is implemented.
