# System Health and Centralized Logging — Test Report

Date: 2026-12-03
Branch: `feature/system-health-and-logging`
Base update: `origin/master` at `877287b`

## Base and branch review

- Fetched all remotes with `git fetch --all --prune`.
- Reviewed merged health/logging work from PR #183 (`de84d62`) and the latest master merge #191 (`877287b`).
- The original admin-UI branch was not actually present in master despite the #191 merge message. Its history was retained and merged with the current base.
- Merged `origin/master` into the feature branch. The merge completed without textual conflicts; the resulting tree preserved the feature's System Health/System Logs administration UI and the current master core logging/health implementation.
- No other active remote feature branches remained after the fetch; stale local branches marked `[gone]` were not modified.
- No unrelated worktree changes were overwritten. The existing untracked `fundraising-*.png` files were left untouched.
- Prompt 10 rechecked the base: `origin/master` remained `877287b`; no new base commits or conflicts were present before the documentation and PR changes.
- The final diff contains only System Health/Logging implementation, tests, feature documentation, the test report and two interface screenshots rendered from the production UI module. Generated frontend bundles, Wails bindings, local logs, `.env` files, databases and unrelated images are not included.

## Commands executed

| Check | Result |
| --- | --- |
| `node --test` in `NodeJS/GuildSync-Backend-Server` | **1110 passed, 0 failed** |
| `node --test src/*.test.js` in `NodeJS/GuildSync-Discord-Bot` | **238 passed, 0 failed** |
| `go test -count=1 ./...` in `GO/GuildSync-Frontend-Client` | **passed** |
| `node --test src/*.test.mjs` in desktop frontend | **118 passed, 0 failed** |
| `npm run build` in backend `web` | **passed** |
| `wails3 build` on Windows host | **passed** |
| `go vet ./...` | **passed** |
| `GOOS=darwin GOARCH=arm64 CGO_ENABLED=0 go test -tags purego -c` | **passed (compile only)** |
| `GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go test -tags purego -c` | **passed (compile only)** |
| `node --check` on changed backend/test modules | **passed** |
| `git diff --check` | **clean** |
| Synthetic producer load, 10,000 retained events | **10,000 persisted, 0 dropped; about 28k events/sec in the local run** |
| Synthetic flood, 100,000 events | **1,000 retained, 99,000 bounded drops; about 127k events/sec including console enabled** |

The local load figures are producer-side measurements with an in-memory sink. They are not database throughput measurements.

### Final Prompt 10 rerun

The final documentation branch was rerun against the same implementation commit: backend **1110/1110**, bot **238/238**, desktop frontend **118/118**, Go **passed**, `go vet ./...` **passed**, production web build **passed**, Windows Wails 3 build **passed**, and `go run tools/update-version.go --check` **passed at 2.2.1**. `git diff --check` was clean. These are the results reported in the pull request.

## Requested coverage

### Passed automated coverage

- Backend and Discord bot logger lifecycle, shutdown flushing, fatal monitoring, console capture and legacy `Log(message)` behavior.
- Severity handling and per-service severity overrides.
- Database probe timeout, non-overlapping checks, outage reporting and recovery.
- Log buffering, bounded queue, queue overflow, fallback rotation and replay.
- Duplicate prevention; a repeated desktop report now has stable event IDs and is safe to retry.
- Retention cleanup and bounded export row limits.
- Recursive console-capture protection and bounded metadata.
- Credential redaction in messages, stacks, metadata, headers, URLs, JWTs, authorization schemes and nested desktop diagnostic state.
- Unauthorized HTTP and socket reads, live subscription authorization, role revocation and switched-account refusal.
- Log injection, HTML escaping, highlighted-search escaping and CSV formula neutralization.
- Search/filter parameterization, pagination, export formats and cursor recovery.
- Live streaming, reconnect catch-up and subscription revocation.
- Health state transitions, disabled components, multiple instances, stale/unreachable services and worker health.
- Administrative settings validation, audit records, cleanup confirmation and diagnostics socket authorization.
- Desktop reporting opt-in/opt-out, expired temporary windows, manual reporting while automatic reporting is off, local rotation and redaction.
- Existing roster, banking, raffle, application, trader and Discord workflow suites in the backend/bot test runs.
- New regression tests cover:
  - Existing-database index migration and concurrent/duplicate index handling.
  - Transient database failure followed by successful stable-event retry.
  - Saturated console/producer behavior.
  - Stable IDs for retried desktop reports.
  - Nested desktop-diagnostic redaction.

### Not executed in this environment

- **Real MariaDB/MySQL migration against a new and an existing database.** The local port 3306 listener did not accept the available local credentials/authentication plugin, and no disposable test database was configured. Tests validate generated SQL, the additive schema and an SQLite translation of the schema, but not a live MySQL migration.
- **Real MySQL `EXPLAIN`/query-plan validation.** Index coverage was reviewed statically and missing read-path indexes were added for instance, hostname, application version, and correlation/time filters. A live database plan must still be checked in staging.
- **Full backend process startup and shutdown with live MariaDB, Discord OAuth and Socket.IO clients.** Lifecycle and socket behavior are covered by unit/integration tests, but the service was not started against external services.
- **Full Discord bot process login and gateway shutdown.** The complete bot suite passed, but no live Discord token was used.
- **Live browser walkthrough of the responsive administration UI and scroll preservation.** DOM/component tests and CSS checks passed; no visual browser session was run.
- **Desktop GUI walkthrough.** Go tests and the Wails build passed; the settings dialog and native export dialog were not clicked through.
- **Native macOS/Linux runtime tests.** Cross-compiles passed; no native installers or runtime execution were performed.

## Fixes made during this review

### Intermediate failure

- The shared-contract test in the Discord bot failed after the producer optimization because the independently packaged `system-log-core.js` mirror had not yet been updated. Both copies were synchronized and the complete bot suite was rerun successfully (238/238).

1. **Log flood latency:** entries that cannot fit in the bounded queue are now dropped before expensive formatting/redaction. A single non-sensitive console warning explains suppression until the queue drains.
2. **Redundant redaction/normalization:** the producer no longer normalizes every batch a second time before handing it to the store, and environment-secret lookup is cached. Normal synthetic throughput improved from roughly 1.7k to 28k events/sec in the local run.
3. **Desktop report retries:** accepted reports now use deterministic per-report event IDs, so a retry cannot create duplicate rows when the original acknowledgement is lost.
4. **Nested desktop diagnostic redaction:** authentication status, role, sync kind, AddOn names and SavedVariables metadata are sanitized server-side, not just top-level messages.
5. **Rate-limit state bound:** the per-client desktop rate map is capped and expired entries are purged.
6. **Existing database indexes:** additive startup migration adds read-path indexes only when missing and continues safely if another backend instance races the migration.
7. **Regression tests** were added for the outage/recovery path, index migration, saturation behavior and desktop retry identity.

## Deployment considerations

- Run the migration on staging first and confirm the new indexes exist on `guildsync_system_logs`.
- Verify `SYSTEM_LOG_FALLBACK_DIR` is writable by the service account and protected from untrusted users.
- Configure `GUILDSYNC_SYSTEM_ADMIN_IDS`; diagnostics fail closed when no system administrators are configured.
- Review `SYSTEM_LOG_MAX_ROWS`, retention days, queue/fallback byte limits and export limits against production volume.
- Desktop remote reporting remains opt-in and off by default. Manual submission is an explicit one-time action.
- Confirm the Wails package is rebuilt from the committed frontend and that no generated bindings or build output are committed.
- `go run tools/update-version.go --check` verifies that the development version remains synchronized at `2.2.1`; this feature branch does not perform a release stamp or commit build artifacts.
