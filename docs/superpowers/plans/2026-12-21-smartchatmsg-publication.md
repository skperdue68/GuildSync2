# Step 5: designated officer/admin publication

Database publications are authoritative. Desktop local previews are proposals only. Keep all enabled/disabled/paused and runtime state out of shared definitions; no SavedVariables writes or distribution in this step.

Stack GuildSync feature/smartchatmsg-officer-publication on step4 PR268; prerequisites PR267 and SmartChatMsg-Web75–77 remain open. A companion SmartChatMsg-Web branch on PR77 advertises authenticated publication protocol1; refuse publishing to old endpoints, including empty catalogs.

- Add explicit publisher Discord-ID allowlist (default empty), admin-managed in existing Configuration group. Require approved current user/admin role, designated ID and own real account; deny viewers, bots, switched accounts and revoked sessions. Recheck before side effects and bind reviews to the authenticated session/identity/feature generation.
- Add pure shared-definition projection and strict shape/size/count checks. Strip local flags/runtime fields before transmission; reject unknown shared command/settings/schedule/reminder fields. Retain stable IDs and sparse schedule maps. No defaulting existing local choices to true.
- Add authenticated Socket.IO prepare/publish/cancel events. Prepare fetches the versioned database catalog, freezes a candidate with expectedRevision and stable publicationId, and returns before/after changes and message-removal counts for explicit review. Missing proposal commands are untouched; a supplied command's message list replaces that command's shared messages.
- Bound pending review memory/TTL/concurrency. Confirm accepts only review ID; immutable stored proposal is session/guild/config-bound. Retry uncertain outcomes using the same publicationId/body. Serialize duplicate confirms; validate remote receipt identity and revision. On409 require a new review; never silently overwrite newer revisions. Failure/disable/switch cannot grant publication. A sent remote request cannot be retroactively cancelled: database CAS/idempotency remains authoritative.
- Desktop preview provides REVIEW FOR PUBLICATION and explicit PUBLISH REVIEWED UPDATE / CANCEL buttons with server-generated diff. Neither local choices nor whole SavedVariables are uploaded. Web remains status-only. Close/account/config/disconnect reset/cancel pending work; no automatic publishing.
- Test designation/auth/session/guild/disabled/old API, projection, revision conflict, idempotent retry, failed database/backend, queue limits and lifecycle. Run native/frontend/backend and both builds; independent review, then push both ready PRs. Generated outputs excluded; no production changes.

## Completion evidence

- 1,289 full GuildSync backend tests and 153 desktop frontend tests passed.
- `go test ./...`, production Wails3 desktop build and production web build passed.
- Companion SmartChatMsg-Web full Node suite: 264 passed (elevated execution required for existing Windows atomic-file tests).
- Two-repository local HTTP smoke: actual SmartChatMsg server with test database adapter, authenticated HEAD/GET/PUT, first publication revision0→1 and stable repeated confirmation passed. No production requests or credentials were used.
- Independent whole-change and incremental projection/UI reviews found no remaining important defects. Regression covers shared cooldown false and dictionary IDs that resemble local flags.
- Selection is explicit per command, default empty; pending-review controls prevent editing the source proposal during confirmation. Short file lease expiry preserves only the advisory publishing UI hint; backend freshly authorizes every publication step.
- `git diff --check` passed in both repositories. Generated output excluded. No deployments, production settings or SavedVariables changed.
