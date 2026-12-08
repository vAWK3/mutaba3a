# MUT-1404 wave 2 research: projects (MUT-1431) and one help pattern (MUT-1445, MUT-1432)

epic-ops planner, 2026-12-08. Builds on `../nav-shell/` (wave 1, Basel's picks: shell B, words option 1, categories A). Facts marked [code] were read in this repo or the Flutter repo; [S] came from a search result summary; [M] is judgement, unverified.

## 1. What exists today [code]

### Two "bags" already hold entries

| | Expense group (MUT-266, ADR-094/095) | Matter / الملف (Money v1, `Project` table, ADR-021/034/218) |
|---|---|---|
| Holds | expenses only | income (Receivable), payments (Received) and expenses: `projectId` on all three |
| Needs a customer | no | **yes** (`customerId` required) |
| Dates | **yes**: `startOn`, `endOn?`; membership = expenses dated in the window (max 366 days), plus `included`/`excluded` overrides (`expense_group_overrides`) | no |
| Per entry | many groups per expense (computed) | at most one matter per entry |
| Currency | per-currency totals, never summed (ADR-004) | one currency per project, locked once it has activity (ADR-218) |
| Figures | summary by category, client, day | statement and Owed blocks per matter |
| Portal | `/p/:id/expenses/groups`, `/groups/:groupId`; GroupDrawer, AddToGroupDrawer, Leave out/Bring back with Undo; wave 1 moves Groups into the ✦ Special menu (MUT-1430 `specialItems.ts`, row `groups`) | `ProjectPicker` in Income, Expense, Record payment, Settle and Redate drawers; label «ملف» / "matter" / «עניין» (`hosted.matters.*`); memory: the label stays الملف, never «القضية» |
| Phone | trip row from Recent → groups screens | matter picker in capture (Flutter) |
| Limits | 200 live groups per profile; name 120 | none special |
| Debt | MUT-826 partial index, MUT-845 type-change contract test | |

Reports have no per-group or per-matter breakdown. The records export includes groups.

### Help pieces

- **Guides** (MUT-672, ADR-341/342): `src/content/guides/<id>.json` (ar/en/he inline), lazy registry, `GuideDrawer` opened by `?guide=<id>`, `GuideButton` on six pages. 16 guides live on main (waiting for release); phone bundle of 10. MUT-1398: the portal opens web-only guides (tech debt).
- **Support desk** (MUT-1238, ADR-470/471): Ask drawer and Your messages; layout **C+A** picked: a "?" in each page/drawer header opens a Help drawer (that page's guides, then Ask) and You › Help is the second door. Not on main yet (MUT-1384 builds the You › Help part behind `capabilities.support`).
- **Page help** (MUT-1243): not built; nothing named PageHelp/HelpDrawer/helpTopics.
- **Moments** (MUT-1222, ADR-443/444/447): server budget (in-app 2 a week, 1 a day; discovery inside the Tips level, 3 days apart; 10% holdout), portal `MomentsProvider`, `TipCard`, slots after_save / idle / launch, one interrupting moment per tab session, none on deep-linked entry.
- **Get started** (ADR-344/345): card on Home and You › Get started; rows open guides; `users.getStartedDismissedAt`.
- **Empty states**: no shared component; each page has its own short message, often with one action (`QueryView`, `LedgerCard`, `shared.tsx`, `ReportsPage`, `ExpenseGroupDetail`). Empty-state art exists on the MUT-1430 branch (`assets/illustrations/source/*-empty*.svg`).
- **Dismiss-once storage**: `users.prompts` JSON (ADR-383 policy table) is the server-side home for "shown/hidden" per person; localStorage keys exist only for per-browser conveniences.
- **Ways to log** (MUT-1419, Planned): one chooser (type it, scan on the phone with a QR, email address with copy) on empty Expenses and at the start of New expense.

## 2. Usage [PostHog 304889, 90 days, opted-in people only]

- No group events and no `$pageview` on any `/groups` path. Groups are effectively unused on the portal (phone pageviews are not tracked the same way, so phone use is unknown).
- Help: `guide_opened` 1, `guide_finished` 1 (guides are not released yet); `save_moment_closed` 47 by 5 people; `moment_shown` 1, `moment_answered` 2.
- Basel is the only paying user (memory, 2026-11-29). Any migration of groups is small; the production row count must be read at build time (not read here).

## 3. The person's life

- **Projects.** A freelancer designer runs three jobs for two customers and one internal job (her own website). A contractor buys material for a renovation over six weeks, gets paid in three instalments, and wants to know if the job made money. Basel's own trip to Jordan (MUT-266) was the original case: spending only, by dates. The accountant at the 2026-12-07 meeting: "group" sounds like people sharing; it must not depend on dates; it should hold income and expenses. Today they do it in a spreadsheet per job, or not at all; the accountant asks "which job was this for?" at year end.
- **Help.** A new owner lands on an empty Expenses page on her laptop at month end with a pile of receipts; she does not know that she can scan on the phone or forward by email. She will not read a tour. On the phone she is logging in a shop queue; nothing must interrupt.

## 4. Similar apps

### Projects
| App | Object | How an entry joins | Dates/status | Profit | Note |
|---|---|---|---|---|---|
| QuickBooks Online | Projects (one field "Customer/Project") | field on the entry; tag old ones from the list; category untouched [S] | status (completed) [S/M] | project dashboard + profitability report [S] | once on, can't be turned off [S] |
| Xero | Projects **and** Tracking categories | both must be filled separately [S] | in progress / closed [M] | Projects not in the standard P&L; tracking is the workaround [S] | users complain about double entry; 2 tracking categories max [S] |
| FreshBooks | Projects | expense attached to a project, re-billed [S] | optional budget; archive when done [S] | profitability summary + detail [S] | |
| Zoho Books | Projects | expenses, bills, invoices link; an invoice can link several [S] | active/inactive [M] | P&L filtered by project [S] | |
| Wave | Tags (project/client/location) | tag on a transaction [S] | none | profitability by tag [S] | gated to some plans [S] |
| Qoyod (SA, Arabic) | مراكز التكلفة, type "project" | per line of an entry [S] | project must exist in another module first [S] | project statement [S] | accountant's word |
| Daftra (Arabic) | مراكز التكلفة | one or more per entry, % split [S] | | income and expense per centre [S] | framed as departments [S] |
| Splitwise (contrast) | Group = people sharing costs [S] | add inside a group | settle up | balances per person | this is what «مجموعة» sounds like |

Not verified: Morning (Green Invoice) and iCount project support (Hebrew help centres); reviews and empty states per app.

### Help
| App | "?" opens | Empty state / tour |
|---|---|---|
| Xero | right panel: articles for the current page + search; later swapped to an AI chat and users asked for the list back [S] | not verified |
| QuickBooks Online | Help: Assistant tab + Search tab [S] | not verified |
| Appcues-style tours | | users skip long tours; checklists of 5-7 items; >10 overwhelms [S] |

## 5. Words [M]

- ar: **مشروع** reads as a job with a client and an end, the clearest for owners. **ملف** is neutral and already the matter's label (Basel kept it). **مجموعة** reads as people (Splitwise). **مركز تكلفة** is accountant jargon and cost-only. **وسم** feels cosmetic, no totals.
- he: **פרויקט** for a job; **תיק** is a client/case file; today the matter is «עניין».
- en: **Project** (job, end, profit) vs **Tag** (label, no lifecycle).

## 6. Steal / avoid

**Projects, steal:** (1) one field on the entry form that doesn't touch the category (QBO); (2) tag old entries from the list, many at once (QBO); (3) profit per project as a summary with the entries under it (FreshBooks); (4) archive, don't delete, when done (FreshBooks); (5) a project with no customer for internal jobs (Wave tags, Daftra centres).
**Projects, avoid:** (1) two parallel systems to fill in (Xero Projects + tracking) — here: matters **and** projects side by side; (2) caps and plan gates on organising (Xero, Wave); (3) accountant jargon or cost-only framing (Qoyod/Daftra); (4) people-group naming (Splitwise «مجموعة»).

**Help, steal:** (1) a page-aware "?" with the page's articles first, then a way to a person (Xero); (2) empty state = the ways to act + one guide link, no paragraph; (3) a short once-only, dismissible entry instead of a tour; (4) keep the plain list of guides reachable behind any AI (Xero complaint); (5) one place for everything (You › Help).
**Help, avoid:** (1) a chatbot in place of page help (Xero); (2) multi-step tours (skipped); (3) a long checklist; (4) explainer text in empty states (Basel's rule).

## 7. Housekeeper notes (Confluence 37715970, 2026-12-08)

- Group words today: Groups / المجموعات / קבוצות; statuses Upcoming · Ongoing · Past (date-based); empty text "Group a trip's spending…". No guide or glossary entry for groups.
- Both مجموعة and קבוצה read as people. «مشروع» collides with the store keyword «مشروع صغير» (a small business); "Projects" was once a flag-gated feature (DECISIONS: projects off by default). The name is Basel's decision.
- Empty texts: one per screen, "a status + one action" (Basel's copy rule); no shared component; "walkthrough" is not a customer word.
- Customer words: Guide (الدليل / מדריך), Help (مساعدة / עזרה), Tips (نصائح / טיפים). Never moments, budget, walkthrough, tour. Avoid "shared" for projects (sharing = profile/accountant access).
- Guide gaps for per-page help: no step guide for customers/statements, bills, the expenses list, reports, projects. GuideButton sits on 4 pages.
