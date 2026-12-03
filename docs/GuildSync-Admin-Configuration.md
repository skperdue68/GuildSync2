# GuildSync Administrator Configuration

Use **Reports & Admin → Administrator Configuration** in the web or desktop client. Approved GuildSync users can view current values, defaults, and help text. GuildSync login role **admin** is required to edit, reset, or save Administrator Configuration and raffle bonus settings. Read-only users can refresh configuration and select a raffle to inspect its bonus policy. The bonus configuration has its own collapsible section. Each settings group — **Community highlights**, **Guild fundraising**, **Receipt messages** and the rest — is a collapsible section showing how many settings it holds and a one-line description of what that group changes, so the page starts as a short, self-explaining list of groups; open the one you need. An open group stays open through edits, saves and background redraws. Opening another section or report closes the previous section; unsaved edits survive collapsing and background redraws.

## Saving, resetting, and defaults

Every operational setting shows its environment key, current effective value, source, and default. For fields with more than two choices, the selected value and default are aligned side by side (stacked on narrow screens). Two-choice dropdowns identify their default option directly. Boolean switches consistently display **Enabled** or **Disabled**; their underlying true/false storage is not shown as the default label. Edit fields directly without a checkbox. Values matching the default show **Default**; other values show **Overridden**. **Return to default** marks an override for deletion. Neither action applies until **Save Configuration** succeeds. **Discard edits and reload** discards pending edits and refreshes the server values. Concurrent saves are rejected if another administrator changed the configuration; reload before retrying.

Backend settings inherit the backend process environment; bot settings inherit the bot process environment. The authenticated bot reports only the listed operational defaults when it connects. Blank or missing optional environment settings use the application's documented fallback. The UI may show fallback defaults until the updated bot has connected. Deploy both backend and bot before using these controls. Each deployment should have one backend process and one bot worker instance; saved settings are global for this GuildSync deployment.

Changing `.env` still requires restarting its owning process to read that file. Removing an override restores the environment captured by the running process, not a newly edited file. Credentials, hostnames/ports, paths, working spreadsheet identity, and Apps Script deployment settings remain environment/deployment configuration and are never returned by these endpoints.

## Live application and durable operations

Backend configuration is applied at a serialized spreadsheet operation boundary, after any operation already in progress. Ordinary writes use the new enable switch on subsequent operations. Automatic rollover checks the saved switch on its next minute tick; both spreadsheet writes and rollover must be enabled for background ticks. Data received while writes are disabled remains in the database. Re-enabling resumes the coordinator's persisted state. Explicit administration commands remain available independently of the ordinary-write switch. Spreadsheet credentials and source settings must already be configured in `.env`.

A new rollover delay applies only to future holds. Existing holds retain their recorded ready-at deadline. Catchup/reset recovery preserves the archive identity and database state.

The connected bot drains its active workers before replacing them with the new configuration snapshot. It retains pending raffle delivery content and the original channel for reconciliation; archive delivery records retain their content and destination. Onboarding jobs retain the configuration captured at their first claim, while eligibility checks use current enabled/link/member state. Disabling a notification system pauses new delivery attempts after active work finishes; durable pending records remain available when it is re-enabled. A removed archive destination with a pending delivery is still reconciled when archive notifications are enabled with at least one destination.

An offline bot stops its workers on disconnect and resumes only after loading the saved configuration on reconnect. Pending promotion messages pause while the notification switch is disabled, and resume with their original destination/content after it is re-enabled. Queued ordinary uploads recheck the write switch at execution before any rollover or write work. Bot logs report successful operational configuration application or rejection. Saving does not certify Discord permissions or channel membership; failures appear in bot logs and retained delivery state.

## Supported settings

All settings below are optional environment settings. Existing configured destinations are still needed to enable notifications. IDs must be numeric Discord IDs; lists use commas. Booleans use true/false. Templates reject unknown placeholders and must not be blank; use default restoration instead.

### Member onboarding

| Environment key | Purpose | Default | Validation |
| --- | --- | --- | --- |
| GUILDSYNC_ONBOARDING_ENABLED | Enable member onboarding | false | boolean |
| GUILDSYNC_ONBOARDING_PROMOTION_ENABLED | Promote linked Gangsters to Associates | true | boolean |
| GUILDSYNC_ONBOARDING_PROMOTION_NOTIFY_ENABLED | Notify members after promotion | true | boolean |
| GUILDSYNC_ONBOARDING_REMINDER_ENABLED | Send unlinked member reminders | true | boolean |
| GUILDSYNC_ONBOARDING_REMINDER_HOURS | Reminder delay (hours) | 24 | 0.01–8760 |
| GUILDSYNC_ONBOARDING_CHANNEL_ID | Notification channel ID | Blank | id |
| GUILDSYNC_ONBOARDING_NOTIFICATION_MODE | Notification delivery | private_thread | private_thread / channel |
| GUILDSYNC_ONBOARDING_GANGSTER_ROLE_ID | Gangsters role ID (blank: discover by name) | Blank | id |
| GUILDSYNC_ONBOARDING_ASSOCIATE_ROLE_ID | Associates role ID (blank: discover by name) | Blank | id |
| GUILDSYNC_ONBOARDING_PROMOTION_MESSAGE | Promotion message | Built-in message (shown in UI) | Allowed placeholders; maximum 1800 characters |
| GUILDSYNC_ONBOARDING_REMINDER_MESSAGE | Unlinked member reminder | Built-in message (shown in UI) | Allowed placeholders; maximum 1800 characters |

### Voice channel mute

| Environment key | Purpose | Default | Validation |
| --- | --- | --- | --- |
| GUILDSYNC_VOICE_MUTE_ENABLED | Allow Windows desktop hotkey sessions | Disabled | boolean |
| GUILDSYNC_VOICE_MUTE_ALLOWED_ROLE_IDS | Roles permitted to request a session | Blank (nobody) | Comma-separated Discord IDs |
| GUILDSYNC_VOICE_MUTE_RANK_ROLE_IDS | Guild rank order, lowest to highest | Blank (discover by name) | Comma-separated Discord IDs |

See [Voice Channel Mute](GuildSync-Voice-Mute.md) for permissions, personal shortcut settings and recovery rules. These settings support live overrides and returning to the displayed default.

### Raffle announcements

| Environment key | Purpose | Default | Validation |
| --- | --- | --- | --- |
| GUILDSYNC_RAFFLE_ANNOUNCEMENTS_ENABLED | Enable raffle announcements | true | boolean |
| GUILDSYNC_RAFFLE_CHANNEL_ID | Raffle announcement channel ID | Blank | id |
| GUILDSYNC_RAFFLE_INTERVAL_HOURS | Announcement interval (hours) | 48 | 0.01–8760 |
| GUILDSYNC_RAFFLE_ANNOUNCE_ON_PURCHASE | Update the posted raffle values when ticket purchases are recorded | false | boolean |
| GUILDSYNC_RAFFLE_BIWEEKLY_THRESHOLD | Bi-Weekly prize milestone (gold) | 200000 | 1–1000000000000 |
| GUILDSYNC_RAFFLE_MONTHLY_THRESHOLD | 50/50 prize milestone (gold) | 500000 | 1–1000000000000 |
| GUILDSYNC_RAFFLE_BONUS_REMINDER_HOURS | Bonus reminder lead hours (comma separated) | 1 | hours |
| GUILDSYNC_RAFFLE_SALES_CLOSE_REMINDER_HOURS | Sales closing reminder lead hours (comma separated) | 2 | hours |

### Archive notifications

| Environment key | Purpose | Default | Validation |
| --- | --- | --- | --- |
| GUILDSYNC_RAFFLE_ARCHIVE_ANNOUNCEMENTS_ENABLED | Enable archive notifications | true | boolean |
| GUILDSYNC_RAFFLE_ARCHIVE_CHANNEL_IDS | Archive notification channel IDs (comma separated) | Blank | ids |

### Spreadsheet automation

| Environment key | Purpose | Default | Validation |
| --- | --- | --- | --- |
| GUILDSYNC_GOOGLE_SHEETS_ENABLED | Enable ordinary spreadsheet writes | false | boolean |
| GUILDSYNC_GOOGLE_SHEETS_ROLLOVER_ENABLED | Enable automatic raffle rollover | false | boolean |
| GUILDSYNC_GOOGLE_SHEETS_ROLLOVER_DELAY_HOURS | Rollover delay (hours) | 4 | 0–8760 |

### Community highlights

| Environment key | Purpose | Default | Validation |
| --- | --- | --- | --- |
| GUILDSYNC_COMMUNITY_TRADER_WINDOW | Trader card time base | raffle | `raffle` uses the same 50/50 draw-to-draw span as the two buyer cards; `14 days` counts back from each refresh. The buyer cards always follow the raffle. |
| GUILDSYNC_COMMUNITY_TRADER_TOP_LIMIT | Entries listed per trader card | 5 | 1-25. Members are listed on the seller and buyer cards; Hot Cargo lists items. Other highlights keep their own size. |
| GUILDSYNC_COMMUNITY_TRADER_GOLD_VISIBILITY | Who sees trader gold | user | `user` shows amounts to approved users and admins and withholds them from viewers; `admin` shows them only to admins; `never` withholds them from everyone. The Discord bot never receives amounts. |
| GUILDSYNC_COMMUNITY_HIDDEN_HIGHLIGHTS | Hidden highlight cards (ids, comma separated) | (blank) | Removes cards from the report, for example `trader-visitor-buyers,guild-joins`. |
| GUILDSYNC_COMMUNITY_BUYER_RAFFLE_LINGER_HOURS | Keep a closed 50/50 raffle on the Guild Regulars and Window Shoppers buyer cards (hours) | 1 | 0–168; fractional hours such as 1.5 are allowed. Counted from the 8 PM Eastern draw, not the 7 PM cutoff, so the default keeps the closed raffle up until 9 PM Eastern. Both buyer cards show the span and the resulting reset time, and the sentence names the value. |
| GUILDSYNC_HIGHLIGHTS_ENABLED | Enable automatic highlight posts | false | boolean; off leaves the schedules below inert |
| GUILDSYNC_HIGHLIGHTS_SCHEDULES | Highlight posting schedules | Empty | JSON list, at most 50 schedules; each row names a schedule id, a Discord channel ID, the cards to post and its posting time |
| GUILDSYNC_HIGHLIGHTS_MOVEMENT_ENABLED | Show ranking movement on posted cards | false | boolean |

### Receipt messages

| Environment key | Purpose | Default | Validation |
| --- | --- | --- | --- |
| GUILDSYNC_DEPOSIT_MAIL_BONUS_NUDGE_ENABLED | Send the early-purchase nudge | Enabled | One nudge per member per raffle; disabled removes the footer only |
| GUILDSYNC_DEPOSIT_MAIL_SUBJECT_TEMPLATE | Receipt subject | Built-in message (shown in UI) | Allowed placeholders; maximum 200 characters |
| GUILDSYNC_DEPOSIT_MAIL_BODY_TEMPLATE | Receipt body | Built-in message (shown in UI) | Allowed placeholders; maximum 10000 characters; can be proofed with recent real purchases |

### Guild fundraising

| Environment key | Purpose | Default | Validation |
| --- | --- | --- | --- |
| GUILDSYNC_FUNDRAISING_ENABLED | Enable the auction and FFTG report | Enabled | boolean |
| GUILDSYNC_FUNDRAISING_AUCTION_REFRESH_DAY | Auction sheet refresh day | Monday | `Off`, then Monday through Sunday |
| GUILDSYNC_FUNDRAISING_AUCTION_REFRESH_TIME | Auction sheet refresh time (Eastern) | 00:00 | 24-hour time |
| GUILDSYNC_FUNDRAISING_FFTG_REFRESH_DAY | FFTG sheet refresh day | Monday | `Off`, then Monday through Sunday |
| GUILDSYNC_FUNDRAISING_FFTG_REFRESH_TIME | FFTG sheet refresh time (Eastern) | 00:00 | 24-hour time |
| GUILDSYNC_SHEETS_NOTIFY_DEBOUNCE_MINUTES | Minutes to wait after a sheet edit before notifying | 15 | 1–1440 |

Each refresh day is `Off` or a weekday; `Off` stops that report's scheduled refresh only. See [Guild Fundraising](GuildSync-Guild-Fundraising.md) for the sheet layout and refresh behavior.

### Discord membership DMs

These settings belong to the backend. The bot reads only its own `GUILDSYNC_MEMBERSHIP_DM_ENABLED` mirror to decide whether its membership DM worker shows as enabled in System Health.

| Environment key | Purpose | Default | Validation |
| --- | --- | --- | --- |
| GUILDSYNC_MEMBERSHIP_DM_ENABLED | Enable officer-initiated membership DMs | Disabled | boolean; sending still needs an officer to start a campaign |
| GUILDSYNC_MEMBERSHIP_DM_REPEAT_DAYS | Minimum days between membership DMs | 30 | 1–365 |
| GUILDSYNC_MEMBERSHIP_DM_MIN_SECONDS | Shortest wait between membership DMs (seconds) | 600 | 10–86400 |
| GUILDSYNC_MEMBERSHIP_DM_MAX_SECONDS | Longest wait between membership DMs (seconds) | 900 | 10–86400 |
| GUILDSYNC_MEMBERSHIP_DM_MESSAGE | Membership DM message | Built-in message (shown in UI) | Placeholders `{name}`, `{guild}`, `{suggested_link}`; maximum 1500 characters |
| GUILDSYNC_MEMBERSHIP_DM_DESTINATION_TYPE | Forward replies to | channel | `channel` or `user` |
| GUILDSYNC_MEMBERSHIP_DM_DESTINATION_ID | Reply destination user or channel ID | Blank | id matching the destination type |
| GUILDSYNC_MEMBERSHIP_DM_COMMUNITY_ROLE_ID | Optional community role ID | Blank | id |

See [Discord membership DMs](discord-membership-dms.md) for the campaign flow and reply handling.

### System diagnostics

These settings use the `SYSTEM_` prefix and are shared with both `.env` files. The backend owns them; the bot receives them over its authenticated connection. See [System Health and Centralized Logging](system-health-and-logging.md) for storage, outage and permission behavior.

#### Logging

| Environment key | Purpose | Default | Validation |
| --- | --- | --- | --- |
| SYSTEM_LOG_ENABLED | Collect centralized logs | Enabled | boolean; turning it off flushes queued entries first |
| SYSTEM_LOG_LEVEL | Minimum stored severity | INFO | TRACE, DEBUG, INFO, WARN, ERROR, FATAL |
| SYSTEM_LOG_BACKEND_LEVEL | Backend stored severity override | INHERIT | `INHERIT` or one of the severities above |
| SYSTEM_LOG_BOT_LEVEL | Discord bot stored severity override | INHERIT | `INHERIT` or one of the severities above |
| SYSTEM_LOG_RETENTION_DAYS | Log retention (days) | 30 | 1–365 |
| SYSTEM_LOG_MAX_ROWS | Maximum database log entries | 500000 | 100–5000000 |
| SYSTEM_LOG_LIVE_ENABLED | Enable live log streaming | Enabled | boolean; historical search and exports stay available when disabled |
| SYSTEM_LOG_CONSOLE_ENABLED | Preserve console output | Enabled | boolean |
| SYSTEM_LOG_BATCH_SIZE | Database batch size | 100 | 1–500 |
| SYSTEM_LOG_FLUSH_INTERVAL_MS | Database flush interval (ms) | 1000 | 100–60000 |
| SYSTEM_LOG_QUEUE_LIMIT | Maximum pending log entries | 1000 | 1–10000 |
| SYSTEM_LOG_FILE_FALLBACK | Local fallback logging | Enabled | boolean |
| SYSTEM_LOG_FALLBACK_MAX_BYTES | Maximum fallback storage (bytes) | 5242880 | 32768–268435456 |
| SYSTEM_LOG_FALLBACK_RETENTION_DAYS | Fallback retention (days) | 30 | 1–365 |

#### Health monitoring

| Environment key | Purpose | Default | Validation |
| --- | --- | --- | --- |
| SYSTEM_HEALTH_HEARTBEAT_INTERVAL_SECONDS | Heartbeat interval (seconds) | 15 | 5–300 |
| SYSTEM_HEALTH_STALE_SECONDS | Stale heartbeat threshold (seconds) | 45 | 10–3600; at least twice the heartbeat interval |
| SYSTEM_HEALTH_UNREACHABLE_SECONDS | Unreachable threshold (seconds) | 90 | 15–7200; longer than the stale threshold plus one heartbeat interval |
| SYSTEM_HEALTH_DESKTOP_RETENTION_SECONDS | Disconnected desktop retention (seconds) | 300 | 30–86400 |
| SYSTEM_HEALTH_DB_CHECK_INTERVAL_SECONDS | Database health check interval (seconds) | 30 | 10–3600 |
| SYSTEM_HEALTH_HISTORY_RETENTION_DAYS | Health history retention (days) | 30 | 1–365 |
| SYSTEM_HEALTH_OPTIONAL_COMPONENTS_ENABLED | Monitor optional components | Enabled | boolean; core backend, API, database, logging and health history stay monitored either way |


## Templates and bonus policies

Onboarding placeholders are `{mention}`, `{eso_name}`, `{associate_role}`, and `{hours}`. The bot restricts allowed mentions to the recipient. Unknown placeholders are rejected. Higher guild ranks (Soldiers, Capo, Caporegime, Consigliere, Kingpin, and recognized singular/plural aliases) receive Gangsters-role cleanup only: no Associates role is added and no Associate-promotion notification is sent. Other roles and existing Associates are preserved. Private-thread mode prefers a private thread and falls back to a public thread in the same channel when necessary; channel mode posts directly. Existing reminder enrollment cutoffs and one-time history are preserved when workers restart.

Receipt placeholders are listed beside each template. The example preview uses a fictional purchase with a 20% bonus. The backend always appends positive bonus information when a custom body omits both `{bonus_block}` and `{bonus_note_block}`; 0% receipts omit that block. Already rendered/checked-out receipt records keep their existing text; newly checked-out receipts use the saved templates.

Bonus settings use their separate Save button. Restoring `.env` bonus defaults deletes `raffle_bonus_settings` and appends policy versions at the current time when rules change. Historical version records are retained, so completed raffles keep their policy. Removing a specific raffle override deletes only its `(raffle_type, sales_end)` row and returns that raffle to the saved policy version. The reset preview displays the inherited rules. A reset remains pending until saved and can be cancelled.

## Database and startup

The backend initializes `guildsync_settings` as part of existing database setup, then creates an initial `admin_configuration` record if missing and loads it before starting spreadsheet automation. Configuration values are validated, saved in a transaction under a row lock, and revisioned to prevent lost updates. No new table or manual SQL migration is needed.

Inspect the record with:

```sql
SELECT setting_key, value
FROM guildsync_settings
WHERE setting_key = 'admin_configuration';
```

The JSON contains `revision`, `overrides`, `botDefaults`, and the last bot-default report time. `overrides` holds only the allowlisted saved values. Resetting a field removes its key from this object. Bot defaults are the last allowlisted report from the authenticated bot, not a copy of its entire environment. Bonus default settings remain under `raffle_bonus_settings`; history is in `guildsync_raffle_bonus_versions` and individual changes in `guildsync_raffle_bonus_overrides`.

## Deployment

Deploy the backend and bot from the PR and restart each once to activate the new feature. The web bundle included in the repository contains the new controls. Build/distribute an updated desktop client to use the desktop controls. Subsequent saved operational overrides apply live. No Google Apps Script update or Discord slash-command redeployment is required for this change.

Screen refreshes preserve your position in Reports & Admin and other tab content. Returning an edited setting to its default value automatically marks it **Default** and removes the override when saved. Unsaved edits remain drafts until **Save Configuration** succeeds.

Two-choice configuration dropdowns mark the inherited choice with **(Default)**, for example **Enabled (Default)**. Select that option to return to the default; these fields have no reset button or override checkbox. Other fields retain **Return to default**. All edits still require **Save Configuration**, and changing choices preserves scrolling.

In **Raffle Bonus Tickets**, **Return to defaults** restores the full bonus configuration: Hours, Bonus %, and the enabled switch. Default rules restore both raffle types from their environment defaults; a selected raffle restores only that raffle’s inherited policy. The restored values are previewed and apply only after **Save Bonus Settings**. **Cancel default restoration** restores your previous draft. Scrolling is preserved during the preview.

Onboarding Gangsters and Associates settings accept one role name or numeric ID in both `.env` and administrator overrides. Names match case-insensitively after trimming; duplicate names are rejected by the bot, so use an ID to disambiguate. Channel settings still require numeric IDs. The `_ROLE_ID` keys remain compatible. Promotion requires the affected roles to be editable by the bot; unrelated higher decorative roles on a member do not block adding Associates or removing Gangsters.

Onboarding role promotion logs identify each attempt, successful role change, or failure with its reason. Success means Associates is present and Gangsters was removed; higher-ranked members retain their rank and only lose Gangsters. Notification failures are reported separately from role-change success. Enter role names without @, for example `Gangsters` or `Associates`.
