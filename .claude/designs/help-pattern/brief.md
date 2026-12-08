# One help pattern (MUT-1445)

epic-ops planner, 2026-12-08. Epic MUT-1404, wave 2. Research and UX: `../mut-1404/research.md`, `../mut-1404/ux.md` Part 2. Wireframes: `../mut-1404/wireframes-help.html`, published at https://claude.ai/artifact/JFCzdvx1U77SQMyiBpmYPz.

**Status:** Basel picked **A** (2026-12-08 09:51): the ways to act + one quiet guide row. Refined in `../mut-1404/ux.md` §2 and §5. Open, not blocking (`mut-1431-1208095139`): the row hides when Tips are Off.

## 1. The pattern in one table

| Where | What a person sees | Decided by | Built by |
|---|---|---|---|
| Every portal page and drawer header | "?" (icon button, 44 px, aria «مساعدة / Help / עזרה») | Basel: support desk layout C+A (MUT-1238) | MUT-1384 (the "?" slot + Ask), MUT-1243 (topics in it) |
| "?" opens | Help drawer «مساعدة · ‹page›»: the page's guides as rows (surface-filtered), then «اطلب المساعدة / Ask for help» | C+A; D18 (AI answer first once MUT-1159 exists, then a person) | MUT-1243 (topic registry + rows), MUT-1384 (Ask) |
| You › Help | all guides, Ask for help, Your messages | C+A (the second door) | MUT-1384 |
| An empty primary page, desktop ≥ 760 px | status line + the ways to act + **one guide entry** (shape: pick A/B/C) | pick pending | MUT-1432 |
| An empty Expenses page and every New expense | the ways to log: Type it · Scan on your phone (QR) · Send by email (address + Copy) | MUT-1419 (Planned) | MUT-1419 |
| An empty page, phone (and portal < 760 px) | status line + the ways to act only; "?" in the app bar | ux D (desktop = deep work; phone = log and leave) | MUT-1441 (phone bar), MUT-1387 (phone "?") |
| A page with data | the list; "?" in the head; never a guide entry | MUT-1432 AC | MUT-1432 |
| Tips (moments) | at most one interrupting Tip per tab session, budgeted on the server | MUT-1222 (ADR-443/444/447) | MUT-1222 |
| Home | Get started card (unchanged) | ADR-345 | done |

Words people see: **Guide** (الدليل / מדריך), **Help** (مساعدة / עזרה), **Tips** (نصائح / טיפים). Never walkthrough, tour, moment, budget.

## 2. Empty-page anatomy (pick A recommended)

1. Status line (existing key, e.g. `expenses.empty.title`; Income gets a new one, copy deck ux.md §2.8).
2. The ways to act, 2–3 tiles. Expenses = MUT-1419's chooser. Income: Record income · Issue a document (when invoicing is on). Customers: Add customer. Reports: Log an expense · Record income.
3. One quiet row: the existing `guide.svg` icon (`GuideIcon`, 20 px) + guide title + × (Hide, 44 px). (B guide card and C inline steps were not chosen.)

Guide per page (ux.md §2.2): Income → `issue-first-invoice` when invoicing is on, else none until `record-income-and-expenses` gets portal steps; Expenses → `receipts-by-email`; Reports → `see-where-your-money-went`; Customers → none (gap); Projects, Bills, Needs receipt → none (gaps). A page without a fitting guide shows no guide entry.

## 3. Rules for the guide entry (decided, technical)

- **When:** width ≥ 760 px, the page's list is empty (loaded, not loading or error), the person has not hidden it, no Tip card was drawn in this tab session (`momentSession`), Tips level is not Off, and the guide exists for this profile (`surfaces` includes `portal`; invoicing gate for `issue-first-invoice`).
- **Not a moment:** it spends nothing from the moments budget (passive, inline, like a celebration inside the save confirmation, MUT-1222 Q3). It yields to a Tip card and to Tips Off. Answers MUT-1432 AC3.
- **Hide:** × → `users.prompts['emptyGuide.<page>']` answered `stop` (ADR-383 policy table, new key family `emptyGuide.(income|expenses|customers|reports)`, `maxShows` unlimited, stop = never again). Toast «أُخفي · تراجع». Signed-out (local mode) uses the same route over IndexedDB.
- **Opening the guide is not hiding it.** The row stays until hidden or until the page has data.
- **Once per page:** the first time the page renders with data, the hook answers the same key `done` (stop) if it isn't stopped yet, so a page emptied later never shows the entry again. Keys are per person, so they hold across profiles (a person who has logged expenses on one profile doesn't see the Expenses entry on a new one).
- **Analytics** (telemetry gate, opted-in only): `empty_guide_shown {page, guide}`, `empty_guide_opened {page, guide}`, `empty_guide_hidden {page}`; `guide_opened` keeps firing from GuideDrawer with `source: 'empty_page'`.
- **Motion:** hide collapses the row in 200 ms; reduced motion removes it at once (moments-designer, MUT-1432 comment). No new art: the row uses the existing `guide.svg` icon (moments-designer, MUT-1432 comment 16293); nothing for Claude Design.

## 4. What each ticket builds

| Ticket | Builds | Repo | Waits for |
|---|---|---|---|
| **MUT-1432** | `EmptyGuide` component (shape per pick) + `useEmptyGuide(page)` hook; wired into the empty states of Income, Expenses, Customers, Reports; prompts policy key family; events; specs | mini-crm | Basel's pick; MUT-1430 (pages under the new shell); MUT-1419 for the Expenses tiles (can land first with the existing Expenses action and pick up the chooser after) |
| **MUT-1419** | the ways-to-log chooser as a component the empty Expenses page and New expense share; it is the "actions" part of the anatomy | mini-crm | Planned; independent of the pick (its tiles are the same in A/B/C) |
| **MUT-1243** | topic registry keyed by page/feature id from `src/content/guides`; Help drawer guide rows; gap logging | mini-crm | MUT-1384 ("?" slot) |
| **MUT-1384** | the "?" in page/drawer headers, Ask drawer, You › Help | mini-crm | MUT-1240 (merged) |
| **MUT-677** (Done) / **MUT-1387** | phone guide sheet (done); phone "?" in the app bar listing the phone bundle's guides + Ask | Flutter | MUT-1384 contract |
| **MUT-1222** | nothing new: the guide entry reads `momentSession` and `tipsLevel` only | — | — |
| content (new, MUT-672) | `he` text for portal guides; portal steps for `record-income-and-expenses`; step guides for customers, bills, projects | mini-crm content | housekeeper drafts, Basel approves copy |

## 5. QA scenarios (release-qa, `qa/features/portal/help.yaml`)

| id | steps | expect |
|---|---|---|
| `portal.help.empty-guide-row` | new profile → open Expenses on desktop | status line, the three ways, the Receipts by email guide entry |
| `portal.help.empty-guide-open` | click the guide entry | GuideDrawer opens on receipts-by-email; close → back on the empty page, entry still there |
| `portal.help.empty-guide-hide` | click × → Undo → × again → reload | entry hidden, Undo brings it back, after reload still hidden |
| `portal.help.empty-guide-data` | log one expense | the entry is gone, the list shows the expense |
| `portal.help.empty-guide-narrow` | 375 px width, empty Income | status + actions, no guide entry |
| `portal.help.empty-guide-tip` | trigger a Tip card after a save, then open an empty page in the same session | no guide entry |
| `portal.help.empty-guide-rtl` | Arabic, dark | entry mirrored, × on the leading edge per RTL |

## 6. Consistency checks

- Support desk C+A (MUT-1238): the "?" and Help drawer are its S4 slot; this brief adds nothing to the drawer. ✔
- ADR-471: the AI answers only from published guides; the empty-page guide entry is a guide link, not an AI surface. ✔
- Basel's copy rules: status line + actions + a guide title; no explanatory sentence anywhere. ✔
- No totals on Home: nothing here touches Home. ✔
