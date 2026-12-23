# MUT-1955 test plan (document currency)

Plan: `.claude/designs/mut-1955-document-currency.md`. TDD: tests first (red), then the change. Run affected files only while iterating; the full suite once at the end (heavy queue, Node 22).

## Server (`server/`, vitest; `test:db` where it touches Postgres)

| Test | Proves |
|---|---|
| Standalone 305/320/400/payment request/quote in USD with no `fromEntry`: issued, number, USD gross | AC1 |
| Same with `fxRateOverride` and without (BOI rate, `FX_RATE_UNAVAILABLE` when none) | rate paths unchanged |
| Owed (305, payment request) and payments (320, 400) are in USD | AC4 |
| Allocation request and threshold use the shekel gross: USD 4,000 whose shekel total is above the threshold requests a number; one below does not | threshold stays ILS |
| `fromEntry` with another currency: 409 `ENTRY_MISMATCH`, `mismatch: currency` | lock backed by the server |
| Credit note in another currency: `CURRENCY_MISMATCH` | unchanged |
| Currency outside `rules.currency.issuing` (gate off or unknown): 422 | no bypass |
| Foreign cheque payment line (Q4) | the answer is pinned |
| (Option C) customer read carries `lastCurrency` from the latest non-draft document; null with none | S2 |

## Portal (`src/hosted`, vitest + Testing Library; fake API)

| Test | Proves |
|---|---|
| Control hidden with the gate off; shown with ILS first, then the pack's list | AC2, gate |
| Choosing USD shows the equivalent card, country question, treatment menu; back to ILS removes them and keeps the amounts | §2.3, Q3 |
| Changing currency clears the typed rate and the treatment | §2.3 |
| From a USD income the control is locked with the income label; tap shows the one line; nothing sent differs | AC3 |
| Locked for owed, credit note, quote conversion, bundle | §2.5 |
| The issue request carries the chosen `currency` and the override only for a foreign one | contract |
| 409 `ENTRY_MISMATCH` (currency) maps to the locked line | S3 |
| Analytics: `document_currency_changed`, `locked_shown`, `document_issued.currency_chosen`; no amount, rate or code | S4 |
| RTL/LTR: codes stay LTR in Arabic and Hebrew | direction |
| Existing `Drawer`, `RateOverridePopover` and customer-step tests still pass | no regression |

## Phone (`mutaba3a-flutter`, `flutter test --concurrency=2`)

| Test | Proves |
|---|---|
| `IssueDraft.setCurrency` clears rate and treatment, keeps lines | §2.3 |
| `IssueDraft.open` from an entry/original/quote sets `currencyLocked` | §2.5 |
| Control hidden when `rules.foreignOn` is false; chips from `rules.issuing` | gate |
| Request body carries `currency` and the override | contract |
| Widget: Type card chips (A) / Lines pill (B) / offer under Customer (C); locked state | per option |
| ARB: all three languages carry every key (the l10n check) | copy |

## Release-QA

Specs per plan §8 (`portal.issuing.currency-*`, `ios.invoicing.currency-*`); each runs once until it passes; `release-qa lint` clean. QA runs use `SENTRY_ENABLED=false`, `POSTHOG_ENABLED=false`.
