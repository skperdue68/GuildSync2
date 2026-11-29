# Spreadsheet reconciliation for banking moves

- Keep the existing database move/history/receipt semantics. Persist a spreadsheet-move task in the same transaction as the replacement record.
- Reconcile under the existing spreadsheet coordinator. Find original IDs only in the managed purchase and donation ranges; clear only their non-formula input values and bonus notes. Preserve formula columns, formula cells, formatting, results, draw dates and row positions.
- Preflight the destination before changing anything. Use one atomic Google batch for removal and insertion when the destination period is displayed. If a different period is displayed, remove the original and retain the destination task for automatic retry.
- Make retries idempotent and durable across restart. Resolve current database records under the export lock so delayed ordinary exports cannot restore moved originals or intermediate replacements.
- Test type changes, Other, donation ranges, repeated moves, capacity/Google failures, period deferral, formulas/formatting and durable enqueue/rollback. Update Banking help after behavior is verified.

User-approved follow-up: compact managed purchase inputs/notes upward without moving rows or formulas. Keep spreadsheet formulas authoritative and highlight count discrepancies using transaction-ID-based conditional formatting; never falsify gold values.

Archive safety: banking moves share the existing spreadsheet advisory lock. Before archive capture, drain durable pending moves inside that lock without re-entering the worker/coordinator. Failed reconciliation blocks capture. After archive identity/sharing verification, remove only GuildSync's review conditional rules from the distinct archive before authorizing reset. Highlight E:F only.
