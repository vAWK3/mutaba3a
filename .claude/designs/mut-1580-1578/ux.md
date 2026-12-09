# MUT-1580 + MUT-1578 The business's details: UX

epic-ops ux-architect (Opus), 2026-12-09. Inputs: `shape.md`, `research.md`, the portal and phone code on mac-main, MUT-1584's `ux.md` (branch `plan/mut-1584`). Wireframes: `wireframes.html` (A/B/C, ar/en/he, light/dark, desktop portal + phone side by side).

Basel's fixed decision (not re-asked): the business's details are asked when the profile is set up, asked again (optional) on each new invoice, and never in the invoice template's setup. Payment terms and the bank box leave Style and defaults; the due date is per document.

**Recommendation: A** (a short "Paid by transfer?" step of its own after the business step, and one quiet transfer line in the issue drawer, MUT-1473's line pattern). It keeps the business step as it is, asks one thing per screen, and reuses a pattern people already met for cards and banks on expenses. C's "save for next time" form is part of A as the empty state of the issue line.

---

## 1. Information architecture

### Objects and names

| Object | What it is | ar | en | he |
|---|---|---|---|---|
| The business's details | the profile's identity + how it is paid (umbrella; not a screen title) | تفاصيل المصلحة (the existing drawer title) | Business details | פרטי העסק |
| Paid by transfer (answer) | profile answer `customersPayByTransfer`: yes / no / unanswered | يحوّل لك الزبائن إلى حسابك؟ | Do customers pay you by transfer? | לקוחות משלמים לך בהעברה? |
| Transfer account | a `PaymentAccount` BANK row with full transfer details, one marked to print | حساب للتحويل | Account for transfers | חשבון להעברות |
| Transfer details (on a document) | the snapshot the document was issued with, printed on the PDF | بيانات التحويل | Transfer details | פרטי העברה |
| Bank / Branch / Account number / Account holder / IBAN | fields | البنك · الفرع · رقم الحساب · اسم صاحب الحساب · IBAN | Bank · Branch · Account number · Account holder · IBAN | בנק · סניף · מספר חשבון · שם בעל החשבון · IBAN |
| Prints on invoices (mark) | the one account that prefills each invoice | يُطبع على الفواتير | Prints on invoices | מודפס בחשבוניות |
| Due date | per document | تاريخ الاستحقاق | Due date | לתשלום עד |
| I issue invoices in another program (switch) | ADR-457 profile fact, relabelled | أُصدر فواتيري في برنامج آخر | I issue invoices in another program | אני מפיק חשבוניות בתוכנה אחרת |

"Payment terms" disappears as a word from the product (it survives only as a fallback value for the due-date default, never shown).

### Where it lives

| Surface | Portal | Phone |
|---|---|---|
| Sign-up, business path | `SignupBusinessStep` (one card) + **A: a new card "Paid by transfer?"** | `BusinessSetupFlow` name → currency → country (+ switch) → **A: step 4 of 4** |
| New business profile later | `ProfileCreateDrawer`: the same question as a section after type = Business (drawer, not a page) | `add_business_screen` → the same `BusinessSetupFlow` (step 4) |
| Edit later | Profile chip sheet › This profile › **Business details** (`BusinessDetailsDrawer`): a new group "Transfer" under the tax identity form | Profile › Business details screen: same group |
| Per invoice | `IssueDocumentDrawer`: one line under Due date, tax invoice and payment request only | `issue_document_screen`: a `FoldCard` "Transfer details" after Details |
| Invoices settings | `IssuesElsewhereSection`: switch with (i) | invoicing settings: same switch with (i) |
| Style and defaults | `DefaultsStep` loses payment terms + bank box; `Letterhead` loses the bank line | `_DefaultsStep` loses `invoicing-bank` + days; preview the same |
| PDF | prints the issued snapshot block + due date | same server PDF |

Links: the issue line's Add / Edit opens in place (MUT-1473: never a settings page). Business details is the one place that lists every transfer account and the print mark. No new route; no new page.

---

## 2. Journey

**First time (Rana, a designer in Nazareth, on her phone after a WhatsApp "ابعتيلي رقم الحساب"):** signs up → Your business (name, ₪, Nazareth) → sees "أُصدر فواتيري في برنامج آخر" with (i); taps (i), reads one line, leaves it off → step 4 "يحوّل لك الزبائن إلى حسابك؟" → Yes → Hapoalim 12, branch 532, 284417, her name prefilled from the business name's owner → Continue → Home. A week later she issues her first tax invoice on the portal: the drawer already shows "بيانات التحويل · هبوعليم 12 · 532 · 284417"; due date already +30 (her profile's old terms, or none). Issue. The PDF prints the block. The customer stops asking.

**Hundredth time:** she opens the issue drawer from Owed. The customer is Nour Agency in Amman: the line shows the same account with "+ IBAN" already on (customer abroad). For Al-Zaytouna, who always pays cash, she taps Change › "Don't print on this one". The due date reads "+30 · like last time" per customer. She never opens Business details unless she changes banks.

**Never takes transfers (Hasan, a plumber, cash):** answers No at step 4 (or Later). His issue drawer never shows a transfer line, and nothing asks again unless he says Yes in Business details.

**Issues elsewhere (a clinic on another program):** switch on at the business step → step 4 is not shown (Q3); nothing of ours is printed.

---

## 3. Flows (A is the recommended layout; B and C differences noted)

### F1 Sign-up, business step (portal + phone), MUT-1578
1. The switch row reads «أُصدر فواتيري في برنامج آخر» with the (i) at the row's inline end (InfoIcon, ours; 44px target, separate from the switch).
2. Tap (i) → one line opens under the row (inline disclosure, not a tooltip; `aria-expanded`), tap again closes. Event `issues_elsewhere_info_opened {surface, source: signup|profile_create|settings}`, once per open.
3. Same row and (i) in `ProfileCreateDrawer` and Invoices settings (`IssuesElsewhereSection`, phone settings).

### F2 Paid by transfer? (A: its own step; B: inline on the business step; C: a yes/no row only)
1. A: after Continue on Your business, a card/step: title «يحوّل لك الزبائن إلى حسابك؟», two choices **نعم / لا**, a text button **لاحقًا** (Later).
2. Yes → the fields open in place: Bank (Israeli banks list by code + "Other bank" free text), Branch (3 digits), Account number (digits), Account holder (prefilled with the business name), IBAN (folded behind "+ IBAN", optional). Continue saves the account with the print mark and `customersPayByTransfer=yes`.
3. No → `customersPayByTransfer=no`, Continue at once (nothing else on screen).
4. Later → unanswered; nothing saved; Home.
5. Event `business_details_answered {pays_by_transfer: yes|no|skipped, surface, source}`.
6. Profile created already (the business step creates the profile, as today); this step PATCHes. A failure here never loses the profile: the step says «تعذّر الحفظ. حاول مجددًا.» and Later still works.
7. Issues-elsewhere on → this step is skipped (Q3). Personal profiles never see it.

### F3 Business details (edit later)
1. Profile chip › Business details. Under the tax identity form: group **التحويل البنكي**: the answer row (Yes/No segmented), then account rows "هبوعليم 12 · 532 · 284417" with "يُطبع على الفواتير" on the marked one, Edit per row, **+ إضافة حساب**.
2. Answer No → the account rows hide (kept, not deleted); the issue line disappears. Yes again → they return.
3. Two or more accounts → Edit › "Print on invoices" moves the mark (one at a time).
4. Legacy free text (`issuer.bankDetails` set, no structured account): one row "من إعدادات الفواتير: ‹text›" with **مراجعة** → the account form prefilled from a best-effort parse; Save creates the account and clears nothing (the old text stays stored, never printed).
5. Owners and co-owners edit; accountants and bookkeepers read (rows, no Edit/Add; the full number is visible because it prints on every invoice).

### F4 Per invoice (tax invoice, payment request)
Line under Due date, MUT-1473's `PaymentAccountLine` with transfer wording.
- **Prefilled:** «بيانات التحويل · هبوعليم 12 · 532 · 284417 · تغيير».
- **Change** → short list: other accounts, «لا تُطبع على هذه الفاتورة», **+ إضافة حساب** (owners/co-owners). Pick → back to the line (changed for this document only; the profile's mark stays).
- **Removed:** «بيانات التحويل · لا تُطبع · تغيير». Event state `removed`.
- **None saved, answered yes or unanswered:** the line is «+ بيانات التحويل». Tap → the account form in place with **حفظ للفواتير القادمة** (on). Save prints it on this document; with the box on it also becomes the profile's print account (and answers Yes). Box off → this document only (snapshot only, no account row). Event state `added`.
- **Answered No:** no line at all.
- **Customer abroad** (customer country ≠ profile country, or document language English) and the account has an IBAN → the line adds "· IBAN" and the PDF prints it; Change list has «IBAN» toggle (Q7).
- **Receipts / invoice-receipts / credit notes:** no line (Q6); receipts keep the shipped BANK/CASH method.
- Events: `issue_document_transfer {state: printed|changed|removed|added, doc_type, surface}` with the issue; never digits.

### F5 Due date per document
- Default: last offset used for this customer → else this profile → else the legacy `paymentTermsDays` → else none (field empty = due on the document date, as today).
- Shown as the date with a quiet source: «8 كانون الثاني 2027 · مثل المرة الماضية» (reuses `asLast`). Changing it sends `due_changed: true` on the issue event.
- Printed on the PDF (new).

### F6 Style and defaults cleanup (portal + phone)
- Remove: Payment terms input (`issuer-payment-terms`, phone days field), Bank details textarea (`issuer-bank`, phone `invoicing-bank`), the letterhead preview's bank line (`model.bankDetails`, `PaperModel.bankDetails`).
- Keep: style, ink, language, prices include VAT, footer note, offer after save, documents preference.
- Old phone builds keep sending both fields: accepted, stored, ignored for printing (Shape risk 4).

### Edges

| Edge | What happens |
|---|---|
| Skip (Later) at sign-up | unanswered; issue drawer shows «+ بيانات التحويل»; issuing never blocked |
| No | nothing asked again; issue line hidden; Business details shows the answer row only |
| Issues elsewhere on | F2 not shown; Business details group still there (they may still want it) but the issue line follows ADR-457 (no Issue entry points) |
| Legacy free-text bankDetails | F3.4 review row; issue drawer «+ بيانات التحويل» opens the form prefilled from the parse |
| No account yet at issue time | F4 none-saved state, "Save for next invoices" on |
| Add from the issue drawer | in place, never a settings page (MUT-1473); bookkeepers/accountants don't see Add |
| Change for one invoice | Change list; profile mark unchanged |
| Remove for one invoice | «لا تُطبع على هذه الفاتورة»; undo = Change › the account again |
| Customer abroad → IBAN | auto "· IBAN" when the account has one; account without IBAN: the list offers «+ IBAN» (edits the account, owners only) |
| Offline (portal) | drawer Save disabled with the shipped offline note; the issue line shows the cached account; Add disabled |
| Offline (phone) | issuing needs the network today; the fold card shows the cached line, Save waits |
| Accountant (read-only) | Business details group read-only; no issue drawer |
| Bookkeeper | issue line: pick among accounts or remove for one invoice; no Add/Edit (Q8) |
| Signed-out local mode | ADR-457 §8: no invoicing or inbox signed out; F2 still asked on the local business profile (stored locally, written to the download file); no issue line |
| Old phone build | shows the old Style and defaults fields; values stored, never printed; documents it issues get the profile's print account when answered Yes (server default when no `transfer` field is sent; recommended) |
| Account archived after a document | the document keeps its snapshot; the PDF reprints it unchanged |
| Similar document (MUT-1584 F7) | prefills the source's transfer choice (same account if still live, removed stays removed) and the same due offset |

---

## 4. State inventory

| Screen | States |
|---|---|
| Business step switch row | off · on · (i) open · inert while saving · error (shipped) |
| F2 step | unanswered · Yes (form empty · typing · invalid field · saving · save failed) · No · skipped by issues-elsewhere |
| Account form | empty · prefilled from legacy · Israeli bank · Other bank (free text) · IBAN folded · IBAN open · IBAN invalid · duplicate (shipped `duplicate`) |
| Business details group | unanswered (row + Add) · Yes with 1 account · Yes with 2+ (mark) · No · legacy review row · read-only · offline · conflict (shipped `changedElsewhere`) |
| Issue line | prefilled · changed · removed · none saved · adding (form) · answered No (absent) · bookkeeper (no Add) · IBAN on · loading (absent until accounts load, as MUT-1473) |
| Due date | suggested from customer · from profile · from legacy terms · empty · changed |
| Style and defaults | without payment terms and bank (one state) |
| PDF block | printed · printed with IBAN · absent |

---

## 5. Copy deck (drafts for `arabic-copy-pass` and `/slopmonster`; nothing final)

| Key (proposed) | ar | en | he |
|---|---|---|---|
| hosted.invoicing.elsewhere.toggle | أُصدر فواتيري في برنامج آخر | I issue invoices in another program | אני מפיק חשבוניות בתוכנה אחרת |
| hosted.invoicing.elsewhere.info (the one line) | عند التشغيل لا نطلب منك إصدار فواتير هنا، وتسجّل هنا ما تصدره هناك. | When on, we won't ask you to issue invoices here. You record the ones you issue there. | כשמופעל, לא נבקש להפיק כאן חשבוניות. רושמים כאן את אלה שמפיקים שם. |
| …elsewhere.infoLabel (a11y) | ما معنى هذا؟ | What does this mean? | מה זה אומר? |
| business.transfer.question | يحوّل لك الزبائن إلى حسابك؟ | Do customers pay you by transfer? | לקוחות משלמים לך בהעברה? |
| …yes / no / later | نعم · لا · لاحقًا | Yes · No · Later | כן · לא · אחר כך |
| …group | التحويل البنكي | Bank transfer | העברה בנקאית |
| field.bank / otherBank | البنك · بنك آخر | Bank · Other bank | בנק · בנק אחר |
| field.branch | الفرع | Branch | סניף |
| field.account | رقم الحساب | Account number | מספר חשבון |
| field.holder | اسم صاحب الحساب | Account holder | שם בעל החשבון |
| field.iban | IBAN | IBAN | IBAN |
| addIban | + IBAN | + IBAN | + IBAN |
| printsMark | يُطبع على الفواتير | Prints on invoices | מודפס בחשבוניות |
| add | إضافة حساب | Add account | הוספת חשבון |
| legacyRow | من إعدادات الفواتير | From invoice settings | מהגדרות החשבוניות |
| legacyReview | مراجعة | Review | בדיקה |
| issue.transfer.label | بيانات التحويل | Transfer details | פרטי העברה |
| issue.transfer.add | + بيانات التحويل | + Transfer details | + פרטי העברה |
| issue.transfer.notPrinted | لا تُطبع | Not printed | לא מודפס |
| issue.transfer.removeOne | لا تُطبع على هذه الفاتورة | Don't print on this one | לא להדפיס במסמך הזה |
| issue.transfer.saveNext | حفظ للفواتير القادمة | Save for next invoices | שמירה לחשבוניות הבאות |
| issue.dueAsLast | مثل المرة الماضية (shipped `asLast`) | As last time | כמו בפעם הקודמת |
| errors.branch | ٣ أرقام | 3 digits | 3 ספרות |
| errors.account | أرقام فقط | Digits only | ספרות בלבד |
| errors.iban | IBAN غير صحيح | Check the IBAN | IBAN שגוי |
| pdf.transferHeading | بيانات التحويل البنكي | Bank transfer details | פרטי העברה בנקאית |
| pdf.holderPrefix | باسم | In the name of | ע"ש |
| pdf.due | تاريخ الاستحقاق | Due date | לתשלום עד |

Arabic numbers: Western digits in fields and on the PDF (bank 12, branch 532), as the portal does today. Dates: Levantine months (كانون الثاني). Digits sit in `<bdi dir="ltr">`.

---

## 6. Decisions

| # | Decision | Principle | Research |
|---|---|---|---|
| D1 | The transfer question is its own short step (A) after Your business, not more fields on it | Fewest decisions: one question per screen; the business step stays as tested | Morning asks the situation, not a feature switch; nobody asks for bank details at sign-up, so it must be skippable (avoid #7) |
| D2 | Yes/No first; fields only after Yes | A person who never takes transfers is never asked for bank details (Basel) | — |
| D3 | Structured fields, Israeli banks by code plus "Other bank" free text; IBAN folded | Arabic first / Palestine works; no free text for something with a shape | Morning structured fields (steal #1); avoid Xero/Zoho free text (#4) |
| D4 | Per-invoice line reuses MUT-1473's quiet line (Change → list → Add in place) | Familiarity: same thing looks and behaves the same | Qoyod per-invoice IBAN, Stripe per-invoice memo (steal #2) |
| D5 | "Save for next invoices" on by default when adding from the drawer | Nothing to set up: the first real need captures it once | — |
| D6 | Change/remove affect one document only; the mark moves only in Business details | Agency + forgiveness: a one-off never silently rewrites the default | Avoid Morning's account-wide only |
| D7 | Due date default from history, shown with "As last time" | Nothing to set up; infer from behaviour | Stripe/Wave defaults per document (steal #6) |
| D8 | (i) opens one inline line, not a tooltip or sheet | Says only what's needed; 44pt target; works with VoiceOver | Morning frames it as the person's situation (steal #5) |
| D9 | Issues elsewhere → no transfer step | Purpose: nothing of ours is printed | — |
| D10 | Template loses payment terms and bank box; preview loses the bank line | Basel's decision; avoid template-level bank details | QuickBooks/Zoho/Xero (avoid #3) |
| D11 | IBAN prints automatically for customers abroad when the account has one | Nothing to set up | research §1 (foreign customers ask IBAN) |

---

## 7. Where each field lives

| Field | Profile (live, editable) | Document (snapshot at issue, never changes) | Notes |
|---|---|---|---|
| issuesInvoicesElsewhere | ✓ (`organizations`) | — | ADR-457 |
| customersPayByTransfer yes/no/null | ✓ | — | new |
| Transfer account: bank code or bank name, branch, account number, holder, IBAN | ✓ PaymentAccount BANK row | ✓ copied into `transfer` on the document | full number only on BANK rows marked for printing (Q2, MUT-1472 AC3 override) |
| Print mark | ✓ (one per profile) | — | |
| Transfer chosen for this doc (account id or none) | — | ✓ (`transferAccountId` + snapshot, or `transfer: null`) | |
| IBAN printed | — | ✓ boolean | |
| Due date | — | ✓ `dueDate` | default computed, not stored on the profile |
| Last due offset per customer / profile | derived from documents | — | |
| paymentTermsDays (legacy) | stored, hidden | — | fallback only; old phones still write it |
| bankDetails free text (legacy) | stored, hidden | — | prefill source only; never printed |

---

## 8. Alternatives (wireframes.html)

| | A: A step of its own + a quiet line | B: Everything where it's seen | C: Ask yes/no now, details when needed |
|---|---|---|---|
| Thesis | One question on its own step; the issue drawer shows one line | No extra step: a switch on the business step expands the fields; the drawer shows a live paper and the bank block is edited on it | Onboarding asks only Yes/No; the details are typed the first time an invoice needs them, saved for next time |
| Best at | Clarity, one decision per screen, reuses MUT-1473 | Seeing exactly what prints; desktop width used | Shortest sign-up |
| Costs | One more step (skippable) | Longer business step; a live paper renderer in the issue drawer (new on both surfaces) and a hidden-ish edit target | Bends Basel's "asked at setup" (details aren't); first invoice is longer |
| Learns from | Morning (structured, set once) + Qoyod (per invoice) | Qoyod designer + Stripe live preview | Stripe/Wave (defaults, change per invoice) |

All three share: the (i) row, Business details group, template cleanup, due date default, the PDF block.

---

## 9. Template cleanup (detail)

- `src/hosted/pages/invoicing/InvoicingSteps.tsx` DefaultsStep: remove `paymentTermsDays`, `bankDetails` from form state and body (body omits them; the server keeps stored values); remove the Input and Textarea; `wholeNumber` stays (numbering uses it).
- `Letterhead.tsx`: drop `{model.bankDetails && …}`; `setupSteps.ts` PaperModel drops `bankDetails`.
- Phone `invoicing_setup_screen.dart` `_DefaultsStep`: drop `_days`, `_bank`, keys `invoicing-bank` and the days field; stop sending both.
- Locale keys `hosted.invoicing.defaults.paymentTerms*`, `bankDetails` retire (ar/en/he and phone ARB).
- MUT-1581 holds `InvoicingSteps.tsx` now: the template ticket builds after it merges and does not touch the Tax Authority step.

---

## 10. QA scenarios (release-qa)

Portal (`qa/features/portal-selfservice/signup-path.yaml`):
| id | steps (as said) | expect |
|---|---|---|
| signup-issues-elsewhere-info | Sign up a business; on Your business tap the (i) beside "I issue invoices in another program"; tap again | the line shows, then hides; the switch is unchanged |
| signup-transfer-yes | Sign up a business; Continue; answer Yes; pick Hapoalim 12, branch 532, account 284417; Continue; open Business details | the account shows with "Prints on invoices" |
| signup-transfer-no | …answer No | Home opens; a new tax invoice drawer has no transfer line |
| signup-transfer-later | …tap Later | Home opens; a new tax invoice shows "+ Transfer details"; issuing works |
| signup-elsewhere-skips-transfer | Turn "I issue invoices in another program" on; Continue | no transfer question; Home |

Portal (`qa/features/portal/profiles.yaml`): `business-details-transfer-edit` (add a second account, move the print mark), `business-details-transfer-no` (answer No; rows hide), `business-details-legacy-review` (profile with old bank text: Review prefills; Save), `create-business-transfer` (new business profile in the drawer asks the question).

Portal (`qa/features/portal/invoicing.yaml`): `issue-transfer-prefilled` (tax invoice shows the account; issue; PDF prints the block and due date), `issue-transfer-change`, `issue-transfer-remove` (PDF has no block), `issue-transfer-add-save-next` (no account; add from the drawer with Save for next on; next invoice is prefilled), `issue-transfer-abroad-iban` (customer in Jordan; IBAN prints), `issue-due-as-last` (second invoice to the same customer suggests the same offset), `issue-transfer-bookkeeper` (bookkeeper sees Change without Add), `defaults-no-terms-bank` (Style and defaults has no payment terms or bank box; the preview has no bank line), `settings-elsewhere-info` (the (i) in Invoices settings).

Phone (`mutaba3a-flutter/mutaba3a/qa/features/ios`): `ios.auth.business-transfer-step` (step 4 Yes with Hapoalim), `ios.auth.business-transfer-later`, `ios.auth.elsewhere-info`, `ios.profiles.business-details-transfer`, `ios.issuing.transfer-prefilled`, `ios.issuing.transfer-remove`, `ios.issuing.transfer-add-save-next`, `ios.invoicing.defaults-no-terms-bank`.

---

## 11. Product questions for Basel (recommended answers)

- **Q1** Layout: **A**.
- **Q2** Full transfer details stored on the business's own BANK account marked to print (override of MUT-1472 AC3 for that case only; never cards, never in logs/analytics): **Yes**.
- **Q3** A profile that issues elsewhere isn't asked the transfer question: **Yes**.
- **Q4** Due default = last offset for this customer, then this profile, then none: **Yes** (legacy terms as a silent fallback).
- **Q5** Label «أُصدر فواتيري في برنامج آخر» + the (i) line above: **Yes, for the copy pass** (first person, singular, "program" not "system").
- **Q6** Receipts and invoice-receipts don't print transfer details: **Yes**.
- **Q7** IBAN prints automatically for a customer abroad (customer country ≠ profile country, or an English document) when the account has one: **Yes**.
- **Q8** Bookkeepers pick or remove the account for one invoice but can't add or edit accounts: **Yes**.
- **Q9** Adding from the issue drawer saves for next invoices by default: **Yes**.

---

## 12. Conflicts and fit

- **MUT-1584** (issued page): no conflict with F2 (our ask is before issuing). Two notes for its planner: (1) F7 "Issue a similar document" should carry the source's transfer choice and due offset (prefill contract on `IssueDocumentDrawer`'s `start`); (2) its facts list may want a "Transfer details: Hapoalim 12 · 532 · 284417" fact; not added by us.
- **MUT-1581** (Tax Authority step): untouched; our Style and defaults edit is in the same file (`InvoicingSteps.tsx`), so it builds after MUT-1581 merges.
- **MUT-1473/MUT-1472**: the issue line follows "never a settings page" (Add/Edit in place). The one conflict is MUT-1472 AC3 "only the last 4 digits are ever stored": printing needs the full account number on the business's own receiving account (Q2). Lists still show the account number in full only where it prints (Business details and the issue line); expenses keep last-4.
- **MUT-1605** (PRINT copies) touches the PDF renderer: our PDF ticket builds after it.
- Icons: (i) uses our `InfoIcon` (web and Flutter, exists). No other icon needed; art slots are `[D? …]` placeholders for the moments pass.
