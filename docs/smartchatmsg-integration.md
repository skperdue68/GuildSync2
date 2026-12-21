# SmartChatMsg integration: published definitions and desktop distribution

The published, versioned database catalog is the authority for shared guild messages. Explicitly designated officers/admins publish updates through the step 5 review/confirmation flow; local user edits do not automatically become publications. Each user's enabled/disabled choices will remain local, including when published content changes. Step 6 distributes published definitions to explicitly opted-in desktops while preserving local choices.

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

This MVP limits each proposal to 1 MiB, 100 commands and 2,000 messages, and bounds pending review storage (20 reviews, 8 MiB total, four simultaneous preparations). The web client remains status-only. Step 6 below adds automatic retrieval/distribution, new-item defaults and preservation of existing local choices. SavedVariables writes require confirmed ESO closure.


## Step 6: automatic published updates

The SmartChatMsg database remains the authority for shared definitions. Local edits are never automatically published. Designated officers/admins still use the explicit review/confirmation flow above. Ordinary approved own-account users, including Viewers, may consume their backend's bound guild catalog; switched-account mode cannot run distribution.

### Enable on one desktop

1. Deploy the prerequisite API changes (SmartChatMsg-Web75–78) and GuildSync integration stages, and enable integration in Admin Configuration. No new service credentials or environment keys are introduced by step6.
2. Open desktop **User Settings > SmartChatMsg integration**, check availability and allow file access.
3. Preview local data. If the file contains multiple ESO accounts, select the intended account and preview again. GuildSync requires the saved guild roster's numeric ESO guild ID; it does not guess from a guild name or slot.
4. Select **Automatically apply published updates on this desktop**. This separate opt-in defaults off, so an existing preview/file-access opt-in does not start writes unexpectedly. The preference is stored per GuildSync user and ESO guild, with the explicit ESO account name, in the OS configuration folder's `GuildSync/smartchatmsg-sync.json`.

The desktop checks the catalog approximately once per minute while connected with an admitted desktop version. **CHECK FOR UPDATES** requests an immediate check. While a publication is queued, the existing Windows/macOS/Linux ESO detection logic is checked every five seconds, using bounded process commands. The launcher may remain open; the main ESO client must be fully closed. Character selection and logging out of a character do not count as closing ESO.

If ESO is running or its state cannot be determined, GuildSync queues the revision without reading or writing the target SavedVariables file. Once ESO closes, it fetches the latest catalog again and reads the latest file, so it does not apply a stale queued snapshot. Missing catalogs do not erase local data. Unavailable authentication, database/API, disabled file access or integration, and invalid replies pause updates and retry safely. Disabling automatic updates or file access, logout, account switching, disconnection and shutdown cancel pending work. The saved preference survives restart, but any queued catalog does not; the next admitted connection retrieves current data again.

Closing Settings stops only the status display polling; a consented native worker continues. Turning automatic updates off stops it immediately and can save the local disabled preference without backend connectivity for the current known account. The browser has no local distribution controls.

### What is merged

Commands, messages and reminder periods match by stable IDs. Shared text, names, ordering, scheduling and routing come from the published catalog. Existing enabled/disabled/paused choices remain local, including guild `disabledMessageIds`, global command flags, schedule/reminder flags and scheduled-sending controls. Runtime/history fields on retained records remain local. A genuinely new command/message starts enabled; this does not override an account-wide or existing command-level disabled switch. Reintroduced stable IDs restore remembered local choices rather than being treated as unseen items.

Only the selected ESO account and bound guild are updated. Other accounts/guilds and unmanaged private definitions are retained. Existing numeric and quoted-string keys remain distinct. Local extra fields are preserved. Shared-definition edits made directly in-game, in the local Lua file, or through a local editor are replaced by the published authority on the next closed-game check; their local on/off choices are retained. Publish intended shared edits through the authorized workflow first.

GuildSync adds an account-wide `guildSyncPublications` table, keyed by decimal ESO guild ID, to track the applied revision, managed IDs and remembered local choices. It is local metadata, never uploaded as shared definitions. The marker is committed atomically with the definitions; it lets GuildSync remove only formerly managed shared definitions absent from a later catalog. Unmanaged extras are not deleted. Backward revision movement is refused. If the database is intentionally restored to an earlier revision, an officer should review the catalog and local tracking before resuming.

Conflicting private reminders/messages, locked shared messages, cross-guild ID/name collisions, or dangling reminder references stop the entire update for review. GuildSync does not silently remap stable IDs, overwrite another guild, or discard dependent private content. Existing supported account-wide SavedVariables data and guild roster metadata must exist; missing or unsupported files are not synthesized.

### File protection and recovery

Before replacement, GuildSync validates the merged Lua data without executing it, refreshes account/file authorization, confirms the same automatic-update preference and ESO account, compares the current file byte-for-byte with the source snapshot, and checks ESO again. It stages a same-directory temporary file, preserves file mode, and requires a backup before replacing the target. Read-only files, symlinks, concurrent edits, cancellation, failed backups or uncertain ESO detection prevent replacement. A short-lived exclusive `.GuildSync-SmartChatMsg.lock` coordinates GuildSync writers for the same folder.

Preimage backups are kept under `SavedVariables/GuildSyncBackups/SmartChatMsg/SmartChatMsg.lua.sync-backup-*`, with at most five managed backups. Only that backup pattern is pruned; other files are left alone. A failed replacement retains the original. If a crash leaves the lock, fully close ESO and all GuildSync instances before inspecting/removing only that stale lock file; GuildSync does not assume that an old lock is safe to delete.

Limits are 8 MiB for the SavedVariables file/output, 2 MiB for catalog responses, 500 commands and 10,000 messages, with parser depth/node/key/metadata limits. Exceeding a limit pauses the update rather than truncating data. ESO launching and a filesystem rename cannot be one cross-process transaction; final detector and preimage checks reduce that window. Avoid launching ESO or editing the file during the brief commit itself.
