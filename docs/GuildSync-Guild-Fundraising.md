# Guild fundraising report

The **Guild Fundraising** section on the Reports page shows what the guild raised
from each revenue stream, by date:

| Stream | Dated by | Source |
| --- | --- | --- |
| Auction | The auction's date | Auction workbook `Totals` tab, with each auction's lots as the detail |
| Fishing For The Guild | The event's date | FFTG workbook first tab, with each event's anglers as the detail |
| Trader taxes | Trader week: Tuesday 15:00 Eastern to the following Tuesday 14:59:59 | `guildsync_trader_entries.tax` |
| Raffle | Both raffles' deposits, in fourteen-day periods by draw date | `guildsync_banking_entries` biweekly and 50/50 (monthly) deposits |

The first figure is the **Total**: all four streams together, and it is selected
when the section opens. Its panel is a line chart of every dated record from the
four streams, oldest on the left, with revenue up the side. Auctions and FFTG are
in the millions while trader taxes and raffles are in the thousands, so the chart
carries two vertical axes: the left for Auction and FFTG, the right for Trader
taxes and Raffle, and the legend says which series reads on which. The chart has
its own time frame — 4 weeks, 12 weeks, 6 months, all records, or a custom
From/To range — measured back from the newest record, so a stalled workbook
still shows its last window rather than an empty frame. A View switch turns the
same data into a line, a pie of each source's share of the frame, or monthly
stacked bars measured on their own axes: Auction and FFTG in the bar body, and
Trader taxes and Raffle in a strip beneath, because they are too small for the
main scale. Switching a tab, the time frame or the view re-renders from the
report already in the panel and never re-reads Google Sheets. The next four
figures are each stream's total, with how many auctions, events, weeks or
completed raffles it covers; clicking one shows only that stream's dated
breakdown underneath. Every dated row opens the same way: an
auction or FFTG event shows its lots or anglers, a trader week shows each taxed
sale (seller, buyer, item, quantity, price and tax), and a raffle shows each
ticket deposit (buyer, gold and tickets). A period with more than 100 records
keeps the 100 most recent and says how many it is showing. Both workbook
streams are read from the officers' own Google Sheets and copied into GuildSync's
database; the trader-tax and raffle figures are read from the database when the
report is opened. The desktop client and the web app render the same panel from
`guild-fundraising-report.js`.

## Sources

| Source | Workbook | Tabs used |
| --- | --- | --- |
| Auction | `1DCmcT5d6CyBjYZIhO16xV-q4IDESWQBqxzCkAgClwVE` | First tab (`Totals`: `Date`, `Amount`) and every later tab, one per auction with `Lot #`, `Lot Title`, `Lot items`, `Donated by`, `Winner`, `Winning Bid`, `Paid`, `Delivered`, `Deposited in Guild Bank`, `Notes` |
| FFTG | `1_YvIgkIaUurFoQweYEBQ-O9RR84EhHljQ2UIMCsJl1w` | First tab (`Event Date`, `Gold (V47)`, `Price of Fish`), the second tab is skipped, and every later tab is one event: an `Alphabet Mafia's Fishing For The Guild Event - <date> - Week N` title row, then one row per angler with `Total Fish`, `Median Value`, `Total Fish Donation`, `Less House Cut`, `Fish Sales Total`, and in columns V-Z the non-competition items donated (`Py Bot, WPS A-DFV & A-LSP` count, `Bottle Price`, `Bottle Value`, bottle `Less House Cut` and `Bottle Sales Total`) |

Both workbooks are shared by link, so the backend reads their normal CSV export.
No service account, API key or `GUILDSYNC_GOOGLE_*` setting is involved, and the
workbooks can live in any Google account. They can also report their own edits:
an optional Apps Script posts the edited worksheet to GuildSync, which waits a
configurable quiet period and then reads only the changed tabs. See
[Reading the workbooks after an edit](GuildSync-Sheet-Change-Sync.md).
The tab list comes from the workbook's `htmlview` page, so adding an auction or
event tab needs no configuration.

Older auction tabs used the merged headers `Paid & Deposited in Guild Bank` and
`Delivered/ transaction complete`; both namings are accepted.

Every auction tab ends with an **Auction total** row that repeats the tab's own
total. It is not a lot, so it is dropped when the tab is read and hidden if an
older row is still stored, and the lot count leaves it out.

Every FFTG tab repeats four notes under its anglers: the "Pink Names in
Donations" line, the Pyandonean Bottles/Waterlogged Psijic Satchels list, the
starter-pack bait note and "See TABS at bottom of Page…". They are matched when
the tab is read and dropped, so they are never stored as anglers. Each angler's
donated items from columns V-Z are kept alongside their fish figures, and the
report shows them in an **Other items** column as count × price = value.

FFTG tabs are named with a leading `YYMMDD` stamp, and that stamp decides the
event date; the date written inside the event title is only used when the tab
name has no stamp. One live tab, `240107`, carries a title that still says
January 7, 2023, so trusting the title would misfile a 2024 event.

The Totals tab's date and that auction's own tab can disagree by a day or two
(the live workbook pairs `1.22.26` with a `1.24.26` tab). The Totals date wins
and the auction tab supplies the lots, so one auction never appears twice. A
totals row whose tab has not been created yet shows **No total recorded** in the
event list until the officers add it.

## Refresh and caching

The backend reads both workbooks shortly after startup, so the report is
populated on a fresh install, and then refreshes each workbook on its own weekly
slot in Eastern time. The first read takes every detail tab, because that is the
only time the workbook's history has to be copied; every later refresh — the
weekly slot and the panel's **Refresh latest** button alike — reads only the newest
detail tab, since the older tabs are finished history and do not change. That
keeps an FFTG refresh to a handful of requests instead of one per event. Events
already in the database keep their stored lots or anglers when only the newest
tab is read. Every other detail tab is still compared with the stored detail as
a cheap guard: a tab whose date has no stored detail yet is read after all and
logged, so an event filed below the newest tab is not silently missed.

An admin also has **Re-read everything** in the panel toolbar. It forces a full
read of every detail tab in both workbooks, so a stale or missed tab can be
rebuilt without editing the database. It takes longer than a normal refresh, so
the panel says it is reading every tab while it runs. **Refresh latest** is the
button beside it, and the two say what they do: refresh latest reads the Totals
tab and each workbook's newest detail tab, and re-read everything reads every
tab. Both slots default to **Monday at 00:00**, because FFTG runs
on Sunday and the auction schedule is still being settled. Change either slot in
Administrator Configuration under **Guild fundraising**:

| Setting | Default | Purpose |
| --- | --- | --- |
| `GUILDSYNC_FUNDRAISING_ENABLED` | `true` | Turns the startup read and both scheduled refreshes off; the section then shows only saved figures. |
| `GUILDSYNC_FUNDRAISING_AUCTION_REFRESH_DAY` | `Monday` | Auction refresh weekday, or `Off` for on-demand only. |
| `GUILDSYNC_FUNDRAISING_AUCTION_REFRESH_TIME` | `00:00` | Auction refresh time, 24-hour Eastern. |
| `GUILDSYNC_FUNDRAISING_FFTG_REFRESH_DAY` | `Monday` | FFTG refresh weekday, or `Off` for on-demand only. |
| `GUILDSYNC_FUNDRAISING_FFTG_REFRESH_TIME` | `00:00` | FFTG refresh time, 24-hour Eastern. |

Saved administrator overrides apply without a restart and survive one. A
refresh starts at its slot or, if the backend was not running then, within six
hours of it on the same day, so a Monday morning restart still reads Sunday's
event. The occurrence is stored in `guildsync_fundraising_metadata`, so a second
start does not refresh the same slot twice, and a failed read is retried on the
next check instead of being marked done. Eastern daylight saving is handled
automatically, so `00:00` means midnight in both winter and summer.

An open panel also keeps itself current. The backend emits
`guildsync:fundraising-updated` whenever it records banking or trader rows, or
finishes reading a workbook (startup, a weekly slot, a sheet-change
notification or an admin refresh). The panel debounces those notices, refetches
the report, and repaints where it sits: no spinner, no scroll jump, and the weeks
the reader has open stay open. Its status line shows the server time of the
report on screen, for example `Updated 12/2/2026, 5:52:31 AM`, so it is obvious
when the figures last changed. A collapsed section is left alone and reloads
when it is opened.

The Reports panel's **Refresh latest** button is the on-demand path and always
reads both workbooks' Totals tabs plus their newest detail tabs: an admin's click
re-reads the sheets, while other approved roles are shown the saved figures with
a note saying only admins can refresh. **Re-read everything** is the admin-only
full path; the two are not the same.

A failed read never empties the report. Each workbook is fetched separately, an
unreadable tab is skipped and logged, and the previous rows stay in place. Each
stream names its own source above its detail: the two workbooks show when they
were last read from Google Sheets, while trader taxes and raffles show the
newest record GuildSync itself stored, since they never come from a sheet. The
panel also shows the recorded failure when the
last read did not finish.

If the workbooks stop being readable, Grant access again by restoring
"anyone with the link" viewing, or point
`GUILDSYNC_FUNDRAISING_AUCTION_SHEET_ID` / `GUILDSYNC_FUNDRAISING_FFTG_SHEET_ID`
at copies.

## Settings

| Setting | Default | Purpose |
| --- | --- | --- |
| `GUILDSYNC_FUNDRAISING_ENABLED` | `true` | Turns the automatic reads off. The section then shows only figures already stored. |
| `GUILDSYNC_FUNDRAISING_AUCTION_SHEET_ID` | The guild auction workbook | Another auction workbook ID. |
| `GUILDSYNC_FUNDRAISING_FFTG_SHEET_ID` | The guild FFTG workbook | Another FFTG workbook ID. |

The five settings above are live Administrator Configuration overrides; the same
names are read from `.env` as defaults.

## Stored data

| Table | Contents |
| --- | --- |
| `guildsync_fundraising_events` | One row per event: source, event key (the ISO date), sheet tab name, event date, gold total, fish price and detail row count |
| `guildsync_fundraising_rows` | The event's detail rows as JSON, in sheet order |
| `guildsync_fundraising_metadata` | The time of the last successful read, or the last failure |

The first read replaces the stored events and rows for its source; a later
refresh updates every total and the newest tab's detail while keeping the rest
of the stored history. Event dates are calendar dates: the panel formats them in
UTC, so an auction on October 30 never displays as October 29 in a viewer's time
zone.

## Trader taxes and raffles

A trader week opens when the guild trader starts bidding, Tuesday at 15:00
Eastern, and closes the following Tuesday at 14:59:59. Bucketing is done in
Eastern wall-clock time, so the boundary stays at 3 PM across daylight saving
and a week is 167 or 169 real hours twice a year. Each week lists the sum of the
tax stored on its sales and how many sales it covers, and opens into those
sales: Eastern sale time, seller, buyer, item, quantity, price and the tax kept.
The report keeps the last 52 trader weeks and the 100 most recent sales in each.

A raffle period closes at 19:00 Eastern every fourteen days and draws an hour
later, and the panel dates each period by that draw. A period counts every raffle
deposit made in it: the bi-weekly raffle's, and the 50/50's monthly deposits
during the fortnight it is selling. The +1 or +3 marker used to recognise a raffle
deposit is removed before summing, exactly as the raffle screens do. A period
owns the span from one sales close to the next, so a deposit made in the hour
between sales closing and the draw belongs to the next raffle, not the one about
to draw. The period still selling tickets is listed and marked **in
progress**; once its sales close its total is final and included in the
completed total, including any deposit made before the draw. Each period opens
into its ticket deposits with the buyer, the gold after the marker is removed and
the stored ticket count, keeping the 100 most recent. The report keeps the last
26 periods (about a year).

If the installation is not bound to one ESO guild, the trader-tax stream shows
that instead of summing another guild's sales.

## Permissions

Any approved GuildSync role (viewer, user or admin) can read the report over the
socket, with the stored role re-checked on every request. Only an admin can
trigger a fresh read from Google Sheets.
