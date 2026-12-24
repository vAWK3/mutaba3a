# You, Goals and Your year: test plan

Tests come first in every ticket. QA scenarios are in `brief.md`.

## Server

| Area | Happy | Edge | Error |
|---|---|---|---|
| You (MUT-2449) | You is named in `/v1/me` | flag off changes nothing; hidden Personal; a second Personal-typed profile is not You | an accountant grant on You follows the ruling |
| Pay yourself (MUT-2452) | one record, read by both sides | counts against the planned transfer; undo; two co-owners each record their own; other currency | 403 for a non-owner; stale version |
| Goals (MUT-2456) | amount from date, and date from amount | last month's rounding; no date; paused; several goals never pass what remains; bought from the goal counts once; no history | 404 for a co-owner, staff and an accountant; negative balance refused |
| Regular items (MUT-2462) | suggested from three months | every two months; yearly; dismissed stays dismissed; real entry matched once | bad schedule refused |
| Outlook (MUT-2463) | the sample year with December set aside: 98,400 + 13,800 + 15,150 = 127,350. A goal's due month doesn't save (ADR-750 build note), so the August trip saves January to July. The wireframe's 127,800 and 10,650 counted August too | two financial years; empty, thin and irregular history give a range or a reason; several currencies | rate missing |

Export and account deletion cover goals, entries and withdrawals. The signed-out store runs the same contract tests.

## Phone

- Units: which screen opens first, where an entry goes, the picture's level, the road's stop sizes.
- Widgets: every state in the brief, ar and en, at 1×, 1.6× and 2× text, iPhone SE and both iPad directions.
- Semantics: the picture reads its name and percentage; the road reads as a list in date order.
- Reduced motion: no moving colour.
- With the flags off, today's screens match their snapshots.

## Money that must never count twice

1. Pay yourself on the business and on You.
2. Money set aside and the purchase it paid for.
3. A regular item and the real entry that matches it.
4. A salary from payroll and Pay yourself.
