# SmartChatMsg integration: capability and desktop opt-in

The published, versioned database catalog is the authority for shared guild messages. Designated officers/admins will publish updates; local user edits do not automatically become publications. Each user's enabled/disabled choices will remain local, including when published content changes. Publication controls and per-message merging are later stages, not implemented here.

## Step 3 behavior

Integration defaults off. Admin > Configuration > SmartChatMsg integration controls the server opt-in. Backend startup settings `GUILDSYNC_SMARTCHATMSG_API_URL` and `GUILDSYNC_SMARTCHATMSG_SERVICE_TOKEN` configure server-to-server access; the service token never goes to a browser or desktop client. Restart the backend after changing those connection settings.

GuildSync checks its existing `eso_guild_id` database binding. This is the numeric ESO guild ID as a decimal string, not a Discord ID or a player's guild slot. Missing binding, inaccessible database, unavailable API, wrong-guild authorization, disabled integration, or an unprotected legacy API leave access unavailable. SmartChatMsg-Web PRs #75, #76 and #77 supply the prerequisite protected API and versioned publication behavior; GuildSync can merge independently while disabled.

The availability check uses HEAD requests, first requiring an unauthenticated Bearer challenge and then a successful authorized response (or authorized JSON 404 for an empty catalog). It does not retrieve message definitions. Requests time out and do not follow redirects. HTTPS is required except for loopback development. Remote checks are shared and cached briefly.

User Settings shows integration status in both clients. Only a desktop with confirmed capability offers **Allow SmartChatMsg file access on this desktop**. This local opt-in defaults off and is saved by user ID and ESO guild ID in the OS configuration folder, `GuildSync/smartchatmsg-access.json`. This is a GuildSync preference file, not ESO SavedVariables. Losing capability preserves the preference but stops granting access.

Native Go code independently verifies capability using the saved GuildSync session; passing a boolean from JavaScript cannot grant it. Capability expires after 15 seconds; reopening Settings checks again. Logout, disconnect, account switching, and configuration changes cancel pending requests. Viewing another user's account cannot grant access. Every future native file operation must refresh capability and check the native gate immediately before use.

**No SmartChatMsg.lua file is probed, read, watched, written, or synchronized in this stage, even after opting in.** No publication permission is granted. Existing server-library workflows and file watchers are unchanged. Future stages can implement guild-aware ingestion, explicit publication, revision-aware distribution and local-choice preservation, with writes deferred until ESO is closed.
