# MUT-2085 + MUT-2131 Shape: one business Home on the portal

epic-ops planner, 2026-12-17. One design, two ticket sets, one pick (MUT-2144). Sources: both epics and their children, Basel's decisions (below), `research.md`, `code-survey-*.md`, `../mut-2041/` (phone business Home), branch `plan/mut-2132` (Issue first).

## Problem
The portal's Home offers a drop zone, a bare statement link and Add income, beside a list of what is waiting. A business owner can't issue a document from it, see the latest documents or customers, or see how the month is going, and "לבדיקה · 4" doesn't say what to review. A daily action and a monthly one look the same, so the monthly statement is the one people skip, and Books check and the VAT nudge need it on time.

## Who
Owners, co-owners and staff of a **business profile** on the portal, desktop first (the pilot's main surface) and a phone browser. The same reveal and the statement day also reach the phone app's business Home. Personal profiles get the new Add lane only (no Issue, no reveal, no latest lists). Not: the accountant's desk, firm submitters.

## Jobs
- When a customer orders, I want to issue the document from the first page I see.
- When paper lands in my hand, I want to drop it in without choosing where it goes.
- When my card's statement is out, I want to be told which card and since when, so my books are complete before the VAT report.
- When I open the app, I want to know what is waiting and what each thing is.
- When I want to know how the month is going, I want to see it for a moment, and not have the person beside me see it.

## Basel's decisions in force
- D1 one purpose line per action, no how-it-works text; the cadence line is data. D2 cadence per card or bank account. D3 expected day 1 until learned from 2 confirmed statements (median day of the person's own uploads, no analytics); a chosen day wins. Receipts and income carry no cadence. **A late statement is the only status mark in the lane.** (2026-12-16)
- Figures on a business Home sit behind a reveal: hidden by default, motion so it feels like a moment, never always on, and one line says it is for privacy (2026-12-17).
- Issue document leads on a business that issues here; recording without a document is a text button beside it (MUT-2140 layout A, picked 2026-12-17; built by MUT-2141). Words: Issue from quote; חשבונית עסקה.
- MUT-2147 (features and add-ons) is Later: the wireframe only shows where it would go.

## Success (PostHog 304889; today Home sends nothing, so this is the first baseline)
- `home_viewed` (portal) and `home_add_action {action, due}`: which action is used, and from which state.
- Statements: share of accounts whose statement is in within 7 days of its day; `statement_confirmed` spread over the month instead of clumps.
- `home_review_group_opened {group}`; `home_document_opened`, `home_customer_opened`.
- `home_figures_revealed {surface}` and `home_figures_hidden {how}`, never an amount.

## v1 scope
1. Server: statement day per account (MUT-2088); latest customers and received documents on the Home read (new).
2. Portal: the Add lane (MUT-2090), To review says what it is (MUT-2135), the Home layout (MUT-2145), the reveal (MUT-2146).
3. Phone: statement day on Home and Statement in the Record sheet (new, MUT-2085); To review named everywhere (new, MUT-2131); the reveal (new, MUT-2131).
4. Copy ar/en/he (MUT-2092).

## Later
MUT-2147; statement reminders by push or mail; bank feeds (MUT-1553); other periods, profit or charts on Home; a customisable Home (on purpose not).

## Out
Always-visible totals; In & out's own redesign (its link keeps working); the To review page itself; the Statements page; the accountant's desk.

## Risks
- **Too much on one page.** The research's loudest complaint is crowded dashboards. Empty sections take no space and the alternatives are judged on what they leave out.
- **A false "late".** A statement not yet published, or a person who uploads a day after their median, must not be scolded: late only 5 days after the expected day (Basel, 2026-12-17).
- **Two queues that disagree.** The phone's Needs you comes from the server's Home read; the portal's Waiting from its own queries. v1 keeps the portal's groups (they cover more) and reads documents, customers and statements from the Home read.
- **Overlap with MUT-2132** (running now): Home uses MUT-2141's `useIssueStart`; until `issue_first` is on, Home's Issue opens the drawer as the ✦ corner does.

## Open for Basel
1. The pick A/B/C (MUT-2144), which also approves the words on it.
2. Answered 2026-12-17 (A): late 5 days after the expected day; the day is learned only from uploads in two different months.
