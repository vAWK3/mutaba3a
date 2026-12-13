# MUT-1951 · Adding a customer while issuing uses the full Add client form

Epic MUT-566 (allocation numbers, Israel) · Bug, Highest · planner, 2026-12-13 · **status: C picked by Basel 2026-12-13** (decisions in §0). Tickets: MUT-1966 server, MUT-1967 portal (replaces MUT-1855), MUT-1968 phone, MUT-1969 follow-up.

Wireframes: `.claude/designs/mut-1951-wireframes/index.html` (A, B and C side by side with a switcher; each option also stands alone as `option-a.html`, `option-b.html`, `option-c.html`). Published for Basel (private): https://claude.ai/artifact/AjUe78yArfjQdVWyoij1Ht · Epic Inbox pick `mut-1951-1213200023`. Desktop portal beside the Flutter phone, Arabic RTL first, toggles for ar/en/he and light/dark. Copy approved by Basel 2026-12-13 (ar/en/he, §7); the wireframes' DRAFT marks predate the approval.

---

## 0. Decisions (Basel, 2026-12-13)

| # | Decision |
|---|---|
| D1 | **Option C**: the issue drawer's second view (portal, one `<Drawer>`, PATTERNS MUT-87); a pushed page in the issue flow on the phone (MUT-1669's page). |
| D2 | The allocation line needs a verb: «لن يُطلب رقم تخصيص: لا يوجد رقم للزبون.» (arabic-copy-pass 2026-12-13, **approved by Basel 2026-12-13**; checker 8/8 clean; second pass by GPT suggested «ليس للزبون رقم», kept Basel's «لا يوجد» form). Action «أضف الرقم» (a verb, per the UI-copy rule). en/he in §7. |
| D3 | Starting type: **Business** for a tax invoice or invoice-receipt, and for a typed 9-digit number; otherwise the current default (Person). |
| D4 | The server keeps requesting an allocation number for a private person with a 9-digit ID number (intended). The line shows only when the customer has **no number at all** (or there is no customer). |
| D5 (by default) | Email and phone optional (no answer; recommendation stands). |
| D6 (by default) | Follow-up ticket to move the income and expense client pickers to the same form: MUT-1969 (no answer; recommendation stands). |
| D7 | MUT-1855 (portal, Planned) is replaced by MUT-1967: the fix mode and Issue all's number field are built on the same view. |

## 1. Problem

Basel, 2026-12-13, live sandbox run. In the portal's issue drawer, typing a new name in the client field offers «إضافة زبون «…»». Picking it creates the customer **at once, with a name only** (`ClientPicker` → `useCreateCustomer(name)`). A ₪10,000 + VAT tax invoice to that customer then issued with no allocation request. That is correct by the rules: the server asks for an allocation number only for a 305/320 to a customer with a nine-digit Israeli number (`needsAllocation`, `server/src/jurisdictions/il/tax-authority/service.ts`; MUT-572, MUT-1866). But the person expected an allocation number, got none, and nothing on screen said why. The only way to add the number was to leave issuing and edit the customer on the Clients page.

Two gaps:

1. **The inline add asks too little.** It skips business or private, the number with its registry lookup, email or phone, and address. The full form exists already: `AddClientDrawer` → `CustomerForm` (MUT-788, MUT-1582, registry lookup MUT-642/MUT-699).
2. **Nothing says when no allocation number will be requested.** The preview's `allocation` is `null` both when the document is under the threshold and when the customer has no number (`allocationPreview` in `server/src/routes/issuing.ts`). The drawer can't tell the two apart.

What already exists and is not in question:
- **MUT-1853 (server, Done):** a new business customer can't be saved without its number (422 `TAX_ID_REQUIRED`); a tax document to a business without one is refused (409 `CUSTOMER_TAX_ID_REQUIRED`). Behind `TAX_DETAILS_REQUIRED`.
- **MUT-1853 UX, alternative A picked by Basel 2026-12-12** (`.claude/designs/mut-1853/ux.md`): one inline client panel under the client field, for a new client and for a business client missing its number, «حفظ ومتابعة», folds back into «name · number». Its item 3.1 ("the portal's new-client-while-issuing path changes") was marked **→ Basel**.
- **MUT-1857 (phone, Done):** the phone's `CustomerCard._addForm` has Person | Business, number first for a business, abroad + country, registry line and «حفظ ومتابعة». It has **no email, phone or address field** (address comes only from the registry).
- **MUT-1855 (portal, Planned, not built):** the portal half of MUT-1853's panel. **MUT-1951 and MUT-1855 touch the same lines** (`ClientPicker`, `IssueDocumentDrawer`, `CustomerForm`). Plan: build them as one change (§12).

## 2. Acceptance criteria

1. **Full form.** From the issue drawer (portal) and the issue screen's client card (phone), adding a customer asks business or private, the number with the registry lookup, email or phone, and address: the same fields, rules and lines as the Add client form on the Clients page. One form component on each platform. No second copy.
2. **Returns selected.** Saving returns to the draft with the new customer selected, folded as «name · number» (or name only). The draft (type, lines, dates, amounts, notes) is unchanged.
3. **Typed text carries over.** A typed name fills the name. A typed 9-digit number fills the number, selects Business and runs the registry lookup. The form starts on Business for a tax invoice or invoice-receipt, else Person (D3).
4. **Business needs its number** while `TAX_DETAILS_REQUIRED` is on (MUT-1853 rule; existing 422). Flag off: number optional, as today.
5. **Allocation line.** A tax invoice or invoice-receipt whose net is at or above the allocation threshold, to a home-country customer with no number at all (D4), shows **one line before Issue**: no allocation number will be requested, with the action «أضف الرقم». The action opens the same form for that customer (edit, number focused). Once a valid number is saved, the line goes and the preview shows the allocation panel or the automatic request as today.
6. **No line where it doesn't apply:** under the threshold; receipts, payment requests, credit notes; a customer abroad; zero-rated export (MUT-1866); a customer with a number.
7. **Sandbox:** a business customer added from the drawer with a VAT number gets an allocation request above the threshold (MUT-1922 run, repeated through the new path).
8. **Malafat-managed firm:** no add (clients come from Malafat, MUT-728, unchanged). The allocation line shows, without the add-number action, with the existing «add it in Malafat» wording.
9. **Bookkeeper / co-owner:** as today's add-client rights (`canAddClient`). A role that can't add clients sees the line without the action.
10. **Offline / signed out:** the form keeps what was typed; save is disabled under «غير متصل»; signed out there is no registry (check digit only), as in `AddClientDrawer` today.
11. ar / en / he, RTL, light and dark, largest text size, keyboard and screen-reader order follow the visual order; numbers LTR inside RTL.
12. Analytics as §8; `docs/analytics/events.json` first.
13. Release-QA: portal and iOS scenarios (§10), tagged specs passing once; `release-qa lint` clean.

## 3. Three alternatives (wireframes)

All three share the same form (`CustomerForm` / the phone's shared client form), the same allocation line, the same fold, and the same rules. They differ only in **where the form opens**.

| | A · Inline panel | B · A drawer over the drawer | C · The drawer's second view **(recommended)** |
|---|---|---|---|
| Portal | The panel grows under the client field inside the issue drawer's body; the rest of the draft stays visible below it. | `AddClientDrawer`, unchanged, slides in over the issue drawer, which dims behind it. | The issue drawer's body slides to the Add client view (title «زبون جديد», back to «إصدار مستند»). Same drawer, same width. |
| Phone | The client fold card grows with the extra fields (extends MUT-1857's `_addForm`). | A full-height sheet over the issue screen (MUT-1669's form). | A pushed page in the issue flow (MUT-1669's form page), back to the issue screen. |
| Draft visible while adding | Yes | Dimmed behind | No (one tap back) |
| Basel's MUT-1853 pick (inline panel) | Same | Differs | Differs in place; same fold, same button, same form |
| New pattern | No (panel per MUT-1853 A) | **Yes:** stacked drawers (focus trap, Escape, drag-to-dismiss for two frames; ADR-033 frame has one) | No: "One `<Drawer>` for a drawer's views" (PATTERNS, MUT-87) |
| Long form fits | Poorly: ~8 fields push lines and totals below the fold on a 768 px-high desktop; Issue disabled while open | Well | Well |
| Fix-a-number (MUT-1855) and allocation-line action reuse it | Yes | Yes | Yes |
| MUT-1669 "one widget" on phone | Widget embedded in card and in page | Page/sheet | Page |
| Portal size | M | M (+ stacked frame work) | M |
| Phone size | S–M | M | M |

### /apple-design judgement

| Principle | A | B | C |
|---|---|---|---|
| Spatial consistency (anchored origin, same path in and out) | Best: grows from and folds into the field | Weak: a second surface from the edge; the first one stays half-visible but unusable | Good: a push forward and a back, the fold lands in the field it left |
| Focus and simplicity (one task at a time) | Weak: a long form inside a long form; two primary actions in one view (Save and continue, Issue) | Good | Best: one task, one primary button, full drawer width |
| Familiarity (things that look alike behave alike) | Matches MUT-1853 A and the phone card | Matches the Clients page drawer exactly | Matches the mark-paid drawer's snooze view and iOS navigation push |
| Feedback (validate inline) | Same in all three: the check digit on the 9th digit, registry line as it returns, errors on the field | same | same |
| Wayfinding (never trap) | Cancel folds the panel | Two close buttons and two overlays: which ✕ closes what | One back control with the destination's name |
| Response / motion | Height animation inside a scroller (layout shift for what's below) | Two springs at once | One horizontal push (drawer's `--ease-spring`); reduced motion: cross-fade |
| Accessibility | Focus moves into the panel; VoiceOver must hear the panel's title | Focus trap handover between frames | Focus to the view title; back returns focus to the client field |

**Recommendation: C.** It is the full Add client form the ticket asks for, with room for its fields; it needs no new pattern; the draft is kept by construction (the issue drawer owns the state, PATTERNS MUT-87); and on the phone it is the page MUT-1669 needs anyway, so one widget serves Clients, Capture and issuing. A stays a good choice if Basel wants to keep MUT-1853's inline panel exactly as he picked it; then the panel carries the full field set and the phone card grows. B is the literal reading of the ticket and the cheapest form-wise, but the drawer-over-drawer is new in the portal and the weakest on wayfinding.

## 4. Proposed solution (common to A, B and C)

### Portal

- **`ClientPicker`** in the issue drawer passes `onCreateDeferred` (exists since MUT-509, used by `InvoiceReviewDrawer`): «إضافة زبون «…»» creates nothing and hands the typed text back. A 9-digit text becomes the number; other text becomes the name.
- **One add surface, three openers:** new client (from the picker), fix (MUT-1855: a business client with no number on a tax document; the 409 `CUSTOMER_TAX_ID_REQUIRED`), and the allocation line's «أضف الرقم» (any client with no number). New = create; fix and add-number = update of that customer (`useUpdateCustomer`, If-Match).
- **`CustomerForm`** stays the one form. Additions: `initial` from the typed text; `requireTaxId` (the MUT-1853 rule for new and kind switch, reads `tax_details_required`); `focus: 'taxId'` for fix and add-number; a `place` prop only for A's inline layout. Email or phone: both fields stay (as on the Clients page); neither is required (open question Q3).
- **`AddClientDrawer`** becomes a thin `Drawer` wrapper around a new `AddClientView` (form + footer button + create/update + analytics), so the Clients page and the issue drawer share one component (C mounts `AddClientView` as the drawer's second view; B mounts `AddClientDrawer` itself; A mounts the view's body in a panel).
- **Fold:** the client field shows «name · number» once picked (MUT-1853 D1 state inventory), on every doc type.
- **Allocation line:** reads `preview.allocationSkipped` (§5). It sits right under the client field (the cause), not in the totals, so the fix is next to the field it changes. Plain text with the `info` icon, no chip (a chip is for a row state in a list; this is a one-off line). One action link.
- **Issue stays pressable** with the line showing: issuing to a private person above the threshold without an allocation number is legal and common. The line informs; it never blocks.

### Phone (Flutter, cross-repo ticket)

- One client form widget shared by the issue flow and MUT-1669's Add client page (`lib/presentation/screens/customer/`): Person | Business, number first for a business, abroad + country, registry line, name, contact name (business), email, phone, address. Extract it from `CustomerCard._addForm` (MUT-1857) rather than writing a second one.
- A: the card embeds it. B: a full-height sheet. C: `Navigator.push` of the Add client page with a `result` (the saved customer), the card then folds on it.
- The allocation line under the folded client card, same rule, from the same preview field; «أضف الرقم» opens the same widget in edit mode for that customer.
- Old phone builds ignore the new preview field (additive). No minimum-build bump.

### Other places that create by name only (not in this ticket)

The income drawer's and expense drawer's `ClientPicker canCreate` still create by name. MUT-1956 (customer-less income) reuses this form; a follow-up ticket should route every `canCreate` picker to the same surface. **Filed as a question to Basel (Q5)**, not built here.

## 5. API impact (small, additive)

`POST /v1/issued-documents/preview` response gains:

```ts
allocationSkipped: null | { reason: 'CUSTOMER_NO_NUMBER' | 'NO_CUSTOMER' }
```

- Set when `docType ∈ {TAX_INVOICE, TAX_INVOICE_RECEIPT}`, the document is not all zero-rated, the customer is home-country (not `isForeignCustomer`), the customer has no number at all (D4; or there is no customer: `NO_CUSTOMER`, for MUT-1956's Skip), **and** the document would need a number if the customer had one: `aboveAllocationThreshold` on the same legal amounts `needsAllocation` uses.
- Implementation: split `needsAllocation` into `allocationAmountsQualify(doc)` (type + threshold + zero-rated) and the number test, so the preview reuses the exact rule. No duplicate threshold logic.
- `null` otherwise. Issue itself is unchanged (no refusal, no new reason).
- OpenAPI: minor contract bump; `openapi:check`. Local mode (`src/hosted/local/`) runs the same routes in the browser, so parity comes for free; one local-mode test proves it.
- No schema migration. No flag of its own: the line ships with the clearance pack (it only appears where `pack.clearance` exists, i.e. Israel).

## 6. Error states

| State | What the person sees |
|---|---|
| Name missing | existing `nameRequired` on the field |
| Business without number (flag on) | existing `customerTaxIdRequired` on the number field; save stays pressable (MUT-1853 D3) |
| Bad check digit | existing `invalid` line |
| Registry: looking / found / not in registry / down / inactive | existing lines, unchanged |
| Save failed | existing `saveFailed`; the form keeps the values |
| 409 changed elsewhere (add-number on an existing customer) | existing `changedElsewhere`, latest loaded |
| Offline | fields editable, save disabled, «غير متصل» (existing offline pattern) |
| Back / cancel from the form | nothing saved; draft intact; the typed text stays in the client field |
| Preview fails | the line is not shown (no guess); Issue's own errors as today |
| Issue refused 409 `CUSTOMER_TAX_ID_REQUIRED` (old data, race) | opens the same form in fix mode (MUT-1855) |

## 7. i18n (ar / en / he)

New keys (through `arabic-copy-pass`; زبون for a business's customer; common words only). **ar / en / he approved by Basel, 2026-12-13** (also in `~/Work/tools/epic-ops/state/copy/MUT-1951-copy.md`):

| Key | ar | en | he |
|---|---|---|---|
| `hosted.issue.allocationSkipped.noNumber` | لن يُطلب رقم تخصيص: لا يوجد رقم للزبون. | No allocation number will be requested: the client has no number. | לא יבוקש מספר הקצאה: אין ללקוח מספר. |
| `hosted.issue.allocationSkipped.noCustomer` | لن يُطلب رقم تخصيص: لم يُختر زبون. | No allocation number will be requested: no client was chosen. | לא יבוקש מספר הקצאה: לא נבחר לקוח. |
| `hosted.issue.allocationSkipped.addNumber` | أضف الرقم | Add number | הוספת מספר |
| `hosted.issue.newClient.title` (C, and A's panel title) | زبون جديد | New client | לקוח חדש |
| `hosted.issue.newClient.back` (C only) | إصدار مستند | Issue a document | הפקת מסמך |
| `hosted.issue.newClient.save` | حفظ ومتابعة (reused from the phone, MUT-1857) | Save and continue | שמירה והמשך |

Reused unchanged: every `hosted.client.business.*` label and line, `hosted.clients.add`, `hosted.issue.client`. Phone ARB: the same three allocation strings; the form's labels come from MUT-1669's keys (shared). Hebrew uses לקוח for both senses, as today.

## 8. Analytics (never a name, number, address, email or amount)

| Event | Change | Properties |
|---|---|---|
| `customer_saved` (existing) | reuse `where: issue_panel` for every issue-flow save (A, B and C alike; the description widens to "the issue flow's client form") ; new optional `opened_from: new \| fix \| allocation_line` | kind, created, has_contact, has_mail, number_added, where, foreign, **opened_from** |
| `issue_client_form_opened` (new) | the form opens from the issue flow | `opened_from: new \| fix \| allocation_line`, `prefill: name \| number \| none` (the surface is the shared property) |
| `issue_client_form_closed` (new) | the form closes without saving | `opened_from`, `had_input: bool` |
| `allocation_skipped_shown` (new) | the allocation line shows; once per draft and reason | `doc_type: tax_invoice \| tax_invoice_receipt`, `reason: customer_no_number \| no_customer`, `kind: person \| business \| none` (`customer` is a banned property token), `can_fix: bool` |
| `document_issued` (existing) | new property | **`allocation_skipped`: `none \| customer_no_number \| no_customer`**: the bug's measure (tax invoices above the threshold issued without a number, by reason) |

Contract minor bump in `docs/analytics/events.json` (server ticket, before portal and phone). Emitters: portal, ios, android.

**Success:** `document_issued{allocation_skipped: customer_no_number}` for business customers falls to zero; `allocation_skipped_shown` → `customer_saved{opened_from: allocation_line, number_added: true}` ≥ 50 % for business customers.

## 9. Impact

- **Files (portal):** `ClientPicker.tsx` (issue drawer passes `onCreateDeferred`), `IssueDocumentDrawer.tsx` (second view or panel, fold, line, fix opener, 409 mapping), `AddClientDrawer.tsx` → `AddClientView.tsx` + thin drawer, `CustomerForm.tsx` (`initial` from typed text, `requireTaxId`, `focus`), `customerQueries.ts` (update from the issue flow), `hosted.css`, i18n ×3, `qa/`.
- **Server:** `routes/issuing.ts` (`allocationSkipped`), `jurisdictions/il/tax-authority/service.ts` (split `needsAllocation`), OpenAPI schema, `docs/analytics/events.json`.
- **Phone:** `issue_cards.dart` (`CustomerCard`), the shared form widget (with MUT-1669), `issue_document_screen.dart` (line + preview field), repository update call, ARB ×3, analytics contract.
- **Regressions to watch:** `InvoiceReviewDrawer` (MUT-509) also uses `onCreateDeferred`; Malafat firms (no add); the issue drawer's pending-pick hold (`usePendingPicks`, MUT-318) no longer applies to the issue picker since nothing is created on pick.
- **Cost:** none (no new service, one extra field on a call already made).
- **Infra:** none.

## 10. QA scenarios (release-qa)

Portal (`qa/features/portal/issuing.yaml`, specs in `qa/specs/portal/issuing.spec.ts`):

| id | Steps | Expect |
|---|---|---|
| `issue-add-client-full-form` | Income › Issue › type «מאפיית הגליל» › Add client › form shows Person/Business, number, name, email, phone, address › Business › 515234565 › registry fills name+address › Save and continue | back on the draft, client folded «name · 515234565», lines unchanged |
| `issue-add-client-from-number` | Issue › type 515234565 › Add client | form opens on Business with the number, registry line shown |
| `issue-add-client-business-needs-number` (flag on) | Add client › Business › no number › Save and continue | number field error; nothing created |
| `issue-allocation-line-private` | Tax invoice ₪10,000 to a Person with no number | line «لن يُطلب رقم تخصيص…» shows before Issue; Issue works; document_issued allocation none |
| `issue-allocation-line-add-number` | Same › «أضف الرقم» › number › Save and continue | line gone; allocation panel (manual) or automatic note shows |
| `issue-allocation-line-under-threshold` | Tax invoice ₪3,000 to a Person | no line |
| `issue-allocation-line-receipt` | Receipt ₪10,000 to a Person | no line |
| `issue-add-client-back-keeps-draft` | Fill lines › Add client › Back | draft intact, typed name still in the field |
| `issue-allocation-sandbox` (manual, sandbox) | Business added from the drawer with a sandbox-approved dealer number › 305 above threshold › Issue | allocation number on the document (MUT-1922 path) |

iOS (`qa/features/ios/invoicing.yaml`, flutter repo):

| id | Steps | Expect |
|---|---|---|
| `ios.invoicing.issue-add-client-full-form` | Issue › Client › Add client › full form › Save and continue | card folds on «name · number» |
| `ios.invoicing.issue-allocation-line` | ₪10,000 tax invoice to a private client | line + Add number; after adding, the line goes |
| `ios.invoicing.issue-add-client-back` | Add client › back | draft kept |

The phone QA server has no registry: stub the lookup (as MUT-1669's QA note says).

## 11. Questions for Basel (answered 2026-12-13, see §0)

1. A, B or C → **C** (D1).
2. Starting type → **Business for 305/320 and a typed 9-digit number, else Person** (D3).
3. Email or phone required → no answer; **optional** by default (D5).
4. Allocation for a private person with a 9-digit ID → **intended, kept** (D4).
5. Name-only pickers elsewhere → no answer; **follow-up MUT-1969** by default (D6).

## 12. Tickets and sizes

| Ticket | Repo | What | Size | Build |
|---|---|---|---|---|
| MUT-1966 server | mini-crm server | `allocationSkipped` on preview, `needsAllocation` split, OpenAPI, events.json bump, route + local-mode tests | S | sonnet |
| MUT-1967 portal (replaces MUT-1855) | mini-crm portal | the chosen surface, `AddClientView` extraction, `CustomerForm` props, fold, allocation line, fix mode, 409 mapping, i18n, QA specs | M (C or B), M (A) | opus (touches issuing correctness and a 967-line drawer) |
| MUT-1968 phone | mutaba3a-flutter | shared client form widget (with MUT-1669), the chosen surface, line, ARB, analytics, iOS QA | M | sonnet |

Order: server → portal and phone in parallel. MUT-1855 should be closed into the portal ticket (same lines), or re-scoped to Issue all's number field only; the dispatcher decides with Basel's pick.

Estimate (agent build time, excluding QA queue): server ~0.5 day, portal ~1.5 days, phone ~1.5 days (≈1 day if MUT-1669's page is built first).
