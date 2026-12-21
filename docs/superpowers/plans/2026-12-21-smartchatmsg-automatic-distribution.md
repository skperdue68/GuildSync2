# Automatic SmartChatMsg Distribution Implementation Plan

> **For agentic workers:** Use executing-plans to implement the tasks in this session.

**Goal:** Automate the verified download/manual Apply workflow without uploading subscriber changes.
**Architecture:** Revision-only authenticated reads precede full catalog downloads. A single native worker persists account/guild-scoped subscription, pending revision and bounded retry state, then calls the same preparation and Apply implementation as the manual UI. Existing shared process detection and write verification remain authoritative.
**Tech Stack:** Wails 3.1.0, Go 1.26, Node 24, MariaDB, vanilla JavaScript.
**Spec:** User request: Turn on automatic distribution.

## Global Constraints
- No Banking changes, subscriber uploads, file watchers or publication triggers.
- Unknown/running ESO keeps updates pending. Conflicts require explicit user action.
- Stop on logout, switching, revoked authorization, disabled integration or subscription.
- One worker, interval 60 seconds by default, bounded 30–3600 seconds; at most 5 retries.
- Only verified successful Apply advances installed revision. All state is bounded and contains no credentials.

## Review Focus
- A delayed startup after logout must not revive the worker.
- Settings access refresh/cancel must not interrupt an automatic plan or allow concurrent manual writes.
- Revision zero, missing catalogs, revision rollback and older APIs must fail safely.
- Pending/retry/review state must survive restarts without applying under another account/folder.
- Disconnect/disable during final preparation must cancel before commit.

### Task 1: Authenticated revision metadata
- [x] Add failing SmartChatMsg HEAD tests for authorization, large IDs and one guild-only SELECT.
- [x] Implement revision HEAD in SmartChatMsg-Web and test; own companion PR.
- [x] Add failing backend/native metadata tests; implement bound-guild revision endpoint and reader.

### Task 2: One durable native worker using manual Apply
- [x] Test newer-only download, ESO pending, unknown detection, restart, retry bounds and conflicts.
- [x] Add owner/context coordination to the existing manual prepare/Apply path.
- [x] Replace earlier separate write worker with bounded durable state and exact manual path.
- [x] Verify stop/cancel and pending-state persistence on all lifecycle boundaries.

### Task 3: Controls and delivery
- [x] Test subscription, interval, status, resume and stale responses; no web native file controls.
- [x] Integrate connection/reconnection/start/stop and desktop controls; retain both manual and officer actions.
- [x] Update documentation, run backend/frontend/Go suites and desktop/web production builds.
- [x] Read-only review, resolve findings, commit and push ready PR targeting current master.

## Branch update
PRs 267–270 and SCM 75–78 were merged during step 7. This successor reconciles manual Apply with current master and supersedes the older independent automatic writer. The tested manual commit remains on feature/smartchatmsg-manual-apply; final integrated work is on feature/smartchatmsg-automatic-distribution.


## Verification and decisions

- Ruling: PRs 267–270 and SCM 75–78 merged during manual delivery, so the successor targets current master and includes the reviewed manual path; creating a conflicting standalone manual PR would not provide a usable intermediate state.
- Ruling: revision-only metadata requires a small companion SmartChatMsg-Web change. The existing authenticated HEAD route gains two headers and a single guild-row query; no schema or GET/PUT behavior changes.
- Automated coverage proves running/unknown ESO queues without downloading, pending restart recovery, two manual catalog checks only on newer updates, unchanged revisions skip downloads, bounded interval/backoff, sticky review, storage failure, revocation, actual HTTP download cancellation, manual plan ownership and malformed-file conflicts.
- Native Go suite passed; backend 1,297 tests and frontend 163 tests passed. Companion SmartChatMsg-Web 266 tests passed. Desktop Wails 3 and web production builds passed; final UI/guard adjustments were rechecked before delivery.
- Independent read-only whole-feature review covered native coordinator/worker/shared commit, backend authorization, companion HEAD SQL and frontend lifecycle; no important or critical findings.
- No Banking/process detector changes, generated artifacts, production deployment or automatic subscriber publication.
