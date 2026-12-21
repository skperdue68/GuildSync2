# Step 7: manual-only SmartChatMsg apply

Base feature/smartchatmsg-officer-publication (PR269); PR270 is the separate automatic implementation and remains unmerged. Reuse its reviewed data-only merge/parser, bounded ESO detector and read-only catalog endpoint, not its worker/preferences/status poller. Banking behavior unchanged.

1. Native prepare fetches the authenticated bound-guild publication, reads the opted-in selected account, validates the merge, and returns an expiring session/guild/path/revision-bound plan with change summary. No writes, watcher, timer or background application.
2. Native Apply accepts only an opaque plan ID, never a client-supplied path/catalog/merged file. Confirm integration/session/own account/file opt-in, ESO closed (unknown blocks), selected ESO account and bound guild. Fetch the catalog again; a changed revision/definition requires a new review. Reread the actual file and recompute the merge to preserve recent local choices.
3. Stage validated Lua, compare the current preimage, refresh authorization, create a bounded backup, recheck ESO/context/session/path and atomically replace. Parse/verify staged and installed data. Record successful installed revision only after verified replacement; return conflicts safely and retain/recover original on failure. Use local-account patches, not another player's configuration.
4. Preserve local enabled/disabled/paused/disabledMessageIds, runtime and unmanaged/other-account/guild data; new IDs default enabled. Reuse strict identity/key/size/locking/private-dependency safeguards from step6. No automatic update preference required or offered.
5. Desktop Settings has CHECK PUBLISHED UPDATE then explicit APPLY UPDATE / CANCEL, reviewed account/guild/revision and change summary. Web cannot apply local files. Clear/cancel plans on navigation/account/config/disconnect/logout/shutdown; no scheduler.
6. Add fault tests for file changes since review, changed catalog, ESO running/unknown/starts during commit, revoked access/switch/cancel, backup/staging/verification failures and no writes outside target. Run full native/frontend/backend suites and Wails3/web builds, independent review, then own branch/ready PR. No deployment or production changes.

## Completion evidence

- Full backend suite: 1,295 passed. Desktop frontend suite: 157 passed. `go test ./...` passed.
- Production Wails3 desktop and production web builds passed; generated bindings/assets excluded.
- Native end-to-end tests prepare without writes, edit the actual file after review, then manually apply the current publication while retaining recent private/paused/disabled state. Backup equals the current original, not the stale review snapshot.
- Fault tests block unknown/running/starting ESO, expired/cancelled/wrong plans, changed publication revision/content, changed account context/folder/consent, concurrent file edits, corrupt staging, failed backup, foreign lock and final-check cancellation. Failed writes leave the installed marker unchanged; explicit successful retry advances it. Web offers no Apply. Stale plan cancellation cannot discard a newer plan.
- Independent whole-change and follow-up reviews found no important remaining defects. Bank processing/detector files have no changes. No automatic worker, watcher or preference is included.
- `git diff --check` passed. No production file, credentials, deployment or configuration changed.
