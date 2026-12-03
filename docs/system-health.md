# System health monitoring

For the consolidated feature guide covering permissions, logging, database schema, deployment, rollback, troubleshooting and extension examples, see [System Health and Centralized Logging](system-health-and-logging.md). This page retains the detailed health API and runtime contract.

The backend and Discord bot report cross-platform health independently of centralized log collection. Stored timestamps are UTC; administration clients should format them in the administrator's local timezone.

## Status and evidence

The registry supports Operational, Degraded, Warning, Unreachable, Offline, Unknown, Disabled, Starting and Stopping. Connectivity, activity, last check, last successful operation, last failure and functional evidence are separate fields. Idle checks are healthy without inventing successful delivery. Idle polling preserves unresolved work failures. Event-driven components begin Unknown; processes and scheduled workers begin Starting. Disabled means intentionally disabled by the existing feature configuration. Unreachable does not prove a process has stopped.

The catalog covers the backend, application database, HTTP listeners, bot/gateway/socket, authenticated web and desktop connections, roster/banking/chat/trader ingestion, guild applications, Discord sync, trader notifications, receipt leases, Sheets exports/moves/rollover, fundraising, sheet-change notifications, membership DMs, onboarding, voice cleanup, raffle/archive announcements and community highlights. Existing operation wrappers observe actual work without changing send pacing. Backend trader dispatch and bot Discord delivery have separate evidence.

Desktop rows prove authenticated connection liveness through existing Engine.IO heartbeats, not native worker health. Missing hostnames, unknown queue sizes and restart counts are not invented. Failure/retry counters are process-lifetime observations. Instances have separate identities.

## Interfaces and security

Socket events `guildsync:request-system-health` and `guildsync:request-system-health-history` require an authenticated, unswitched human administrator and fresh administrator validation. History accepts service/component/instanceId/cursor/limit filters, maximum 100 rows. The snapshot remains in memory during database outages, but detailed reads fail closed if current authorization cannot be verified. There is no authentication bypass or cached-role fallback.

System-wide health is additionally limited to the deployment's system administrators: `GUILDSYNC_SYSTEM_ADMIN_IDS` must name the account and the account must currently be an allowed GuildSync admin in its own identity. Guild administrators, officers and members are not granted access implicitly. The same check runs for every HTTP request and socket event, including live subscriptions.

HTTP routes (Bearer session; `no-store`): `GET /api/guildsync/system-health` (overall summary, per-service state, versions, uptime, instance counts and a 24-hour severity breakdown), `/system-health/services/:service` (component details), `/system-health/instances`, `/system-health/history`, `/system-health/transitions` (optional `fromState`/`toState`/`since`), and `/system-health/events?service=&component=&period=` (recent warnings/errors plus failed transitions). Periods are `1h`, `24h`, `7d`, `30d`; history and transitions cap at 100 rows per page. Socket equivalents are `guildsync:request-system-health-summary`, `-service`, `-instances`, `-transitions` and `-events`, with `guildsync:subscribe-system-health` / `guildsync:unsubscribe-system-health` for throttled snapshot updates. Subscriptions re-verify authorization and are revoked when it changes.

The bot uses its existing authenticated Socket.IO connection for guildsync:report-system-health and guildsync:submit-health-events. Identity, sequence, payload sizes, heartbeat frequency and pending requests are bounded. An old connection cannot disconnect its replacement.

GET /health/live exposes only a liveness boolean; GET /health/ready exposes cached readiness and returns 503 when not ready. Neither exposes private diagnostics or queries the database per request. A completely offline backend cannot report its own status through its own web interface. External monitoring can be added separately.

## Administration interface

The Admin tab carries four destinations: Administration (the existing settings), System Health, System Logs and Diagnostics Settings. The diagnostics destinations appear only when the session reports system-administrator access: an allowed GuildSync admin, acting as its own account, named in `GUILDSYNC_SYSTEM_ADMIN_IDS`. Switching to another account, losing the admin role, or being absent from the allowlist hides them and returns the page to Administration. The server still re-checks every request and live subscription, so a stale view never keeps data it may no longer read.

System Health shows the overall state and refresh time, component counts (Operational, Degraded, Warning, Offline, Unknown, Disabled), and one row per reporting service with its state, version, uptime, last heartbeat, last successful operation, response latency and pending/failed work. Expanding a row loads component metrics, connected instances, recent state changes and recent warnings/errors. Below the services are log activity counts, a warnings/errors chart for the selected period, recent outages and recoveries, recent significant errors, and a desktop-connection overview listing connection IDs, versions, activity and uptime without account names or tokens.

Every status keeps a written label and glyph as well as a colour. Manual refresh and 60-second automatic refresh are available; live snapshots use `guildsync:subscribe-system-health`. Live, stale and unavailable data are distinguished by a badge and the last-refreshed time. Disconnects, partial API failures and 403 responses keep the last good snapshot while naming what failed. Counts, log statistics and service details link into System Logs with the service, severity and period already applied. Expanded services, the selected period and scroll position survive routine refreshes.

The dashboard is rendered from `web/src/system-diagnostics.js`, which is byte-identical in the desktop and web clients. `system-diagnostics-ui.test.js` covers status wording, counts, click-through filters, partial failures, refusals, live merges, stale markers, session changes and the shared-client parity rule.

## Persistence and resource limits

The additive, idempotent migrations/20261202_system_health.sql is also initialized automatically. guildsync_service_health stores latest observations; guildsync_health_history stores unique producer/event transitions. Older replay cannot overwrite a newer sequence from the same collector. Previous collector snapshots are historical, not current proof after a restart.

Heartbeats default to 15 seconds, stale Warning at 45 seconds and Unreachable at 90 seconds. The real application-pool SELECT 1 runs every 30 seconds with a 3-second deadline and non-overlapping execution. A hung acquisition cannot grow an unlimited pool queue. Persistence uses the separate bounded diagnostics pool. Changed snapshots write in batches of at most 100. State transitions enter centralized logs; routine heartbeats do not.

Transition history reuses the logging subsystem's bounded asynchronous queue, redaction, stable event IDs, rotated fallback and safe replay, in a separate logs/health-fallback directory per service. SYSTEM_LOG memory/disk/rotation/timeout limits also apply to this queue. Queue failures never become business-operation failures. Health history exposes its own queue counters. Remote registry entries expire after 24 hours; a client connection row is instead removed once its last heartbeat is older than SYSTEM_HEALTH_DESKTOP_RETENTION_SECONDS (300 by default), whether or not the disconnect was observed, because every launch and reconnect registers a new instance. Web and desktop sessions both register as client connections, each carrying its client type, version and last activity in the Client connections section. Those rows are informational: they appear in the instance list but are excluded from the component counts and never decide the overall state, so a closed client cannot report the backend as Offline or count as an offline component. Unknown components mean no evidence yet and do not outrank a working component. Capacity is 512 components/128 remote producers with atomic registration rejection. Durable history retention defaults to 30 days/500,000 transitions with cleanup each minute.

Both .env.example files document SYSTEM_HEALTH_HEARTBEAT_INTERVAL_SECONDS, SYSTEM_HEALTH_STALE_SECONDS, SYSTEM_HEALTH_UNREACHABLE_SECONDS, SYSTEM_HEALTH_DESKTOP_RETENTION_SECONDS, SYSTEM_HEALTH_DB_CHECK_INTERVAL_SECONDS, SYSTEM_HEALTH_DB_TIMEOUT_MS, SYSTEM_HEALTH_HISTORY_RETENTION_DAYS, SYSTEM_HEALTH_HISTORY_MAX_ROWS, SYSTEM_HEALTH_OPTIONAL_COMPONENTS_ENABLED and SYSTEM_HEALTH_FALLBACK_DIR. Heartbeat, threshold, desktop-retention, database-check, history-retention and optional-monitoring values can be changed live in Admin → Diagnostics Settings; the section shows their effective values and source. The stale threshold must be at least twice the heartbeat interval, and unreachable must exceed stale plus one heartbeat. Settings changes and destructive log actions are retained in `guildsync_admin_audit` separately from log cleanup.

## Extending and validating

Use registry.register for additional components, report for connection/configuration evidence, run/withHealth around operations, and failure/success where workers already catch exceptions. Provide expectedIntervalMs and maxRunMs for scheduled/stuck checks; workCount zero means no work due. Never include credentials or full business payloads in metrics.

Focused backend system-health*.test.js and bot src/system-health.test.js cover synthetic sockets, workers, outages, recovery and multiple instances. Run full suites before deployment. Live MariaDB and platform-specific operator checks remain deployment validation; tests never send real guild messages.

## Final verification (2026-12-03)

Verified with `origin/master` at `877287b`: 1,110 backend tests, 238 bot tests, 118 desktop frontend tests, `go test ./...`, the production web build, the Windows Wails 3 build and pure-Go cross-compiles passed. SQL-backed tests use an in-memory SQLite dialect adapter; native MariaDB deployment, live Discord/OAuth startup, browser walkthroughs and native macOS/Linux runtime tests were not executed. See the [test report](system-health-and-logging-test-report.md) for exact commands and limitations. No independent approval is claimed.
