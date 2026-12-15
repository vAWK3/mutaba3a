# MUT-574: Check a received allocation number with the Tax Authority, and fill the expense from it

Status: **In Progress 2026-12-13** (server built; UI waits on Basel's wireframe pick) · Epic MUT-566 · absorbs MUT-653 · needs MUT-571 (Done) · production waits on MUT-638 · ADR-553

## Problem

MUT-557 reads the allocation number (מספר הקצאה) off a supplier invoice and keeps it, but can't tell whether it's real, and the person still types the rest of the expense. The Tax Authority's **Invoice Information** service answers an invoice's details for an allocation number. With it, MTB3A can (a) say whether the number belongs to this invoice, and (b) fill the expense from it.

## Acceptance criteria

1. A real sandbox number answers **checked** and fills the expense (supplier VAT number, supplier name when known, date, amount, net, VAT); a wrong one answers **doesn't match** and names the field: `issuer`, `amount`, `vat` or `date`.
2. The service down, the connection ended, or the number unknown answers **couldn't check** (with its reason), never **doesn't match**.
3. A scanned or typed amount that differs from the reported one comes back as a mismatch next to the reported value; the server never overwrites the expense (the check route writes nothing).
4. No call to the Tax Authority runs for a profile that isn't connected (none, expired, or suspended on a plan without the connection): 409 `TAX_AUTHORITY_NOT_CONNECTED`, and MUT-557 stays as it is.
5. Release-QA scenarios (web and phone) for check, fill, mismatch and not connected, each naming its sandbox test user (199999996 or 199999988). Specs run against the fake Tax Authority on the local API (QA never calls a real government service).
6. **Entry point in More (Basel, 2026-12-13):** a standalone "Check an allocation number" row in More (phone More tab; the portal's matching spot). On a connected profile: type, paste or scan the number (long or 9 digits) → the Tax Authority's details (issuer, VAT number, date, amount, VAT) or "couldn't check"; one action, "Add as expense", opens the expense drawer or sheet filled. Not connected: the row stays and leads to the existing Connect to the Tax Authority step, with no explanation text. Same server route as the in-context check (no expense id).
7. **Production acceptance (after MUT-638):** allocation number **245024664**, from an invoice Basel issued on 2026-09-02, checked through production answers **checked** with that invoice's details. In the sandbox it is unknown (see "Live sandbox check").

## The Tax Authority's service

Specs: `invoice-information_v1.json` and `_v2.json` (Basel's Downloads, `Invoices/`). The sandbox app is subscribed to **Invoices v1** and **Invoices-information v1** (Basel, 2026-12-13), so v1 is what we call.

| | v1 (we call this) | v2 |
|---|---|---|
| Details | `POST {base}/invoice-information/v1/details` | `POST {base}/invoice-information/v2/details` |
| Body | `Customer_VAT_Number` (req), `Confirmation_Number` (req, full or the 9 rightmost digits), `Vat_Number` (only when the answer asks for it) | snake_case, `vat_number` required |
| Answer | `{Status, Message: [InvoiceDetails]}`; 200 may also say "For correct information please send VAT number" | `{status, message: InvoiceDetails}`; 400 "Cannot retrieve information" |
| Confirmation number | `POST …/confirmationNumber` with the invoice's details → `Confirmation_Number` | same, snake_case |

The client reads both casings and both shapes (array or object), so moving to v2 is a path change. Auth: the profile's own Bearer token (MUT-571), scope `invoices_scope`.

**Who is who.** For an expense, the profile is the **customer** (`Customer_VAT_Number` = the issuer's `vatId` from the invoicing setup) and the supplier is the vendor (`Vat_Number` = the vendor's `registrationNo`). The token is the profile's own consent, so it can only read invoices issued *to* it.

## Our API (server, hosted only)

Both routes answer the same `AllocationCheck`. Neither writes anything. Scope `expenses:write` (the check is part of recording or approving an expense); any member who can write expenses on the profile may check.

### `POST /v1/allocation-numbers/check` (a draft: the drawer, To review, the invoice inbox, a scan)

```jsonc
// request
{
  "allocationNumber": "245024664",          // 9 to 30 digits; separators and direction marks dropped (readAllocationDigits' rule, longer allowed)
  "entry": "more",                          // more | expense | review (audit only; default more)
  "expected": {                             // optional: what the person has; absent fields are not compared
    "supplierTaxId": "514713288",
    "occurredOn": "2026-09-02",
    "currency": "ILS",
    "amountMinor": "585000",                // gross, agorot as a string (the API's money convention)
    "netMinor": "500000",
    "vatMinor": "85000"
  }
}
```

### `POST /v1/expenses/{expenseId}/allocation-check` (a saved expense)

No body. `expected` is built from the expense (its vendor's `registrationNo`, date, currency, gross, net, VAT) and its `allocationNumber`. 422 `ALLOCATION_NUMBER_MISSING` when the expense has none.

### Answer `200 AllocationCheck`

```jsonc
{
  "status": "checked" | "mismatch" | "couldnt_check",
  "reason": null | "unknown" | "unavailable" | "reconnect" | "needs_supplier",   // only with couldnt_check
  "mismatches": [ { "field": "issuer" | "amount" | "vat" | "date", "expected": "…", "reported": "…" } ],
  "invoice": null | {                       // the fill payload; null unless found
    "allocationNumber": "245024664",        // the 9 rightmost digits, what the expense stores
    "supplierTaxId": "514713288",
    "supplierName": "…" | null,             // the profile's vendor with that number; else null and the client asks GET /v1/business-lookup (MUT-642)
    "vendorId": "uuid" | null,              // the vendor it matched, so the client links it
    "invoiceType": 305,
    "referenceNumber": "1043",
    "invoiceDate": "2026-09-02",
    "currency": "ILS",
    "amountMinor": "585000", "netMinor": "500000", "vatMinor": "85000"
  }
}
```

Errors: 409 `TAX_AUTHORITY_NOT_CONNECTED` (no call made), 422 `ISSUER_DETAILS_REQUIRED` (no VAT number of our own to send), 422 `ALLOCATION_NUMBER_INVALID`, 404 `TAX_AUTHORITY_OFF` (no connection configured on this server, e.g. the signed-out portal).

### Comparison rules (`compareAllocation`, pure)

- **issuer:** `expected.supplierTaxId` ≠ reported supplier VAT number (both as digits).
- **amount:** `expected.amountMinor` ≠ reported gross, compared only when `expected.currency` is ILS (the Tax Authority reports shekels). A ≤1 agora difference is rounding, not a mismatch.
- **vat:** `expected.vatMinor` ≠ reported VAT, same rule. (`netMinor` is compared only when no gross was given.)
- **date:** `expected.occurredOn` ≠ reported invoice date.
- No mismatches → `checked`.

### Error states, mapped

| Tax Authority says | We answer |
|---|---|
| 200 with details | `checked` or `mismatch` |
| 200 "please send VAT number" | ask again with the supplier's number when we have it; else `couldnt_check` / `needs_supplier` |
| 400 "Cannot retrieve information", 404, 422 | `couldnt_check` / `unknown` |
| 401, 403 | `couldnt_check` / `reconnect` |
| 406, 5xx, timeout, network | `couldnt_check` / `unavailable` |
| profile not connected | 409, nothing sent |

## Reuse

- `HttpTaxAuthorityClient` (MUT-571/572/1321): new methods `invoiceDetails` and `confirmationNumberFor` on the same port, the same `send` and timeout. `FakeTaxAuthority` gains a scripted `details` answer list.
- `accessTokenFor` (refresh under the connection's lock) and `statusOf`; `taxAuthorityPlanOf` (MUT-736: a suspended connection checks nothing).
- `readAllocationDigits` / `ALLOCATION_NUMBER_DIGITS` (MUT-557) for the stored nine digits.
- The issuer's `vatId` (as `vatNumberOf` in the tax routes) for `Customer_VAT_Number`.
- `vendors.findByRegistration` for the supplier's name; for one the profile has no vendor for, the client uses the existing `GET /v1/business-lookup` (MUT-642), so the issuing routes take no registry dependency.
- MUT-1134 (threshold) decides whether a number is *required*; this ticket checks whatever number there is.

## Analytics (contract 2.148.0)

Client events, sent by the portal and phone when the UI ships (no UI in this change):
- `allocation_number_checked` {`result`: checked | mismatch | couldnt_check, `reason`, `entry`: more | expense | review, `trigger`: typed | scan | approve, `mismatch_issuer`, `mismatch_gross`, `mismatch_vat`, `mismatch_date` (booleans; `amount` is a banned token)}.
- `allocation_number_filled` {`entry`, `read_differed` (boolean)}: Add as expense from More, or Fill in the drawer or sheet.
Never the number, a VAT number, a name or an amount. The server writes an audit line per check (`expense.allocation_checked`, metadata: status, entry, reason, fields) with no number.

## UI (not coded: wireframes first)

Basel's rule: no UI before an approved wireframe; status chips only for problem states. Wireframes in `.claude/designs/mut-574-wireframes/` (`index.html` links them). Two phases, so Basel can pick "More only for now" or "More plus in-context":

**Where.** Phone: a new `SpecialItem` row in the More sheet (`screens/shell/special_items.dart`), after Currency exchange and before Groups. Portal: the matching ✦ Special features menu (`shell/specialItems.ts`; the portal has no "More" label, `hosted.you.groups.more` is unused), same position. The profile is the chip's. Not connected: `/p/$id/profiles/$editId/invoicing?step=taxAuthority` (phone: the invoicing setup's Tax Authority step).

**Phase 1, the More tool (leading).** Three options, each on desktop portal and phone:
- **A. One page, answer below.** A number field (paste, or the scan button on the phone) and Check; the answer card shows issuer, VAT number, date, amount, VAT; "Add as expense" under it.
- **B. Answer as the expense draft.** Check opens the expense drawer/sheet already filled, the reported fields marked as from the Tax Authority; Save is the only action.
- **C. Scan first.** The phone opens on the camera with "Type the number" as the second way; the portal on the field. The answer is a compact sheet with "Add as expense".
Not connected (all options): the row opens the Connect to the Tax Authority step.

**Phase 2, in context (optional).** The expense drawer's allocation-number field gets Fill/Check; To review and the invoice inbox check on approve; a problem shows one line (doesn't match: the field; couldn't check); a mismatch never blocks approving.

## i18n

New keys only with the UI. Server copy: none (codes only). Arabic drafts (for review per `docs/i18n/arabic-copy.md`) live in the wireframes: «تحقّق», «املأ من الرقم», «لا يطابق: المبلغ», «تعذّر التحقق». Hebrew: «בדיקה», «מילוי מהמספר», «לא תואם: הסכום», «לא ניתן היה לבדוק».

## Impact, cost, infra

- No migration: the result isn't stored (a stored result is a follow-up if Basel wants a problem chip on lists).
- One Tax Authority call per check (two when it asks for the supplier's number). No new env vars; the existing `TAX_AUTHORITY_*` config.
- OpenAPI: two routes, three schemas; API minor bump.

## QA scenarios (release-qa, `qa/features/portal/expenses.yaml` once the UI exists)

All against the fake Tax Authority on the local API, which knows these numbers:
0. **more-check-and-add** (199999996): More › Check an allocation number, type a known number → the details; Add as expense → the drawer filled; save.
0b. **more-not-connected** (199999988, not connected): More › Check an allocation number → the Connect to the Tax Authority step.
1. **check-ok** (199999996): an expense with a known number, Check → no problem line; the drawer stays as it was.
2. **fill** (199999996): type a known number, Fill → supplier, date, amount, net and VAT filled.
3. **mismatch** (199999988): a known number with a different amount → "Doesn't match: amount", the typed amount kept, the reported one shown.
4. **couldnt-check** (199999988): an unknown number → "Couldn't check"; approving still works.
5. **not-connected** (199999996, disconnected): no Check / Fill action; MUT-557's field as before.
Phone: the same five in the Flutter repo's QA, with the scan auto-fill as a sixth.

## Live sandbox check

**Not run yet (2026-12-13).** The sandbox sign-in for test user 199999996 asks for a one-time code sent by SMS after the ID and code, so a headless run can't finish it alone (checked: `login-api.taxes.gov.il/taxes-login/login/otp`). A ready script signs in headless, waits for the code in a file, exchanges it in memory and runs the real routes in-process (no port, no database): it issues a sandbox number (issuer 199999996 → customer 777777715, ₪6,000 + VAT), checks it as the buyer (matching, then a wrong amount), and checks 245024664 and an unknown number. The command is in the script's header. Results go here, in the changelog and on MUT-574.

## Out of scope

Storing the check result, list chips, reverse lookups (`/confirmationNumber` is in the client, unused by a route), production switch-on (MUT-638), the phone UI (mutaba3a-flutter).

## Build 2026-12-15 (Basel's picks: phase 1 = C, scan first; phase 2 now, result stored)

**Stored result (ADR-629).** `POST /v1/expenses/{id}/allocation-check` keeps the outcome on the expense (`allocationCheck`: status, reason, fields, checkedAt; never the number, a VAT number or an amount), without a version change. An edit of the number, supplier, date, amount or VAT clears it, and so does a move. The draft route still keeps nothing. Clients check a saved expense after: Add as expense, a drawer/sheet save with a number and no kept check, an approve in To review and in receipt review. One migration, `20261215200000_mut574_expense_allocation_check` (additive). API 1.454.0-mut574.

**Entry points.** Portal: ✦ Special features, row `allocation` after Currency exchange, business profiles, not submitters; connected opens the check drawer (`?allocationCheck=1` on Expenses), not connected opens `/p/$id/you/invoicing?step=taxAuthority`. Phone: the 8th More Add tile and the Expenses + sheet tile; connected opens the check screen, not connected opens the portal's Tax Authority step in the browser (the phone has no Connect step of its own: the smallest Connect is the portal page).

**Phase 1, C.** Portal: the drawer opens on the field, Check, and Upload the invoice beside it (PDF or photo, uploaded to the receipts library; the reader's allocation number fills the field and the check runs with the scan's amount and date as `expected`). Phone: opens on the scanner; Type the number under it. The answer is a compact card (Supplier, Dealer or company number, Date, Amount · VAT) with Add as expense. A scanned amount that differs shows next to the reported one with "Doesn't match: amount"; Add as expense then asks which to keep (the scan's by default). With a scanned file, the new expense gets it as its document.

**Phase 2.** The allocation-number field in the expense drawer/sheet: Fill sets the empty fields from the Tax Authority's answer; typed fields are compared, a differing one shows "Doesn't match: {field}" with the reported value and Use it. On the phone a scan that read the number fills the empty fields on its own. To review and receipt approve check after approving. Only problems show ("Doesn't match: {field}", "Couldn't check"); a mismatch never blocks saving or approving. Lists (Expenses, Recent) and the accountant's view show the kept problem line.

### Copy (draft; glossary MUT-2026 terms; Arabic through `arabic-copy-pass`, Review Desk)

| key | en | ar | he |
|---|---|---|---|
| name (tile, ✦ row) | Allocation number | رقم التخصيص | מספר הקצאה |
| ✦ row sub | Check with the Tax Authority | التحقق لدى سلطة الضرائب | בדיקה מול רשות המסים |
| title | Check an allocation number | التحقق من رقم التخصيص | בדיקת מספר הקצאה |
| check | Check | تحقق | בדיקה |
| upload | Upload the invoice | رفع الفاتورة | העלאת החשבונית |
| scan | Scan | مسح | סריקה |
| type | Type the number | كتابة الرقم | הקלדת המספר |
| reading | Reading… | جارٍ القراءة… | בקריאה… |
| noNumber | No allocation number found | لا يوجد رقم تخصيص | לא נמצא מספר הקצאה |
| supplier | Supplier | المورّد | ספק |
| dealer | Dealer or company number | رقم المشتغل أو رقم الشركة | מספר עוסק או ח.פ. |
| date | Date | التاريخ | תאריך |
| amount | Amount | المبلغ | סכום |
| vat | VAT | الضريبة | מע״מ |
| add | Add as expense | إضافة كمصروف | הוספה כהוצאה |
| couldnt | Couldn't check | تعذّر التحقق | לא ניתן היה לבדוק |
| unknown | The Tax Authority doesn't know this number | الرقم غير معروف لدى سلطة الضرائب | רשות המסים לא מכירה את המספר |
| reconnect | Reconnect to the Tax Authority | إعادة الربط بسلطة الضرائب | חיבור מחדש לרשות המסים |
| mismatch | Doesn't match: {field} | لا يطابق: {field} | לא תואם: {field} |
| onScan | {amount} on the scan | {amount} حسب المسح | {amount} בסריקה |
| whichAmount | Which amount? | أي مبلغ؟ | איזה סכום? |
| fromScan | From the scan: {amount} | من المسح: {amount} | מהסריקה: {amount} |
| fromTA | From the Tax Authority: {amount} | من سلطة الضرائب: {amount} | מרשות המסים: {amount} |
| fill | Fill | تعبئة | מילוי |
| reported | Tax Authority: {value} | سلطة الضرائب: {value} | רשות המסים: {value} |
| useIt | Use it | استخدامه | שימוש בערך |

Field names in "Doesn't match": issuer → Supplier, amount → Amount, vat → VAT, date → Date (the rows above). No "checked" chip anywhere.
