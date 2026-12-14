# MUT-1986 research: add, find and organise from Income and Expenses (phone)

Planner: epic-ops plan-mut-1986, 2026-12-14. Scope was already picked by Basel (layout B, wireframes in
`wireframes-approved/`, published at https://claude.ai/artifact/M4qPxkwt83g9AZdMFJKDYq), so this
research is kept to what the refinement needs. Usage was tight; competitor notes below come from
Basel's own Morning screens (the study behind the epic) and from known app behaviour. **None of the
competitor notes were re-verified on a live page in this pass**; treat them as patterns, not facts.

## Usage today (PostHog project 304889, last 30 days, test accounts not filtered)

| Event | Count | People |
|---|---|---|
| `expense_recorded` | 78 | 6 |
| `expense_view_opened` | 60 | 6 |
| `expense_paid_answered` | 34 | 5 |
| `more_item_opened` | 26 | 2 |
| `expenses_place_opened` | 24 | 1 |
| `quick_entry_completed` | 5 | 1 |

- No search or filter event exists on the phone yet; nobody can search Expenses or Income today.
- The More Add block (MUT-1929) is used by two people; 26 opens, 5 completed quick entries. Adding
  from More is a detour people take rarely, which matches Basel's reading of Morning.
- Numbers are tiny (Basel is the only real user; memory `project-no-payers-yet`). Success will be read
  from the new events, not from a baseline.

## The person's life

- A freelancer or small-firm owner, on the phone, between jobs. In hand: a paper receipt, a cheque,
  or a client on the line asking "did you get my payment?".
- Two moments drive this epic:
  1. **"I'm on Expenses and I have a receipt."** Today the scan sits in ✦ More or on Capture's keypad;
     from the Expenses page there is no add at all.
  2. **"Where is that fuel bill from October?" / "What did Cohen pay?"** Rows are bare by design
     (memory `feedback-no-clutter`), and Recent stops at 7 payment days. Without search they scroll,
     or open the portal, or ask the accountant.
- Today's fallback: WhatsApp photos to the accountant, scrolling, the portal's search (desktop only).

## Similar apps (patterns)

1. **Morning (Green Invoice), Israel.** Every section page has its own "+" that opens a section-specific
   add sheet; sibling lists of a section (documents / clients / items) sit as tabs under the title;
   a search field with a filter icon on list pages; filter sheet with period chips and a status row.
   Source: Basel's screenshots, 2026-12-14.
2. **iCount (Israel).** Expenses module with supplier list derived from expenses; suppliers carry
   totals and a document count; filters by period and supplier.
3. **QuickBooks mobile.** Expenses list with search and a filter sheet (date range, category, payee);
   "+" for new expense or receipt snap; vendors as their own list.
4. **Expensify.** Search-first expenses list; one filter sheet with date, merchant, category, amount
   range; "Scan" as the dominant primary action.
5. **Wave / Zoho Expense.** Receipts-first add; categories managed beside expenses rather than in
   settings.

## Content

- Search hints name the thing: "Search expenses", "Search income" (not "Search…").
- Filter count: a badge on the filter icon plus a removable "Filtered · 2 ✕" chip is common (Morning,
  Expensify).
- Empty search result: one line ("No matches") plus Reset; no illustration needed.
- Arabic: «ابحث في المصاريف», «ابحث في الدخل» style; supplier = «المورّد»; category «التصنيف»
  (check against the glossary, Confluence 33849346, and the existing arb keys before inventing).

## Steal / avoid

| Take | From |
|---|---|
| Section-specific add sheet behind one "+" | Morning |
| Primary action as a labelled button beside "+" (Scan / Issue) | Expensify, Morning |
| One filter sheet, pinned Reset/Show, count badge | Morning, Expensify |
| Suppliers derived from expenses, read-only, with counts | iCount |
| Categories next to the expenses they describe | Wave, Zoho |

| Avoid | Why |
|---|---|
| Round floating "+" | Rejected by Basel 2026-12-14; fights the floating bar |
| Totals on the list header | Memory `feedback-no-totals-on-home`; keep money per row |
| Per-row status chips for filter state | Memory `feedback-no-clutter`, `feedback-status-only-when-wrong` |
| Saved filters, supplier merge/rename | Out of scope (epic) |
| Explainer text in empty states | Memory `feedback-minimal-ui-copy` |
