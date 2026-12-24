# MUT-2509: the phone's new navigation (brief, MUT-2510)

Approved by Basel, 2026-12-24. Prototype: https://claude.ai/artifact/C2d6KyR1CQDDeB16NAe6xw. Today's app: https://claude.ai/artifact/9PXBpgiuJmeQeByapCgpSh. Decision record: ADR-759. Words: `words.md`. Tests: `tests.md`. Tickets, order and shared files: `tickets.md`. The bars: `mut-2511-plan.md`.

The prototype decides layout and order. This file decides what it leaves out. Where a newer decision of Basel's differs from `../mut-2445/brief.md`, the newer one is here.

## Problem

The bar is on two pages only. Everything else is stacked over the first page, so leaving Income means going back. More holds what found no other place, the business name opens both the switcher and every setting, and what waits for the person is on five pages.

## Places

| Who | Bar | Opens on |
|---|---|---|
| Business or firm: owner, co-owner, staff, bookkeeper | Home, Income, +, Expenses, Business | Home |
| You | Goals, Money, +, Events, Your year | Goals |
| Firm submitter | Home, +, Expenses | Home |
| Client books, a row of its own in an accountant's switcher | Home, +, Clients (https://claude.ai/artifact/VYMGu53qct2UJjj6BudSSU, option B) | Home. Today's app until MUT-2527 is built |

- A place a person can't use is left out, never greyed. + stays in the centre.
- **Your year** shows once its flag is on (MUT-2447).
- **Goals** shows once `savings_goals` is on. Until then You is Money, +, Events, and opens on Money.
- **Income** is left out when the profile takes no received income, as today.
- Another profile typed Personal (not You) gets the same bar as You without Goals and Your year. Both belong to the person.

## Rules

1. The bar is on every main page and on every page opened inside a place, with that place lit.
2. No bar over: sheets, the camera, Record by hand, the document form, Exchange, an invoice being checked, Settings, sign-in, the lock and the other full-screen gates.
3. A page opened from a covered page (a customer from the document form) is covered too. Back returns to the form.
4. A place keeps its page, filter and scroll. Tapping the lit place goes to its top. Switching business starts every place at its first page.
5. Back goes one page back. Android Back on a place's first page goes to the first place, then out of the app.
6. The app opens on the first place of the business, or You, the person was last in.
7. The bar hides while the keyboard is open.

## States the prototype leaves out

| State | What shows |
|---|---|
| First load | The bar at once, from the saved account. The page shows its own loading state. No full-screen spinner. |
| Offline | The bar works. Each page shows its saved data and today's offline line. + offers what works offline today (Record by hand, Scan); the rest answers as it does now when offline. |
| Empty | Each page's own empty state with its one action. No empty state on the bar. |
| Failed load | The page's own retry. The bar stays. |
| Locked plan | One business locked: its place shows today's locked page, with the bar, so the person can switch. Everything locked: today's full-screen gate, no bar. |
| No permission left | The place disappears on the next refresh. If the person was on it, the first place opens. |
| Removed from the business | Today's fallback (ADR-726 d4), on the new business's first place. |
| iPad | The same bottom bar, centred, 560 pt at most. Settings, business and account pages keep their split views, inside the place where one opened. Two columns on Home as today. |
| iPhone SE (375 pt) | Five slots of 75 pt, icon and one-line label. All words in `words.md` fit at 11 pt in three languages. |
| Large text | Bar labels stop growing at 1.3; above that a long press shows the label large, as iOS does. Pages grow fully. |
| Right to left | The order mirrors: Home is on the right in Arabic and Hebrew. |
| Reduced motion | Places change without a fade. |
| Screen readers | Each slot is a tab: name, selected, "2 of 5". A count is read with the name. |

## People whose app opens on the keypad

- **Personal, today always the keypad:** opens on Goals (Money until goals are on). Record by hand is one tap away on +.
- **Business, "Opens on: Keypad" chosen:** opens on Home. The setting goes. The saved choice is ignored, and deleted by MUT-2516.
- **Submitter:** opens on Home.
- Widgets, Siri, quick actions and the check-in push still open the keypad or their own action directly.
- No notice and no question. `app_opened.first_page` and `nav_bar_opened.destination = add` show whether they still record as much.

## Flag

`PHONE_NAV` → `phone_nav` in `/v1/me` features, Terraform `phone_nav`, default false. The phone uses it only together with `one_profile` and `business_home` (both on in production). Off: today's routes and bar, unchanged. Turned on with the phone build that holds the whole epic, not before. All tickets of the epic sit behind it; the old pages go in MUT-2516.

## Analytics (contract 2.272.0)

Ships whole in MUT-2510, so no builder waits for a contract change. No names, ids or amounts.

| Event | Change |
|---|---|
| `nav_bar_opened` | `destination` gains `business`, `goals`, `money`, `events`, `year`, `add`. New `reselected` (boolean): the lit place was tapped. Old values stay for older apps. |
| `add_menu_opened` (new) | `profile_kind` (also `client_books`, `client`), `opened_with` tap or hold. Replaces `special_sheet_opened` in the new app. |
| `add_menu_item_opened` (new) | `item`: scan_receipt, record, issue_document, invoice, statement, cheque, exchange, allocation_check, goal; for accountants record_for_client, add_client, record_expense, record_income. |
| `quick_entry_completed` | `item` gains `scan_receipt`, `record`, `exchange`, `goal`; `entry_point` gains `add_menu`. |
| `app_opened` | `first_page` gains `goals`, `money`. |
| `waiting_opened` (the portal's event since 2.268.0, now the phone's too) | `opened_from` bell, home, push; `place` profile; `filter` all, check, approve, documents, pay, messages, news; `count` (how many wait). |
| `waiting_filter_changed` (new) | `filter`. |
| `current_profile_switched` | `source` gains `switcher`. |
| `bell_opened` | Not sent by the new app: `waiting_opened` replaces it. |
| `notification_opened` (new) | `kind`, `opened_from` push or list, `app_was_closed`, `other_profile`. MUT-2514. |
| `current_profile_switched` | `profile_kind` gains `you` (MUT-2450) and `client_books` (MUT-2527). |
| `expense_recorded`, `income_recorded`, `receipt_filed` | gain `went_to` you, business, unsorted; `target_changed`. MUT-2451. |
| `own_withdrawal_recorded`, `own_withdrawal_changed` (new) | `place`, `used_last`, `businesses`, `offline`; `action`, `place`. MUT-2453. |
| `waiting_item_finished` (new) | `filter`, `action`, `was_next`, `list_cleared`. MUT-2515. |
| `income_tab_opened` (new) | `tab`. MUT-2517. |
| `business_row_opened` (new) | `row`. MUT-2518. |
| `books_year_opened`, `month_handed_over` (new) | `open_items` bucket, `period_kind`, `from`. `period_downloaded.place` gains `books`. MUT-2519. |
| `people_opened`, `person_add_opened` (new) | `kind`. MUT-2520. |
| `payment_recorded` | gains `place`, `part`, `entries`, `with_document`, `sent`. MUT-2521. |
| `document_issued` | gains `sent_with_issue`, `same_as_last`, `from_chip`. MUT-2522. |
| `invoice_run_finished` (new) | `matched`, `added`, `refused`, `missing`, buckets. `invoice_copies_address_copied.place` gains `setup`. MUT-2523. |
| `expense_event_viewed` | gains `from`; `quick_entry_completed.entry_point` gains `event`. MUT-2524. |
| `expense_decided` | gains `in_run`. New `expense_sent_for_approval` (`again`, `scanned_again`). MUT-2526. |
| `invitation_accepted_on_phone` (new) | `role`, `new_to_app`. MUT-2528. |
| `moment_shown`, `moment_answered` | gain the ids of the new notices, endings and the welcome (MUT-2519, 2523, 2525, 2526, 2528), each in its own server ticket. |

## Surface parity (ADR-744)

Nothing a person can do is added or removed; the way in changes. MUT-2510 updates the "phone" column for: open Home to-dos, open notifications, add a quick entry, switch the current profile, show Home totals (stays), open Reports, Customers, Messages, import and export. The portal's own move is MUT-2538 to 2557.

## Icons, all from our own set

| Place | Icon |
|---|---|
| Home, Income, Expenses, + | `MHomeIcon`, `MIncomeIcon`, `MExpenseIcon`, `MAddIcon` |
| Business | `MChoiceBusinessIcon` |
| People | `MPeopleIcon` |
| Events | `MTripIcon`, as on More today |
| Goals, Your year | delivered: `~/Downloads/goal-pictures/icons/goal.svg`, `road.svg`. MUT-2511 adds them to `assets/icons/source/`. |
| Money | `MCardIcon` |

No Claude Design brief is needed.

## Cost, infrastructure

MUT-2510: one environment variable. The epic adds server work in MUT-2519 (one read, late period records), 2523 (one source, one notice), 2525 (two notices, one read) and 2528 (one notice). No new service. A migration only if MUT-2525's grouped notice needs a column.

## Order and parallel work

See `tickets.md`.
