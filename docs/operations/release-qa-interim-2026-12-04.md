# Release QA, interim cut (web 0.9.0 + api 0.26.0), 2026-12-04

Cut `4d7592953` (merges stopped 06:00 on Dec 4). One combined run, then targeted re-runs. Recordings live in the main checkout's `qa/runs/after-web-v0.8.0_api-v0.25.0`.

## Run conditions
- Node 22, Sentry and PostHog off (`VITE_*` too), workers 1.
- Production switches ON: bank statements, Hebrew UI (`VITE_HEBREW_UI=true`), owner invites (`OWNER_INVITES=true`).
- Production switches OFF: receipt AI, email receipts, books check, pilot end, payroll.
- `pilot-ending` and the two `receipts.ai-*` flows need PILOT_END / RECEIPT_AI, so they were also run with those on: pass. They ship dark.

## Totals (683 flows in the catalog)
- Current (recorded on this cut, passing): 530
- Carried: 153
- Failing: 0 once MUT-1217 and MUT-1218 are in the cut (`portal.approval.flow` and `web.landing.375` were re-recorded with them applied and uncommitted)
- Run 1: 521 flows, 501 passed, 1 flaky, 35 failed, 1 skipped. 31 failures were specs MUT-1202 left on the old vocabulary (fixed, re-run, pass); 3 failed only because their switch is off (pass with it on).

## Spec fixes (this branch)
MUT-1202 renamed Owed to Income, Paid to Received, Payments to Money in, Conversions to Currency exchange (and Settled / Billed), but updated only some QA specs. Fixed in `qa/specs/portal/{shell,home,error-reports,invoicing,ledger,local-mode,profiles,session,usage-analytics,conversions}.spec.ts` and `qa/specs/carry-over/carry-over.spec.ts`. The session and carry-over flows had been carried; the stale words would have failed them, so they were re-recorded.

## Product bugs
- `web.landing.375` (EN at 375 and 320): `UrlFollowsLanguage` (`src/pages/landing/LandingProviders.tsx`, MUT-691, shipped in web 0.8.0) rewrites `/` to `/en/` for a visitor who chose English. It keeps the `#get-it` hash but never scrolls, so `/#get-it` opens at the top. Not a regression of this cut; the flow had not run since MUT-691. Fixed by MUT-1218 (`1e98ce54a`, `fix/landing-hash-jump`); with it applied (uncommitted here) `web.landing.375` (4 viewport/language runs) and the other flows that open `/#get-it` pass (13 of 13). Without MUT-1218 in the cut, `web.landing.375` fails.
- `portal.approval.flow` (Arabic, 375): Spent with Statements and Needs receipt made the page 25px wider than the phone. Fixed by MUT-1217 (`a90cbb219`, `fix/spent-tabs-overflow`); with it applied (uncommitted here) this flow and 28 other tab-strip flows pass. Without MUT-1217 in the cut, the flow fails.

## Carried flows (153) and why
Only apps that cannot run changed code were carried; one reason per group.
- Stubbed portal (every `/v1` call answered by `page.route`, so no server code runs): `portal.account` 7, `accountant-invite` 5, `billing` 5, `change-plan` 2, `email-receipts` 11, `error-reports` 4, `get-started` 4, `guides` 6, `invoicing` 16, `malafat` 4, `malafat-money` 3, `paid-caps` 3, `pilot` 1, `plans` 1, `receipts` 17, `reminders` 3, `reports` 1, `reports-glance` 1, `setup` 5, `share-link` 4, `sharing` 10, `signin` 7, `starter` 6, `terms` 6, `vat-period` 3, `your-data` 1. Since their recording the shared portal client only gained routes, API calls, types and CSS for other screens, Hebrew-only fonts and selectors, and the consent and vocabulary strings. Their specs hold none of the renamed words (checked), so they pass as written. Their recorded videos still show the old nav words.
- Website (`web.brand` 6, `web.error-reports` 4): the website build carries no portal code.
- Built website (`web-built.help` 7): the help pages are prerendered from content that did not change.

## Not committed (follow-ups)
- `qa/support/selfservice-live.mjs` switch override (`QA_API_SWITCHES`) and a configurable Malafat stub port (`MALAFAT_STUB_PORT`, 3949 used because another session held 3939): run-only workarounds, left uncommitted.
- `server/node_modules` and the OCR venv had to be installed in the worktree for the live apps.
