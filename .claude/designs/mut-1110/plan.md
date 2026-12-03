# MUT-1110 Consent engine: technical plan (epic-ops planner)

Branch `plan/mut-1110` (mini-crm), folder `.claude/designs/mut-1110/`. Source of truth: the
tickets. Read with `research.md`, `ux.md`, `copy-deck.md`, `wireframes.html`,
`claude-design-brief.md`, `adr-draft.md`.

## Build order

1. **MUT-1112** server + catalog (mini-crm). No UI; starts now. Person-answer half waits for Q1 only if Basel answers B.
2. **MUT-1116** privacy policy + analytics README (mini-crm). Wording to Basel's inbox; must merge before 1112's API deploy reaches production.
3. **MUT-1113** phone engine + usage ask (Flutter). Waits: phone pick (Q2), copy deck (Q4), CD-1 + CD-3.
4. **MUT-1114** phone notifications ask (Flutter). Waits: 1113's engine, CD-2.
5. **MUT-1115** portal engine + usage ask (mini-crm). Waits: 1112, portal pick (Q3), copy deck, CD-1 + CD-3.

MUT-1111 (design) is the planner's: done when the picks, copy sign-off and Claude Design assets are in.

## The catalog (contract)

Canonical file **`server/src/consent/catalog.json`** in mini-crm (the server's Docker image copies
only `server/src`, so the server must own it; the portal imports it from there, as tests already
import server fixtures). `docs/consent/README.md` documents it, as `docs/analytics/README.md` does
for events.json. The Flutter app keeps a **byte-identical copy at `assets/consent/catalog.json`**
(a pubspec asset: the phone needs it offline, before any network) with that version's sha256 in
`assets/consent/README.md`; a parity test fails when the copy drifts (the events.json pattern,
MUT-157). Pinned hashes append-only in `scripts/__tests__/consent-catalog.test.ts`.

```json
{
  "version": "1.0.0",
  "consents": [
    {
      "id": "usage_analytics",
      "version": 2,
      "history": [1],
      "scope": "person",
      "surfaces": ["ios", "android", "portal"],
      "illustration": "consent_usage",
      "motif": "consent_never",
      "strings": {
        "title": "usage.title",
        "taken": ["usage.taken1", "usage.taken2", "usage.taken3"],
        "notTaken": ["usage.notTaken1", "usage.notTaken2", "usage.notTaken3", "usage.notTaken4"],
        "accept": "usage.accept",
        "decline": "usage.decline"
      },
      "reask": { "accepted": "never", "declinedOlderVersion": "once" }
    },
    {
      "id": "notifications_desk",
      "version": 1,
      "history": [],
      "scope": "device",
      "permission": "notifications",
      "surfaces": ["ios", "android"],
      "illustration": "consent_notifications",
      "motif": "consent_never",
      "strings": { "title": "notificationsDesk.title", "taken": ["…"], "notTaken": ["…"], "accept": "notificationsDesk.accept", "decline": "notificationsDesk.decline" },
      "reask": { "accepted": "never", "declinedOlderVersion": "never" }
    }
  ]
}
```

- `strings` are stable string ids; each client maps them to its own keys: Flutter
  `consent` + PascalCase (`consentUsageTitle`, `consentUsageTaken1`), portal
  `hosted.consent.usage.title`. A parity test per client fails when any catalog string id lacks
  ar, en or he. Item counts 3–4 per list, enforced by the catalog test (Basel's rule), and a
  4-word cap on en/ar/he values enforced by the clients' parity tests.
- `scope: person`: the answer is kept on the server with the account (Q1-A). `scope: device`:
  the answer stays on the device (an OS permission is per device); the server only counts it.
- `reask.declinedOlderVersion: once`: a "no" given under an older version (in `history`) is asked
  again once under the current version, but only a "no" from the prompt: a deliberate "off" from Settings or You (`source: settings`) is final under any version. A "no" under the current version is final. `accepted:
  never`: a yes under any version is left alone. One pure function, `shouldAsk(entry, answer)`,
  in both the server (`server/src/consent/rules.ts`) and Flutter (`lib/domain/services/consent/consent_rules.dart`),
  tested against one shared case table `server/src/consent/__tests__/fixtures/reask-cases.json`
  (Flutter copies it beside the catalog; same parity rule).
- Adding MUT-1003 / MUT-606 asks later = a new entry (`notifications_checkin`, `notifications_reminders`, both `permission: notifications`) plus strings, no engine change.

## MUT-1112 Server + catalog (mini-crm) — Build: opus (cross-repo contract, privacy data on live accounts). Size M.

**Data (Prisma, additive migration `20261203xxxxxx_mut1112_consent`):**
```prisma
/// MUT-1112 (ADR-380): a person's latest answer to one person-scope consent. One row per (user, consent).
model ConsentAnswer {
  userId     String
  consentId  String        @db.VarChar(48)
  version    Int
  choice     ConsentChoice
  source     String        @db.VarChar(16)  // prompt | settings | legacy
  surface    String        @db.VarChar(16)  // ios | android | portal
  answeredAt DateTime
  user       User          @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@id([userId, consentId])
  @@map("consent_answers")
}
/// MUT-1112: anonymous answer counts to the consent screens, no person. Only `source = prompt` answers count.
model ConsentCount {
  consentId String        @db.VarChar(48)
  version   Int
  surface   String        @db.VarChar(16)
  choice    ConsentChoice
  count     Int           @default(0)
  @@id([consentId, version, surface, choice])
  @@map("consent_counts")
}
enum ConsentChoice { YES NO }
```
Rollback: drop both tables and the enum (nothing else reads them).

**API (OpenAPI additive, `1.2xx.0-mut1112`):**
- `GET /v1/me/consents` → `{ consents: [{ id, version, answer: { version, choice: 'yes'|'no', answeredAt } | null, ask: boolean }] }` for every person-scope entry. `ask` = `shouldAsk`. PERSON security (own session or phone token only, never delegated/API key/MCP), as `/v1/me/receipt-ai`.
- `PUT /v1/me/consents/{id}` body `{ version, choice: 'yes'|'no', source: 'prompt'|'settings'|'legacy', surface: 'ios'|'android'|'portal' }`.
  - person scope: upserts the row (last write wins by `answeredAt` server time) and, when `source = prompt`, increments the count in the same transaction. `legacy` (a v1 answer found on a device, uploaded once) is stored only when no row exists and is never counted.
  - device scope: stores nothing about the person; increments the count when `source = prompt`; 204.
  - 404 unknown id; 422 version not current and not in `history`, surface not in `surfaces`, or legacy for a device-scope id. Idempotent per (user, id, version, choice) for person scope: repeating the same answer doesn't count twice (the count increments only when the row changes or is created). Device scope: client sends an `Idempotency-Key` (existing `UserIdempotencyKey` middleware) so a retry can't double count.
  - Also in `/v1/me` as `consents` (same shape), so clients get it on the launch read with no extra round trip; the GET stays for refresh after an answer.
- `GET /v1/operator/consents` (operator gate, read, no step-up) → rows `{ consentId, version, surface, yes, no, yesRate }`. Plus a one-off baseline in the response: `usage_analytics` v1 proxy is not stored; the ADR records the PostHog proxy (23 production first-run yeses, 2026-11-03..12-02) and the operator reads new accounts per month from Operator › Usage.

**Code:** `server/src/consent/{catalog.ts (typed load + validation at boot), rules.ts, store.ts (Prisma + memory implementations on LedgerStore ports), view.ts}`, `server/src/routes/consents.ts`, `operator-consents.ts`; schemas in `schemas.ts`; register both in the route table and the organization-independent set. Account closure: rows cascade; `consent_counts` are anonymous and stay. The records export (`records-export.ts`) adds `consents.json` with the person's answers (their data).

**Tests:** catalog validation (ids unique, 3–4 items, strings ids shape, history < version), `shouldAsk` against the shared case table (no answer → ask; yes v1 → no; no v1 from the prompt → ask; no v1 from Settings → no; legacy no v1 → ask; no v2 → no; yes v2 → no; settings-off at v2 → no), route tests (scopes, legacy only-when-empty, count only on prompt and on change, idempotency, 422s, PERSON refusal for API keys/MCP/delegated), memory/Prisma store parity, operator gate 404 for non-operators, `/v1/me` carries `consents`. Migration test on the dev DB copy.

**Docs:** `docs/consent/README.md` (how to add an ask, bump a version, the re-ask rules, the copy rule: lists only, 3–4 items, up to 4 words), ADR-380 in `.claude/DECISIONS.md` (from `adr-draft.md`), CHANGELOG, OpenAPI export.

## MUT-1116 Privacy policy and analytics rules (mini-crm, new) — Build: sonnet. Size S.

- `landing.json` (ar, en; he drafted in `copy-deck.md` for the website's Hebrew, MUT-689) `privacyPolicy.usageAnalytics`: replace "The hosted portal asks you once…" and "The iPhone and Android apps ask you once…" with one paragraph: we ask once on each account; your answer (yes or no, which version of the question, when) is kept with your account so your other devices don't ask again; we also count how many people answer yes or no to each version of the question, without your account. The random ID promises stay as they are. "Last updated" date.
- `docs/analytics/README.md` "Opt-in experience" and rules 3 and 6: the answer lives on the server (catalog `usage_analytics`), the device keeps a cache; the suggested-copy table points to the consent catalog and `copy-deck.md`.
- Wording goes to Basel as an inbox `decision` with the diff (legal copy), as MUT-1008 did. Q1-B → this ticket shrinks to the README copy table only.
- QA: extend `qa/features/web/legal.yaml` (`privacy-usage-answers`) to check the new lines in ar and en.

## MUT-1113 Phone engine + usage ask (Flutter) — Build: sonnet. Size M.

- `lib/domain/services/consent/`: `consent_catalog.dart` (loads `assets/consent/catalog.json`, typed), `consent_rules.dart` (`shouldAsk`), `consent_repository.dart` (`GET`/`PUT /v1/me/consents`, data layer in `lib/data/repositories/consent_repository.dart` like `receipt_ai_repository.dart`), `consent_store.dart` (Keychain cache `consent_answers_v1` JSON `{id: {version, choice}}` + `consent_outbox_v1` for answers not yet delivered).
- `lib/presentation/widgets/consent/consent_sheet.dart`: the engine widget, from the picked alternative: illustration slot (excludeSemantics), title (header), ✓ group and ✗ group (each a `Semantics` container labelled from the copy deck, items read in order), two equal buttons (same widget, same style; `consent-accept` / `consent-decline` keys), only an answer closes it (no drag, no barrier dismiss, `PopScope(canPop:false)`), scrolls inside with buttons pinned at the largest text / iPhone SE. `showConsent(context, id)` returns the choice.
- Usage: `UsagePromptGate` asks through the engine when the server says `ask` (or, offline with no cache, when no local answer). `ProductAnalytics.sync` reads the server answer from `/v1/me` `consents` (cache it; status from it) instead of only the Keychain; `choose()` also PUTs the answer (outbox when offline, delivered on connectivity/launch). Sign-out still clears the local analytics keys and install ID (rule 3) but no longer forgets the answer for good: the next sign-in reads it from the server.
- Legacy: on the first sync after the update, a local `analytics_choice_v1` with no server answer is PUT once as `{version: 1, source: legacy}`; then `shouldAsk` decides (a v1 "off" → asked once with v2).
- Delete `usage_prompt_sheet.dart`, the `usagePrompt*` strings; `usageTurnOn` stays only if the Settings toggle keeps its label (copy deck decides).
- Nothing sent to PostHog before a yes: the engine has no analytics hook at all; the yes path is the existing `choose(on, firstRun)`.
- Tests: widget tests (equal buttons, no dismiss, semantics order, illustration excluded, SE + 2.0 text scale, RTL, dark), rules parity with the shared case table, catalog parity hash, repository + outbox, `ProductAnalytics` legacy upload and server-answer sync, `test/release_contract/an_2_consent_test.dart` updated.
- QA: new `qa/features/ios/consent.yaml` feature `ios.consent.usage` (first ask yes; first ask no; re-ask once for a v1 decline; second sign-in not asked); flow `integration_test/qa/consent_usage_test.dart` with `// qa-feature: ios.consent.usage`; the existing `analytics_*_scenario.dart` flows that tap the old sheet move to the engine's keys.

## MUT-1114 Phone notifications ask (Flutter) — Build: sonnet. Size S.

- `askForPushAfterFirstCustomer` shows `showConsent(context, 'notifications_desk')` instead of `PushAskSheet`; Allow → `coordinator.allow()` (system dialog only then); decline → `coordinator.decline()`; both PUT the anonymous count (device scope, `Idempotency-Key`). `PushAskStore` stays the "asked" record (device).
- A system denial: the Settings notifications row reads "Off" (existing permission read), no re-ask, no banner.
- Delete `push_ask_sheet.dart` and `pushAsk*` strings. MUT-1003 / MUT-606 tickets get a comment: use `showConsent` with their own catalog entries.
- QA: `ios.consent.notifications` (first client → ask → Allow → system dialog [manual step: the simulator can't answer the system dialog reliably] ; Not now → nothing registered, not asked again).

## MUT-1115 Portal engine + usage ask (mini-crm) — Build: sonnet. Size M.

- `src/hosted/consent/`: `catalog.ts` (imports `server/src/consent/catalog.json`), `rules.ts` re-exports the server's pure `shouldAsk` (same file, no copy), `ConsentAsk.tsx` (the picked form: card/drawer/page), `useConsents.ts` (reads `/v1/me` `consents`, PUTs answers, localStorage cache keyed by owner).
- `HostedShell` mounts `ConsentAsk` for `usage_analytics` where `UsagePrompt` was; never on share-link, invite or deep-link pages until the person reaches Home (ux.md). Focus moves into it, Tab cycles inside if modal (per pick), Escape does nothing for a modal ask (only an answer closes it) or closes a non-modal one; RTL; 375 px.
- `choosePortalUsage` gains the server PUT; the legacy upload of a v1 local choice as on the phone; ADR-301 browser rules now read the server answer first.
- Remove `UsagePrompt.tsx`, `hosted.usage.title/body/turnOn/decline` strings and the `.hp-usage-prompt` CSS; `UsageSwitchRow` stays (label per copy deck).
- Tests: unit (rules via server tests, hook cache/legacy), component (equal buttons, focus, no event before yes: the posthog mock records nothing until accept), `UsageConsent.test.tsx` updated; E2E `qa/specs/portal/usage-analytics.spec.ts` + `qa/features/portal/usage-analytics.yaml` move to the engine (`portal.consent.usage`).

## Adversarial review (lean /plan-eng-review checklist, done by the planner)

| Finding | Fix in plan |
|---|---|
| Counting by version double-counts retries | count only on row create/change (person) and `Idempotency-Key` (device) |
| An old app (pre-engine) never answers the server: its v1 "on" people would be re-asked by a new portal | `shouldAsk` never asks on `accepted`; but with no row at all the portal would ask a phone-yes person. Accepted: the legacy upload runs on the phone's first launch after update; until then at most one extra portal ask. Noted in ADR |
| Deploy order: new client sends v2 before server knows it | server (1112) deploys before any client ships; clients keep the answer in the outbox on 422 and retry next launch |
| Privacy: server learns who said yes to analytics | that is the consent record (proof of consent, PPL Amendment 13); events stay unlinked (no install ID on the server). Policy says so (1116) before deploy |
| Count table could re-identify on tiny surfaces/versions | counts only, no time column, no user; operator-only read |
| `shouldAsk` drift between Dart and TS | one shared case table, copied with a hash |
| Engine sheet stacking with App Lock nudge / passkey suggestion | gate waits for lock settled (existing) and the passkey suggestion (ux.md sequencing) |
| Hebrew strings on the portal before MUT-686 | he keys added where the surface has a he file; otherwise drafted in copy-deck.md |

## After the ux-architect (2026-12-03)

- **Ask only from the server's copy (MUT-1113/1115):** with one answer per person, a device decides whether to ask only from `/v1/me` `consents`. A launch without it (offline, server error) does not ask that time; the Keychain/localStorage cache only sets the analytics status. (ux.md §9.1)
- **v1 legacy "no" is treated as a prompt decline** (the v1 Keychain value can't tell Settings from the prompt): asked once at v2.
- **Settings toggle gets its own key** `usageToggleLabel` / `hosted.consent.usage.toggle` ("Share usage counts"); the ask's buttons are «مشاركة» / «عدم المشاركة», "Not now" dropped.
- **Notifications ✓ "This phone's alert address"**: MUT-1116 adds a push-token line to the policy, or the item is dropped from the copy deck.
- **Operator counts:** cumulative, no time column; the operator view hides any cell under 5 answers (shows "<5").
- **Old QA catalogs:** `qa/features/portal/usage-analytics.yaml` (`prompt-silent-until-chosen`, `opt-in-counts`) and the prompt scenarios in `qa/features/ios/analytics.yaml` are reworded or retired by MUT-1115 / MUT-1113.
- Recommended forms: **phone A** (sheet with both lists, buttons pinned), **portal B** (drawer, no backdrop, Home only).
