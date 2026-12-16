# MUT-2041 technical plan (epic-ops planner plan-mut-2041, 2026-12-16)

Source of truth is Jira (epic Shape, ticket descriptions, "Plan (epic-ops planner)" comments). This file mirrors it for the builders. Context: `shape.md`, `research.md`, `usage.md`, `code-today-phone.md`, `code-today-server.md`, `ux.md`, `wireframes.html`.

## Build order
1. **MUT-2043** server: `business_home` flag, analytics contract for the whole epic, `GET /v1/profiles/{profileId}/home`. Planned now (no UI).
2. **MUT-2042** wireframes: Basel picks A/B/C (Epic Inbox `pick`). Then the ux-architect refines, then the moments pass.
3. **MUT-2047** copy (ar/en/he), after the pick and the Record/Log decision.
4. **MUT-2044** phone: business bar + Home destination + Home/Keypad preference + baseline events.
5. **MUT-2045** phone: Home sections (needs MUT-2043, MUT-2044). **MUT-2046** phone: Record sheet (needs MUT-2044). These two run in parallel.
6. **MUT-2083** server: notifications list + unread for the bell (content per MUT-2061 D4: messages, requests, reminders). Planned now (no UI).
7. **MUT-2061** phone: Messages row in More with dot + bell on Home header. **MUT-2084** portal header bell. Both after step 6.

Flag: everything behind `business_home` (server env `BUSINESS_HOME`, surfaced in `/v1/me.features`). Phone builds start from `origin/mac-main`; Flutter merges wait for the phone release freeze to lift (RULES §10).

## MUT-2043 server (Build: opus — cross-repo contract consumed by the phone, permission model across owner/co-owner/staff)

### Flag
`BUSINESS_HOME` per the `SECTION_TOOLS` precedent: `server/src/config.ts`, `index.ts` → `createApp`, `app.ts` deps, `app-shell.ts` `c.set('businessHome')`, `auth/middleware.ts` `AppEnv`, `routes/me.ts` pushes `business_home` into `features`, terraform `variables.tf` + `main.tf`, `server/.env.example`. Not added to `.env.next-release-flags` yet (the epic lands over several releases; the last phone ticket adds it, with a `before-release.md` entry).

### Analytics contract (docs/analytics/events.json 2.171.0 → 2.172.0; phone copy re-synced by MUT-2044)
New: `app_opened {first_page: home|keypad, profile_kind}`, `home_viewed {profile_kind, cards, nudges, partial}`, `home_card_shown {type, rank}`, `home_card_tapped {type, rank}`, `home_nudge_tapped {type}`, `home_quick_action_tapped {entry}`, `home_document_opened {problem: bool}`, `home_accountant_opened {state: connected|none}`, `record_sheet_opened {source: bar|quick_action|widget|siri, page: home|income|expenses}`, `record_sheet_entry_tapped {entry, page}`, `home_page_changed {to: home|keypad}`, `bell_opened {unread: bool, surface}`, `bell_item_opened {kind}`.
Extended: `nav_bar_opened.destination` += `home`; `more_item_opened.item` += `messages`; `expense_recorded` += `source: keypad|scan|quick_action|widget|record_sheet` (usage.md: no source today, so no before/after without it).
Event names say "record" per the glossary (G18); if Basel keeps "Log" the internal names stay.

### Endpoint `GET /v1/profiles/{profileId}/home`
- New `server/src/routes/profile-home.ts`, mounted in `app.ts`, added to `PROFILE_ORGANIZATION_INDEPENDENT_ROUTES`. Not in `PORTAL_ROUTES` (signed-out keeps the keypad, ADR-601).
- Security `SESSION_ONLY`. Flag off → 404 `NOT_FOUND`.
- Access: a membership on the profile (owner, co-owner, staff role other than Submitter). Submitter → 403 `ROLE_NOT_PERMITTED`; accountant grant without membership → 403 `ROLE_NOT_PERMITTED` (the accountant desk stays on the web); unknown → 404; personal profile → 409 `NOT_BUSINESS_PROFILE`.
- Per-card gates: To issue and business-details cards only where `canIssueOn`; accountant section and invite only for owners/co-owners (staff see `accountant: null`); bills and cheques only where the profile has them on.
- Response (zod + OpenAPI):
```
HomePayload {
  profileId, generatedAt,
  needsYou: { status: 'ok'|'partial', cards: HomeCard[], overflow: { [type]: number } },
  documents: { status: 'ok'|'error', items: HomeDocument[] },   // newest 5
  accountant: null | { status: 'ok'|'error', state: 'none'|'connected', unreadThreads: number, openInquiries: number, pendingRequests: number, latest?: { threadId, kind: 'message'|'inquiry'|'request', fromName, at } }
}
HomeCard { id, type, rank, urgency: 'overdue'|'due'|'open'|'nudge', dueOn?: date, subject?: { kind: 'customer'|'document'|'expense'|'cheque'|'bill'|'period', id?, name?, number? }, count?: number, target: { route: string, params: object } }
HomeDocument { id, kind, number, customerName, issuedOn, problem: null|'not_sent'|'failed'|'cancelled'|'awaiting_allocation' }
```
  No amount field anywhere in the payload (test asserts the schema has no `amount`/`total`/`minor` key).
- Card types (v1): `vat_period_due`, `business_details_missing`, `to_issue`, `overdue_owed`, `needs_receipt`, `cheque_to_clear`, `bill_due`, `books_check`, `accountant_request` (owners). Nudges: `nudge_business_details`, `nudge_first_document`, `nudge_first_receipt`.
- Sources: thin adapters in `server/src/home/sources/*.ts` over the existing store calls listed in `code-today-server.md` (no new SQL except the per-profile unread count for `document_inquiry` threads, added to the support repository with a test). The VAT-period view logic moves out of the `period-status` handler into `server/src/reminders/period-view.ts`, used by both routes (period-status behaviour unchanged, its tests keep passing).
- Thresholds match the portal's Home (`src/hosted/data/homeTodo.ts` OVERDUE_SHOWN, `periodCardRules.ts`, `billRules`): move the pure rules into `server/src/home/rules.ts` and re-export them from `src/lib/homeRules.ts` (src/lib already re-exports pure server modules, e.g. `src/lib/csv.ts`); the portal switches its imports to `src/lib/homeRules.ts`, so both read one definition.
- Ranking `server/src/home/rank.ts` (pure): urgency overdue → due (within 7 days) → open → nudge; within overdue, most days late first; within due, soonest first; ties by a fixed type order (vat_period_due, accountant_request, business_details_missing, to_issue, overdue_owed, needs_receipt, cheque_to_clear, bill_due, books_check); then subject name. Up to 3 cards per type, the rest counted in `overflow[type]`; at most 8 cards total. Nudges only when no non-nudge card exists and the get-started fact is missing (`getStartedFactsOf`, scoped to this profile).
- Fail-soft: each source runs under `Promise.allSettled` with a 1.5 s budget; a failed source drops its cards and sets `status: 'partial'` (logged with the source name, no PII); documents/accountant failures set their own `status: 'error'`. The route returns 200 unless access fails.
- `Cache-Control: private, no-store`; the phone keeps the last payload for offline (MUT-2045).
- A card disappears when its source no longer yields it (handled); no dismissal store in v1.

### Tests (TDD)
- `server/src/home/rank.test.ts`: ordering rules, caps/overflow, nudges only when empty, determinism.
- `server/src/home/sources/*.test.ts`: each adapter over the in-memory store, including the gates.
- `server/src/routes/profile-home.test.ts`: flag off 404; owner, co-owner, staff 200 (staff without accountant); submitter 403; accountant-only 403; personal 409; one source throwing → 200 partial; schema has no money fields.
- `period-status` tests unchanged and green after the extraction.
- `openapi:check`, `npm --prefix server run typecheck|lint|test`, root `npm run test:run` (root imports server code), `npm run hosted:types` regenerated.
- `test:db` for the new inquiry-unread query.

### Docs
ADR-630 "Business Home payload: one server route, ranked cards, no amounts, fail-soft per source" in `.claude/DECISIONS.md` + `npm run decisions:index`. CHANGELOG, SYSTEM_OVERVIEW (API section), TEST_PLAN.

### QA
Server only; no release-qa flow of its own (the phone flows in MUT-2045 cover it). An API contract test is the proof.

## Phone tickets (Build lines; detail after the pick)
- **MUT-2044** Build: opus — the app has no tab shell (Capture is the whole app, `CaptureNavBar` inside `CaptureScreen`); adding a Home destination that opens first, with Back behaviour, deep links, iPad split and the profile-chip reset (ADR-487 point 3), has no precedent in the codebase.
- **MUT-2045** Build: sonnet.
- **MUT-2046** Build: sonnet.
- **MUT-2061** (phone) Build: sonnet.
- **MUT-2083** server bell Build: sonnet. **MUT-2084** portal bell Build: sonnet.
- **MUT-2047** copy Build: sonnet (arabic-copy-pass + /slopmonster).
