# MUT-1956: money received asks for the customer first (plan, copy, wireframes)

Epic MUT-566 · Bug, Highest · planner, 2026-12-14 · **status: built 2026-12-19 on option A, ADR-705. Basel answered Q2-Q8 the same day (Q5 yes: S3b built; Q7: S4 on now, no flag; the rest as recommended) and approved the copy (glossary wording: «تخطي (بيع خاص)», «إضافة الزبون إلى الدخل»). S1, S3a, S3b, S4, S5 built.** Was: wireframes and copy wait for Basel (Review Desk). Planning only: no product code, no UI code before Basel approves a wireframe and the copy. Decided already: **ADR-558** (Basel, 2026-12-14). Relates MUT-1951 (full Add client form, option C), MUT-1957 (result card, option B, approved), MUT-1952 (refusals), MUT-1177 (walk-in), MUT-660/661, MUT-1955.

Wireframes: `.claude/designs/mut-1956-wireframes/index.html` (option-a, option-b, option-c). Nine scenes each, portal beside the Flutter phone, Arabic RTL first, ar/en/he and light/dark.

**Build order (hard):** after MUT-1957's portal and phone tickets are merged. They touch the same files (`IncomeCaptureDrawer`, `issueOffers.ts`, `IssueDocumentDrawer`, phone `issue_offer_gate.dart`, `IssueDraft.open`).

---

## 0. What is decided (ADR-558) and what the server already does (cfbef76c1)

- Money received, or issuing from it, always asks for the customer first: choose one (search, or add with MUT-1951's full form) or press **Skip (private sale)**, shown only where the type allows it. Nothing is issued with no customer without that Skip. Walk-in sales belong to Sondok. Above the allocation threshold, Skip shows «لن يُطلب رقم تخصيص: لم يُختر زبون.». Choosing a customer can also update the income, after the person taps. Issue all and documents due too. Phone and portal.
- Server: `POST /v1/income` (received, no customer) answers `next.state = NEEDS_CUSTOMER` with `canSkip` (`server/src/issuing/next-step.ts:104`); `skipCustomer` on `POST /v1/income` (`routes/income.ts:67`, 422 `SKIP_WITH_CUSTOMER` with a customer) and on the issue request (`routes/issuing.ts:1014`, 422 `FIELD_NOT_ALLOWED_FOR_TYPE`). `customerSkipAllowed` (`next-step.ts:73`): **RECEIPT always; TAX_INVOICE_RECEIPT only from a Received entry**. TAX_INVOICE, PAYMENT_REQUEST, CREDIT_NOTE never.
- A skipped sale stays customer-less, so `documentsDue` does not list it: `counted()` needs `customerId !== null` (`issuing/documents-due.ts:187`). After Skip and Later it answers `WAITS / WITHOUT_DOCUMENT / NO_CUSTOMER` (`next-step.ts:108`).
- **The issue request is still accepted with no customer and no Skip** (`routes/issuing.ts:1016`, "older clients", ADR-558's amendment). So today nothing stops the #70044 case except the clients. The brief's clients ticket must send `skipCustomer` and never omit both; the server can refuse the bare case later (§5, S4).

## 1. Entry points and how each meets NEEDS_CUSTOMER

"Now" is the code on main; "Then" is what this ticket does. Portal paths `src/hosted/…`; phone paths `mutaba3a-flutter/mutaba3a/lib/…`.

### Portal

| # | Entry | Where | Now | Then |
|---|---|---|---|---|
| P1 | Income drawer, kind Received, save | `components/IncomeCaptureDrawer.tsx:278-312` (offer toast), `issueOffers.ts:16-27` | No client: toast offers a Receipt only (`issueOffers.ts:27`); with the setting off or no preference, no line at all. Never asks. Client-side guess. | 1957's card after save renders `next`. `NEEDS_CUSTOMER` is the customer step (option dependent, §3). |
| P2 | Offer toast "Issue" → issue drawer (linked to the entry) | `components/IssueOffer.tsx:15-36` (provider), `IncomeDrawerHost.tsx:93,104` | Opens `IssueDocumentDrawer` with `fromEntry {received}`, no `customerId`. | Same step as first view when the entry has no customer. |
| P3 | Issue drawer from an entry, no customer | `components/IssueDocumentDrawer.tsx:199-200` (`noClientEntry` makes the customer not required), `:719-731` (`ClientPicker` is `disabled={linked}`, so the person cannot choose one), `:253-262` (no `skipCustomer` sent), `:546` (`entryTypes`: 320, 400) | Issues silently with no customer (the bug). | Opens on the step; the client picker is enabled when the entry has no customer; Skip sends `skipCustomer`; a chosen client is written to the income first (§5, S1). |
| P4 | Issue drawer, standalone New document | `pages/income/IncomePage.tsx:132`, `pages/views/IssuedDocuments.tsx:165,551,724` | Type 400 (`RECEIPT`): `needsCustomer` false (`IssueDocumentDrawer.tsx:200`), so a receipt issues with no customer and no question. Other types require a client (existing `clientRequired`, `:730`). | Receipt asks like the rest: client or Skip (question Q2). 305, payment request, credit note: no Skip, field required (unchanged). |
| P5 | To issue, one row's Issue | `pages/views/DocumentsDuePage.tsx:139` (`openIssue`) via `pages/views/issueStartForDue.ts:5-16`; `PaymentsList.tsx:145,266` (Issue receipt) | Only items with a customer exist (`counted()`), so these never meet the case today. | Unchanged for rows with a customer. Rows with no customer (S3a) open the drawer on the step. |
| P6 | Issue all | `DocumentsDuePage.tsx:121-139` (`runIssueAll`), group header `:201-220`, `Group` key `g.customerId ?? 'none'` | A customer-less group can't occur now (server excludes them). | With S3a a "No client" group exists: no Issue all on it; each row asks. A stored-Skip group «بيع خاص» (S3b) issues in bulk because the Skip is already pressed. |
| P7 | Cheque bundle receipt | `IncomeCaptureDrawer.tsx:242-256`, `cheques/bundleReceipt.ts:10` (`customerId: string`, required) | Always has a customer. | Not affected. |
| P8 | Record payment / Settle on an Owed | `RecordPaymentDrawer.tsx`, `SettleClientDrawer.tsx` | An Owed always has a customer. | Not affected. (Settle answers per 1957.) |
| P9 | Without document list | `components/documentFirst/WithoutDocument.tsx:45`, `GET /v1/income/without-document` | Where a skipped sale with Later waits. | Unchanged. |

### Phone (Flutter)

| # | Entry | Where | Now | Then |
|---|---|---|---|---|
| F1 | Direct Received, save | `presentation/screens/invoicing/issue_offer_gate.dart:93-160`, `domain/models/issued_document.dart:538-575` (`issueOffers`, last lines: no client → Receipt only) | Quiet SnackBar offer, silent in six cases (1957 §2). | 1957's card from `next`; `NEEDS_CUSTOMER` is the step. |
| F2 | Issue flow from an entry, no customer | `presentation/providers/invoicing_providers.dart:463-472` (`IssueDraft.open`: `card` is Type/Review when `entry != null`, `noCustomer: entry != null && customerId == null`), `:296` (`hasCustomer` is true for `noCustomer`), `:341` (sends `customerId: null`) | Skips the Customer card, issues to nobody. Evidence in the ticket comment. | Opens on `IssueCard.customer`. `noCustomer` is set only by Skip, never by entry alone. |
| F3 | Customer card | `presentation/screens/invoicing/issue_cards.dart:402-415` (`ListTile` "No customer", only `docType == receipt && !firm`), `:542` (type card clears `noCustomer` unless receipt) | Skip listed for receipts only; a 320 from a Received can't skip. | Skip listed where `customerSkipAllowed` (receipt; 320 from a Received entry), with the label «تجاوز (بيع خاص)»; the allocation line (`issue_document_screen.dart:318`) already reads `allocationSkipped`. |
| F4 | Write the client back to the income | `data/repositories/income_repository.dart:296-315` (`linkPaymentClient` = `PUT /v1/payments/{id}/client`, Malafat unsorted payments only), `presentation/screens/recent/link_client_sheet.dart:53` | Exists for a Malafat firm's unsorted Received (MUT-964). | Reused for the "Update the income too" tap, once the server allows it on an own-books profile (S1). |
| F5 | To issue and Issue all | `presentation/screens/invoicing/to_issue_screen.dart:146,176-190` (`_GroupCard`, `group.customerId`), `presentation/providers/documents_due_providers.dart:262-285` (`issueStartFor`), `recent_actions.dart:732-745` (`issueDue`) | Customer-less groups can't occur. | As P5/P6: a "No client" group without Issue all, rows ask for a client. |
| F6 | Record payment / Settle sheets | `recent/record_payment_sheet.dart`, `customer/settle_client_sheet.dart` | An Owed has a customer. | Not affected. |
| F7 | Offline Received | `issue_offer_gate.dart` waits for the server id | No offer until sync. | Question Q6: the answer arrives on sync, so the step cannot be shown at save time. |

Every entry that creates a document with no customer today is P1-P4 and F1-F3; all of them end in the same component.

## 2. The flow (all options)

One customer step, one component per platform, used wherever `NEEDS_CUSTOMER` appears:

1. **Choose** – search (name or number), recents, last row «إضافة زبون «…»» opening MUT-1951's full Add client form as the drawer's second view (phone: pushed page). Saving returns with the client chosen.
2. **Skip (private sale)** – a secondary button, shown only where `canSkip` (server) or `customerSkipAllowed` (type). Folds the field to «بيع خاص». Above the allocation threshold the approved line shows (`allocationSkipped.reason = NO_CUSTOMER`, MUT-1951). Issue stays pressable (the line informs).
3. **Not allowed** – a tax invoice, payment request or credit note: no Skip; the field is required, with the existing error; the type switch from a receipt clears a Skip.
4. **Update the income too** – when the entry has no client and one is chosen, one row «حدّث الدخل أيضًا» with a button. The tap writes the client to the income (`PUT /v1/payments/{id}/client`). It is not pre-ticked. **The document must name the same customer as its entry** (`issuing/ledger-plan.ts:196`, 409 `ENTRY_MISMATCH`), and issuing without the link would post a second Received. So for an issue linked to the entry the tap is the one way forward; Basel's "after the person taps" is kept literally (nothing is written until the tap) and Q3 asks whether that is what he meant.
5. **Hand-off** – after a client or a Skip the flow reaches MUT-1957's card: the document is offered (Issue | Later), issued (number, Show) or waits (place). Nothing here adds a state to 1957.

Malafat-managed firms: clients come from Malafat (search only, no Add; MUT-728). Skip still shows where the type allows it.

## 3. Three options (wireframes; they differ only in where the step lives)

| | A · Issue drawer's first view | **B · The result card is the step (recommended)** | C · Ask in the Received form |
|---|---|---|---|
| After a customerless save | 1957 card has one action, Choose a client; opens the issue drawer on the step | The card is the step: search, Add, Skip inline; then turns into Issue \| Later | Cannot happen from the app: Client and Skip are in the form |
| Issue drawer from an entry with no client | same step, first view | same component, first view | same component, first view (old or synced entries only) |
| Taps for the common path (client chosen, issue) | save, Choose a client, pick, Issue, = 4 | save, pick, Issue = 3 | pick, save, Issue = 3 |
| Surfaces | two (card, drawer) | one for new entries | one |
| Capture form | unchanged | unchanged | longer; the choice comes before the person sees the document |
| Phone | pushed page from the card | the sheet that already shows the result | sheet form gains the field |
| 1957 coupling | card has a NEEDS_CUSTOMER button state | card has a NEEDS_CUSTOMER body (third state) | none for new entries |
| Offline phone | step on sync | step on sync | field in the form works offline; still the step for synced-late entries |
| Portal / phone size | M / M | M / M | M / M |

### /apple-design judgement

| Principle | A | B | C |
|---|---|---|---|
| Spatial consistency | Good: one view everywhere | Best: the question is where the person already is | Good: the field where money is entered |
| Focus and restraint | Weak: a second surface after every customerless save | Good: one card, one decision, then the result | Weak: the fast capture form grows; asks before the document is known |
| Feedback / continuity | Interrupts the result card with a navigation | The card turns into the result: one thread | A toast confirms after; the step is invisible |
| Reversibility | Back returns to the card | The card keeps the typed text; no navigation to undo | Cancel the form |
| Accessibility | Focus moves to the drawer title | Focus moves into the card's field | Field order in the form |

**Recommendation: B.** It is the third state of the card Basel already picked in MUT-1957, so no new surface; one component serves the card, the issue drawer's first view and To issue rows; the common path is three taps. C is the cheapest for new entries but lengthens the form Basel wants short. A is the safest for code (everything goes through the drawer) and costs a tap.

## 4. Copy deck (DRAFT; ar/en/he)

Arabic written as Arabic, MSA, verbs, common words, زبون for a business's customer; checker `arabic_deslop.py` 5/5 strings, 7/7 categories clean. **Second pass from another model family not run.** Hebrew: plural imperatives as the portal uses. Draft until Basel approves (Review Desk).

**New** (portal `hosted.customerFirst.*`, phone `customerFirst*`):

| Key | ar | en | he |
|---|---|---|---|
| `skip` | تجاوز (بيع خاص) | Skip (private sale) | דלגו (מכירה פרטית) |
| `privateSale` (the folded field; group name in To issue) | بيع خاص | Private sale | מכירה פרטית |
| `updateIncome` | حدّث الدخل أيضًا | Update the income too | עדכנו גם את ההכנסה |
| `noClientGroup` (To issue group, S3a) | بلا زبون | No client | ללא לקוח |
| `incomeNoClient` (the line above the update button) | الدخل المسجّل بلا زبون | The income is recorded with no client | ההכנסה נרשמה בלי לקוח |

Notes for the reviewer: «تجاوز» is the verb for Skip (the first draft «تخطَّ» needed a shadda, which the pass rejects; alternative «بيع خاص دون زبون» drops the verb); «حدّث» is used elsewhere in the portal for "update" (verify); the section title is the existing label `hosted.issue.client` (الزبون).

**Reused, unchanged:**

| Use | Key | ar |
|---|---|---|
| Over-threshold line | `hosted.issue.allocationSkipped.noCustomer` (MUT-1951) | لن يُطلب رقم تخصيص: لم يُختر زبون. |
| Add row | MUT-1951's «إضافة زبون «…»» | as approved |
| New client view title and back | `hosted.issue.newClient.title`, `.save` (MUT-1951) | زبون جديد · حفظ ومتابعة |
| Search placeholder, required error | `hosted.issue.clientPlaceholder` / `clientRequired` | اختر زبوناً |
| Offer, issued, Later, place lines | 1957 keys | as approved |
| Group action in To issue | the placeholder above | اختر زبوناً |

The phone's old label «بدون زبون» (`issueCustomerNone`, `app_ar.arb:1565`) is replaced by `skip`. The Arabic digits rule: Western digits.

## 5. Server needs

| # | Need | Why | Size |
|---|---|---|---|
| S1 | **Write the client to a customer-less Received on any profile.** Today `PUT /v1/payments/{id}/client` is documented for Malafat unsorted payments and checks Malafat linking (`routes/payments.ts:455-475`, 422 `CUSTOMER_NOT_LINKED`). Allow it for the person's own profile (customer must exist, payment POSTED, unallocated, no document). Also `PATCH /v1/income/{id}` is date-only today (`routes/income.ts:198`). | The tap in step 4. A document for an entry must match the entry's customer (`ledger-plan.ts:196`). | S |
| S2 | Optionally an atomic version: on the issue request, `fromEntry {received}` + `customerId` + `adoptCustomer: true` writes the client in the same transaction. | One round trip, no half state if the link succeeds and the issue is refused. The two-call version leaves the income with the client chosen (harmless, and what the person tapped). **Recommended: two calls first (S1), S2 only if QA shows the half state hurts.** | S–M |
| S3a | **No migration.** `documentsDue` lists a POSTED, undocumented, customer-less payment as a **non-issuable** item, reason `NEEDS_CUSTOMER` (today `counted()` drops it: `documents-due.ts:187`). To issue then shows a "No client" group whose rows open the step. Covers old entries like #70044's income and offline-synced ones. | "Same for Issue all and documents due". | S–M |
| S3b | **Basel's question: should a skipped sale be stored so it waits in To issue?** It takes: a `private_sale` boolean on payments (Prisma migration, which restarts the dev server), set by `skipCustomer` on `POST /v1/income` and on the issue request; `documentsDue` lists such a payment as an issuable 320 with `customerId: null, privateSale: true`; Issue all accepts it (the Skip is already pressed); the next step then answers `WAITS TO_ISSUE` instead of `WITHOUT_DOCUMENT`; local-mode (IndexedDB) schema and the full download/restore carry it; OpenAPI and audit; PostHog `private_sale` property. Not hard, but it makes MTB3A hold customer-less sales as a first-class thing, against "walk-in sales belong to Sondok". **Recommendation: S3a now; S3b only if Basel wants private sales kept as due work.** Without it a skipped sale with Later is `WITHOUT_DOCUMENT` and, when reopened, asks again (S3a row). | M |
| S4 | Enforce: refuse an issue with `fromEntry {received}`, no customer and no `skipCustomer` (409/422 `CUSTOMER_REQUIRED`). After both clients ship (min build), because old phones omit it. Behind a flag, then on. | "Nothing is issued with no customer without that Skip." | S |
| S5 | Analytics contract (`docs/analytics/events.json`, minor bump) before the clients (§6). | Rule: events ship with the ticket. | S |

Local (signed-out) mode runs the same routes in the browser; one local-mode test proves S1 and S3a. Invoicing is off signed out, so the step does not show there.

## 6. Analytics (never a name, number, amount, address or email)

| Event | When | Properties |
|---|---|---|
| `customer_step_shown` | the step shows (once per draft) | `surface: result_card \| issue_drawer \| to_issue \| form`, `entry: received \| none`, `can_skip: bool`, `doc_type` |
| `customer_step_done` | the step ends | `how: chosen \| added \| skipped`, `updated_income: bool`, `over_threshold: bool`, `doc_type` |
| `customer_step_closed` | closed without a choice | `surface`, `had_input: bool` |
| `document_issued` (existing) | add property | `customer_step: chosen \| skipped \| none` (the bug's measure: must reach zero for `none` on a Received) |
| `allocation_skipped_shown` (existing, MUT-1951) | the line shows with `reason: no_customer` | unchanged |

**Success:** `document_issued{customer_step: none}` from a Received falls to zero; share of `customer_step_done` that is `skipped` per profile (a high share is a Sondok signal, not a defect); `updated_income` true rate.

## 7. QA scenarios (release-qa; portal on FakeApi, iOS on "QA iPhone")

Portal (`qa/features/portal/issuing.yaml`, specs `qa/specs/portal/issuing.spec.ts`), ids `portal.issuing.customer-first-*`:

| id | Steps | Outcome |
|---|---|---|
| `received-asks` | Income › Received › $2,000, no client › Save | the step shows; no document offered; Skip listed |
| `choose-and-issue` | Same › pick «رامي حداد» › Update the income too › Issue a tax invoice-receipt | income shows the client; document issued to him |
| `add-full-form` | Same › type a new name › Add client › MUT-1951 form › Save and continue | client chosen, step done |
| `skip-under` | Same › Skip › Issue | a 320 with no customer, line absent |
| `skip-over` | Same with $10,000 net above the threshold › Skip | the approved line shows; Issue works; `document_issued.customer_step = skipped` |
| `no-skip-305` | New document › Tax invoice | no Skip; client required; switching to Receipt shows Skip |
| `new-receipt-asks` (Q2) | New document › Receipt | the step shows before Issue |
| `entry-open-from-issue` | an old customer-less entry › Issue | opens on the step, not on review |
| `to-issue-no-client` (S3a) | To issue | "No client" group, no Issue all, row opens the step |
| `link-then-refuse` | link succeeds, issue refused | income keeps the client; draft intact |

iOS (`qa/features/ios/invoicing.yaml`), ids `ios.invoicing.customer-first-*`: `received-asks`, `choose-update-issue`, `skip-over-line`, `no-skip-tax-invoice`, `to-issue-no-client`. Phone QA server has no registry: stub the lookup (MUT-1669 note).

Re-run only what this changes: the MUT-1951 add-client scenarios are touched through the shared view (re-run `issue-add-client-full-form` only); allocation, refusal (MUT-1952) and 1957 result card scenarios are skipped, because the step comes before them and does not change their states; guides and Reports are not affected.

## 8. Ticket split and sizes (children of MUT-566)

Order: **MUT-1957 portal + phone merged first**, then:

| # | Ticket | Repo | What | Size | Build |
|---|---|---|---|---|---|
| T1 | Server: S1 (link on own profile), S3a (NEEDS_CUSTOMER rows in documentsDue), S5 contract, tests incl. local mode; (S3b only on Basel's yes, +M with migration) | mini-crm server | | M | sonnet |
| T2 | Portal: `CustomerStep` component (search, Add via MUT-1951 view, Skip, over line, Update the income), mounted per the chosen option, enabled picker for customer-less entries, `skipCustomer` sent, To issue "No client" group, i18n ×3, analytics, QA specs | mini-crm portal | | M | opus (967-line drawer, shared with 1957 T2) |
| T3 | Phone: `CustomerCard` Skip rule, `IssueDraft.open` opens on Customer, `noCustomer` only by Skip, `linkPaymentClient` reuse, `issue_offer_gate` NEEDS_CUSTOMER, To issue group, ARB ×3, analytics, iOS QA | mutaba3a-flutter | | M | sonnet |
| T4 | S4 enforcement behind a flag, after T2 and T3 ship (min build) | mini-crm server | | S | sonnet |

T1 first; T2 and T3 in parallel (different repos); T4 last. Estimate (agent time, QA excluded): T1 ~0.5 day, T2 ~1.5 days, T3 ~1.5 days, T4 ~0.25 day. Knowledge files (CHANGELOG, SYSTEM_OVERVIEW, DECISIONS, COMPONENT_REGISTRY, PATTERNS, TEST_PLAN) are updated by the builders, not now.

## 9. Open questions for Basel

1. **A, B or C?** Recommended B.
2. **A standalone New document with type Receipt (400)** issues with no customer and no question today (`IssueDocumentDrawer.tsx:200`). A receipt is money received, so ask there too (customer or Skip)? Recommended yes.
3. **Update the income.** An issue linked to the entry must name the entry's customer, so the tap is the only way to continue. OK as «حدّث الدخل أيضًا» with no way to skip it, or did you mean the document could go to a customer while the income stays customer-less (that would post a second Received)? Recommended: as drawn.
4. **Skip label.** «تجاوز (بيع خاص)», or «بيع خاص دون زبون» (no verb)? And approve the five new strings.
5. **Store a skipped sale (S3b)?** Recommended no: S3a (customer-less entries wait in To issue as "No client", the person decides again); Sondok owns walk-ins.
6. **Offline phone.** A Received saved offline gets `NEEDS_CUSTOMER` only on sync. Should the phone's capture sheet ask for the client before saving when offline, or accept the step on sync?
7. **When may the server refuse the bare case (S4)?** After a min-build bump for the phone. Who sets the date?
8. **Old customer-less entries** (like #70044's source): list them in To issue under "No client" (S3a)? Recommended yes.
