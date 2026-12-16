# MUT-2041 usage today (PostHog 304889, Sentry; pulled 2026-12-16, window 2026-10-17..2026-12-16)

Phone = `$lib = mutaba3a-flutter`, `environment = production`. Data is tiny and dominated by one or two devices (Basel / the pilot): read as anecdote, not trend. 11 of 44 analytics decisions are opt-outs, so usage is undercounted.

- 17 production devices fired any event; 10 did more than onboarding; 6 active in the last 14 days.
- Profile kind (events that carry it): personal 4 devices, business 3, firm 2 (firm is almost one device).
- `nav_bar_opened` (since 2026-12-08, 32 events with destination): expenses 12, income 9, messages 10, customers 1. Firm device: expenses 16, income 15, messages 9, customers 4.
- `more_item_opened`: customers already reached via More (2); reports 5, groups 3, exchange 3, cheque/statement entries.
- `expenses_place_opened` (to_review, books_check, needs_receipt, bills): 27 from one device: the "waiting" places are already visited, from Expenses or More. They are the Needs you sources.
- `expense_recorded` 117 (9 devices), `income_recorded` 19, `receipt_filed` 15; document issuing on the phone: 3 started, 1 issued (one device). `accountant_thread_message_sent` 10 (one device).
- `quick_entry_completed` 5, all cancelled.
- Cannot be answered from data: what people do first on opening (no app-open / screen-view event, no keypad open event), keypad vs scan vs widget share (`expense_recorded` has no source), Ways to log use (no event).
- Sentry (mutaba3a-flutter, 30 days): nothing touches shell, bar, capture, More or Messages. Passkey errors dominate; MUTABA3A-FLUTTER-E (`ref` after dispose in `runMomentSlot`, save moment) is the only UI-adjacent one.

**Consequence for the plan:** MUT-2044 adds `app_opened {first_page, profile_kind}` and MUT-2046 adds `source` (keypad, scan, quick_action, widget, log_sheet) to `expense_recorded`, both before the flag turns on, so before/after can be compared. Baseline: ship the events first in the phone build that precedes the flag.
