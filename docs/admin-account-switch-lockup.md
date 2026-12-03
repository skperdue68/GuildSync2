# Admin account-switch lockup investigation

Base: master 115c1ba2. Scope: fix the desktop Admin-tab switch/return freeze, with matching web protections. Preserve existing authentication, actor token, server switch rules, diagnostics allowlist, native mute-release and ingestion pauses.

## Reproduced cause

applyUserSwitchProfile resets account-specific panels and renders the still-selected Admin tab before reconnecting. Desktop requests also reject until the version handshake succeeds. Discord Reminders wire() retried when accessChecked was false even after loadFailed became true. Each rejected promise completed with another full render, which immediately retried. A bounded regression reached 40 rejected requests and 40 renders for both editable and non-editable accounts. The event loop could starve the reconnect/paint events. The previous diagnostics-denial retry fix did not cover this other Admin controller.

Configuration clear() also retained loading/saving flags, and cleared panels lacked stale-response guards. Tests reproduced old configuration and spreadsheet rows returning after an account switch.

## Changes and verification

Admin wiring waits for the usable account connection (desktop includes compatibility acceptance), then explicitly resumes on connection-ready. Reminder automatic loading respects editing permission and the previous failure, while explicit refresh/reconnect can retry. Per-controller generations isolate old access, configuration, receipt-preview and spreadsheet read/save completions. Same-account reconnect rechecks preserve the already-visible reminder card until confirmed; account reset immediately clears it.

Integration tests use real controllers and production main.js switch/wiring functions for both clients, switching to a regular user and an admin without diagnostics, then returning to the actor. A headless Chrome harness ran both desktop round trips with real DOM/controllers and the production functions; timers and animation frames continued (18 renders, 41 timer ticks, 15 frames, original actor restored). The native bridge and server were simulated; no real account, saved variables, Discord messages or production data were changed. A signed-in native Wails check remains manual.

Independent review identified the reconnect visibility race; it was reproduced RED and fixed GREEN. Full frontend/backend regressions, Go tests and web/Wails 3 builds are run before push.

Final checks: 1,166 backend tests, 122 frontend tests, go test ./..., production web build and Wails 3 production build passed. Independent review completed and its reconnect finding was fixed RED-to-GREEN. Master remained 115c1ba2 before push.

## Follow-up: Raffle Bonus Tickets remains on Loading

After the general switch fix, the bonus section still depended on incidental banking activity. It had moved to Admin, but its render-triggered request and in-place DOM update still checked the old Reports tab (`settings`). The normal uploader account could receive settings through background banking work; switched accounts pause that native ingestion path.

The Admin destination now makes one explicit banking/settings read once its connection is usable and updates its own bonus card. A failed read shows an escaped error and Retry instead of an endless loading placeholder. Account switches clear that error; stale banking successes/failures/finalizers cannot update the new identity's state. This changes loading, not permissions: approved accounts can inspect bonus rules, while Admin remains required to save.

Tests reproduce missing request, missing Admin DOM update, failure state, stale completion and Retry behavior for both clients. A headless browser fixture confirmed failure then Retry to the actual read-only Viewer form, with the accordion remaining open. No production account or native SavedVariables were used.
