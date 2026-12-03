# GuildSync Desktop Diagnostics

The desktop client keeps a small local diagnostic log so installation, ESO detection, SavedVariables watching, authentication and synchronization problems can be investigated without remote access to the computer.

## Local log

The Go client writes structured JSON lines with the standard library `log/slog` handler. Storage is deliberately independent of any platform logging service:

- Windows: `%AppData%\GuildSync\diagnostics`
- macOS: `~/Library/Application Support/GuildSync/diagnostics`
- Linux: `$XDG_CONFIG_HOME/GuildSync/diagnostics` or `~/.config/GuildSync/diagnostics`

`desktop.log` is limited to 512 KiB and rotates through three backups, so the folder is bounded at about 2 MiB. Files are created owner-only where the operating system supports it. The in-memory recent-event ring is bounded as well.

Recorded information includes application version, OS/architecture, startup and shutdown, backend connection changes, authentication status and role (never the token), ESO process detection, GuildSync AddOn and SavedVariables presence, file-watcher state, synchronization success/failure, last successful synchronization, queue/upload state and relevant error messages. SavedVariables contents, chat contents, credentials and complete personal paths are never written. The logger replaces the user home, SavedVariables and AddOns paths and redacts bearer tokens, JWTs and common secret assignments.

## User controls

The User Settings dialog contains a **Diagnostics** section. Users can:

- Turn detailed remote reporting on or off. It is off by default.
- Choose an indefinite period or a temporary 1 hour, 24 hour, 72 hour or 7 day window.
- View the local log, copy it, or export it through the native save-file dialog.
- Send one manual report without enabling automatic reporting.

The dialog explains exactly what is transmitted and what is excluded. Ordinary presence heartbeats and the authenticated desktop socket are not detailed diagnostic reporting; enabling diagnostics only adds sanitized diagnostic reports.

## Server ingestion

Reports use the existing authenticated Wails desktop socket (`guildsync:desktop-diagnostic-report`). The server requires a signed-in non-web client, validates the client ID, platform, timestamps, severities and event names, bounds the payload to 256 KiB and 100 events, and rejects future or stale events. Automatic reports are limited to six per hour per user/client and manual reports to four per hour; automatic retries are spaced at least four minutes apart.

Accepted entries are written to `guildsync_system_logs` with service `desktop` and an instance ID derived from the client ID. Each client is capped at 1,200 stored rows, pruned oldest-first after each report, in addition to the global system-log retention and row limits. Administrators can therefore select **Desktop clients** in System Logs; no new administrator-only page is required. The server also redacts secret-looking values and personal path prefixes before storing a report.

The client does not upload the local log merely because it exists. It prepares a report only after the user enables reporting or presses **Send diagnostic report now**.

## Verification

Go tests cover rotation bounds, redaction, persistence, temporary-window selection, upload queue retry behaviour, AddOn detection and SavedVariables detection. Backend tests cover report validation, path/token redaction, rate limits, per-client pruning, socket authorization and platform checks. The desktop frontend build and generated Wails bindings are checked with the normal desktop build commands.