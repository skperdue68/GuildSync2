# Environment example inventory and ownership

The repository has exactly three tracked `.env.example` templates:

| Component | Template | Runtime location |
|---|---|---|
| Backend | `NodeJS/GuildSync-Backend-Server/.env.example` | Copy to `.env` in the backend working directory; launch the backend there. |
| Discord bot | `NodeJS/GuildSync-Discord-Bot/.env.example` | Copy to `.env` beside the bot package.json; the bot resolves this package path explicitly. |
| Wails 3 desktop | `GO/GuildSync-Frontend-Client/.env.example` | Optional startup settings beside the executable or in its working directory; also accepts GuildSyncSettings.txt. |

There is no separate web-client environment example. The browser uses the served backend and authenticated settings, rather than receiving server secrets. Build/CI environment variables and host-provided variables such as DISPLAY/XDG_CONFIG_HOME are not deployment `.env` settings.

Every active variable has a nearby purpose comment and an immediate `Control:` note. Numbered contents match functional sections. Existing active example values were preserved; the only assignments converted to comments are the three highlight controls already ignored by the bot.

## Precedence and editing

- Node services: existing OS environment wins over dotenv. A file edit requires restarting its service. Operational database overrides survive restart and can hide an edited startup value.
- **Admin > Administrator Configuration:** only the explicitly listed operational catalog keys may override startup defaults. Each template marks the exact group. Clearing the saved override restores the startup environment baseline or built-in default. Bot-owned defaults are reported by the bot to the backend.
- **Admin > Diagnostics Settings:** owns the logging/health catalog keys and requires system-administrator access. Non-UI diagnostics keys still come from the backend environment. After connecting, the bot receives backend logging and health settings; bot copies are startup fallbacks, not an independent central-retention policy. Its health-transition fallback directory remains local to the bot.
- **Admin > Raffle Bonus Tickets:** saved database policies and per-raffle overrides take precedence over the three raffle-bonus environment seed values. These are not general configuration catalog overrides.
- Desktop file order: executable-directory .env, executable-directory GuildSyncSettings.txt, working-directory .env, working-directory GuildSyncSettings.txt. Later files win, but variables already supplied by the OS are protected. Duplicate directories are only visited once.
- Desktop `SAVED_VARS_DIR` is a legacy migration hint offered to the account SavedVariables preference. The signed-in account/database preference is authoritative; the environment variable no longer directly overrides the effective folder. File/table name and OAuth/backend connection settings remain startup controls.

## Retired, ignored and compatibility settings

Backend retired references are commented together: GUILDSYNC_TOKEN_TTL_SECONDS, DATA_DIR, GUILDSYNC_RAFFLE_TEST_COMMANDS_ENABLED, the three GUILDSYNC_GOOGLE_OAUTH_* keys and GUILDSYNC_GOOGLE_SHEETS_ARCHIVE_FOLDER_ID. Google uses its service-account credentials and Apps Script Script Properties instead. Bot retired references include raffle test commands and the old GUILDSYNC_HIGHLIGHTS_CHANNEL_ID / GUILDSYNC_HIGHLIGHTS_INTERVAL_HOURS digest controls.

GUILDSYNC_HIGHLIGHTS_ENABLED, GUILDSYNC_HIGHLIGHTS_SCHEDULES and GUILDSYNC_HIGHLIGHTS_MOVEMENT_ENABLED are current UI controls but ignored in the bot environment. They are documented as commented references, with automatic posting managed in Administrator Configuration. GUILDSYNC_HIGHLIGHTS_STATE_FILE remains active and must retain its delivery history.

GUILDSYNC_CLIENT_VERSION is compatibility/release-tooling input; backend runtime version comes from package.json. The bot's GUILDSYNC_MEMBERSHIP_DM_ENABLED is only its health-row hint; actual campaign controls belong to the backend. The old desktop GUILDSYNC_DEPOSIT_MAIL_FORCE_RECIPIENT is inactive; the current test-recipient setting belongs to the backend.

## Audit and validation

Audited against runtime environment readers, passed env objects, dynamic/prefixed keys, the administrative configuration catalog, bot live configuration/diagnostics delivery, and Go file/account preference loading. This is a template/documentation change; existing real .env files and saved overrides are not modified or migrated.

Run `node --test env-example.test.js` from the backend directory to check uniqueness, literal and passed-env coverage, configuration ownership, control annotations and UI-only keys. Dynamic prefix keys are additionally checked through the configuration catalog. Examples deliberately contain placeholders and some deployment choices, which can differ from unset built-in fallbacks; consult each setting's comments before copying.
