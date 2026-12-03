# System Health and Centralized Logging: audit and proposed design

Audit date: December 2, 2026. Status: **proposal for review; no implementation changes**.

## Branch and audit boundary

- Repository: `skperdue68/GuildSync2`, not the original GuildSync repository.
- Base: `origin/master` at `5ea8e46488372eac94551d1873e14663bae33f41` (merged PR #179).
- Created local feature branch: `feature/system-health-and-logging`.
- Workspace: `GuildSync2-system-health-and-logging`, alongside the existing worktrees.
- Read the root `AGENTS.md`; no nested tracked AGENTS/CLAUDE/GEMINI instruction files were found. Wails **3.1.0**, Go **1.26+**, Node **24**, Python **3**, existing native tray behavior, frontend parity, and the no-production-deployment boundary apply.
- Fetched all current remote branches explicitly. The original clone fetch specification fetched only master and left stale remote branch references; those would have given an inaccurate development picture.
- Reviewed all current open PRs and the latest 50 closed PRs, including their merge dates. The only current remote feature branches are the two fundraising branches below. No published system-health/logging branch, matching merged commit, or matching implementation was found. An unpublished draft in another chat is not ruled out by this repository audit.
- Static source audit only: no production connections, live credentials, database/schema changes, installed dependencies, service launches, or live health probes. Runtime correctness and operational load have not yet been tested.

## Dependencies and potential conflicts

| Work | What changed | Consequence for this feature |
| --- | --- | --- |
| Open [#180](https://github.com/skperdue68/GuildSync2/pull/180), `feature/fundraising-detail-layout` | Both client report modules/styles; fundraising backend calculations | No prerequisite. Avoid editing its report implementation. Add matching narrowly scoped health CSS to both clients and rerun stylesheet parity tests. |
| Open [#181](https://github.com/skperdue68/GuildSync2/pull/181), `feature/fundraising-live-updates` | Backend entrypoint, sheet sync, fundraising scheduler callbacks, both client entrypoints, new update broadcaster | No prerequisite. Main integration conflict: retain its callbacks/broadcasts when adding health hooks. Instrument the final scheduler signatures after it merges; do not replace its socket behavior. |
| Merged #159, #160, #161, #162 | Durable spreadsheet moves, startup/tray receipt indicator, chat session records, server packaging fix | Already on master. Reuse the queue state; preserve the tray, bounded chat history, and packaged help. No cherry-picks needed. |
| Merged #163 and #170 | Client-version presence; administrator-configured highlights schedules | Reuse version identities and configuration conventions. Keep online presence distinct from service readiness and scheduled-job success. |
| Merged #171, #175, #177, #178 | Fundraising tables, workbook scheduler, debounced sheet notifications, diagnostics and removed-tab cleanup | Audit and instrument these current workers, including waiting-for-debounce state. Do not label scheduled idle time as a failure. |
| Merged #173 | Frontend stylesheet parity test | New panels and CSS must remain in step in desktop and web. |
| Merged #179 | Latest release publication | Use current master rather than a release tag or one of the older worktrees. Report component-packaged versions, not a guessed version from the tag. |

Neither open PR introduces an alternative authentication system, logging store, or required schema migration for this feature. No unrelated branch was merged into the feature. Re-fetch and review these integration points immediately before implementation.

## Current architecture and findings

### Backend service

`NodeJS/GuildSync-Backend-Server/guildsync-backend-server.js` is the ESM entrypoint. It initializes database schemas and operational configuration, starts spreadsheet recovery/rollover and fundraising work, registers authenticated Socket.IO handlers, and opens two HTTP listeners: GuildSync and the separate Mafia chat site. Both listeners belong to the **same process**; they are not independent services.

Confirmed at lines 3984–3986: exported `Log(message)` formats a locale timestamp plus `[GUILDSYNC-NODE]`, then calls `console.log`. It has no level, event ID, structured fields, file/database sink, retention, or central correlation.

**Diagnostic defect:** 46 source lines match calls supplying an error as a second argument to `Log`/`log` in this entrypoint. `Log(message)` discards additional arguments. For example, a failed banking broadcast logs its label without the actual Error. `mafia-chat-api.js` also calls an injected logger with a second Error argument. The compatibility replacement must preserve all arguments and Error name/message/stack/cause, with redaction.

### Discord bot

`NodeJS/GuildSync-Discord-Bot/src/helper.js:1–3` confirms `Log(message)`: locale timestamp, `[DISCORD BOT]`, `console.log`. The main bot uses this helper or passes it to workers/commands. Some workers also expose default `console.log`/`console.warn` callbacks; those are fallback paths, not proof that every active invocation bypasses `Log`.

The bot is a separate process. It authenticates to the backend with a shared Socket.IO key and retries connection indefinitely. Discord login readiness and backend connection readiness are distinct. Existing callbacks log connect/disconnect/connect_error, startup sync, command failures, and delivery failures. There is no general service-heartbeat payload or central log publisher. No application-owned process fatal-error/shutdown hooks or Discord error/warn/debug/REST diagnostics wiring were found in the runtime entrypoint.

### Desktop Go/Wails and embedded frontend

`GO/GuildSync-Frontend-Client/main.go` configures Wails 3 application services but does not supply `application.Options.Logger` or `ErrorHandler`. At line 82, `println("Error:", err.Error())` writes the final app.Run failure outside any shared logger. Go operations mostly return errors or emit native events rather than write logs. `file_watcher.go:301` emits `guildsync-file-watcher-error` to the frontend.

The pinned Wails 3.1.0 source was inspected in the local Go module cache: `application.Options` supports an explicit `*slog.Logger` and error handler; without a logger, production application logging defaults to a discard handler, while debug uses the default logger. A real desktop diagnostics adapter is therefore needed, not just capture of browser console output.

The embedded frontend has `logGuildSyncFileWatcher()` using direct console output, a transient `systemMessages` map for user-facing status messages, native events, ESO polling, compatibility checks, and connection status. Those status messages are **not a durable operational log**, and wholesale collection would expose member/file data. Minimized-to-tray must not be treated as offline.

### Web administration frontend

`NodeJS/GuildSync-Backend-Server/web/src/main.js` contains parallel Admin/report panels, socket acknowledgments, transient system messages, and connection indicators. `admin-configuration.js` uses an allowlisted configuration service. The Admin tab exists already; add health/log controls there rather than another primary tab. Permission checks must be server-side even if a panel is hidden.

Both client trees maintain equivalent shared modules and CSS, checked by `shared-frontend-parity.test.js` and stylesheet parity tests. Their transports differ: Wails native services versus browser APIs. A shared panel/protocol and separate small adapters fit the existing pattern.

### Logging bypass inventory

Source scan excluded tests, dependencies, generated bindings, compiled output, build tools, and public downloads. It found 20 console-reference lines in the backend tree **including 5 in web**, 21 in the bot src tree, and 3 in the desktop frontend, plus the Go `println`. Counts include defaults and fallback handlers; they are not runtime log-volume counts.

| Location | Current bypass/alternative |
| --- | --- |
| Backend `google-sheets-banking-sync.js:11–17` | `exportLog` writes `[GUILDSYNC-GOOGLE-SHEETS]` to stdout **and** appends to `logs/google-sheets.log`, configurable through `GUILDSYNC_GOOGLE_SHEETS_LOG_FILE`. No rotation or retention is present in this function. Preserve this diagnostic output during migration. |
| Backend `apps-script-archive.js:30` | Direct console error with an archive-response diagnostic object. |
| Backend `community-statistics.js:390` | Direct console error on activity database writes. |
| Backend `eso-account-identity.js:214` | Direct console error if rename refresh fails. |
| Backend `guildsync-database-actions.js:3275,4247` | Direct console errors for Sheets synchronization failures. |
| Backend `raffle-admin-socket.js:64,92`, Sheets recovery/rollover modules | `.catch(console.error)` fallback paths when diagnostic logging itself fails. Avoid a recursive logger failure loop. |
| Backend `discord-onboarding.js`, `release-version.js` | Injectable console defaults for operations/version warnings. |
| Bot `deploy-commands.js` | Eight direct console-reference lines in the separate command-deployment CLI; it is not the running bot service. Cover through a local structured logger without forcing backend availability. |
| Bot community activity/highlights, live configuration, onboarding, membership DMs, public cleanup, raffle announcements, trader notifications, voice mute | Injectable console defaults. Runtime commonly supplies `Log`; keep that injection style and replace defaults where appropriate. |
| Both frontend `guild-tools.js` modules | Direct console error opening a tool. |
| Both frontend `main.js` watcher helper | Direct console log, optionally including a payload with local file details. Never forward the entire payload. |
| Web `main.js:598`, `web-events.js:16` | Download lookup warning and caught event-listener error. |
| Native/framework/runtime/dependencies | Wails own logger/error handler, Node default warning/fatal stderr, dotenv diagnostics, Socket.IO/Engine.IO `debug` output. These do not flow through the application `Log` functions. |

No application-owned `process.stdout.write`, `process.stderr.write`, or Go os.Stdout/os.Stderr logging was found in the audited runtime sources. That does not imply dependencies or native runtimes never write directly: the installed `debug` module's Node implementation calls `process.stderr.write`; Socket.IO uses its namespaces. The installed dotenv 18.0.10 has independent diagnostic output; its side-effect config import defaults quiet, whereas the bot's explicit config call can emit its startup notice. Node/npm startup, parsing/import failures before initialization, and unrecoverable native crashes are outside a normal in-process logger's guaranteed coverage.

Do not globally patch stdout/stderr or all console methods as the primary design. Migrate first-party sites explicitly, use Wails/Discord diagnostic hooks, keep high-volume third-party debug opt-in, and document residual runtime stderr. No complete crash capture is promised.

### Database and migrations

`guildsync-database-actions.js:350–412`: `openLoginDB()` and `openAppDataDB()` return the **same memoized mysql2 pool**, in the configured `MARIADB_DATABASE` (default guildsync). They are logical roles, not independent health targets. The pool defaults to 10 connections and an unlimited wait queue.

Schema setup is predominantly idempotent application startup initialization: feature `initialize...Schema` functions, CREATE IF NOT EXISTS, information_schema checks, and additive columns/indexes. Two historical SQL files exist under `migrations/`; no general numbered migration runner was found. Add a dedicated idempotent health/log schema initializer plus SQL reference, following the established runtime path; do not introduce a second competing migration framework.

No centralized log or generic service/job health tables exist. Existing durable queue tables already provide status, attempts, due times, last errors, and completion timestamps for Sheets export/move recovery. Read those summaries instead of creating another job queue or changing receipt/raffle transactions.

### Authentication, authorization, and socket lifecycle

- Socket middleware in the backend distinguishes anonymous clients, bot-key clients, GuildSync JWT users, and voice-only identities. A connection is not evidence of approved user access.
- JWT checks read current allowed/role and persistent login sessions; user-switch and role-preview semantics are applied. `registerUserSwitchGuard` revalidates identity on events; `registerRolePermissions` adds explicit per-event permissions. The existing read allowlist bypasses that middleware and relies on handler authorization.
- Therefore, health/log **read** operations must explicitly be admin-only, not placed in the general viewer read allowlist. Reuse fresh authorization on every request and any live publication. Bot telemetry ingestion is a separate bot-only operation; it must not grant log-reading rights.
- Bind source service, user, instance, and actor/effective-account identities on the server; reject client attempts to impersonate backend/bot or another client. Exclude voice-only and anonymous telemetry ingestion. Suppress sensitive admin views during account switching or reduced role preview; revoke subscriptions on logout, demotion, and disconnect.
- Existing rooms include bot and authenticated-client broadcasts. Do not send central logs to either broad room or to Mafia's public Socket.IO server.

### Startup, shutdown, jobs, and health today

Backend initialization failure logs a message and calls process.exit(1). The bot validates required env and exits on failed Discord login. Neither Node runtime entrypoint currently coordinates SIGINT/SIGTERM cleanup, listener closure, database pool shutdown, and log flushing. The Go service does have ServiceStartup/ServiceShutdown: voice release, watcher stop, window-state save, and tray stop must be preserved. Fatal diagnostics must not turn a crash into continued execution; Node's [process documentation](https://nodejs.org/download/release/latest-v24.x/docs/api/process.html#event-uncaughtexceptionmonitor) describes the monitor hook and crash behavior.

| Work | Existing scheduling/lifecycle | Proposed health evidence |
| --- | --- | --- |
| Backend Sheets rollover/archive | Minute timer, advisory coordination lock, operation queue and recovery state; stop function | Running/idle/paused/disabled, lock wait, last success/failure, oldest pending operation; archive delays are intentional. |
| Backend export and move recovery | Minute timer, backoff/durable queue, stop functions | Pending count/age, last attempt/failure, retry due, successful completion. |
| Backend receipt lease sweep | Minute timer and stop; default log callback is a no-op and entrypoint does not pass one | Expose failures currently swallowed by default callback; last successful sweep even with zero expired leases. |
| Backend fundraising | Startup read after 15 s; 30 s scheduling check; per-source schedules, stop function | Last attempted/successful read and next scheduled occurrence, not one successful sync every 30 s. |
| Backend sheet-change debounce | Per-workbook timer, default 15-minute debounce; pending() state; no stop/drain method | Waiting/due/running/error state; preserve pending refresh intent when adding shutdown behavior. |
| Bot configuration-managed workers | Onboarding minute tick; voice one-second tick/five-second lease renewal; raffle five-minute tick; archive minute tick; configurable scheduled highlights | Current configuration revision, enabled/paused, last tick versus last work, scheduled next run and outcome. |
| Bot membership DM campaign | 15 s poll; durable pacing/lease state; stop hook | Eligible/pending counts, pause status, next permitted send, last attempt/result; never speed up sending for monitoring. |
| Bot trader notices | Event-driven handler and reconnect replay; queued/rate-spaced delivery | Last accepted/attempted/delivered notice and queue state, no fake overdue periodic tick. |
| Bot sync/historical scan | Startup/on-demand event-driven tasks with busy flags | Running/duration/outcome and counts, not periodic-success requirements. |
| Desktop/web | Socket reconnects, ESO polling, roster/mail/version polls, file watcher events, upload acknowledgments | Separate backend reachability, current compatibility/auth status, watcher state, last successful ingest; optional clients are not required server dependencies. |

Existing status consists of bot-connected fields, client/ESO presence, socket connection indicators and the **voice session** two-second heartbeat/eight-second lease. None is a general system heartbeat or an authenticated health dashboard. No /health/live or /health/ready routes were found. A static page loading does not establish database, bot, or worker health.

Environment configuration is already well documented in the three .env.example files; operational overrides use an explicit allowlist backed by settings and bot configuration broadcasts. There are no current generic health/log-level/retention settings. Keep service credentials, log paths and hard resource limits outside the browser configuration surface.

## Recommended architecture (proposed, not approved)

### Alternatives

1. **Backend collector + existing MariaDB + bounded local files (recommended).** Fits authenticated sockets, Admin UI, deployment and current queue patterns. Requires explicit failure handling when backend/database is unavailable; the Admin UI cannot monitor a dead backend from inside that backend.
2. **Separate application-managed collector service.** Cross-platform and independently available, but adds another process, credentials, packaging, upgrade path and failure mode. Worth reconsidering if independent outage alerting becomes a requirement.
3. **External telemetry platform.** Good advanced querying/independent monitoring, but adds an external deployment/service and retention/privacy decisions. Not necessary for the initial GuildSync-native feature.

The recommendation is a proposal, not a recorded user selection. No systemd/journalctl/Event Viewer dependency; portable application files, HTTP/Socket.IO, MariaDB, Node standard APIs and Go slog.

### Logs and transport

- Keep existing Log call sites working through variadic compatibility wrappers. Internally use levels debug/info/warn/error/fatal and a structured, versioned event: eventId, instanceId, occurredAt UTC, receivedAt server UTC, service, component, eventName, level, message, redacted context, optional correlationId and server-bound actor/effective user IDs.
- Preserve current console service prefixes; provide bounded rotating JSONL local diagnostics for backend/bot/native desktop. Keep existing Sheets diagnostic file behavior initially; emit the same structured event to the central sink once, not by tailing/re-ingesting its file.
- Implement small service-local Node adapters with one shared wire contract, not imports from a backend entrypoint into the bot. No new npm logging framework is necessary initially. Explicitly supply Wails' slog logger; keep Go diagnostics in a native bounded queue and allow the existing authenticated desktop socket adapter to drain/ack them. Browser/native wrappers share event IDs so one error is not ingested twice.
- Bot uses its existing authenticated socket for batched events and health. Approved web/desktop clients may submit only their own diagnostics, through their existing authenticated/version-admitted sockets; that does not grant access to central logs. Disallow submissions during switched identities to prevent misattribution. Pre-auth/offline native events remain local and are not replayed under a different account. Browser pre-auth errors stay local until the same page authenticates, with no original private payload.
- At-least-once acknowledged delivery, deduped by server-bound source instance and event ID. Ack only after persistence. Rotate local logs separately from the bounded pending spool; replay only unacknowledged spool entries with backoff. Report overflow/dropped counts honestly; finite storage is not lossless forever.
- Source timestamps are informational; retention, pagination and heartbeat expiry use receivedAt. A fresh process gets a fresh instance ID; reject reuse of old instance credentials and ignore old-heartbeat replay.

### Persistence, load, and proposed defaults

- Add `guildsync_system_logs`: server row ID, unique source-instance/event identity, timestamps, level/service/component/event name, optional user/correlation IDs and bounded text/JSON. Index receivedAt + ID and source/level/time. Parameterized filters and cursor pagination; no arbitrary SQL or unbounded regex/search/export.
- Add `guildsync_service_health`: latest instance/component snapshot, receivedAt, status, version, last success/failure, optional safe numeric metrics. Store current state, not a log row for every heartbeat. Reconcile old instances against the active session/server boot identity.
- Existing job records remain authoritative; attach small in-memory job-status hooks and expose bounded snapshots. Persist only useful latest job state or transitions, not sensitive job payloads.
- Proposed defaults: server info/client warn logging; 14-day and 1,000,000-row central caps (whichever first); 100-event / 128 KiB maximum batch; 8 KiB message and 32 KiB serialized event caps; 500 ms or 100-record batch flush; per-source 100 events/minute sustained plus 100-event burst; per-process pending buffer capped at 1,000 events and 8 MiB, whichever first. Server and bot local file cap: 10 MiB per segment, five segments per sink including active; desktop 2 MiB, three segments. Pending spool has its own same-size cap and bounded replay. All limits are proposals, configurable within validated hard bounds.
- Isolate central writes in a small, bounded diagnostics connection pool so diagnostic load cannot fill the application pool's unlimited queue. Probe the actual application pool separately with bounded acquire/query time and safe release even on timeout; a healthy diagnostics pool alone is not application readiness.
- Logging never waits in a business transaction and never rejects an upload, receipt, Discord send, or Sheets operation solely because the central sink is down. Disk-full, database-down, full spool, and sink failure must degrade telemetry visibly without recursion. Keep emergency console/file output independent of normal sink failures.

### Health semantics

- One backend boot identity; bot heartbeats every 30 s, stale after 90 s, with isReady, backend link, gateway ping and worker state. Backend reports uptime/process memory/event-loop delay and separately probes database/listener state. Client presence/heartbeats are optional and expire without degrading global server readiness; background-browser throttling must not page officers.
- States: starting, healthy, degraded, offline/unknown, disabled/paused, stopping. Distinguish a fresh tick from successful work. A stopped/disconnected source is not a successful job. Disabled and not-yet-due jobs are not errors. Use bounded errors and schedule-specific deadlines, including long archive operations.
- Lightweight `/health/live` exposes only process responsiveness; `/health/ready` exposes minimal ready/not-ready with 503 while starting/stopping or critical DB/listener checks fail. No member data, versions, stack traces or credentials in public health endpoints. Bot loss makes detailed system status degraded, not all backend ingestion unavailable. Required deployment dependencies must be explicit.
- In Admin, show source, status/reason, last-seen age, last success/error, next run and queue summaries. No active external Google/Discord API call per screen refresh: use worker outcomes and bounded cached checks. When the backend itself is unreachable, show disconnected/last-known timestamp rather than a cached green status. Independent outage alerting is future work, not a claim of this design.

### Access, privacy, and failure lifecycle

- Admin-only System Health and Logs sections in both clients, with service/level/component/time filters, bounded text search, cursor pagination and explicit refresh. Initial version polls the shared authorized snapshot at 30 s only while visible; pause on hidden tab/logout. Avoid a new live log broadcast room until required.
- Read permission requires a currently allowed human admin in their own account and full Admin view, rechecked at each request. Never accept a client-supplied role/source/user ID as authority. Bots submit their own telemetry but cannot read logs; viewers/users submit only bounded self-diagnostics.
- Redact before any file, console, database, socket or export sink: bot/JWT/OAuth tokens, auth/cookie headers, passwords, secrets, private keys/service-account JSON, request URLs with credentials, home directories/file paths and arbitrary request bodies. Serialize Error stacks safely. Do not collect SavedVariables, chat/DM content, roster notes, receipt bodies or complete socket payloads by default. Explicitly allow operational identifiers/counts when necessary. UI renders text safely; redact again at ingress because clients are untrusted.
- Controlled shutdown marks stopping, stops accepting new work, pauses producers, waits a bounded time for in-flight operations, flushes telemetry and closes sockets/listeners/pools once. Preserve existing voice-mute release and raffle lock/recovery behavior. For interrupted deferred sheet reads, retain/recover intent rather than silently drop it.
- Fatal Node observation uses uncaughtExceptionMonitor and synchronous bounded emergency recording without suppressing nonzero exit. Unhandled rejections remain fatal under the configured Node policy; do not add a listener that silently changes it. Go panic logging may record then re-panic; do not recover into a healthy-looking process. Nothing can guarantee collection after a hard kill, power failure or runtime failure before initialization.

## Scope and delivery

Phase one includes structured logs, bounded persistence/fallback, service/job status, authorization, identical web/desktop Admin panels, lifecycle cleanup, configuration, packaging and tests. It does not include OS log scraping, a new deployment service, automatic restarts, public diagnostics, scraping private user data, bulk old-log import, or Discord alert messages.

The implementation checklist is in [the proposed plan](superpowers/plans/2026-12-02-system-health-and-logging.md). Review and approve the approach before product changes. Baseline dependency installation/test runs belong to implementation preparation and were intentionally not performed during this source-only audit.
