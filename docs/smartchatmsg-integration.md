# SmartChatMsg integration: capability, desktop opt-in and local preview

The published, versioned database catalog is the authority for shared guild messages. Designated officers/admins will publish updates; local user edits do not automatically become publications. Each user's enabled/disabled choices will remain local, including when published content changes. Publication controls and per-message merging are later stages, not implemented here.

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
