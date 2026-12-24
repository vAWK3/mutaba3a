# MUT-2445, MUT-2446, MUT-2447 · You, Goals and Your year: design brief

**Status:** layout picked by Basel, 2026-12-24 ("A with B's road"). He approved the words the same day (ar and en in full; he: the six main words).
**Wireframes:** https://claude.ai/artifact/DnkiZxFUbHyZafhNdBeoUa. Source: `template.html`, `strings.json`, built by `build.py`. The three alternatives he chose from are in `alternatives.html`.
**Decision:** ADR-750. **Tests:** `tests.md`. **Pictures:** `claude-design-brief.md`.

## Problem

The phone treats Personal as one more profile. It has no home, it catches entries meant for a business, and it gives someone with no business little reason to return. Barmajiyat Identity should serve everyone, with a business or without.

## What it is

Personal is **You**, the person. Profiles are only businesses. You opens on one goal.

| Place | What it holds |
|---|---|
| **You** (first tab, Goals) | The main goal's picture, coloured from the bottom up by the share saved. Time left. This month's amount with Set aside and Change. The other goals. New goal. |
| **Money** | Expenses, Income and Budget (this month by category). |
| **(+)** | Capture, starting on where the person is. |
| **Your year** | The income a month that covers the year, then the next 12 months as a road, then the year's totals. |
| **More** | As today. Messages move here and to the bell. |

A business keeps its own bar and Home.

## Settled

1. **Home:** the goal that colours in. **Year:** the road.
2. **Switch:** the top-bar tag from MUT-2313. Its sheet shows You alone at the top, then Businesses, then Add a business.
3. **Opens on:** where the person left off. With no business, You.
4. **Amounts:** hidden on You's home until tapped, except the amount being asked about. The goal page, Money and Your year show amounts.
5. **Is the money there:** one question on the goal's page every three months. No push, no bell, no count.
6. **Goal money:** one tap confirms the month's amount. Nothing moves without a tap.
7. **Personal income of an owner:** what they pay themselves, one record.
8. **Free**, with no limits on goals or budget lines.
9. **Extra Personal-typed profiles** stay in the sheet, in the list under Businesses. Nothing moves.

## Rules the screens follow

- **A goal** has a name, a picture kind, an amount, a currency, an optional date, an amount already saved and a state (active, paused, reached, closed). One goal is the main one; the first goal is main until changed.
- **Monthly amount** = remaining ÷ months left, rounded up to ₪10. The last month takes the difference.
- **Expected by now** is the sum of the monthly amounts up to the last full month. The dashed line shows it on the goal page only.
- **Behind** means below that line after a month closes with no set-aside. It is said once, on the goal's page and in the month's card, with three ways on: more each month, a later date, a smaller amount. Skip and Leave it as it is are always there. No red.
- **Several goals:** the suggested amounts together never pass what remains after the budget. When they would, the main goal is filled first and the others get less.
- **No history:** the amount comes from the goal alone. The app says nothing about whether it is affordable.
- **Set aside** never counts as spending. **Bought it** links the real expense, and the month counts it as paid from the goal.
- **Income needed** = everyday spending + yearly costs + goals. While items are unconfirmed it is a range.
- **The road:** a stop's size follows its yearly costs. A goal stands at the month it is due; goals past 12 months stand at the end with their year. A tap opens the month.
- **Other currency:** a goal keeps its own. Your year groups by currency, then gives a base total with the rate's source and date.

## States

| State | What shows |
|---|---|
| No goal | Six pictures to choose from. That is the whole home. |
| No date | No time left, no line, no monthly amount until one is given |
| Done this month | "Done for December" and Undo |
| Amounts hidden | Picture and time left only |
| Offline | The Offline mark. Every action works and is sent later. |
| Signed out | "On this device" |
| Large text | From 1.6× the two buttons stack, and the road becomes the list below |
| Reduced motion | The picture changes with a 200 ms fade |
| Screen reader | The picture reads "Istanbul, 49 percent". The road is a list of months, each with its costs and total. |

## Motion and touch

- Set aside: the colour rises from the old level to the new one in 0.9 s, with one light haptic as it settles. It can be undone at any moment and falls back from where it is.
- The sheet comes from the tag it was opened from, as MUT-2313 does.
- Reached: the picture completes, one success haptic, no confetti. Final design comes from the pictures brief.
- The road does not move by itself.

## iPad and small phone

- **iPhone SE:** goal, time left and the month's card fit without scrolling.
- **iPad upright:** one 560pt column. **iPad on its side:** goal and road side by side; Goals and Your year both open this view.

## Surfaces (ADR-744)

| Action | Phone | Portal |
|---|---|---|
| Open You apart from the businesses | MUT-2450 | MUT-2455 |
| Choose where an entry goes, You or a business | MUT-2451 | MUT-2455 |
| Pay yourself: record, edit, undo | MUT-2453 | MUT-2454 |
| Set, edit, pause, delete a goal; choose the main one | MUT-2457 | MUT-2461 |
| Set aside, change or skip the month; add, take out; Bought it | MUT-2458 | MUT-2461 |
| Answer the three-monthly question | MUT-2458 | MUT-2461 |
| Turn goal reminders off | MUT-2459 | MUT-2461 |
| Confirm regular income and costs | MUT-2464 | MUT-2466 |
| See the year, a month and the income needed | MUT-2465 | MUT-2466 |
| Personal budget this month | MUT-2465 | on the portal today, behind `budget` |

## Reuse

- Phone: the current profile, tag and sheet (MUT-2312, MUT-2313), `FitTopBarLayout`, `FormSheetFrame`, grouped lists, `MBadge`, the review sheet, `kindOf` in `profile_kind.dart`.
- Server: `budgets`, `budget_lines`, `suggest.ts`, the personal question set, the ECB rates, the Moments engine.
- New: the goal picture (outline and colour layers with a level), the road, goals with their entries, the pay-yourself record.

## API outline (each server ticket settles its own)

| Route | For | Errors |
|---|---|---|
| `GET /v1/me` | the You flag and which profile is You | - |
| `/v1/savings-goals`, `/{id}/entries` | goals and the money set aside | 404 for anyone but the person; 409 stale version; 422 currency or amount |
| `/v1/own-withdrawals` | pay yourself | 403 not an owner; 409 stale version |
| `GET /v1/year-outlook` | 12 months, totals, income needed, range and reasons | 200 with a reason when there is too little history |

Writes take an Idempotency-Key, as other phone writes do. The code says `savingsGoal`, because "goal" already names a conversion goal in the moments job.

## Impact

- **Records:** none move. Goals, entries and withdrawals are new tables.
- **Privacy:** goals are visible to the person only, never to co-owners, staff or an accountant. MUT-2449 closes the accountant grant on You. The privacy policy names goals (MUT-2460).
- **Analytics:** kinds and counts only. Never a name, an amount or a date.
- **Cost:** no new service. The outlook is computed on read, from one year of entries.
- **Infra:** one feature flag for You, one for goals, one for the year. All off by default.
- **Languages:** ar first, then en and he. Levantine month names. Amounts stay left to right.

## Build order

1. MUT-2449, MUT-2452, MUT-2456 (server; they can run side by side).
2. MUT-2450, then MUT-2451.
3. MUT-2457, then MUT-2458 and MUT-2453. **First release: You and Goals.** Needs MUT-2460.
4. MUT-2454, MUT-2459.
5. MUT-2462, MUT-2463, MUT-2464, MUT-2465. **Second release: Your year.** Until then the Your year tab is not shown.
6. The portal: MUT-2455, MUT-2461, MUT-2466.

## Open

- The rest of the Hebrew, written with the phone screens.
- MUT-2460: may the app suggest amounts and dates.
- MUT-2452: how pay yourself reads for a company, where the owner may take salary or dividends.
- Claude Design: the pictures.

## QA scenarios

| Id | Steps | Promised outcome | Surface | Ticket |
|---|---|---|---|---|
| you.open | Open the app, use a business, close, open again | It opens on that business. Tap the tag, pick You: You's home. | phone | 2450 |
| you.no-business | Sign up with no business | You is the whole app; no business screens or words | phone | 2450 |
| you.invited | Accept a bookkeeper invitation with no business of your own | The sheet shows You and that business | phone | 2450 |
| you.entry-target | Log an expense from a business, then switch it to You | It is on You, with its receipt, and not on the business | phone | 2451 |
| pay.record | Pay yourself ₪10,000 from the business | Income on You; money taken out on the business; no expense; profit unchanged | phone, portal | 2453, 2454 |
| pay.undo | Undo it from You | Gone from both | phone, portal | 2453, 2454 |
| goal.create | Pick Trip, ₪7,000, August, ₪3,400 saved | ₪450 a month, and the picture is 49% coloured | phone | 2457 |
| goal.set-aside | Tap Set aside, then Undo | The picture rises, then returns; expenses do not change | phone | 2458 |
| goal.behind | Miss a month, open the goal, pick One month later | The date moves to September, and the amount stays ₪450 | phone | 2458 |
| goal.bought | Reach the goal, tap Bought it, choose the expense | The goal closes and the money counts once | phone | 2458 |
| goal.offline | Set aside with no connection, then reconnect | One entry, not two | phone | 2458 |
| year.setup | Confirm the list | The range narrows to one figure | phone | 2464 |
| year.month | Tap October on the road | Its costs and total show | phone | 2465 |
| year.budget | Open Money, then Budget | Spent and planned for each category; the total remaining matches | phone | 2465 |
