# System Health and Centralized Logging

This guide covers the completed System Health dashboard, the centralized System Logs viewer, the shared logging and health runtime, desktop diagnostic reporting, and the operational work needed to deploy or extend them.

The subsystem is implemented on the backend, Discord bot, web administration client and Wails desktop client. It does not add an external monitoring, paging or alert-delivery service.

## Contents

- [System Health overview](#system-health-overview)
- [System Logs overview](#system-logs-overview)
- [Administration navigation and permissions](#administration-navigation-and-permissions)
- [Logging architecture](#logging-architecture)
- [Supported services and health metrics](#supported-services-and-health-metrics)
- [Log severity definitions](#log-severity-definitions)
- [Environment variables and defaults](#environment-variables-and-defaults)
- [Administrative configuration](#administrative-configuration)
- [Database schema and migrations](#database-schema-and-migrations)
- [Log retention and cleanup](#log-retention-and-cleanup)
- [Local fallback files and rotation](#local-fallback-files-and-rotation)
- [Failure and recovery behavior](#failure-and-recovery-behavior)
- [Security and credential redaction](#security-and-credential-redaction)
- [Desktop diagnostic reporting and privacy](#desktop-diagnostic-reporting-and-privacy)
- [Developer examples](#developer-examples)
- [Registering additional services and workers](#registering-additional-services-and-workers)
- [Troubleshooting](#troubleshooting)
- [Deployment](#deployment)
- [Upgrade](#upgrade)
- [Rollback](#rollback)
- [Known limitations](#known-limitations)

## System Health overview

System Health answers whether the backend, Discord bot, database and background workers are currently doing useful work. It is not only a process-alive check:

- A process can be alive while its Discord gateway, backend socket, database or scheduled worker is unhealthy.
- Every component reports a written state, reason, last observation and functional evidence.
- The backend combines component states into service and overall states.
- Durable transition history records outages and recoveries; routine heartbeats are not written as history.
- The dashboard shows component counts, per-service details, connected instances, latency, pending/failed work, log activity, recent warnings/errors and transitions.
- Health collection is best-effort telemetry. A logging or health failure never fails the business operation being observed.

Implemented sources include the backend process and listeners, the MariaDB dependency, backend background workers, the Discord bot and gateway, the bot's authenticated backend socket, bot workers, and authenticated web and desktop client connections. Client rows prove connection liveness through existing Engine.IO heartbeats; they do not prove native worker health.

The summary is held in memory and persisted when the database is available. A completely offline backend cannot serve its own dashboard. Use the lightweight `/health/live` and `/health/ready` probes for external liveness/readiness checks.

### Reading and navigating the dashboard

- Click a component-status count to show the current components in that state. Click it again, or **Show all components**, to clear the filter. Health states are not log severity filters.
- Each service instance has one overall status and a component count. The component table explains individual problems; **Instance logs** opens the matching service/instance in System Logs.
- Work evidence appears separately from instance identity and liveness. Expanded component details follow new health snapshots, and delayed detail requests cannot restore an old failure over newer data.
- **Service history** is collapsed until needed. The overview's outages/recoveries list excludes ordinary startup transitions; the underlying history retains them. The selected time period applies to history and log statistics, not current health.
- Recovery links include informational events as well as warnings/errors, and keep the affected instance and surrounding time window. Returning from logs opens the corresponding service and clears a conflicting state filter.
- Past errors remain searchable after recovery. A historical error is not proof of a current failure. Repeated delivery of the same log row is shown once; different events with the same message remain distinct.
- Mouse-wheel and trackpad scrolling over tables continue scrolling the page. Tables retain horizontal scrolling where needed; service history and long stack traces remain independently expandable.

## System Logs overview

System Logs is the administrator-facing, searchable view of structured events from the backend, Discord bot and opted-in desktop clients.

Open **Admin → System Logs** during normal operation; an error is not required. Leave the severity selection empty to browse all retained events, or choose **INFO** to focus on routine activity. Start with **Historical → Last 24 hours** for recent activity, or switch to **Live** to watch the next operation. The default stores INFO and higher. To collect more detail, temporarily lower the global or per-service minimum to DEBUG in **Admin → Diagnostics Settings**, then restore it. Changing the minimum does not recover entries that were never stored.

- Existing backend `Log(message)` calls continue to work and default to INFO. The bot's existing `src/helper.js` export also remains supported.
- Explicit levels are `trace`, `debug`, `info`, `warn`, `error` and `fatal`.
- Errors preserve message, stack and cause within bounded limits.
- Metadata is serialized, redacted and bounded.
- A correlation ID groups events for one operation or request without exposing a session token.
- Stored events include event ID, occurrence and receipt times, severity, service, instance, hostname, version, message, optional metadata, stack and correlation ID.
- The viewer supports word or exact-phrase search, service/severity filters, custom and preset ranges, sorting, paging, table and console layouts, expansion, copy, export and a resumable live tail.
- The backend validates and authorizes every read. The browser never receives an unbounded result set. If a historical search exceeds the page cap, the viewer shows that limit; narrow the time range or filters. When the live viewer detects a skipped delivery, use Historical with the same filters to find retained rows. Live streaming is best-effort.
- Repeated delivery is idempotent through the unique `(service, instance_id, event_id)` key.

Detailed route and socket signatures are in [System logging](system-logging.md). Shared dashboard rendering is in `web/src/system-diagnostics.js`; the desktop copy is kept byte-identical.

## Interface previews

These images are rendered from the production System Diagnostics renderer with representative fixture data. They show the layouts without exposing a production account, host or log payload.

![System Health dashboard with service states, component metrics, log activity and recent transitions](images/system-health.png)

![System Logs viewer with filters, severity totals and an expanded error entry](images/system-logs.png)

## Administration navigation and permissions

The Admin area has four destinations:

| Destination | Purpose |
| --- | --- |
| Administration | Existing GuildSync administration settings. |
| System Health | Service/component state, instances, metrics, transitions, recent errors and log activity. |
| System Logs | Search, filter, inspect, live-tail, copy and export stored events. |
| Diagnostics Settings | Collection, level, retention, fallback, health thresholds and maintenance actions. |

Two checks are required:

1. The signed-in account must be an allowed GuildSync account with an admin role (including the current role-preview result).
2. Its Discord user ID must appear in the deployment-level `GUILDSYNC_SYSTEM_ADMIN_IDS` allowlist.

The allowlist is deliberately separate from guild administration. An empty or unset list denies everyone. It is re-read for every HTTP request and socket event, including live subscriptions. A switched account, demotion, logout, stale token, bot connection or voice-only socket cannot retain access. The Admin tab shows the diagnostics destinations only when the session reports that result, so switching accounts or losing administrator access returns the page to Administration; the server still answers an explicit access-required state whenever the check fails.

Responses are private (`no-store`). Do not place these routes behind a shared cache.

## Logging architecture

```text
backend / Discord bot
  Log(...) -> level filter -> normalize/redact -> bounded memory queue
                                              |-> central batch writer -> MariaDB
                                              |-> rotated JSONL fallback (on failure)
                                              `-> sanitized console output

Discord bot -> authenticated Socket.IO -> backend receiver -> same central writer

desktop client (opt-in) -> authenticated desktop socket -> validation/redaction
                                                        -> same central writer

backend health registry -> in-memory snapshot -> health API/socket -> dashboard
                       |-> transition queue -> guildsync_health_history
                       `-> periodic snapshot -> guildsync_service_health

web or desktop Admin UI -> authenticated HTTP/socket -> backend query layer
```

Key properties:

- Producers return immediately after enqueueing; business code does not await a database insert.
- The central store uses a small dedicated diagnostics pool, not the application data pool.
- Inserts are batched and parameterized. The backend re-validates and redacts bot and desktop payloads.
- The bot submits through its existing authenticated connection and never receives database credentials.
- Live log events are emitted only after persistence. There is no public log broadcast.
- Health transitions are logged with stable IDs and are written to both transition history and centralized logs.
- Health snapshot persistence is separate from business data and degrades to an in-memory snapshot when storage is unavailable.

## Supported services and health metrics

### Backend components

The backend registers:

- Service/listener components: `backend`, `guildsync-api`, `mafia-api`, `health-history`, `logging`.
- Event-driven components: `roster-sync`, `banking-sync`, `guild-applications`, `discord-membership-sync`, `trader-sync`, `chat-sync`, `trader-notifications`, `sheet-change-sync`.
- Scheduled workers: `receipt-lease-sweep`, `sheets-export`, `sheets-moves`, `raffle-processing`, `fundraising`.
- Dependency: `database` (real application-pool `SELECT 1`).

Optional workers report `Disabled` when their feature flag is off. Event-driven components remain `Unknown` until real work arrives, so a quiet feature is not falsely labelled healthy or broken.

### Discord bot components

The bot registers:

- `discord-bot` (service), `discord-gateway` and `backend-socket` (connections), `operational-config` (configuration evidence).
- Event-driven: `discord-membership-sync`, `guild-applications`, `trader-notifications`.
- Scheduled workers: `membership-dms`, `onboarding`, `voice-mute`, `raffle-announcements`, `archive-announcements`, `community-highlights`.

Bot feature flags mark irrelevant workers `Disabled`. Gateway readiness and authenticated-socket state are reported separately from individual worker work.

### Client connections

Each authenticated GuildSync connection — the desktop client or a browser tab — is an instance in the `desktop` service. The row reports connection liveness, client type (web or desktop) and client version. Account names and tokens are not shown. Detailed diagnostics are separately opt-in and come from the desktop client only.

### Metrics and evidence

| Field | Meaning |
| --- | --- |
| `state` / `reason` | Current derived state and a short explanation. |
| `lastHeartbeat` / `lastCheckAt` | Last producer observation and last completed check. |
| `startedAt` / `uptimeSeconds` | Process or component start and elapsed uptime. |
| `lastSuccessfulOperation` / `lastFailedOperation` | Most recent observed success or failure. |
| `lastError` | Redacted error summary of the failure that is still unresolved, never a credential or full payload. Cleared by the next successful check or operation; `lastFailedOperation` keeps the timestamp. |
| `responseLatencyMs` | Observed operation or API latency where available. |
| `pendingWorkCount` / `failedWorkCount` / `retryCount` | Queue and retry evidence where the worker exposes it. |
| `restartCount` | Reported only when a producer can supply a real value; never invented. |
| `expectedIntervalMs` / `maxRunMs` / `nextRunAt` | Scheduled-work expectations used for overdue and stuck detection. |
| `functionalEvidence` | Why the state is credible, such as `listeners-and-database` or `successful-operation`. |
| `metrics` | Bounded numeric/boolean/string evidence such as CPU, RSS, heap, queue depth and database timing. |

Missing hostnames, queue sizes and restart counts remain blank/null rather than being estimated. Service summaries aggregate component rows, while instances remain distinct.

### Health states

| State | Meaning |
| --- | --- |
| `Operational` | Current evidence says the component is doing its job. |
| `Starting` | Process or listener is coming up; not yet proven ready. |
| `Stopping` | Graceful shutdown has begun. |
| `Warning` | Heartbeat/progress is late, a recent operation failed, or attention is needed. |
| `Degraded` | Work is impaired, stuck or repeatedly failing. |
| `Unreachable` | Remote heartbeat is absent or the connection is gone; process state is unknown. |
| `Offline` | Listener/connection is closed, or the process reported a graceful stop. |
| `Unknown` | No current evidence yet. |
| `Disabled` | Intentionally disabled by configuration. |

The overall state uses priority `Offline`, `Unreachable`, `Stopping`, `Degraded`, `Warning`, `Starting`, `Unknown`, `Operational`, `Disabled`. Every UI state also carries a written label and glyph, so colour is not the only signal.

Heartbeat defaults: 15 seconds; stale Warning at 45 seconds; Unreachable at 90 seconds. The database check runs every 30 seconds with a 3-second deadline. Stale must be at least twice the heartbeat; unreachable must exceed stale plus one heartbeat.

## Log severity definitions

| Severity | Numeric | Use |
| --- | --- | --- |
| `TRACE` | 0 | Very detailed diagnostic flow; normally disabled. |
| `DEBUG` | 1 | Developer troubleshooting detail; opt-in. |
| `INFO` | 2 | Normal lifecycle, successful work and important state changes. This is the default and what legacy `Log(message)` uses. |
| `WARN` | 3 | Recoverable or unexpected condition that needs attention; the UI labels it “Warning”. |
| `ERROR` | 4 | An operation failed but the process continues. Include an Error object when available. |
| `FATAL` | 5 | Process-fatal failure written through the emergency path immediately before a nonzero exit. |

A minimum level filters lower-severity events before storage. `SYSTEM_LOG_LEVEL` is the global minimum; per-service overrides can be set with `SYSTEM_LOG_BACKEND_LEVEL` and `SYSTEM_LOG_BOT_LEVEL`. Unknown levels fall back to INFO. Console output and central storage are separate controls.

## Environment variables and defaults

The backend and bot `.env.example` files document the shared settings. The bot does not need direct database access. Routine values can be changed live in Diagnostics Settings; startup defaults come from each process's environment.

### Logging

| Variable | Default | Notes |
| --- | --- | --- |
| `SYSTEM_LOG_ENABLED` | `true` | Central persistence, buffering and fallback. Console output has its own switch. |
| `SYSTEM_LOG_LEVEL` | `INFO` | `TRACE`, `DEBUG`, `INFO`, `WARN`, `ERROR` or `FATAL`. |
| `SYSTEM_LOG_BACKEND_LEVEL` | blank (inherit) | Backend-only stored minimum. |
| `SYSTEM_LOG_BOT_LEVEL` | blank (inherit) | Bot-only stored minimum. |
| `SYSTEM_LOG_RETENTION_DAYS` | `30` | 1–365 days, using backend receipt time. |
| `SYSTEM_LOG_MAX_ROWS` | `500000` | 100–5,000,000 rows. |
| `SYSTEM_LOG_BATCH_SIZE` | `100` | 1–500 records per producer batch; wire byte limits can split it further. |
| `SYSTEM_LOG_FLUSH_INTERVAL_MS` | `1000` | 100–60,000 ms. |
| `SYSTEM_LOG_LIVE_ENABLED` | `true` | Internal post-persistence callbacks; not a public broadcast. |
| `SYSTEM_LOG_CONSOLE_ENABLED` | `true` | Sanitized host console output. |
| `SYSTEM_LOG_FILE_FALLBACK` | `true` | Write undelivered events to bounded local segments. |
| `SYSTEM_LOG_FALLBACK_DIR` | `logs/system-fallback` | Relative to the service root, or an absolute service-owned directory. Do not share a spool between processes. |
| `SYSTEM_LOG_FALLBACK_FILE_BYTES` | `1048576` | 32 KiB–10 MiB per segment. |
| `SYSTEM_LOG_FALLBACK_FILES` | `5` | 1–20 retained segments, including active. |
| `SYSTEM_LOG_FALLBACK_MAX_BYTES` | `5242880` | 32 KiB–256 MiB total; oldest segments are removed first. |
| `SYSTEM_LOG_FALLBACK_RETENTION_DAYS` | `30` | 1–365 days. |
| `SYSTEM_LOG_QUEUE_LIMIT` | `1000` | 1–10,000 events in memory. |
| `SYSTEM_LOG_QUEUE_BYTES` | `4194304` | 32 KiB–16 MiB. Either queue limit can drop an event. |
| `SYSTEM_LOG_WRITE_TIMEOUT_MS` | `3000` | 50–10,000 ms per sink/transport attempt. |
| `SYSTEM_LOG_SHUTDOWN_TIMEOUT_MS` | `5000` | 100–15,000 ms overall graceful flush deadline. |
| `SYSTEM_LOG_EXPORT_MAX_ROWS` | `10000` | 1–50,000 rows in one HTTP export. |
| `GUILDSYNC_SYSTEM_ADMIN_IDS` | blank | Comma-separated Discord user IDs allowed to read diagnostics; each must also be a current GuildSync admin. Blank denies everyone. |

### Health

| Variable | Default | Notes |
| --- | --- | --- |
| `SYSTEM_HEALTH_HEARTBEAT_INTERVAL_SECONDS` | `15` | 5–300 seconds. |
| `SYSTEM_HEALTH_STALE_SECONDS` | `45` | 10–3,600; forced to at least twice the heartbeat. |
| `SYSTEM_HEALTH_UNREACHABLE_SECONDS` | `90` | 15–7,200; forced above stale plus one heartbeat. |
| `SYSTEM_HEALTH_DESKTOP_RETENTION_SECONDS` | `300` | 30–86,400; a desktop instance row is removed this long after its last heartbeat. |
| `SYSTEM_HEALTH_DB_CHECK_INTERVAL_SECONDS` | `30` | 10–3,600 seconds. |
| `SYSTEM_HEALTH_DB_TIMEOUT_MS` | `3000` | 100–10,000 ms. |
| `SYSTEM_HEALTH_HISTORY_RETENTION_DAYS` | `30` | 1–365 days. |
| `SYSTEM_HEALTH_HISTORY_MAX_ROWS` | `500000` | 100–5,000,000 transitions. |
| `SYSTEM_HEALTH_OPTIONAL_COMPONENTS_ENABLED` | `true` | When false, optional components are reported Disabled. |
| `SYSTEM_HEALTH_FALLBACK_DIR` | `logs/health-fallback` | Separate health-transition spool per service. |

The health history queue uses the same memory, disk, rotation and timeout limits as logging. Configuration values are bounded and shown with their effective source in Diagnostics Settings.

## Administrative configuration

Admin → Diagnostics Settings exposes routine controls without editing `.env`:

- logging enabled, global/per-service minimum levels, retention, row cap, live callbacks and console output;
- batch size, flush interval, queue limits, write/shutdown timeouts and export cap;
- fallback enabled, directory/budget/retention and file rotation;
- health heartbeat, stale/unreachable thresholds, disconnected desktop retention, database-check timing, history retention and optional-component monitoring;
- stored totals, oldest/newest entry, approximate table size when exposed, queue depth, dropped/failed counts, last successful flush, fallback status and last cleanup.

Settings are validated before saving. Health threshold relationships must remain valid; resource ceilings are enforced. Every setting shows whether its value came from a built-in default, startup environment or an administrator override. The effective source is not hidden.

Destructive actions require a second confirmation:

- run retention cleanup;
- delete entries older than a chosen date;
- reset diagnostic statistics.

Settings changes, cleanup requests/completions and deletions are written to `guildsync_admin_audit`. Ordinary log retention and delete-before actions never remove audit rows.

## Database schema and migrations

Startup creates and upgrades the diagnostics schema idempotently. Reference SQL lives in:

- `migrations/20261202_system_logs.sql`
- `migrations/20261202_system_health.sql`
- `migrations/20261203_admin_audit.sql`

### `guildsync_system_logs`

Stores centralized events:

- identity: `row_id`, unique `(service, instance_id, event_id)`;
- timing: `occurred_at` (producer), `received_at` (backend receipt);
- content: `severity`, `message`, `metadata_json`, `error_stack`;
- context: `service`, `instance_id`, `hostname`, `correlation_id`, `application_version`;
- schema: `format_version`.

Read-path indexes cover receipt time, occurrence time, service, severity, service+severity, correlation, instance, hostname and version. The base schema creates them; startup also adds the four newer instance/hostname/version/correlation-time indexes to an existing table after checking `information_schema.STATISTICS`. A duplicate or concurrent `ALTER` is ignored and remaining indexes continue. Non-MySQL test databases without `information_schema` still use the additive table.

### `guildsync_service_health`

Stores the latest observation per collector/service/instance/component, with state, sequence, observation time and bounded snapshot JSON. The primary key is `(collector_id, service, instance_id, component)`; `observed_at` is indexed.

### `guildsync_health_history`

Stores unique transitions with producer event identity, collector, service, instance, component, from/to states, observation and receipt times and snapshot JSON. It has a unique producer/instance/event key and time, service/component and instance indexes. Older replay cannot overwrite a newer sequence from the same collector.

### `guildsync_admin_audit`

Stores actor, action, bounded details and creation time. It is separate from system logs so log cleanup cannot erase administrative history.

The schema is additive. Required application migrations still gate core startup. Diagnostics Settings initializes separately after the application starts listening, using the bounded diagnostics database connection. If the audit table cannot be initialized, Diagnostics Settings stays unavailable and mutating controls are not served; core GuildSync stays up and logging can use its local fallback. Apply the reference SQL through the normal migration process if startup DDL is restricted, then restart to reinitialize Diagnostics Settings. The general Admin settings cannot write diagnostics options.

## Log retention and cleanup

- Backend retention defaults to 30 days and 500,000 rows.
- Cleanup runs after successful batches and on a minute timer.
- Expired rows are removed by backend receipt time, then rows beyond the cap are removed oldest-first.
- A failed cleanup does not stop guild operations; a later retry is idempotent.
- An interrupted batch can temporarily leave rows above the cap until cleanup succeeds.
- Per-desktop-client reports are additionally capped at 1,200 stored rows, pruned oldest-first after each accepted report.
- Health transition history defaults to 30 days and 500,000 rows, pruned each minute.
- Fallback segments expire after 30 days by default and are also bounded by count and total bytes.
- Admin audit rows are retained independently; there is no automatic audit-retention rule in this feature.

The effective values and last cleanup result are visible in Diagnostics Settings. Choose retention and caps that fit the database volume and the administrator's investigation window; a very large cap with a short retention still requires cleanup to keep the table bounded.

## Local fallback files and rotation

When central delivery fails, producers write private JSONL segments using an atomic temporary-file rename:

- Backend default: `NodeJS/GuildSync-Backend-Server/logs/system-fallback/`
- Bot default: `NodeJS/GuildSync-Discord-Bot/logs/system-fallback/`
- Health transitions: the corresponding `logs/health-fallback/` directory

Segment names match `system-log-<timestamp>-<uuid>.jsonl`; the writer owns only that pattern. Files are created with owner-only permissions where supported and are never shared between processes. Default rotation is 1 MiB per segment, 5 segments, 5 MiB total, 30-day expiry. Oldest segments are evicted first when the total budget is reached. On recovery, existing segments are replayed before newer memory entries; a segment is removed only after all its batches are acknowledged. Replayed event IDs are stable, so a partial replay is safe.

The desktop client has a separate local diagnostic log, not a central fallback spool:

- Windows: `%AppData%\GuildSync\diagnostics`
- macOS: `~/Library/Application Support/GuildSync/diagnostics`
- Linux: `$XDG_CONFIG_HOME/GuildSync/diagnostics` or `~/.config/GuildSync/diagnostics`

`desktop.log` is capped at 512 KiB with three backups, about 2 MiB total, and rotates with owner-only permissions where supported.

Do not commit fallback directories, local diagnostic files, production logs or `.env` files. They are runtime data and may contain operational details even after redaction.

## Failure and recovery behavior

| Failure | Behavior | Recovery |
| --- | --- | --- |
| Database unavailable during logging | Business work continues. Logs queue in bounded memory, then spill to private JSONL segments. Health uses its in-memory snapshot. | Restore database; scheduled flush replays fallback before newer entries. |
| Database unavailable during health persistence | Dashboard keeps the current in-memory snapshot; historical reads that require the database fail explicitly. | Restore database; snapshots and transitions resume on the next heartbeat. |
| Log queue full | New entries are dropped, a single console warning explains suppression, and counters increase. Expensive formatting is skipped for entries that cannot be retained. | Let the queue drain or raise limits deliberately; investigate the producer and storage. |
| Fallback disk full or unwritable | Memory retention continues; disk errors increment failure counters; oldest segments may be evicted when possible. | Free space, fix ownership/permissions, verify the directory is service-owned. |
| Bot disconnected from backend | Bot health shows the backend socket Offline/Warning; logs queue/spool locally. | Reconnect; heartbeat and fallback replay resume without duplicate rows. |
| Stale remote producer | Last heartbeat ages into Warning, then Unreachable. Old snapshots are not treated as current proof. | Restore the producer or remove the stale instance; new heartbeats recover it. |
| Backend restart | Snapshot is rebuilt from fresh producer evidence. Previous collector snapshots are historical, not current proof. | Wait one heartbeat; components report Starting/Unknown until evidence arrives. |
| Worker operation exceeds `maxRunMs` | Component becomes Degraded with an overdue-operation reason. | Fix the worker; the next success restores Operational. |
| Scheduled worker misses its interval | Progress becomes Warning/Degraded according to the configured thresholds. | Check feature enablement and worker exceptions. |
| Authorization changes | Live subscriptions are revoked; subsequent reads fail closed. | Sign in with a currently allowed system administrator. |
| Graceful shutdown/fatal error | SIGINT/SIGTERM performs a bounded flush; fatal errors write a bounded emergency segment and exit nonzero. | Restart; inspect local console/fallback and system service logs. |
| Hard kill, power loss or parser failure before logger initialization | Not guaranteed captured or sanitized. | Use service-manager stdout/stderr and platform diagnostics. |

Logging is bounded best-effort delivery, not unlimited or lossless storage. Monitoring never becomes a business dependency: a failed health or log sink does not turn a successful guild operation into a failed one.

## Security and credential redaction

- System diagnostics require the deployment allowlist **and** a current GuildSync admin role. The check is repeated for every request, socket event and live subscription; cached roles are not authorization.
- HTTP responses are `no-store`; bot/desktop submissions require authenticated connections; anonymous, ordinary human and voice-only clients cannot submit diagnostic data.
- The backend validates and redacts bot and desktop payloads again rather than trusting producer sanitization.
- Redaction covers passwords, JWTs, Discord/bot/API tokens, authorization and cookie fields, session identifiers, private keys, known secret environment values and user-home path prefixes. Request bodies, SavedVariables contents, chat/DM bodies and complete personal paths are excluded.
- Serialization is bounded by depth, node count, field count and text size. Cyclic, oversized or unserializable metadata is summarized.
- CSV exports re-apply redaction and prefix spreadsheet formula characters to reduce formula-injection risk. UI rendering escapes untrusted text.
- Log messages are capped at 8 KiB; serialized events are capped at 32 KiB. These limits do not lift the prohibition on logging secrets or full business payloads.
- Do not use a session token as a correlation ID. Use a random request/job ID that has no authentication value.
- Pattern matching is a defense in depth, not permission to collect sensitive data. Old logs written before this feature are not retroactively sanitized.

## Desktop diagnostic reporting and privacy

Desktop diagnostics are off by default. The local log exists for support, but it is not uploaded merely because it exists.

The user can:

- enable or disable detailed remote reporting;
- choose indefinite reporting or a 1-hour, 24-hour, 72-hour or 7-day window;
- view, copy or export the local log through a native save dialog;
- send one manual report without enabling automatic reporting.

Reports use the existing authenticated desktop socket. The server validates the client, platform, timestamps, severities and event names; bounds payloads to 256 KiB and 100 events; rejects future/stale events; and rate-limits automatic reports to six per hour per user/client and manual reports to four per hour. Automatic retries are spaced at least four minutes apart. Accepted rows use service `desktop`, a client-derived instance ID and a 1,200-row per-client cap.

Recorded information includes application version, OS/architecture, startup/shutdown, connection changes, authentication status and role (never the token), ESO process detection, AddOn/SavedVariables presence, watcher state, synchronization success/failure, queue/upload state and relevant errors. SavedVariables contents, chat, credentials and complete personal paths are never written. See [Desktop Diagnostics](desktop-diagnostics.md) for the exact local controls and data boundary.

## Developer examples

Use the existing logger; do not create a second logging stack or write directly to the database.

### Normal log entry

```js
// Backend: guildsync-backend-server.js or a module it imports.
import {Log} from './system-log.js';

Log('Roster refresh completed.');
```

```js
// Discord bot: src/helper.js re-exports the same API.
import {Log} from './helper.js';

Log('Membership sweep completed.');
```

Legacy `Log('message')` is INFO. Explicit methods are preferred for new code.

### Warning or error

```js
Log.warn('Discord gateway is reconnecting.', {
  attempt,
  correlationId: runId
});

try {
  await uploadRosterSnapshot(snapshot);
} catch (error) {
  Log.error('Roster upload failed.', error, {
    correlationId: runId,
    guildId
  });
  throw error;
}
```

Pass the Error object rather than `error.message` or `String(error)` so the stack and cause are preserved. Do not include tokens, session IDs, request bodies or full SavedVariables.

### Structured metadata and correlation identifiers

```js
const correlationId = crypto.randomUUID();

Log.info('Banking import started.', {
  correlationId,
  source: 'GuildSyncBanking',
  entryCount: rows.length
});

Log.info('Banking import finished.', {
  correlationId,
  inserted,
  skipped: rows.length - inserted
});
```

Metadata is bounded and redacted. Use the same correlation ID for all events in one operation so the viewer's correlation link is useful. Correlation IDs are not authentication factors.

### Logging an Error with a stack trace

```js
try {
  await processSheet(job);
} catch (error) {
  Log.error('Sheet processing failed.', error, {
    correlationId: job.id,
    sheet: job.name
  });
  throw error;
}
```

`Log.error(message, error, metadata)` records the message, redacted stack/cause and metadata. `Log.fatal` is reserved for process-fatal paths; ordinary caught errors are ERROR.

### Registering a health-monitored component

Add a scheduled component to the backend catalog in `system-health-runtime.js` (or the bot's `workers` map) so it is registered at startup:

```js
const catalog = {
  // ...existing components...
  'inventory-audit': {
    kind: 'worker',
    expectedIntervalMs: 300000,
    maxRunMs: 120000
  }
};
```

Use a stable name matching `^[\w.-]{1,80}$`. Register at startup, before reporting work. Health reporting is optional telemetry, but a registered worker should provide periodic evidence so it does not remain Unknown.

### Reporting successful and failed worker operations

Wrap the unit of work with `withHealth`. It records start/finish, latency, success/failure and a stuck operation, and rethrows the original error:

```js
import {withHealth} from './system-health-hooks.js';

async function runInventoryAudit() {
  return withHealth(
    'inventory-audit',
    async () => auditInventory(),
    {
      check: true,
      workCount: result => result?.checked ?? 0
    }
  );
}
```

`workCount` returns the amount of work actually completed. Zero means the check ran but no work was due, which is not a failure. Use `expectedIntervalMs` for a worker that should make progress on a cadence; use `maxRunMs` for a hard overdue-operation threshold.

If existing code catches its own error, report it explicitly and then preserve the original control flow:

```js
import {healthFailure, healthSuccess} from './system-health-hooks.js';

try {
  const result = await auditInventory();
  healthSuccess('inventory-audit', {checked: result.checked});
} catch (error) {
  healthFailure('inventory-audit', error, {retry: true});
  Log.error('Inventory audit failed.', error, {correlationId});
  // Re-throw or handle according to the caller's existing policy.
  throw error;
}
```

`reportHealth`, `healthFailure` and `healthSuccess` never throw into business code. `withHealth` is the preferred wrapper because it also tracks in-flight work and stuck operations.

### Reporting component health transitions

A transition is produced whenever a component's derived state changes. Report evidence; do not try to write the transition row directly:

```js
import {reportHealth} from './system-health-hooks.js';

reportHealth('inventory-audit', {
  state: 'Degraded',
  reason: 'Inventory API returned repeated 503 responses.',
  lastError: 'HTTP 503',
  failedWorkCount: failures
});

// After recovery:
reportHealth('inventory-audit', {
  state: 'Operational',
  reason: 'Inventory API recovered.',
  lastSuccessfulOperation: new Date().toISOString()
});
```

The registry derives the effective state (including disabled, stale, unreachable and stuck cases), writes a transition with a stable event ID, emits a centralized log entry, and publishes the live snapshot. Do not report `Operational` merely because the process is alive; include functional evidence or a completed operation.

## Registering additional services and workers

1. Choose a service name (`backend`, `discord-bot`, `desktop`, or a new service that has a real producer and authentication path).
2. Add the component to the backend catalog or bot worker map. Use `kind` (`service`, `listener`, `connection`, `event`, `worker`, `dependency`) that describes the evidence.
3. Set `expectedIntervalMs` for scheduled progress and `maxRunMs` for a stuck-operation ceiling. Do not invent either value.
4. Wrap operations with `withHealth`; use `check: true` and a `workCount` callback for polling workers.
5. For event-driven work, call `withHealth` around each real operation; do not mark the component Operational just because the process booted.
6. Report optional features as `Disabled` when their flag is off. Do not leave a disabled worker in `Unknown`.
7. Keep metrics numeric or short labels. Never include credentials, message bodies, full SavedVariables or personal paths.
8. Add a test that covers success, failure and the disabled path. Run the full backend and bot suites.

The registry is bounded at 512 components, 128 remote producers and 50 components per heartbeat. Registration beyond those limits is rejected atomically rather than growing memory without bound. Remote entries expire after 24 hours without a heartbeat.

If a new service runs in a separate process, it needs an authenticated transport to the backend. Do not add an unauthenticated health-ingestion endpoint. The existing bot pattern is the reference: explain the component locally, send a bounded heartbeat over the authenticated socket, and let the backend validate it.

## Troubleshooting

### Account switching while Admin is open

A switch first invalidates the old identity and disconnects its socket. The desktop must finish its compatibility handshake before Admin panels request data again. The page can remain on Admin while this happens; the server still applies the target account's permissions, including refusing diagnostics while switched.

A failed reminder-access request stops automatic loading until an explicit access refresh or reconnect. Rendering the page never immediately retries that failure. Clearing Admin panels also invalidates old configuration, receipt-preview and spreadsheet-queue reads/saves so their completions cannot repopulate the next account's state or keep its loading flag stuck. Reconnect refreshes the current account's access and resumes normal loading.


| Symptom | Check | Action |
| --- | --- | --- |
| Admin pages are missing or show access required | `GUILDSYNC_SYSTEM_ADMIN_IDS` includes the Discord ID; account is an allowed GuildSync admin; role preview is admin | Add the ID, restart/reload configuration, sign in again. Empty allowlist denies everyone. |
| HTTP 401 / socket rejected | Session expired or connection is a bot/voice-only client | Sign in with a normal administrator session; bots cannot read diagnostics. |
| HTTP 403 after a role change | Current authorization is rechecked; cached access is not used | Restore the admin role or allowlist entry, then retry. |
| No logs appear | Collection enabled; service/level threshold; active filters; database/fallback health; queue counters | Lower the threshold only while diagnosing, clear filters, inspect Diagnostics Settings and fallback status. |
| Logs appear in console but not centrally | Database write errors, disabled central logging, bot transport disconnected, or a per-service level override | Check last failure/stats, restore the database/socket, inspect fallback files. |
| Duplicate-looking events | Persisted counters include retry attempts, not unique rows; check event IDs | Compare event IDs; do not disable the unique key. A lost acknowledgement can legitimately retry. |
| Health is stale or Unreachable | Producer heartbeat, bot socket, backend listener, database check | Restore the producer; wait for a heartbeat. Check host clock skew if timestamps are future/stale. |
| Health is Warning after one failed operation | `lastError`, failed count, latency | Fix the operation. A later success returns Operational; a check with no work is not a failure. |
| Worker remains Unknown | It has never observed real work | Send a heartbeat/operation report, or mark it Disabled if its feature is off. |
| Worker is Degraded despite heartbeats | `expectedIntervalMs`, `maxRunMs`, progress metric | Check for a stuck operation or an overdue scheduled tick. |
| Database schema initialization fails | DDL privileges and `information_schema` access | Apply the reference migrations through the deployment process or grant narrowly scoped schema privileges. Logging continues locally meanwhile. |
| Fallback directory errors | Ownership, symlinks, disk space, permissions | Use a private service-owned directory; do not share a spool between backend and bot. |
| Desktop reports do not arrive | Reporting is opt-in, temporary window expired, rate limit reached, client version/session | Enable reporting or use manual send; check the client diagnostics state and server counters. |
| Desktop data contains a personal path/token | Redaction is pattern-based | Treat it as a bug: remove the value, add a regression test, and do not rely on redaction as permission to collect secrets. |
| High CPU or dropped counts during an incident | Queue depth, dropped/failed counters, fallback size, log volume | Reduce noisy producers or levels, restore storage, and tune limits deliberately. Saturation intentionally drops before expensive formatting. |
| Health page is empty after backend restart | In-memory snapshot is rebuilt; producers need a heartbeat | Wait one interval and refresh. Previous snapshots are historical, not current proof. |

For a suspected database problem, use a disposable database and the existing test/schema harness. Do not run destructive cleanup or synthetic load against production data.

## Deployment

### Prerequisites

- Node 24 for backend and bot.
- MariaDB with the existing GuildSync schema.
- A schema account able to create the diagnostics tables/indexes if startup DDL is used.
- The existing backend/bot Discord and socket credentials; no new third-party credentials are required.
- `GUILDSYNC_SYSTEM_ADMIN_IDS` populated with real Discord user IDs.

### Procedure

1. Back up the database and the existing service configuration. Do not copy production `.env`, logs or diagnostic files into the repository.
2. Deploy the backend source/bundle and run `npm ci` in `NodeJS/GuildSync-Backend-Server`.
3. Build the served web client with `npm run build:web` from the backend directory. Do not deploy stale `public` assets.
4. Review and apply the three additive migrations if your deployment does not allow startup DDL. Otherwise start the backend normally and verify the diagnostics tables/indexes exist.
5. Start the backend with `npm start` (or the existing service manager). Verify `/health/live` returns a liveness response and `/health/ready` becomes ready only after the database check and listeners are ready.
6. Deploy the matching bot and run `npm ci` in `NodeJS/GuildSync-Discord-Bot`; restart it with `npm start` or the service manager. The bot needs no database credentials.
7. Deploy the matching desktop build if desktop diagnostics are expected. Reporting remains opt-in per user.
8. Sign in as an allowlisted system administrator and open Admin → System Health, System Logs and Diagnostics Settings. Confirm services appear, log filters work, and an ordinary guild administrator is refused.
9. Run the focused tests before or after deployment in a non-production environment:
   - backend: `node --test`
   - bot: `node --test src/*.test.js`
   - desktop Go: `go test -count=1 ./...`
   - desktop frontend: `node --test frontend/src/*.test.mjs`
   - web production build: `npm run build:web`

Do not test failure injection, retention deletion or synthetic load against production. Use a disposable database and synthetic traffic.

### Operational checks

- Heartbeats appear within one configured interval.
- Database and listeners transition to Operational.
- A failed worker produces Warning/Degraded, and a later success recovers it.
- Stop the bot briefly: its socket component becomes Offline/Unreachable; restart and verify recovery.
- Verify fallback status and queue counters under a controlled database outage.
- Confirm a non-allowlisted guild administrator receives 403/access-required.
- Confirm exported CSV has redacted values and formula-prefixed cells.
- Confirm the web build being served is the same one tested.

## Upgrade

1. Fetch the target branch/release and review the changelog/release notes and migration changes.
2. Back up the database and preserve `.env`, credentials, downloads, runtime data and fallback directories.
3. Install dependencies with `npm ci`; do not use an untracked dependency tree.
4. Rebuild web assets with `npm run build:web`; deploy them with the backend.
5. Run `go run tools/update-version.go --check` at the repository root when preparing a release. Version fields are synchronized from `VERSION`; do not edit each component separately. This feature branch does not independently change the development version.
6. Apply the additive migrations through the normal process, or start the backend with the required schema privileges.
7. Restart backend and bot. Deploy the desktop build when its diagnostics/UI changes are part of the release.
8. Verify `/health/live`, `/health/ready`, the allowlisted admin pages, one normal log row, one warning/error row and a recovery transition.
9. Keep the previous application build available for rollback. Do not drop the additive tables during an application rollback.

Existing rows remain readable. The new indexes may take time on a large table; the startup path tolerates concurrent instances and continues past an already-created index. A pre-feature log is not retroactively sanitized.

## Rollback

The schema is additive, so an application rollback does not require a database rollback:

- Stop the new bot and backend together. The old backend may not understand the new diagnostic socket events; rolling back only one side can leave health/log ingestion disconnected.
- Deploy the previous backend, web assets and bot build. Preserve `guildsync_system_logs`, `guildsync_service_health`, `guildsync_health_history` and `guildsync_admin_audit`; they are ignored by older code unless it has its own schema expectations.
- Keep fallback directories until the old build is stable. Do not delete undelivered segments during rollback.
- Remove or leave the new environment variables according to the old build's parser. Unknown variables are normally harmless; verify the old release's documented behavior.
- If the old build cannot coexist with the new bot protocol, roll back both services to the same release.
- Re-enable desktop diagnostic reporting only when a compatible backend is running. The client's local log remains local until a report is sent.
- If a migration must be reversed, do it as a separate planned database change after preserving an export. This feature does not include destructive down-migrations.

## Known limitations

- Local automated tests use a SQLite dialect adapter for SQL behavior; they are not a live MariaDB migration or `EXPLAIN` test. Validate on a disposable MariaDB instance before production rollout.
- Health snapshots are in memory. A fully offline backend cannot display its own dashboard, and a restart begins with fresh evidence.
- Logging is bounded best-effort delivery. Hard kills, power loss, native/runtime stderr and parser/import failures before logger initialization are outside the in-process guarantee.
- There is no external paging, alert routing, Prometheus endpoint or long-term log warehouse integration. `/health/live` and `/health/ready` are probes, not a monitoring product.
- Correlation IDs group events; they are not distributed tracing spans and do not automatically propagate across every legacy code path.
- Health component/producer capacity is bounded (512 components, 128 remote producers, 50 per heartbeat). This is intentional; add aggregation rather than raising limits without a review.
- The administrator API is deployment-wide. There is no per-guild or per-service scoped diagnostics role; the system allowlist is all-or-nothing.
- Desktop test coverage includes Go and frontend tests; native GUI interaction and responsive layout were not exhaustively exercised in local verification.
- The table-size figure depends on `information_schema`; some compatible databases do not expose it.
- Old logs are not retroactively sanitized, and pattern-based redaction cannot recognize every possible secret format. Do not deliberately collect sensitive values.
- The feature does not change the release version by itself; release stamping remains the repository's existing `VERSION`/tag workflow.

## Verification

The feature test report records the executed suites, load checks, build checks and the limitations above: [System Health and Logging Test Report](system-health-and-logging-test-report.md). For the detailed API, storage and outage semantics, see [System Health](system-health.md) and [System Logging](system-logging.md).
