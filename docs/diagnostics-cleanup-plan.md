# Diagnostics cleanup

Base: master 76ea39bd. Scope: repair table wheel scrolling, deduplicate repeated live row identities, summarize instances once, distinguish normal startup/history from outages, make current-state cards filter components and retain instance/recovery context in log links. Preserve all real log events, authentication, health evidence and existing operations. Mirror desktop/web files.

PR #202 separately owns voice-mute standby/lease identity and clearing resolved producer errors; do not duplicate or merge its changes.

Verification: renderer/controller regression tests; browser wheel and layout checks with synthetic data; full backend, bot, frontend and Go suites; production web/Wails 3 builds. No live database changes or guild messages.

Findings fixed: horizontal-only overscroll containment trapped vertical wheel gestures; same-batch repeated IDs escaped dedup; null numeric metrics became zero; instance status repeated per component; startup was labeled outage; recovery links hid INFO and dropped instance identity; incident lists ignored chosen period; expanded details retained old snapshots/errors and pending reads could overwrite fresh live data.

Independent review found the transient-error and late-response cases; both were reproduced RED and fixed GREEN. Browser smoke checks reproduced blocked wheel scrolling with original CSS, then confirmed scrolling on both pages with the fix at 1440px; a 390px logs layout had no page overflow. Synthetic fixtures only.

Final verification: 35 focused diagnostics tests, 1,143 backend tests, 296 bot tests, 118 frontend tests, go test ./..., production web build and Wails 3 production build passed. Independent review completed; both findings fixed with failing-then-passing tests. Base still matches origin/master 76ea39bd. Native running-client and production-data validation remain manual; browser checks used synthetic fixtures.
