# ADR-380 (draft): One consent engine, a versioned catalog, answers kept with the account

Status: proposed (MUT-1110 planner, 2026-12-03). Becomes the next free ADR number in
`.claude/DECISIONS.md` when MUT-1112 merges. Q1 (answer kept per person) is pending Basel; if he
picks per-device, §3 drops and §4 counts stay.

## Context
Every consent or permission ask was one-off text (MUT-155 portal banner, MUT-157 phone sheet,
MUT-780 notifications sheet). New users didn't understand «مجهولة». Answers lived on the device
only: the phone forgot them at sign-out, phone and portal asked separately, and a decline sent
nothing, so the yes rate was unknowable. AI receipt reading (MUT-1013) already keeps a versioned
consent on the person (`receiptAiConsentVersion`).

## Decision
1. **One catalog** `server/src/consent/catalog.json`: each ask's id, integer version, version
   history, scope (`person` | `device`), surfaces, illustration and motif keys, string ids for a
   title, 3–4 "taken" and 3–4 "never taken" items, accept and decline, and a re-ask rule. The
   portal imports it; Flutter keeps a byte-identical copy pinned by sha256 (events.json pattern).
2. **One engine per client** renders any entry: illustration, title, ✓ list, ✗ list, two
   buttons of equal weight; only an answer closes a blocking ask. Consent screens are the one
   exception to the minimal-copy rule: lists of up to 4 words, never paragraphs (Basel 2026-12-03).
3. **Person-scope answers are kept on the server** (`consent_answers`, latest answer per person
   and consent: version, choice, source, surface, time). The devices cache it. Sign-out still
   resets the analytics install ID (ADR-090 rule 3); it no longer forgets the answer.
4. **Anonymous counts** (`consent_counts`: consent, version, surface, choice, count; no person, no
   time) incremented in the same transaction as a prompt answer. The yes rate per version is read
   from Operator. No PostHog event is added; the ask's own view is never counted.
5. **Re-ask rules**: `accepted: never`; `declinedOlderVersion: once` for usage analytics (a "no"
   from the prompt, or a legacy device answer, under v1 is asked once under v2; a deliberate
   "off" from Settings or You is final; a "no" under v2 is final). One pure `shouldAsk` in TS and
   Dart, tested against one shared case table.
6. **Device-scope asks** (OS permissions: notifications) keep their answer on the device; the
   server only counts them.
7. **Legacy**: a v1 answer found on a device is uploaded once as `source: legacy` when the server
   has none; never counted.

## Consequences
- The privacy policy must say the answer is kept with the account (MUT-1116) before the server deploys.
- Later asks (MUT-1003, MUT-606, pilot sessions, receipt AI) become catalog entries.
- The v1 yes rate has no denominator; the baseline proxy is PostHog first-run `analytics_opted_in`
  (23 in production, 2026-11-03..12-02) over new accounts in the same window.

## Alternatives rejected
- Catalog fetched from the server: the phone must ask offline on first run.
- Counting the screen's view in PostHog: breaks "nothing before a yes".
- Answer history table: the latest answer with its version and time is the consent record; history adds data without a use.
