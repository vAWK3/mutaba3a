# MUT-1580 + MUT-1578 The business's details: UX

epic-ops ux-architect (Opus), 2026-12-09. Inputs: `shape.md`, `research.md`, the portal and phone code on mac-main, MUT-1584's `ux.md` (branch `plan/mut-1584`). Wireframes: `wireframes.html` (A/B/C, ar/en/he, light/dark, desktop portal + phone side by side).

Basel's fixed decision (not re-asked): the business's details are asked when the profile is set up, asked again (optional) on each new invoice, and never in the invoice template's setup. Payment terms and the bank box leave Style and defaults; the due date is per document.

**Basel picked A (2026-12-09, session mini-crm-83)** and took Q2–Q9 as recommended; then (inbox `mut-1580-1209203028`, MUT-1580 comment 16660) kept **ADR-488 strict**: only the one account printed on invoices holds a full number. This file is refined to that: §3 F3/F4, the edges, the states and the copy deck below are the refined A; §13 is the apple-design pass, §14 the moments, §15 the analytics, `wireframes-a-refined.html` the refined screens (published https://claude.ai/artifact/68sSq2kkxauWJBMgeZYq6j). What changed from the A Basel saw, in one list (§0).

## 0. Refinement after the pick (what changed from the A Basel saw)

1. **Change › another saved bank account** no longer just switches: that account holds no number (ADR-488), so the line opens the number fields in place for this invoice (branch, account number, holder; "+ IBAN"). The bank and the last 4 digits come from the saved account; the typed number must end in those 4 digits. One switch under the fields, **«اطبعه على الفواتير القادمة»**, off: off = this invoice only (the number goes into the document's snapshot and is stored nowhere else); on = the account becomes the printed one and the old printed account's full details are cleared, said in one line right under the switch.
2. **Business details** rows: the printed account in full with «يُطبع على الفواتير»; every other bank account as «لئومي 10 · ••4417» with **«اطبعه على الفواتير»**, which asks its number and clears the old one's (same line). Accountants see bank and last 4 only, on every row (ADR-488 d4).
3. **Add from the drawer** when a printed account exists: «حفظ للفواتير القادمة» starts **off** (a one-off never silently rewrites the default, D6); with none saved it starts on (Q9).
4. **Archiving the printed account** says the same one line before it clears.
5. Server: a one-invoice number needs `transfer` to carry typed details. MUT-1607 (being built) takes only a saved account's id, so this is **MUT-1620** (follow-up, after MUT-1607), not a change to MUT-1607's scope.
6. Events defined (§15): no portal issue event exists, so the due date's source and change ride on `issue_document_transfer`, not on "the existing issue event".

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
| I issue my invoices in another program (switch) | ADR-457 profile fact, relabelled | أُصدر فواتيري من برنامج آخر | I issue my invoices in another program | החשבוניות שלי מופקות בתוכנה אחרת |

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
1. Profile chip › Business details. Under the tax identity form: group **التحويل البنكي**: the answer row (Yes/No segmented), then the printed account first, in full: "هبوعليم 12 · 532 · 284417" with the mark «يُطبع على الفواتير» and **تعديل**; then the other bank accounts (ADR-482 rows, last 4 only): "لئومي 10 · ••4417" with **«اطبعه على الفواتير»**; then **+ إضافة حساب**.
2. Answer No → the account rows hide (kept, not deleted); the issue line disappears. Yes again → they return.
3. **Moving the mark (strict ADR-488):** «اطبعه على الفواتير» on another row opens the number fields in place under that row (branch, account number ending in its last 4, holder prefilled, "+ IBAN"), the one line «تُحذف تفاصيل هبوعليم ••4417 الكاملة.» and the button «اطبعه على الفواتير». One PATCH (`onDocuments: true` + details, MUT-1606) moves the mark and clears the old account's full details in the same transaction. Issued documents keep their snapshots. No extra dialog: the line beside the button is the warning (§13). Event `payment_account_print_mark_moved {from: settings}`.
4. **Archiving the printed account:** the archive action shows the same one line before it runs; afterwards the issue line shows «+ بيانات التحويل».
5. Legacy free text (`issuer.bankDetails` set, no structured account): one row "من إعدادات الفواتير: ‹text›" with **مراجعة** → the account form prefilled from a best-effort parse; Save creates the printed account and clears nothing (the old text stays stored, never printed).
6. Who: owners and co-owners edit and move the mark. Bookkeepers read every row, the printed account in full (they issue with it), no Edit, Add or mark (403 by ADR-488 d4). Accountants read bank + last 4 on every row and the mark, never branch or number.

### F4 Per invoice (tax invoice, payment request)
Line under Due date, MUT-1473's `PaymentAccountLine` with transfer wording.
- **Prefilled:** «بيانات التحويل · هبوعليم 12 · 532 · 284417 · تغيير».
- **Change** → short list in place (a popover anchored to the line on desktop, a sheet on the phone): the printed account first with a check, the other bank accounts as «لئومي 10 · ••4417», «لا تُطبع على هذه الفاتورة», **+ إضافة حساب**.
- **Pick another saved account (strict ADR-488, Basel 2026-12-09):** it has no number, so the line expands in place into: bank (fixed, from the account), branch, account number (must end in its ••4417; inline error «يجب أن ينتهي بـ 4417»), holder (prefilled), "+ IBAN"; and the switch **«اطبعه على الفواتير القادمة»** (off). Off → this invoice only: sent as typed details (MUT-1620), frozen in the snapshot, stored nowhere else; the line then reads «بيانات التحويل · لئومي 10 · 610 · 554417 · لهذه الفاتورة فقط · تغيير». On → the one line «تُحذف تفاصيل هبوعليم ••4417 الكاملة.» shows under the switch; on Issue the account becomes the printed one first (PATCH, MUT-1606), then the invoice issues with it. Bookkeepers get the fields without the switch (a one-off stores nothing, so it is theirs to do; Q8). Event states `changed_once` / `changed_printed`.
- **Pick the printed account again** → back to the prefilled line; nothing typed is kept.
- **Removed:** «بيانات التحويل · لا تُطبع · تغيير». Event state `removed`.
- **None saved, answered yes or unanswered:** the line is «+ بيانات التحويل». Tap → the account form in place with **حفظ للفواتير القادمة** (on, Q9). On → it becomes the printed account (and answers Yes). Off → this invoice only (typed details, MUT-1620). Event states `added_saved` / `added_once`.
- **+ إضافة حساب from Change while a printed account exists:** the same form, «حفظ للفواتير القادمة» starts **off**; switched on, the clear line shows (as above). Owners/co-owners only.
- **Answered No:** no line at all.
- **Customer abroad** (customer country ≠ profile country, or document language English) and the account has an IBAN → the line adds "· IBAN" and the PDF prints it; Change list has «IBAN» toggle (Q7).
- **Receipts / invoice-receipts / credit notes:** no line (Q6); receipts keep the shipped BANK/CASH method.
- Events: `issue_document_transfer` on issue (§15); never digits, never the bank.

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
| Legacy free-text bankDetails | F3.5 review row; issue drawer «+ بيانات التحويل» opens the form prefilled from the parse |
| No account yet at issue time | F4 none-saved state, "Save for next invoices" on |
| Add from Change while a printed account exists | "Save for next invoices" starts off; on → the clear line shows; Issue moves the mark first |
| Add from the issue drawer | in place, never a settings page (MUT-1473); bookkeepers/accountants don't see Add |
| Change to another saved account | its number typed for this invoice (ends in its last 4); snapshot only (MUT-1620); profile mark unchanged unless «اطبعه على الفواتير القادمة» is on |
| Moving the print mark (settings or drawer) | the old printed account's full details are cleared in the same write (ADR-488 d2); one line says so before the button; issued documents keep their snapshots; no undo (the digits are gone, by Basel's rule) |
| Mark moved, then the PATCH succeeds but the issue fails | the account stays printed (the person asked for it); the drawer keeps the form open with the issue error; retry issues with the new printed account |
| Typed number for one invoice, drawer closed before issue | nothing kept (no draft of the digits) |
| Remove for one invoice | «لا تُطبع على هذه الفاتورة»; undo = Change › the account again |
| Customer abroad → IBAN | auto "· IBAN" when the printed account has one; printed account without IBAN: the list offers «+ IBAN» (edits the account, owners only); a one-off account: "+ IBAN" in its fields |
| Offline (portal) | drawer Save disabled with the shipped offline note; the issue line shows the cached account; Add disabled |
| Offline (phone) | issuing needs the network today; the fold card shows the cached line, Save waits |
| Accountant (read-only) | Business details group read-only, bank + last 4 only, never branch or number (ADR-488 d4); no issue drawer |
| Bookkeeper | issue line: pick the printed account, type another account's number for this invoice, or remove; no Add, Edit or mark (Q8, ADR-488 d4) |
| Signed-out local mode | ADR-457 §8: no invoicing or inbox signed out; F2 still asked on the local business profile (stored locally, written to the download file); no issue line |
| Old phone build | shows the old Style and defaults fields; values stored, never printed; documents it issues get the profile's print account when answered Yes (server default when no `transfer` field is sent; recommended) |
| Account archived after a document | the document keeps its snapshot; the PDF reprints it unchanged |
| Similar document (MUT-1584 F7) | prefills the source's transfer choice: the printed account if the source used it and it is still printed; a source with any other account prefills those details from its snapshot as a one-off (MUT-1620); removed stays removed; and the same due offset |

---

## 4. State inventory

| Screen | States |
|---|---|
| Business step switch row | off · on · (i) open · inert while saving · error (shipped) |
| F2 step | unanswered · Yes (form empty · typing · invalid field · saving · save failed) · No · skipped by issues-elsewhere |
| Account form | empty · prefilled from legacy · Israeli bank · Other bank (free text) · IBAN folded · IBAN open · IBAN invalid · duplicate (shipped `duplicate`) |
| Business details group | unanswered (row + Add) · Yes with 1 account · Yes with 2+ (printed in full, others ••last 4) · moving the mark (fields + clear line) · archiving the printed one (clear line) · No · legacy review row · read-only · offline · conflict (shipped `changedElsewhere`) |
| Issue line | prefilled · Change list open · other account: number fields (empty · invalid · tail mismatch) · changed for this invoice · changed + print from now on (clear line) · removed · none saved · adding (form) · answered No (absent) · bookkeeper (no Add) · IBAN on · loading (absent until accounts load, as MUT-1473) |
| Due date | suggested from customer · from profile · from legacy terms · empty · changed |
| Style and defaults | without payment terms and bank (one state) |
| PDF block | printed · printed with IBAN · absent |

---

## 5. Copy deck (Arabic through `arabic-copy-pass` 2026-12-09: checker clean, second pass by GPT; on the Review Desk `mut-1578-1580-business-details-copy.md`, draft until Basel approves)

| Key (proposed) | ar | en | he |
|---|---|---|---|
| hosted.invoicing.elsewhere.toggle | أُصدر فواتيري من برنامج آخر | I issue my invoices in another program | החשבוניות שלי מופקות בתוכנה אחרת |
| hosted.invoicing.elsewhere.info (the one line) | يُخفي MTB3A إصدار الفواتير، وتسجّل هنا ما يُصدره برنامجك الآخر. | MTB3A hides invoice issuing; you record here what your other program issues. | MTB3A מסתיר את הפקת החשבוניות; כאן רושמים את מה שהתוכנה האחרת מפיקה. |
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
| printHere (row action + button, F3.3) | اطبعه على الفواتير | Print on invoices | להדפיס בחשבוניות |
| printFromNow (switch, F4) | اطبعه على الفواتير القادمة | Print it on future invoices | להדפיס בחשבוניות הבאות |
| clearsOld (one line, F3.3/F3.4/F4) | لن يُحفظ من حساب {bank} ••{tail} إلا آخر 4 أرقام. | Only the last 4 digits of {bank} ••{tail} will be kept. | מ־{bank} ••{tail} יישמרו רק 4 הספרות האחרונות. |
| oneOff (line suffix, F4) | لهذه الفاتورة فقط | This invoice only | למסמך הזה בלבד |
| errors.tail | يجب أن ينتهي بـ {tail} | Must end in {tail} | צריך להסתיים ב־{tail} |
| add | إضافة حساب | Add account | הוספת חשבון |
| legacyRow | من إعدادات الفواتير | From invoice settings | מהגדרות החשבוניות |
| legacyReview | مراجعة | Review | בדיקה |
| issue.transfer.label | بيانات التحويل | Transfer details | פרטי העברה |
| issue.transfer.add | + بيانات التحويل | + Transfer details | + פרטי העברה |
| issue.transfer.notPrinted | لا تُطبع | Not printed | לא מודפס |
| issue.transfer.removeOne | لا تُطبع على هذه الفاتورة | Don't print on this one | לא להדפיס במסמך הזה |
| issue.transfer.saveNext | حفظ للفواتير القادمة | Save for next invoices | שמירה לחשבוניות הבאות |
| issue.dueAsLast | مثل المرة الماضية (shipped `asLast`) | As last time | כמו בפעם הקודמת |
| errors.branch | 3 أرقام | 3 digits | 3 ספרות |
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

Portal (`qa/features/portal/profiles.yaml`): `business-details-transfer-edit` (add a second account; «اطبعه على الفواتير» on it asks its number and shows the clear line; after Save the old one shows ••last 4), `business-details-accountant-reads` (an accountant sees bank + ••last 4 on every row, no number), `business-details-transfer-no` (answer No; rows hide), `business-details-legacy-review` (profile with old bank text: Review prefills; Save), `create-business-transfer` (new business profile in the drawer asks the question).

Portal (`qa/features/portal/invoicing.yaml`), refined for strict ADR-488: `issue-transfer-other-once` (Change › Leumi ••4417 › type 610 / 554417 › Issue: the PDF prints Leumi; Business details still prints Hapoalim; Leumi still shows ••4417), `issue-transfer-other-print` (same with «اطبعه على الفواتير القادمة» on: the line under it shows; Issue; Business details now prints Leumi in full and Hapoalim shows ••last 4), `issue-transfer-tail-mismatch` (a number not ending in 4417 shows «يجب أن ينتهي بـ 4417»; Issue stays off), plus `issue-transfer-prefilled` (tax invoice shows the account; issue; PDF prints the block and due date), `issue-transfer-change`, `issue-transfer-remove` (PDF has no block), `issue-transfer-add-save-next` (no account; add from the drawer with Save for next on; next invoice is prefilled), `issue-transfer-abroad-iban` (customer in Jordan; IBAN prints), `issue-due-as-last` (second invoice to the same customer suggests the same offset), `issue-transfer-bookkeeper` (bookkeeper sees Change without Add), `defaults-no-terms-bank` (Style and defaults has no payment terms or bank box; the preview has no bank line), `settings-elsewhere-info` (the (i) in Invoices settings).

Phone (`mutaba3a-flutter/mutaba3a/qa/features/ios`): `ios.issuing.transfer-other-once` (Change › another saved account › type its number › Issue; the account keeps ••last 4), `ios.profiles.print-mark-move` (move the mark; the clear line shows; the old one keeps ••last 4), `ios.auth.business-transfer-step` (step 4 Yes with Hapoalim), `ios.auth.business-transfer-later`, `ios.auth.elsewhere-info`, `ios.profiles.business-details-transfer`, `ios.issuing.transfer-prefilled`, `ios.issuing.transfer-remove`, `ios.issuing.transfer-add-save-next`, `ios.invoicing.defaults-no-terms-bank`.

---

## 11. Product questions for Basel (answered 2026-12-09: all as recommended; Q2 kept strict, inbox `mut-1580-1209203028`)

- **Q1** Layout: **A**.
- **Q2** Full transfer details stored on the business's own BANK account marked to print (override of MUT-1472 AC3 for that case only; never cards, never in logs/analytics): **Yes**.
- **Q3** A profile that issues elsewhere isn't asked the transfer question: **Yes**.
- **Q4** Due default = last offset for this customer, then this profile, then none: **Yes** (legacy terms as a silent fallback).
- **Q5** Label + the (i) line: **Yes, for the copy pass**. After the pass: «أُصدر فواتيري من برنامج آخر» and the line in §5; waiting for Basel on the Review Desk.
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

---

## 13. apple-design pass on the refined A (2026-12-09)

Judged against `/apple-design` (WWDC *Designing Fluid Interfaces*, *Principles of Great Design*). What each principle changed or confirmed:

| Principle | Where | Decision |
|---|---|---|
| Response | Yes / No / Later, Change list rows, switches | Pressed state on pointer-down (`:active` scale .97, 100 ms; Flutter `InkWell` highlight). Yes opens the fields on the same frame as the press; nothing waits for a network call. |
| Interruptibility, springs | fields opening under Yes, one-off fields under the issue line, Change popover/sheet | Height/opacity on a critically damped spring (damping 1.0, response 0.3 s); tapping No while the fields open reverses from where they are. Phone sheet: damping 0.8, response 0.3 (the drag carries momentum), drag to dismiss. No overshoot on anything that just appears. |
| Spatial consistency | Change | Desktop popover grows from the line (transform-origin at the line's Change link) and shrinks back into it; phone sheet rises from the bottom and leaves the same way. The one-off fields unfold under the line they belong to and fold back into it when the printed account is picked again. |
| Agency + forgiveness | one-off by default; mark move | A per-invoice change never rewrites the default unless the person turns the switch on (D6). Moving the mark is the one thing that cannot be undone (the old digits are deleted, Basel's rule): the consequence line sits right under the switch / beside the button, in the person's view at the moment of choice, with no extra dialog (a dialog for every mark move would teach people to click through). |
| Feedback: status, completion, warning, error | issue line, Business details | Status: «لهذه الفاتورة فقط» on the line; completion: after the mark moves, the rows re-order (printed first) in one step, the mark fades in and the row takes the after-save tint (§14); warning: the clear line; error: inline per field on blur (branch, account, tail, IBAN), the server's 422 reasons mapped to the same lines, never a toast. |
| Grouping and mapping | one-off fields | The switch sits under the fields it applies to; the clear line under the switch; the bank (fixed, from the saved account) heads the fields so the person sees which account they are typing for. |
| Familiarity | the line | MUT-1473's `PaymentAccountLine` (same Change, same list, same «مثل المرة الماضية» source text for the due date). |
| Simplicity | forms | IBAN folded behind "+ IBAN" (auto-opened for a customer abroad); holder prefilled; bank not editable in a one-off. Accountants see no digits they can't use. |
| Flexibility | desktop / phone / Dynamic Type | Desktop: bank · branch · account on one row (2fr 1fr 2fr), holder below. Phone and 375 px: one column; numeric keypad for branch and account, ASCII caps for IBAN; at the largest text sizes rows wrap, nothing truncates digits. RTL designed: the digits run LTR inside `<bdi>` / `Directionality(ltr)`, the bank name and labels RTL. |
| Responsibility | digits | `autocomplete="off"`, no draft of a one-off number survives closing the drawer, digits never in events or logs (§15, ADR-488 d5). |
| Craft: type | numbers | IBM Plex Mono tabular for account numbers and IBAN (grouped in 4s for IBAN), Thmanyah Sans for labels; the mark is the mint `tick` pill used elsewhere. Light and dark use the Brand v2 tokens only. |
| Reduced motion / transparency | all of the above | Springs become 150 ms cross-fades; the sheet keeps a solid surface (no blur on the issue drawer anyway). |
| Wayfinding | phone step 4 | "4 of 4" counter, Back, and Later always visible; Later never loses the profile (F2.6). |

Nothing in this pass changes what Basel picked beyond his own strict rule (§0); the copy and the strict Change go to him once, together, on the Review Desk.

## 14. Moments (moments-designer, 2026-12-09)

Nothing for Claude Design: no still, motion or sound asset (folder `~/Work/tools/epic-ops/state/claude-design/MUT-1580-business-details/`, README only, status "not needed"). The (i) uses our `InfoIcon` (`info.svg`); the "Prints on invoices" mark uses the existing mint tick pill (`check.svg`); no bank icon is used (the line is text-only, like MUT-1473's `PaymentAccountLine`). No art on the transfer step: the business steps before it have none, and it is an everyday, skippable question (MUT-350). Issuing keeps its existing moment (phone `IssuedMoment`, portal issue result). All motion is layout motion in code with existing tokens. Haptics are phone-only. The portal uses `.press` (MUT-91) on every control that acts.

| Moment | Still | Motion (code, existing tokens) | Haptic (phone) | Sound | Ticket |
|---|---|---|---|---|---|
| (i) opens/closes its one line | `InfoIcon` (exists) | height+opacity, portal ~200 ms ease-out, phone `AnimatedSize` 200 ms `MMotion.spring`; no overshoot | none | none | MUT-1578, MUT-1608 |
| Transfer step appears | none | the flow's existing step transition | none | none | MUT-1578, MUT-1608 |
| Yes / No chosen (step, Business details answer row) | none | Yes: fields unfold on the press frame (critically damped; portal ~250 ms, phone `AnimatedSize` `MMotion.spring`); No while opening reverses from where they are | `selectionClick`, same frame as the selected state | none | MUT-1578, MUT-1608 |
| Later / Continue | none | existing navigation; failure = inline «تعذّر الحفظ. حاول مجددًا.», no shake | none | none | MUT-1578, MUT-1608 |
| "+ IBAN", inline field errors, 422 reasons | none | unfold as the fields; errors as text, no shake or flash | none | none | all four |
| Moving the print mark: fields + clear line | none | fields unfold under the row; the clear line fades in 150 ms, then stays still | none | none | MUT-1578, MUT-1608 |
| Print mark moved (2xx) | `check` pill (exists) | rows re-order in one step (printed first); mark fades in 150 ms; the newly printed row gets the after-save tint (portal `useSavedFlash`, phone the payment accounts sheet's tint); no layout spring | `lightImpact` on the frame the reordered list shows | none | MUT-1578, MUT-1608 |
| Add / Edit account saved | none | existing close | `lightImpact`, the existing `payment_accounts_sheet.dart` call (never two) | none | MUT-1608 |
| Archiving the printed account: clear line | none | fades in 150 ms beside the action | none | none | MUT-1578, MUT-1608 |
| Change: popover (desktop) / sheet (phone) | none | MUT-1473's existing motion | none on open | none | MUT-1580, MUT-1609 |
| Pick in Change | none | another account: number fields unfold under the line; the printed account folds them back | `selectionClick` once (the existing `PaymentAccountLine` call) | none | MUT-1580, MUT-1609 |
| Switches (print from now, save for next, IBAN) | none | clear line fades in 150 ms under the switch when on | none added (`SwitchListTile`) | none | MUT-1580, MUT-1609 |
| Issue (any transfer state, incl. a mark move on Issue) | existing issued moment | unchanged | none added (issuing fires none today; no separate `lightImpact` for the mark move) | none | MUT-1580, MUT-1609 |

**Reduced motion** (`prefers-reduced-motion`, `MediaQuery.disableAnimationsOf`): unfolds become a 150 ms cross-fade with no height animation; the clear line and the mark appear without a fade; the after-save tint stays (colour, not movement). **Silent mode / haptics off:** every haptic is paired with a visual on the same frame; no sound anywhere. **Firm profiles:** no change.

The moments pass overrules §13's "layout spring" on the mark re-order: a one-step re-order plus the existing tint (less motion, same message).

## 15. Analytics (docs/analytics/events.json entries, contract 2.65.0 or the next minor at merge)

Every event carries the shared `surface`, `app_version`, `locale`, `environment`. Never a digit, a bank, a name or an amount. MUT-1578 adds the first three to `events.json` (they serve the phone too); MUT-1580 adds the fourth. The phone tickets (MUT-1608, MUT-1609) add nothing to `events.json`; they emit with `surface: ios|android`, already listed as emitters.

```json
"issues_elsewhere_info_opened": {
  "emitters": ["portal", "ios", "android"],
  "description": "MUT-1578 (plan mut-1580-1578): the person opened the (i) line beside \"I issue my invoices in another program\". Once per opening; closing counts nothing. Ships unflagged.",
  "properties": {
    "source": { "type": "enum", "values": ["signup", "profile_create", "settings"], "description": "Sign-up's business step, the New profile drawer / Add business, or Invoices settings." }
  }
},
"business_details_answered": {
  "emitters": ["portal", "ios", "android"],
  "description": "MUT-1578: a business profile's \"Do customers pay you by transfer?\" was answered or put off (the server answered 2xx). Never the bank or any digit.",
  "properties": {
    "pays_by_transfer": { "type": "enum", "values": ["yes", "no", "later"], "description": "yes = with a printed account saved; no; later = Later on the step (stays unanswered)." },
    "source": { "type": "enum", "values": ["signup", "profile_create", "settings", "issue"], "description": "Sign-up, a new business profile, Business details, or the issue drawer's add with Save for next invoices on (yes only)." }
  }
},
"payment_account_print_mark_moved": {
  "emitters": ["portal", "ios", "android"],
  "description": "MUT-1578 (ADR-488): the account printed on invoices moved to another bank account, which cleared the old one's full details. Not sent for the first printed account. Never a bank or a digit.",
  "properties": {
    "from": { "type": "enum", "values": ["settings", "issue"], "description": "Business details' Print on invoices, or the issue line's Print it on future invoices switch." }
  }
},
"issue_document_transfer": {
  "emitters": ["portal", "ios", "android"],
  "description": "MUT-1580 (plan mut-1580-1578): a tax invoice or payment request was issued (the server answered 201) while business_details is on: what its transfer line and due date were. Once per issued document. Never a bank, a digit, a customer or an amount.",
  "properties": {
    "doc_type": { "type": "enum", "values": ["tax_invoice", "payment_request"], "description": "The document type." },
    "state": { "type": "enum", "values": ["printed", "changed_once", "changed_printed", "added_once", "added_saved", "removed", "absent"], "description": "printed = the printed account as prefilled; changed_once = another saved account typed for this invoice only; changed_printed = another account made the printed one here; added_once / added_saved = details added on the line, Save for next invoices off / on; removed = not printed on this one; absent = no line (answered No)." },
    "iban": { "type": "boolean", "description": "true when the IBAN prints." },
    "due_source": { "type": "enum", "values": ["customer", "profile", "terms", "none"], "description": "Where the suggested due date came from (GET /v1/issuing/due-suggestion source)." },
    "due_changed": { "type": "boolean", "description": "true when the person changed the suggested due date." }
  }
}
```

Also, unchanged events reused: `payment_account_added {kind: bank, source: inline}` when the issue line's add with Save for next invoices on creates an account (MUT-1580/1609); `tax_identity_*` untouched. No portal "document issued" event exists, so the due-date facts ride on `issue_document_transfer` (the plan's earlier "property on the existing issue event" is void).

| Ticket | Adds to events.json | Emits |
|---|---|---|
| MUT-1578 (portal setup) | issues_elsewhere_info_opened, business_details_answered, payment_account_print_mark_moved | all three, surface portal |
| MUT-1580 (portal invoice) | issue_document_transfer | it, plus business_details_answered {source: issue}, payment_account_print_mark_moved {from: issue}, payment_account_added |
| MUT-1608 (phone setup) | nothing | the MUT-1578 three, surface ios/android |
| MUT-1609 (phone invoice) | nothing | the MUT-1580 set, surface ios/android |

The phone builds only after the mini-crm branch carrying its events has merged (RULES §4).
