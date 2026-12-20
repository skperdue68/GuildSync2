# Raffle receipt statuses

Approved wording and transitions are in the user conversation. Implement on feature/raffle-receipt-statuses from current origin/master.

1. Add behavioral tests for both clients: checked out while ESO runs; prepared with ESO closed; awaiting confirmation while running; closed without acknowledgement returns to ready; sent disappears. Cover counts, partial acknowledgement, ownership and new unclaimed mail.
2. Update each client renderer without changing the receipt delivery protocol. Keep in-progress counts visible alongside new checkout work. Deduplicate local/server pending records by event ID. Browser uses authenticated current-user desktop presence; absent desktop means unknown, never assumed closed. Browser checkout stays disabled.
3. Allow status wrapping, verify frontend/Go tests and production builds, review, push a ready PR.

Progress: complete. Regression tests verified red/green. Backend: 1,256 passed; desktop frontend: 133 passed; Go tests and Wails 3 production build passed; web production build passed. Unknown detector state is carried through presence; handoffs still in the local write queue are excluded from ready counts. Updated canonical Banking help; generated help copies remain untracked.
