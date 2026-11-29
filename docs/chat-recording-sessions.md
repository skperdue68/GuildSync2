# GuildSyncChat recording sessions

Recording accounts emit login/logout rows into the existing bounded messages table. The row format retains sender/timestamp/text/channel and adds kind=recorder_session, action=login|logout, eventId and sessionId. Normal chat remains backward compatible.

A logout is staged directly in messages before ESO saves; only the same Lua runtime may cancel its own pending row on activation (zoning). A new character/add-on runtime preserves the previous stop. ReloadUI is prehooked without consuming the original call and reuses the recording session. IDs include a bounded account/world hash, timestamp and persisted counter/generation to distinguish fast character switches. Ordinary history remains capped at 1,000 rows plus at most one temporary pending logout so zoning cannot evict real chat.

Go collection and the backend Lua file parser preserve the same metadata. The ingester validates action and bounded IDs, generates the display text, and tags stored rows GuildSyncChatSession. Session events hash their stable identity independently of normal chat's 30-second text deduplication window, so reuploads deduplicate while rapid character switches remain distinct. Existing schema/indexes suffice. The website renders an explicit RECORDER tag in the existing guild conversation; officer message isolation is unchanged.

Events describe the local recorder only. They become visible after an actual ESO SavedVariables save and upload; a crash with no save cannot produce a reliable final stop. No online status is inferred for other guild members, and a recorder logout is not proof that no other recorder was active.

Primary API references: [ESO hook utility](https://raw.githubusercontent.com/esoui/esoui/live/esoui/libraries/utility/zo_hook.lua) supports the global function prehook and requires a false/nil return to continue ReloadUI. [ESO scene manager](https://github.com/esoui/esoui/blob/live/esoui/ingame/scenes/ingamescenemanager.lua) uses PLAYER_ACTIVATED/DEACTIVATED as loading-screen boundaries; deactivation alone is not proof of logout.

Validation: mocked ESO lifecycle harness, bounded-history regression, Go collector metadata tests, backend replay/fast-switch/invalid-metadata tests, manual file parsing and normal/live chat rendering tests. Actual in-game logout, idle-disconnect and character-switch behavior still requires release testing.
