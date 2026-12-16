# MUT-2041 Shape (epic-ops planner, 2026-12-16)

Basel's decisions (2026-12-15, ADR-601) stand as written on the epic. This section adds the shape around them.

## Problem
A business or firm profile opens the phone app on the keypad. That fits a freelancer logging a coffee, not a business that has documents to issue, receipts its accountant is waiting for, customers who are late and an accountant asking questions. Today each of those lives on a different page (Income, Expenses, Owed, Messages, Books check, VAT reminders), so the owner has to go looking, or learns about it from the accountant on WhatsApp. The phone needs one place that says what is waiting and lets the person act on it in one tap, without showing money totals.

## Who it's for
- Owners and co-owners of a business profile (osek murshe / patur, small company) on the phone or iPad.
- Owners of a firm profile (accountant office's own books), on the client side only (the accountant desk stays on the web, ADR-532 / MUT-1427).
- Not: personal profiles, signed-out use, firm submitters (keep the keypad, ADR-487/532).

## Jobs
- When I open the app in the morning, I want to see what needs me today, so I can clear it before customers call.
- When a customer has paid or work is done, I want to issue the document from the card that told me, so I don't have to find the customer again.
- When my accountant is waiting for receipts or asked about a document, I want to see it first and answer it there, so the VAT report isn't late.
- When I just want to log an expense, I want the keypad one tap away from anywhere, so Home doesn't slow me down.
- When I set up a new business, I want to be told the next useful step, so the app isn't an empty screen.

## Success
- Business/firm owners open Home and act on a card: `home_card_tapped` / `home_viewed` ≥ 30% of sessions within 4 weeks of the flag.
- Time from a document becoming "to issue" to issued drops (compare `document_issued` lag before/after, per profile).
- Missing receipts for the VAT period fall (count of `needs_receipt` cards at period end).
- Keypad use does not drop: `record_sheet_opened` + keypad saves per business owner ≥ today's capture saves (no regression in expense logging).
- Few people switch back: Settings › Ways to log `home_page_changed {to: keypad}` < 10% of business owners.
Events: `home_viewed`, `home_card_shown`, `home_card_tapped`, `home_nudge_tapped`, `home_quick_action_tapped`, `home_document_opened`, `home_accountant_opened`, `record_sheet_opened`, `record_sheet_entry_tapped`, `app_opened`, `expense_recorded.source`, `home_page_changed`, `bell_opened`, `bell_item_opened` (contract 2.172.0 lands with MUT-2043 in docs/analytics/events.json).

## v1 scope
Phone + iPad: business bar, Home tab (four sections), Record sheet from + (name pending Basel: Record per glossary G18, or Log), quick actions/widgets into the same sheet, Settings › Ways to log "Home page" choice, Customers and Messages rows in More with an unread dot, bell in the Home header and the portal header with one "what's new" list. Server: Home payload endpoint and the bell's list/unread endpoint. ar/en/he copy, analytics, release-QA flows. Flag `business_home`.

## Later
- Swipe-to-dismiss / snooze a card (v1: a card leaves when handled).
- Home widgets showing Needs you on the device home screen.
- Accountant phone desk Home.
- Personal profiles opting into Home.

## Out of scope
Portal Home (MUT-657), apart from the bell; totals or amounts on Home; new card sources that need new data collection.

## Risks
- Card sources are spread over many services; one slow source must not blank Home (per-section fail-soft).
- Two releases in flight (phone frozen for release): the build starts from origin/mac-main; nothing merges to Flutter main until the freeze lifts.
- MUT-1987 (Add sheet, `section_tools`, Done) is the Record sheet's entry set; if `section_tools` is still off in production, the entries follow it.
- The bell and Messages-in-More change ADR-532 behaviour people know (Messages badge on the bar).

## Open product questions (in the Epic Inbox, recommended answer first)
1. Layout A Stream / B Focus / C Shelves (pick mut-2042-1216094436) — *A*.
2. The (+) sheet's name: Record (glossary G18) or Log (mut-2041-1216093541) — *Record*.
3. Opens on = Keypad on a business profile: today's bar with a Notifications row in More (mut-2044-1216094436) — *yes*.
4. Overdue card after Remind: hide 3 days, back if unpaid (mut-2045-1216094436) — *hide 3 days*.
Settled already: the bell lists messages (incl. document inquiries), accountant requests and pushed reminders (MUT-2061 D4); no bell on personal profiles in v1.
