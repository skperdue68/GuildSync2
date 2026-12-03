# Centralized logging: backend and Discord bot

This stage adds logging infrastructure to `feature/system-health-and-logging`, the authenticated administrator APIs for the log viewer, and the System Logs administration page that uses them.

For the consolidated feature guide, deployment steps, troubleshooting and developer examples, see [System Health and Centralized Logging](system-health-and-logging.md). This page retains the detailed logging API and storage contract.

## Behavior

Existing `Log(message)` calls remain valid and default to INFO. Both original import locations remain supported: the backend entrypoint exports Log, and the bot's `src/helper.js` exports Log. New explicit methods are `Log.trace`, `Log.debug`, `Log.info`, `Log.warn`, `Log.error`, and `Log.fatal`. Pass an Error and/or metadata as additional arguments, for example `Log.error('Upload failed.', error, {correlationId: requestId})`; do not stringify the Error or pass a credential/session ID as the correlation ID.

Messages, Error stacks/causes, multiline text and structured metadata are retained within size limits. Legacy service prefixes remain in console output, with a host-local timestamp as before. Runtime console log/info/warn/error/debug/trace calls are captured once using saved original console methods; the logger's own console writes do not pass through the capture bridge again. Clear failures/warnings in the entrypoints are explicitly classified; unrelated legacy messages remain INFO. Discord client warn/error/debug events are connected to these levels. DEBUG and TRACE are opt-in through the minimum level.

### Severity definitions

| Severity | Numeric | Meaning |
| --- | --- | --- |
| `TRACE` | 0 | Very detailed diagnostic flow; disabled by default. |
| `DEBUG` | 1 | Developer troubleshooting detail; opt-in. |
| `INFO` | 2 | Normal lifecycle, successful work and important state changes; the default and legacy `Log(message)` level. |
| `WARN` | 3 | Recoverable or unexpected condition that needs attention. |
| `ERROR` | 4 | A failed operation where the process continues. |
| `FATAL` | 5 | Process-fatal failure written immediately before a nonzero exit. |

`SYSTEM_LOG_LEVEL` and the per-service overrides filter events below the configured minimum. Unknown levels fall back to INFO. The administrator UI labels `WARN` as **Warning** and `INFO` as **Informational**, while retaining the stored value.

Every stored event carries a UUID, UTC occurrence timestamp, server UTC receipt timestamp, severity, service, process instance ID, hostname, message, and optional metadata/error stack/correlation ID/packaged version. Services are `backend` and `discord-bot`. The receiver binds bot submissions to the bot service regardless of the source name in the payload. Instance IDs and original event IDs remain stable during retry/replay, including after restarting from fallback files.

`formatSystemLogTimestamp(timestamp, locale, timeZone)` is provided/tested for local-time rendering. Omit timeZone to use the administrator browser's local zone.

## Storage and delivery

The backend lazily initializes `guildsync_system_logs` using the existing additive CREATE IF NOT EXISTS convention. The matching SQL reference is `NodeJS/GuildSync-Backend-Server/migrations/20261202_system_logs.sql`. No manual SQL application is required for a normal service startup with the existing schema privileges. If diagnostics schema setup fails, normal business processing continues and logs fall back locally.

Central writes use a dedicated two-connection MariaDB pool with a two-request wait queue, acquisition/query deadlines and release/destroy cleanup. The application data pool is unchanged. Inserts are parameterized batches, never one awaited insert per Log call. Unique `(service, instance_id, event_id)` prevents repeated insertion after a lost acknowledgment or replay. Time, service/time, severity/time, service/severity/time, occurrence time and correlation indexes support the later viewer.

The bot uses its existing authenticated Socket.IO connection and `guildsync:submit-system-logs`. Anonymous clients, ordinary human sessions and voice-only clients cannot submit to this stage's endpoint. There is no log-reading socket or public log broadcast. Batches are acknowledged only after persistence and retention work; failure or timeout leaves them eligible for retry. One upload runs per socket; shared bot ingestion has a 1,000-event/minute budget. The wire ceiling is 500 events / 128 KiB; the sender splits larger configured batches by byte size and uses one overall deadline.

Retention uses the backend receive time, not a potentially wrong producer clock. Expired rows and rows beyond the configured cap are removed after successful batches and on a minute cleanup timer. Pruning or storage errors produce a failed attempt rather than stopping guild operations. Until a failed cleanup can recover, an interrupted batch may temporarily leave rows above the cap; retry is idempotent.

## Administrator API

System-wide diagnostics require the deployment-level `GUILDSYNC_SYSTEM_ADMIN_IDS` allowlist (comma-separated Discord user IDs). Each listed ID must also be an allowed GuildSync account whose current role and role preview are admin; an empty or unset list denies everyone. This is deliberately separate from guild administration, and it is re-read on every request and event, so a stale token, a switched account, or a demoted role cannot retain access. Bots and voice-only sockets are rejected.

HTTP (Bearer session; `401` without a valid session, `403` without system-administrator access; responses are `no-store`):

| Route | Purpose |
| --- | --- |
| `GET /api/guildsync/system-logs` | Page of entries; `services`, `severities`, `instanceId`, `hostname`, `version`, `correlationId`, `search`, `phrase`, `from`, `to`, `period` (`1h`/`24h`/`7d`/`30d`), `sort` (`asc`/`desc`), `page`, `limit` |
| `GET /api/guildsync/system-logs/:rowId` | One entry |
| `GET /api/guildsync/system-logs/statistics` | Totals grouped by severity and service |
| `GET /api/guildsync/system-logs/series` | Counts by `bucket` (`minute`/`hour`/`day`), severity and service |
| `GET /api/guildsync/system-log-filters` | Available services, severities, hostnames, versions and instances |
| `GET /api/guildsync/system-logs/export` | Redacted CSV attachment of the same filtered query, capped by `SYSTEM_LOG_EXPORT_MAX_ROWS` |

Socket.IO events use the existing authenticated socket and the same permission: `guildsync:request-system-logs`, `guildsync:request-system-log`, `guildsync:request-system-log-statistics`, `guildsync:request-system-log-series`, `guildsync:request-system-log-filters`, `guildsync:request-system-log-export`, plus `guildsync:subscribe-system-logs` / `guildsync:unsubscribe-system-logs`. A subscription applies the same filters to newly persisted entries and re-verifies authorization while it streams; demotion or logout revokes it with `guildsync:system-logs-subscription-revoked`.

Filter values are validated against known services/severities and clamped: at most 16 services or severities, 8 search words, 200 rows per page, 250 pages / 50,000 row offset, a 366-day range and 2,000 series buckets. Search, phrase, correlation and time filters are parameterized `LIKE`/`=` predicates; only validated integers and fixed formats are interpolated. Exports re-apply redaction and prefix spreadsheet formula characters, and are clipped rather than downloading the whole table.

## Administration interface

Admin → System Logs provides case-insensitive word search or exact-phrase search, service and severity filters, 1h/24h/7d/30d and custom ranges, ascending/descending order, page sizes up to 200, and optional instance/hostname/version/correlation filters. Filtering, searching, sorting, paging and aggregation all run in the backend; the browser never receives an unbounded result. Totals by severity and service are shown above the rows, and selecting a total re-filters the page.

Rows expand in place to show the redacted message, stack trace, metadata and correlation/event IDs, with links to matching entries and to that service's health. Export downloads the current filter as CSV through the authenticated socket (live-connection cap 2,000 rows; the HTTP route uses `SYSTEM_LOG_EXPORT_MAX_ROWS`).

Live tail subscribes the current filter with `guildsync:subscribe-system-logs`, prepends matching entries, deduplicates by row ID and bounds the retained list. Disconnecting or losing authorization stops the stream and marks the page stale; totals refresh separately. Filters, expanded rows, page and scroll position are retained during automatic refreshes. Empty results, database/API failures and expired sessions each have a distinct state.

Admin → Diagnostics Settings provides the routine controls without editing `.env`: collection on/off, the global and per-service stored severity, retention and row caps, live streaming, console output, batch/flush timing, pending-queue limits, and fallback storage budgets. Health heartbeat, stale/unreachable thresholds, database-check interval, history retention and optional-component monitoring live on the same page. Each setting shows its effective value, whether it came from a built-in default, the startup `.env` or a GuildSync administrator override, and whether it applies live (these settings do). Values are range-checked; stale/unreachable relationships and resource ceilings are validated before a save.

The page also shows stored-entry counts, oldest/newest rows, approximate table size when the database exposes it, pending queue depth, dropped and failed counts, the last successful flush, fallback file status and the last retention cleanup. Administrators can export logs, run retention cleanup, delete entries older than a chosen date and reset diagnostic statistics. Every destructive action needs a second confirmation, and all settings and cleanup operations are written to `guildsync_admin_audit`, which ordinary log retention never deletes.

Opt-in desktop diagnostic reports are written to the same store with service `desktop` and appear in the System Logs service filter as **Desktop clients**. They are rate-limited and validated at ingestion, capped per client, and never include credentials, SavedVariables contents, messages, or personal filesystem paths. See [desktop diagnostics](desktop-diagnostics.md) for the client controls and data boundary.

`migrations/20261203_admin_audit.sql` documents the additive audit table; the backend also creates it idempotently at startup. It is deliberately outside `guildsync_system_logs`, so log retention and delete-before actions cannot remove audit rows.

## Configuration

Set startup defaults in each service's `.env`; routine values can be changed live from Admin → Diagnostics Settings. Backend and bot examples include the full list. No new credentials or direct bot database access are required.

| Setting | Default | Meaning / validated bounds |
| --- | --- | --- |
| SYSTEM_LOG_ENABLED | true | Central persistence, buffering and fallback. Protected console output remains separately controlled. |
| SYSTEM_LOG_LEVEL | INFO | Minimum TRACE, DEBUG, INFO, WARN, ERROR or FATAL. |
| SYSTEM_LOG_BACKEND_LEVEL | (inherit) | Optional backend-only stored minimum; blank/inherit uses SYSTEM_LOG_LEVEL. |
| SYSTEM_LOG_BOT_LEVEL | (inherit) | Optional Discord-bot stored minimum; blank/inherit uses SYSTEM_LOG_LEVEL. |
| SYSTEM_LOG_RETENTION_DAYS | 30 | Backend expiry, 1–365 days. |
| SYSTEM_LOG_MAX_ROWS | 500000 | Backend row cap, 100–5,000,000 rows. |
| SYSTEM_LOG_BATCH_SIZE | 100 | Maximum records in a producer batch, 1–500. Wire byte limits may split it further. |
| SYSTEM_LOG_FLUSH_INTERVAL_MS | 1000 | Background producer flush, 100–60,000 ms. |
| SYSTEM_LOG_LIVE_ENABLED | true | Internal post-persistence callbacks only; this does not expose a browser/Discord stream. |
| SYSTEM_LOG_CONSOLE_ENABLED | true | Keep sanitized host-level console output. |
| SYSTEM_LOG_FILE_FALLBACK | true | Persist undelivered events to bounded local segments. |
| SYSTEM_LOG_FALLBACK_DIR | logs/system-fallback | Relative to this service root or an absolute trusted, service-owned directory; do not share a spool between processes. |
| SYSTEM_LOG_FALLBACK_FILE_BYTES | 1048576 | Per-segment ceiling, 32 KiB–10 MiB. |
| SYSTEM_LOG_FALLBACK_FILES | 5 | Retained segments including active, 1–20; default fallback cap 5 MiB per service. |
| SYSTEM_LOG_FALLBACK_MAX_BYTES | 5242880 | Total fallback budget, 32 KiB–256 MiB; the oldest segments are removed first. |
| SYSTEM_LOG_FALLBACK_RETENTION_DAYS | 30 | Fallback files older than 1–365 days are removed. |
| SYSTEM_LOG_QUEUE_LIMIT | 1000 | In-memory event ceiling, 1–10,000. |
| SYSTEM_LOG_QUEUE_BYTES | 4194304 | In-memory byte ceiling, 32 KiB–16 MiB. Either queue limit can drop an event. |
| SYSTEM_LOG_WRITE_TIMEOUT_MS | 3000 | Sink/transport deadline, 50–10,000 ms. |
| SYSTEM_LOG_SHUTDOWN_TIMEOUT_MS | 5000 | Overall graceful flush deadline, 100–15,000 ms. |
| SYSTEM_LOG_EXPORT_MAX_ROWS | 10000 | Maximum rows in one HTTP export, 1–50,000. |
| GUILDSYNC_SYSTEM_ADMIN_IDS | (empty) | Comma-separated Discord user IDs permitted to read system diagnostics; also requires an allowed admin account. Empty denies everyone. |

Bad numbers fall back or clamp to the documented bounds; unknown levels use INFO. Logs have an 8 KiB message limit, bounded error/context serialization, and a maximum serialized event size of 32 KiB. Configuration limits restrict records independently of the existing larger SavedVariables socket upload allowance.

## Outages, privacy and shutdown

Log calls enqueue in bounded memory and keep running. Scheduled flushes drain existing fallback segments before newer memory entries. Failed batches are written to private JSONL segments using an atomic temporary-file rename. Recovery deletes a segment only after all its event batches are acknowledged; partial replay can resend previously written IDs safely. When storage is full, the oldest fallback segments are evicted and counted as dropped; memory overflow drops new events. Disk failure retains what fits in memory and increments failure counters. This is bounded best-effort delivery, not unlimited/lossless storage.

`getSystemLogger().stats()` returns queued records/bytes, persisted delivery attempts, replayed events, failed attempts and dropped entries. Persisted counts include idempotent retry attempts; they are not a count of unique database rows. Database/file error paths do not call the failing sink recursively. A stuck underlying transport cannot spawn overlapping retry work. Error counters and local console remain useful when central storage is unavailable; System Health surfaces the logging queue counters and a Warning when failures increase.

Passwords, JWTs, Discord/bot/API tokens, authorization and cookie fields, session identifiers, private keys and known secret environment values are redacted before console output, disk writes and transmission. The backend validates/redacts received bot events again. Request body/payload fields and user-home path components are suppressed. Sanitization is bounded in depth, fields, nodes and text; oversized/cyclic/unserializable metadata is summarized. Do not deliberately log secrets or full SavedVariables, chat/DM bodies, or arbitrary request objects; pattern-based redaction is a defense, not permission to collect them.

SIGINT/SIGTERM stop relevant producers and allow a bounded final logging flush before exiting. Fatal errors are recorded synchronously into a bounded local emergency segment, then exit nonzero; the application never resumes after an uncaught exception. An immediate exit handler suppresses Node's second, unredacted exception print. This also preserves the Node 24 default fatal unhandled-rejection policy; no listener is installed that swallows rejected promises. Business errors caught by the application continue through ordinary logging.

Hard kills, power loss, native/runtime stderr and static import/parser failures before logger initialization cannot be guaranteed captured or sanitized by this in-process console bridge. Socket.IO's opt-in `debug` module can write directly to stderr; do not enable raw third-party debug with credentials in production. No systemd, journalctl or Event Viewer integration is needed.

Existing `GUILDSYNC_GOOGLE_SHEETS_LOG_FILE` output remains available, now sanitized and rotated using the configured per-file/count limits. It is a separate diagnostic sink, not a central replay source, so its lines are not inserted twice. Writes are capped/background work; awaiting exportLog no longer waits on disk. Default separate Sheets diagnostic storage is at most another 5 MiB. Old pre-feature logs are not retroactively sanitized. Runtime fallback and diagnostic folders stay excluded from Git/release bundles.

## Verification

Automated tests cover all levels and legacy arguments, Error stacks/causes, multiline/metadata, known and unknown credentials (including Basic/Digest auth), byte/count limits, disk failures/rotation/restart replay, database failures, SQL-backed uniqueness/row retention, pool deadlines/late cleanup, authenticated local Socket.IO recovery, partial acknowledgments, process shutdown and a real fatal child process. SQL behavior is exercised with an in-memory SQLite dialect adapter, not a live MariaDB instance; a disposable MariaDB deployment test remains recommended before rollout.

The completed feature also includes the System Health registry/dashboard, the System Logs viewer, live and historical sockets, Diagnostics Settings, admin audit records and opt-in desktop diagnostic reporting. See [the feature guide](system-health-and-logging.md) and the [test report](system-health-and-logging-test-report.md) for the final scope and validation limits.
