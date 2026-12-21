# SmartChatMsg Account Preview Fix

**Request:** Selecting an ESO account returned to the account prompt instead of loading a preview.

**Root causes:** The rendered account select had no change handler. Its selected option came from the previous native preview rather than persistent UI state, so status redraws lost an unsubmitted choice. Short capability expiry could also invalidate/discard an in-flight preview or prevent a later selection.

**Change:** Persist the selected account, request a preview on selection, and renew the native capability before reading. Match renewed user/guild/account context and file permission to the prior scope. Ignore obsolete expiry callbacks, suspend them during preview, and preserve read-only data/selection after ordinary lease expiry. Explicit settings/account/configuration resets still clear state and invalidate late replies. Manual review and active automatic update controls remain protected while previewing. Native authorization/write safety is unchanged.

**Verification:** All 168 frontend tests passed, including dropdown events, rerender persistence, expired-lease renewal, obsolete timer handling, revoked access/changed guild and cancellation during renewal. Go tests, all 1,297 backend tests, Wails 3 production desktop build and web production build passed. A real-browser check with simulated native callbacks verified dropdown selection, redraw persistence, expired-lease renewal and revoked-access denial. Independent read-only review found no important or critical issues. Desktop/web controller parity is retained.

**Delivery:** Own branch fix/smartchatmsg-account-preview and ready PR; no automatic SavedVariables write or publication is added. New SmartChatMsg-Web persistent sessions, remembered selections and friendly message diffs are a separate follow-up feature.
