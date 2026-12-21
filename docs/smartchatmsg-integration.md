# SmartChatMsg integration: publication and manual local application

The published, versioned database catalog is the authority for shared guild messages. Explicitly designated officers/admins publish updates through the step 5 review/confirmation flow; local user edits do not automatically become publications. Each user's enabled/disabled choices will remain local, including when published content changes. Step 7 provides explicit manual distribution and local-choice preservation. Automatic application remains the separate, unmerged proposal in PR #270.

## Step 3 behavior

Integration defaults off. Admin > Configuration > SmartChatMsg integration controls the server opt-in. Backend startup settings `GUILDSYNC_SMARTCHATMSG_API_URL` and `GUILDSYNC_SMARTCHATMSG_SERVICE_TOKEN` configure server-to-server access; the service token never goes to a browser or desktop client. Restart the backend after changing those connection settings.

GuildSync checks its existing `eso_guild_id` database binding. This is the numeric ESO guild ID as a decimal string, not a Discord ID or a player's guild slot. Missing binding, inaccessible database, unavailable API, wrong-guild authorization, disabled integration, or an unprotected legacy API leave access unavailable. SmartChatMsg-Web PRs #75, #76 and #77 supply the prerequisite protected API and versioned publication behavior; GuildSync can merge independently while disabled.

The availability check uses HEAD requests, first requiring an unauthenticated Bearer challenge and then a successful authorized response (or authorized JSON 404 for an empty catalog). It does not retrieve message definitions. Requests time out and do not follow redirects. HTTPS is required except for loopback development. Remote checks are shared and cached briefly.

User Settings shows integration status in both clients. Only a desktop with confirmed capability offers **Allow SmartChatMsg file access on this desktop**. This local opt-in defaults off and is saved by user ID and ESO guild ID in the OS configuration folder, `GuildSync/smartchatmsg-access.json`. This is a GuildSync preference file, not ESO SavedVariables. Losing capability preserves the preference but stops granting access.

Native Go code independently verifies capability using the saved GuildSync session; passing a boolean from JavaScript cannot grant it. Capability expires after 15 seconds; CHECK AVAILABILITY checks again. Logout, disconnect, account switching, and configuration changes cancel pending requests. Viewing another user's account cannot grant access. Every future native file operation must refresh capability and check the native gate immediately before use.

## Step 4: read-only local preview

In desktop User Settings, select CHECK AVAILABILITY, opt in to file access, then select PREVIEW LOCAL DATA. If the file contains several ESO accounts, select the account and preview again. The web client displays status but cannot read files. The only permitted target is `SmartChatMsg.lua` in the configured ESO SavedVariables folder; callers cannot supply arbitrary paths. No SmartChatMsg watcher is registered.

Each preview freshly verifies backend capability and the saved, per-user/per-guild opt-in before accessing the file. The reader accepts a regular file up to 8 MiB, rejects symlinks and detected concurrent changes, and parses serialized values without executing Lua. Limits on depth, node count and definition counts bound resource use. Lua decimal string escapes and UTF-8 are handled; unsupported/malformed input fails safely rather than being rewritten. Numeric guild IDs remain exact decimal strings, including values beyond JavaScript's safe integer range.

Guild selection requires a unique matching numeric `guildRoster[].guildId`, plus a consistent guild name and local slot. A guild name or slot alone cannot establish the backend guild. The preview includes only that account's matching command settings and messages. Conflicting slot/name/ID evidence fails rather than mixing guilds. Older files without saved guild IDs require an updated add-on and a new ESO save; no ID is guessed.

Shared definitions retain command/message IDs and message order. `localChoices` separately retains command and guild enabled/paused flags, scheduled-sending state, schedule/reminder enabled/paused flags, and message enabled/paused flags. Explicit false remains false; null/absent means not explicitly set and is not converted into a user preference. Unrelated account data, other guild messages, usage counts and cooldowns are excluded. The structured preview shows the extracted definitions and separate local flags; no local definition is treated as a published database revision.

Completed previews are memory-only and may remain visible when the short access lease expires, but expiry cancels access and unfinished reads. Closing Settings, changing accounts, disconnecting, or a configuration change clears preview data. Every preview checks capability again; viewing previously read data grants no ongoing file access.

**Nothing is uploaded, automatically published, watched, synchronized or written to SavedVariables in step 4.** ESO can be running for this read-only preview. Existing server-library workflows and other file watchers are unchanged. Future stages will add explicit officer/admin publication and revision-aware distribution. Distribution must preserve existing users' local choices, enable genuinely new commands/messages by default, and defer every SavedVariables write until ESO is closed.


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

This MVP limits each proposal to 1 MiB, 100 commands and 2,000 messages, and bounds pending review storage (20 reviews, 8 MiB total, four simultaneous preparations). The web client remains status-only. Step 7 below adds manual catalog retrieval, validated merge plans and explicit Apply. Automatic/background application is deferred; every SavedVariables write requires confirmed ESO closure.


## Step 7: manual Apply with ESO closed

This manual-only branch builds on GuildSync PR #269, independently of the automatic proposal #270. For this rollout, merge #267, #268, #269 and this step7 PR into master; **leave #270 unmerged** until automatic behavior is explicitly reconciled. SmartChatMsg-Web #75–78 remain prerequisites. The desktop and backend both need the new code. The browser cannot apply local files. No automatic-update preference, watcher, catalog poller or application worker is added.

### Use the manual workflow

1. In desktop **User Settings > SmartChatMsg integration**, check availability and allow local file access. Preview local data and select the intended ESO account if several exist.
2. Select **CHECK PUBLISHED UPDATE**. GuildSync fetches the bound guild's published catalog and validates a local merge without writing. Review the ESO account, guild ID, published revision and command/message add/change/remove summary. The opaque merge plan expires after ten minutes.
3. Fully quit the main ESO client; the launcher may remain open. Character logout or character selection is not sufficient. Running ESO or unknown detection blocks Apply.
4. Select **APPLY UPDATE**. GuildSync refetches the catalog and freshly checks integration, authentication, own-account context, guild, file access and selected folder. A changed publication requires a new review. Apply rereads the actual SavedVariables file and recomputes the merge, so recent local choices/private edits survive; it does not replay the stale review snapshot.
5. A successful operation reports the **verified installed revision**. If ESO was running or another guard blocked the operation, nothing is queued. Quit ESO or resolve the reported conflict, then explicitly try again. **CANCEL**, closing Settings, account/config changes, disconnection, logout and shutdown discard/cancel the plan; cancellation cannot undo a replacement that already committed.

CHECK can validate a plan while ESO is running, but only explicit Apply can write, and only after closure is confirmed. No background work applies it when ESO later closes. An expired short file-access lease does not grant continuing access: Apply independently reauthorizes the plan with the backend.

### Preservation and scope

The database is the authority for shared definitions. Stable command/message/reminder IDs match updates; existing enabled/disabled/paused, `disabledMessageIds` and retained runtime/history remain local. Genuinely new commands/messages default enabled, without overriding existing account-wide or command-level disabled controls. Local choices for removed/reintroduced stable IDs are remembered.

Only selected-account/bound-guild tables are patched. Other accounts/guilds, unmanaged private definitions, extra fields and numeric-versus-quoted key types are preserved. GuildSync never substitutes another player's configuration for the whole file. Conflicting private dependencies, locks, cross-guild collisions, invalid formats and backward revisions stop the operation for review.

A local `guildSyncPublications` table tracks revision, managed IDs and remembered choices per numeric ESO guild ID. It is committed with the definitions, not before replacement. Only formerly managed removed definitions are eligible for removal. This metadata never becomes a shared publication. Banking files and behavior are unchanged.

### Commit checks and recovery

Apply stages a same-directory temporary file, flushes it and verifies its bytes, parsed data and expected revision before replacement. It preserves file mode, requires a preimage backup, checks the current file against its reread snapshot, and rechecks ESO, authorization, plan expiry, cancellation, folder and file identity immediately before rename. Concurrent edits during preparation produce a conflict rather than overwriting them. Original bytes are backed up from the current file, not the earlier review snapshot.

After replacement, GuildSync rereads and verifies the installed bytes and revision before reporting success. If an external edit or I/O failure prevents that read-back proof, it reports **unconfirmed**, with no confirmed installed revision, and does not attempt a blind rollback over an external edit or a newly running ESO client. Inspect the file/backup before another explicit attempt. The atomic payload may already be on disk in this case; an uncertain result is not an assurance that nothing changed.

Preimage backups use `SavedVariables/GuildSyncBackups/SmartChatMsg/SmartChatMsg.lua.sync-backup-*`, retaining at most five managed backups. Other backup files are not pruned. `.GuildSync-SmartChatMsg.lock` coordinates writers for this folder; a foreign lock is never removed. If a crash leaves a stale lock, close all GuildSync instances and ESO before inspecting/removing only that stale lock.

Limits are 8 MiB for SavedVariables/output and 2 MiB for a catalog, plus bounded definition/parser complexity. Malformed, missing, symlink and read-only files fail safely. Final process commands have timeouts and reuse GuildSync's Windows/macOS/Linux detection logic without changing Banking. ESO launching, external file edits and a filesystem rename cannot form one cross-process transaction; avoid launching ESO or editing the file during the brief commit itself.
