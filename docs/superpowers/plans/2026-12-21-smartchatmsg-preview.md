# Step 4: read-only local SmartChatMsg preview

Approved policy: published database definitions are authoritative; only designated officers/admins publish; users retain local enabled/disabled choices. This MVP adds local, guild-aware extraction and review, not automatic publication or SavedVariables writes.

Base: feature/smartchatmsg-capability-gate (PR #267 remains open). Step 4 PR targets that branch, containing only the incremental change. SmartChatMsg-Web PRs #75â€“77 remain operational prerequisites. No unrelated branches are merged.

1. Add a bounded, non-executing SavedVariables reader dedicated to SmartChatMsg: preserve decimal numeric IDs, sparse keys and Lua string escapes; reject duplicate keys, executable syntax, excess depth/size and incomplete data.
2. Extract only the explicitly selected account and the bound ESO guild, resolved from its saved guildRoster numeric guildId. Reject missing/ambiguous identities and conflicting message slot/name/ID evidence. Preserve command/message stable IDs and order; return only shared definitions plus a separate localChoices section (including explicit false). Never infer enabled=true for existing omitted choices; null means unspecified. Future new-item default-enabled logic belongs in distribution.
3. Add a no-path native PreviewSmartChatMsg method behind freshly confirmed capability and persisted local opt-in. Read only the configured SavedVariables/SmartChatMsg.lua regular file, reject symlinks/oversized/changing files, and discard replies on cancellation/session/guild changes. No watcher or uploads. Multiple accounts require selection.
4. Add desktop Settings PREVIEW LOCAL DATA controls and account selection, scrollable command/message summaries with local states. Web explains desktop-only preview. Reset all preview data on account/configuration/disconnect/close. Expiry cancels access and pending previews; a completed read-only preview can remain visible until closed or refreshed. Preserve the confirmation state and require fresh native checks on every preview.
5. Test identity isolation, local choices, malformed/untrusted input, precision, scoped native opt-in and cancellation; frontend stale replies and browser restrictions. Run full Go/frontend/backend suites, both production builds and independent review; push own branch/ready PR. Exclude generated assets/bindings.

## Completion evidence

- Full backend regression suite: 1,274 passed.
- Full desktop frontend suite: 148 passed, including opt-in-only preview, browser restrictions, stale responses, escaping and expiry.
- `go test ./...` passed, including exact IDs, explicit disabled states, account selection, wrong-guild/conflicting identities, static Lua rejection/limits, unchanged SavedVariables and cancellation before file preflight.
- Production Wails 3 desktop build and production web build passed; generated assets and bindings excluded.
- Whole-change independent review completed; its pre-open cancellation caveat was fixed by serializing the final authorization check and file opening with cancellation. Incremental review found no remaining important issues.
- `git diff --check` passed. No production settings/deployment changed.
