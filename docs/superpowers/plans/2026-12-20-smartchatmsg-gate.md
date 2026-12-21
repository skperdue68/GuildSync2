# SmartChatMsg step 3: opt-in capability gate

Approved policy: the published SmartChatMsg database is authoritative for shared definitions; designated officers/admins publish; local enabled/disabled choices remain local. This stage grants no publication permission and performs no SmartChatMsg file ingestion, watching, writing or synchronization.

Separate GuildSync2 branch from master e67cc63. SmartChatMsg-Web PRs #75–77 remain open; the gate must stay unavailable against missing, unprotected, disabled or unauthorized remote APIs.

- Add one administrator configuration boolean, GUILDSYNC_SMARTCHATMSG_ENABLED=false. Service URL/token remain backend-only environment settings, never configuration catalog or client payloads.
- Derive ESO guild identity from the backend database binding; ignore client-supplied identity. Verify existing authenticated sessions on every capability request and again after remote work. Disable filesystem eligibility during account preview/switch.
- Probe only HEAD requests: first require the remote unauthenticated Bearer challenge, then verify authenticated guild access (200 or JSON 404 for an unpublished catalog). Bound timeouts, no redirects, HTTPS except loopback, short shared cache, cancellation on configuration changes. Disabled mode does no probe or guild lookup.
- Expose authenticated socket status for both clients and an authenticated HTTP endpoint for native verification. Native permission must come directly from the backend using its stored session, not a client-supplied boolean. Account/session generation, explicit cancellation and short expiry reject stale replies.
- Add a per-account/per-ESO-guild desktop opt-in stored outside SavedVariables. Show it only with confirmed capability; web gets status only. No SmartChatMsg row is registered in the existing file watcher in this stage. Future native file methods must use the private permission guard.
- Integrate reset on disconnect/logout/switch, configuration change notifications and settings display. Preserve existing Banking and other watchers.
- Test backend gating/probes/auth/guild scope/cancellation, frontend lifecycle/web controls and native zero-SmartChatMsg-I/O guards. Run backend/frontend/Go checks and Wails 3/web production builds, independent review, then push a ready PR.

Configuration choices and safeguards are implementation details within the approved stage, not additional publishing or distribution features. No production deployment or merging is authorized.

## Completion evidence

- Backend regression suite: 1,274 passed.
- Desktop frontend suite: 145 passed.
- Native Go suite: `go test ./...` passed.
- Production Wails 3 desktop build and production web build passed; generated output is excluded from the commit.
- Independent read-only whole-change review found no important defects.
- `git diff --check` passed. No production configuration or deployment changed.
