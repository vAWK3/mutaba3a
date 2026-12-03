# MUT-1055 Books check — Shape (epic-ops planner, 2026-12-02)

Basel's epic text stands; this adds to it. Research: `research.md`. UX: `ux.md`, `wireframes.html`. Plan: `plan.md`.

## Problem
After a batch of PDFs or scans lands, nobody can tell which receipts belong to expenses already typed by hand, which are copies, which are two documents for one payment, and which expenses still lack a receipt. Receipt review today offers Approve as the natural tap, so a batch like Basel's نال AWS upload on 2026-12-02 (22 PDFs, 19 hand-typed expenses) would double 19 expenses, keep 2 copies, split one Netlify payment in two, and hide a 0.03 difference. Fixing it took an operator.

## Who
Owners of established businesses and people keeping personal books, on any paid plan (Solo, Business, Firm), mostly at the desk on the portal after a batch, or on the phone after a scan batch or share. Accountants with access to a client profile see the same report for that profile. Free (Starter) and trial profiles see counts and an upgrade prompt.

## Jobs
- When a batch of receipts finishes reading, I want to be told in one line what matched and what needs me, so I don't approve copies or doubles.
- When I sit down before sending the month to my accountant, I want one list of what's missing or wrong, each with its fix, so the month is clean in a few taps.
- When the check is sure, I want to apply every sure fix at once and undo it if I change my mind.
- When the check is wrong, I want to dismiss a finding once and not see it again unless the data changes.

## Success (PostHog project 304889; events carry `surface`; never amounts or vendor names)
- Batch → report: share of `books_check_run{trigger:batch}` followed by a `books_check_report_opened` within 24 h.
- Resolution: findings applied or dismissed / findings shown, per kind; target ≥70% of exact-match findings applied within 7 days.
- Trust: `books_check_fix_all_undone` / `books_check_fix_all` < 5%; dismiss rate on exact matches < 5% (a high rate means a wrong rule).
- Return: `books_check_returned` (a run within 30 days of the last opened report) on ≥40% of paid profiles that ran one.
- Upgrade: `books_check_teaser_seen` → `books_check_upgrade_clicked` on Starter.
- Usability test at launch: ≥4 of 5 finish a batch review without help.
- Baseline: none. PostHog has no receipt-review events today and prod reads ~35 uploads a month (MUT-1007 baseline, Basel the only real user), so these events are the first baseline.

## v1 scope
- Brain (server): rules R1–R7, stored runs and findings, dismiss memory keyed on a data fingerprint, apply through existing routes, Fix all exact with one undo, counts API, plan gating, batch trigger (MUT-1060, MUT-1061), printed time (MUT-1059).
- Shared content hash on upload: `ExpenseReceipt.contentSha256`, one column with MUT-1067 (whichever lands first adds it; the other reuses it).
- Views: portal report, batch banner, onboarding, empty, teaser (MUT-1062); receipt review match + copy/pair flags (MUT-1053, MUT-1054); phone (MUT-1063).
- Name and copy deck (MUT-1056), illustrations and motion (MUT-1058), launch (MUT-1064).

## Later
- Scheduled runs and reminders via MUT-601 ("things waiting" can open the report).
- Month-end close (MUT-971) reads `/v1/books-check/counts`.
- Income side (owed, unpaid invoices), bank statements (MUT-790), learned vendor aliases from dismissals.
- Emailed receipts (MUT-1067) flow through the same batch trigger once they exist.

## Out
- AI reading in the check (MUT-1006 stays the reader; the check is deterministic, ADR-199 spirit). An AI-filled field is input data like any OCR field.
- Auto-applying anything without the person; any claim of tax or audit compliance in copy ("audit" is a metaphor, never a legal claim).
- Money totals on home (the banner shows counts only).

## Risks
1. A wrong confident match files a receipt onto the wrong expense. Mitigation: Fix all only takes EXACT findings (same amount in the same currency or via a recorded conversion, same vendor or vendor-id, inside the window, single candidate); everything else is SUGGESTED, one at a time. Fixtures from Basel's set must have zero confident-wrong findings.
2. Undo across several routes. Mitigation: each applied action records its inverse (unfile, restore copy, revert PATCH with the stored before-values and If-Match); undo is a run-level operation that refuses (409) per item when the data changed since, and reports what it couldn't undo.
3. Cost on large profiles. Mitigation: candidates are bucketed by profile and a ±10 day window; a run on 5,000 expenses must finish < 3 s; runs are debounced per profile.
4. Gating leaks fixes. Mitigation: Starter gets counts only from the server; finding details are never sent to a free profile.
5. Dependency drift with MUT-1067 (content hash) and MUT-1006 (AI fields). Mitigation: shared column contract written into both plans.

## Open product questions (Basel's; built on the recommendation meanwhile, *pending Basel*)
- Q1: which wireframe alternative (A/B/C) — `pick` in the inbox. Blocks MUT-1062, MUT-1063, MUT-1053, MUT-1054 view work.
- Q2: the product name (MUT-1056) — the copy deck carries 4 candidates; recommended in `ux.md`. Asked together with Q1, one inbox item.
- Q3 (recommended, not asked separately): accountants with a grant can run and apply on the client profile when the client's plan is paid — follows the existing grant scopes.
