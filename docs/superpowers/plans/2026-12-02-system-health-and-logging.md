# System Health and Centralized Logging Implementation Plan

## Approved logging-stage checkpoint

The user authorized the backend/bot centralized logging stage on December 2, 2026. Their latest requirements supersede the proposal's defaults: six levels including TRACE; INFO default; 30-day retention; 500,000 rows; batch 100; interval 1,000 ms; the SYSTEM_LOG_* names in both service examples. Dashboard, administrator log reading, health snapshots and desktop/browser producers are later stages, not part of this implementation commit. See [stage behavior and configuration](../../system-logging.md).

- [x] Structured local logging, compatibility Log wrappers and direct-console capture.
- [x] Batched database storage, additive schema, retention and bot-only ingestion.
- [x] Bounded queues, fallback rotation/replay/dedup, counters and shutdown behavior.
- [x] Tests for redaction, failures, pool timeouts, SQL behavior and authenticated wire recovery.
- [x] Full-suite and packaging verification: 1,008 backend tests, 293 bot tests, 110 frontend tests, packaging regression and real server ZIP creation passed.
- [x] Logging stage committed and published on feature/system-health-and-logging.

Decisions relative to the initial proposal: use guarded console capture to include existing bypass calls exactly once while preserving sanitized host output; retain service-local mirrored protocol modules to avoid cross-service runtime dependencies; explicitly exit after the fatal monitor to prevent Node's duplicate unredacted fatal print. Local-time display is provided as a tested formatter for the later UI, not a completed administrator viewer. No live MariaDB, Discord guild or production environment is used by this stage.

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task after the proposal is approved. Steps use checkbox syntax for tracking. This document does not authorize implementation.

**Goal:** Give GuildSync administrators a reliable cross-platform view of service/worker health and searchable, privacy-filtered operational logs.

**Architecture:** Backend-owned collection and MariaDB persistence, bounded portable fallback files, existing authenticated sockets for producers/readers, service-local Node adapters and native Go slog. Both clients use matching Admin panels; monitoring failure must not break normal guild operations.

**Tech Stack:** Node 24 ESM, existing mysql2/Express/Socket.IO/discord.js, Go 1.26+, Wails 3.1.0, existing Vite frontends. No new external logging service or OS facility.

**Spec:** [Audit and proposed design](../../system-health-and-logging-audit.md). All choices/defaults below remain proposed pending review.

## Global constraints

- Work only on `feature/system-health-and-logging`, based on current master. Re-fetch and reconcile #180/#181 if merged; never merge their feature branches as an audit shortcut.
- Preserve Wails 3, native tray/voice shutdown, existing user-switch/role-preview restrictions, Sheets coordination and durable recovery queues.
- No systemd, journalctl, Windows Event Viewer, OS-specific log facility, production writes, actual Discord messages or live external service probes in tests.
- No complete payload logs, arbitrary env exposure, client-provided identity authority or broadly broadcast logs.
- Defaults and resource caps are those in the spec; all new configuration keys below are proposed, not existing settings.
- Keep runtime modules service-local; ensure release packaging includes them and keeps logs/spools/credentials excluded.

## Review focus

1. A demoted/switched admin with a stale page must lose read access immediately (Task 3/6).
2. Backend/database/disk outages and very large events must not stop business work or grow memory/storage indefinitely (Tasks 1/2/4).
3. Old event/heartbeat replay after a restart or account change must not duplicate logs or revive stale healthy states (Tasks 2–5).
4. Idle/disabled/debounced/scheduled work must not look failed; a busy event loop or stuck work must not look healthy (Tasks 4/5).
5. Wails/web reporting must not duplicate events, leak paths, continue polling after logout or break frontend parity (Tasks 5/6).

### Task 1: Structured local logging and protocol

**Create:** backend `system-log.js`, `system-log.test.js`; bot `src/system-log.js`, `src/system-log.test.js`. Modify backend entrypoint Log, bot `src/helper.js`, Sheets exportLog and direct first-party console sites listed in the audit; add local logger tests for that migration.

**Interfaces:** `createSystemLogger({service, instanceId, localSink, enqueue, redact})` returns nonthrowing `log(level, message, context={})` and `flush({timeoutMs})`; compatibility `Log(message, ...details)` preserves Error details. `exportLog(message)` retains its awaitable contract and existing Sheets file sink. Event fields/caps follow the spec.

- [ ] Write failing tests for all legacy arguments, UTC structured timestamps, circular Error causes, nested secret fields/free-text tokens, multiline input, full buffers, disk failure, rotation, and recursive sink failure; inspect the failure before implementing.
- [ ] Implement service-local adapters, redaction, bounded local logs/spool and same event contract; preserve console prefixes and no-throw application behavior.
- [ ] Migrate explicit first-party bypasses; leave opt-in third-party debug outside central collection and document residual stderr rather than patching global streams.
- [ ] Run new tests and the complete existing backend/bot suites; verify no secrets in temporary outputs and bounded disk use, then commit.

### Task 2: Idempotent schema, central store and retention

**Create:** backend `system-health-schema.js`, `system-log-store.js`, their tests; SQL schema reference under `migrations/`. Modify `guildsync-database-actions.js` initializer to call `initializeSystemHealthSchema(db)`.

**Interfaces:** `createSystemLogStore({pool, now, limits})` provides `appendBatch(source, events)` returning persisted event IDs, `query(filters,cursor,limit)` returning rows/nextCursor and `prune()`; separate `createServiceHealthStore` in `system-health-store.js` provides `record(source,snapshot)` and `snapshot()`. Source identity is server-bound, not accepted from event context.

- [ ] Write failing tests for two schema initializations, retry deduplication, independent sources, forged timestamps, cursor ties, unknown filters, SQL injection strings, 14-day/row-cap pruning and unavailable database.
- [ ] Add only new additive tables/indexes; use explicit pool caps/batch inserts, receive-time expiry and bounded retention deletes. Keep write queues independent of guild transactions.
- [ ] Exercise schema against a disposable MariaDB instance, including old populated schemas and timeout/reconnection behavior; do not touch production.
- [ ] Run focused and full backend suites, then commit. Log only a bounded emergency error if this feature's own schema/store is unavailable; preserve core service initialization policy.

### Task 3: Authenticated ingestion and admin read API

**Create:** backend `system-health-socket.js`, `system-health-socket.test.js`; modify backend connection registration and role-permissions modules/tests in backend and both frontends as applicable.

**Interfaces:** proposed events `guildsync:submit-system-logs`, `guildsync:report-system-health`, `guildsync:request-system-health`, `guildsync:request-system-logs`. All ack shapes use `{ok, ...result}` / `{ok:false,message}`; malformed/unacknowledged deliveries do not get a success ack. Register via `registerSystemHealthSocket(socket,{authorizeRead,authorizeSubmit,logs,health,limits})`.

- [ ] Write failing tests for anonymous/voice/bot/human role combinations, revoked sessions, reduced role preview, switched accounts, spoofed service/user IDs, old boot-instance replay, rate/batch/event limits and callback omission.
- [ ] Register guarded events after existing version/auth admission; fresh admin own-account permission on every read, own-source permission on ingestion. Do not place admin reads in the broad read allowlist or reuse public Mafia transport.
- [ ] Acknowledge persisted events only, redact/validate again at ingress, parameterize queries, and disconnect/expire bound producer instances appropriately.
- [ ] Run permission, user-switch, identity and new socket tests plus the full backend suite, then commit.

### Task 4: Backend health probes, worker evidence and lifecycle

**Create:** backend `system-health.js`, `system-health.test.js`, `service-lifecycle.js`, `service-lifecycle.test.js`; modify backend entrypoint, Sheets recovery/rollover, receipt sweep, fundraising scheduler and sheet-change debounce modules with tests.

**Interfaces:** `createSystemHealth({now,instanceId,checks})` exposes `report(component, state)`, `snapshot()` and `stop()`; `trackJob(name,{enabled,nextDueAt},run)` records last tick/attempt/success/failure/duration without changing business results. `createServiceLifecycle({stopProducers,drain,flush,close,timeoutMs})` exposes one idempotent `shutdown(reason)`. A `sheetChangeSync.stop()` must preserve pending refresh intent for recovery.

- [ ] Write failing fake-clock tests for database acquire/query deadlines with late resolution cleanup, stuck event loop/job, optional bot outage, deliberate four-hour archive wait, disabled Sheets, debounce wait, empty successful sweep and repeated shutdown.
- [ ] Add cached health snapshots and minimal liveness/readiness routes. Application-pool readiness must not be inferred from the diagnostics pool. Instrument queue summaries without changing their durable business states.
- [ ] Connect actual job outcomes to health. Add the missing receipt-sweep logger. Keep #181 callback integration if it has merged; do not replace its live-update hooks.
- [ ] Coordinate graceful signal shutdown and bounded drain; fatal monitor writes emergency diagnostics without suppressing nonzero exit. Verify in child processes, including pre-initialization failure limitations, rather than installing fatal handlers in the test runner.
- [ ] Run worker, archive, move, configuration and full backend tests; commit only after recovery/locks remain correct.

### Task 5: Bot and desktop/web telemetry producers

**Create:** bot `src/system-telemetry.js` and tests; Go `diagnostics.go`, `diagnostics_test.go`; matching frontend `system-telemetry.js` adapters/tests. Modify bot entrypoint/helper/worker hooks, Go main/App service lifecycle and selected auth/watcher boundaries, frontend lifecycle wiring.

**Interfaces:** bot `createSystemTelemetry({socket,logger,client,workers,now})` provides `start()`, `stop()` and bounded ack/replay; Go uses slog and a bounded native queue exposed through `ReadPendingDiagnostics(limit)` and `AcknowledgeDiagnostics(ids)`. Browser/desktop adapters implement `start({socket,sessionKey})`, `reset()` and `stop()`, with event IDs retained across retry and cleared/isolated on identity changes.

- [ ] Write failing tests for bot/backend independence, 30 s heartbeat/90 s staleness, Discord not-ready with connected backend, restarted instance replay, buffered logs after account switch and throttled background browser tabs.
- [ ] Attach supported Discord warn/error and selected shard/REST diagnostic events; debug is opt-in and sanitized. Report actual worker state and schedule, not merely that a worker object exists. Preserve membership-DM pacing and pending voice cleanup.
- [ ] Install an explicit Wails slog Logger and guarded error handler; connect safe local native events to the authenticated desktop adapter with no full SavedVariables/path payload. Preserve startup, tray and ServiceShutdown order. Keep native telemetry local before auth/while switched.
- [ ] Add browser error/unhandledrejection capture without suppressing original behavior; rate limit and omit full event payloads. Use native/JS shared IDs to prevent duplicate ingestion. Keep page-local pre-auth diagnostics distinct from prior identities.
- [ ] Run all bot tests; full Go tests; frontend tests; Wails 3 production build with fresh bindings uncommitted; verify synthetic events on Linux/macOS/Windows with no real DMs and commit.

### Task 6: Matching Admin health and log panels

**Create:** matching `system-health-panel.js` and `system-health-panel.css` in desktop/web src, plus frontend tests. Modify both `main.js` Admin render/wiring/reset and parity tests only where necessary.

**Interfaces:** `createSystemHealthPanel({request,sessionKey,canRead,now})` returns `render()`, `wire(root)`, `reset()`, `dispose()`; request uses existing socket-ack helper. Logs use cursor pages of 100 or less; snapshots refresh at 30 s only while panel is visible and authorized.

- [ ] Write failing tests for a stale response after logout/switch, permission revocation, hidden-tab polling, disconnected backend with cached healthy data, HTML/script in log text and duplicate/missing cursor pages.
- [ ] Add Admin-only collapsible System Health and Logs sections with human-readable reasons, last-seen/last-success, job/queue details, filters and explicit refresh. Keep existing Admin content intact, use text rendering, and show stale/disconnected state explicitly.
- [ ] Mirror module/CSS changes in both clients and verify desktop-only/native adapters remain documented one-sided modules. Do not modify the primary fundraising report UI from #180/#181.
- [ ] Run frontend tests, shared-module/stylesheet parity and full backend tests; build both clients; inspect desktop/web narrow and wide layouts; commit.

### Task 7: Configuration, packaging, help and end-to-end checks

**Modify:** backend/bot/desktop `.env.example`, backend `admin-configuration.js` allowlist only for safe live settings, `tools/package-server-release.py`/tests, `.gitignore`, manual troubleshooting/Admin help and relevant docs. Add `docs/system-health-smoke-test.md`.

**Proposed configuration:** `GUILDSYNC_LOG_LEVEL`, `GUILDSYNC_LOG_DIR`, `GUILDSYNC_LOG_RETENTION_DAYS`, `GUILDSYNC_LOG_MAX_ROWS`, `GUILDSYNC_TELEMETRY_ENABLED`, `GUILDSYNC_HEALTH_INTERVAL_SECONDS`, `GUILDSYNC_HEALTH_STALE_SECONDS`; specify per-service applicability and validated bounds before coding. The spec's remaining hard safety caps stay fixed internally for phase one. Server log paths and limits never become arbitrary browser-supplied paths. Telemetry collection can be disabled independently of local emergency logging.

- [ ] Write failing tests for invalid config/default bounds, disabled telemetry, missing migration/runtime assets in a release ZIP and exclusion of JSONL/spool/private data. Preserve server ZIP rebuild/help behavior fixed by #162.
- [ ] Document setup, local fallback locations, retention, identity/privacy boundaries, degraded/unknown states and what cannot be diagnosed when the backend is down. Keep one canonical help source for bundled and web help.
- [ ] Test backend-down, bot-down, database-down, disk-full, queue-full, reconnect duplicate, abrupt process exit and clean restart using temporary directories/disposable services. Verify no business send speed or transaction outcome changes; no live guild messages.
- [ ] Run `node --test *.test.js` from backend; `node --test src/*.test.js src/commands/*.test.js` from bot; `go test ./...` from desktop; `node --test GO/GuildSync-Frontend-Client/frontend/src/*.test.mjs` from root; backend web build and `python tools/build-desktop.py`; packaging tests and clean extracted-ZIP rebuild. Inspect outputs and Git diff before claiming success.
- [ ] Obtain whole-branch review, re-fetch master and rerun affected checks after conflict resolution. Push the feature branch and a ready PR with actual validation/limitations; no merge/deployment without authorization.

## Current handoff

Logging infrastructure is pushed in PR #183. The authorized health stage adds the registry, persistence, authenticated reporting, readiness, connections and actual worker instrumentation. See docs/system-health.md. Administration panels and native/browser error telemetry remain later stages.

Ruling: fresh administrator validation remains mandatory during database outages. Detailed reads fail closed when authorization cannot be verified; public readiness contains no private data.

Independent reviewer failed to run because its service reported a usage limit. This is not a completed independent review.
