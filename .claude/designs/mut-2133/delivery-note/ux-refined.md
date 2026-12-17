# MUT-2133 Delivery note: layout C refined, with the Document types switch

ux-architect (epic-ops), after the pick, 2026-12-17. **This file wins over `ux.md` for C.** It reads with `ux.md` (rules table §0, IA §1, flows §4, words §6), `rules.md` (the law), the parent layout `plan/mut-2132:.claude/designs/mut-2132/ux-refined.md` (one Issue button, type chips, suggestion icon, document page bar), `DESIGN.md` (portal), `mutaba3a-flutter/mutaba3a/DESIGN.md` (phone) and `docs/i18n/glossary.md`.

**Basel's pick** (2026-12-17 21:45, his words): "delivery note is C, with a switch in settings to turn on/off the document (and maybe other documents in the future as needed)".

- **C = learned.** The chip shows for goods businesses with no setup; it is preselected per customer (MUT-2151 suggestion); the customer's last note's lines come prefilled; **More types** otherwise.
- **Plus a per-profile switch list, "Document types".** One `RowSwitch` per switchable type; today only **Delivery notes**. On by default for goods businesses (inferred); the person's switch wins once touched. Owner only.

**Dropped (A- and B-only parts):** Deliver goods (header button, Record sheet row), Deliver again, the quantity stepper and its minus icon, the `deliver-goods` icon, the B-only strings `deliverGoods`/`deliverAgain`, the B analytics `deliver_goods_started`, and A's "off until the owner turns it on" default.

**Arabic name: not chosen.** «سند تسليم» is the draft everywhere in this file. Open decision for Basel: «سند تسليم» (recommended, `ux.md` §6.1) vs «شهادة إرسال» (glossary today, Kol Zchut's literal; collides with the Send verb «إرسال»). Every Arabic string with the name is a single i18n key, so the choice changes copy only.

Rule for every client (inherited): **render what the server sends; decide nothing on the device.** Whether the type is a chip, sits behind More types, or is hidden comes from `/v1/issuing/rules`.

---

## 0. How C and the switch fit together (decision)

The switch means **"this business can issue this type"**. Where the type sits when it is on (a chip or behind More types) is learned. The server's inference supplies the switch's starting value; the person's own touch overrides it for good.

| # | Switch source | Switch value | What the server found | What the drawer shows (`offer`) |
|---|---|---|---|---|
| S1 | inferred | **on** | goods signal: a `GOODS` line issued, goods-purchase expenses (livestock, feed, stock), a goods line of business, or a delivery note already issued | **chip** |
| S2 | inferred | **on** | no signal either way (new business, few records) | **behind More types** |
| S3 | inferred | **off** | proven services: 5 or more issued documents, every line `SERVICE`, no goods signal | **hidden** (also from More types) |
| S4 | person | **on** | anything, including "no" or "services" | **chip** (the person asked for it; the chip is shown) |
| S5 | person | **off** | anything, including goods signals | **hidden** everywhere: no chip, no More types, no "Issue a similar document" on an old note |

Why the switch reads **on** in S2: More types still offers the type there, so "off" would be untrue. Off means "gone", wherever it comes from (S3, S5). This answers both questions in the brief:
- **Switch off** → the type is hidden, More types included (S3, S5). Issued notes stay readable (lists, filter chip, customer page, document page with Download/Send/Cancel), because they are records.
- **Inference says no, person turned it on** → the chip is shown (S4).

A delivery note issued from More types (S2) is itself a goods signal, so the next opening is S1 (chip). No question is ever asked.

**More types** exists only while something sits behind it (today: only S2). With S1, S3, S4 or S5 the chip row has no More types chip.

---

## 1. Server contract the UI needs (recommended shape; **names follow MUT-2143's merged OpenAPI**)

MUT-2143 (in progress) adds `IssuerDetails.deliveryNotes` (Boolean, default false) behind the `DELIVERY_NOTES` flag and is turning it into a general per-profile enabled-document-types setting. The clients need, per switchable type:

```ts
// GET /v1/issuing/rules → rules
documentTypeSettings: Array<{
  type: IssuedDocType;            // today only 'DELIVERY_NOTE'
  enabled: boolean;               // the switch's value (S1–S5)
  source: 'INFERRED' | 'PERSON';  // PERSON once the owner touched it
  offer: 'CHIP' | 'MORE' | 'HIDDEN'; // where the issue drawer puts the type (§0)
}>;
// rules.issues lists DELIVERY_NOTE whenever offer !== 'HIDDEN' (CHIP or MORE), so the
// existing "chips = issues" code keeps working; MORE types are drawn behind More types.

// Write (owner only; the issuer-details save MUT-2143 extends, e.g. PUT /v1/issuing/issuer):
documentTypes?: Partial<Record<IssuedDocType, boolean>>; // { DELIVERY_NOTE: false } → source PERSON
```

- Flag `DELIVERY_NOTES` off → `documentTypeSettings` absent or empty: no switch, no chip, no More types. The clients treat "absent" as "nothing switchable".
- The inference lives on the server only (portal and phone agree; parity fixture).
- The issue route refuses a `HIDDEN` type (`TYPE_NOT_OFFERED` or the name MUT-2143 picks) → the drawer's banner (§2.4 states).
- The type-suggestion route (MUT-2151) never suggests a `HIDDEN` type. If it ever does, the client keeps `defaultType` (defensive, no banner).
- Prefill source (planner decides the route): the customer's last non-cancelled `DELIVERY_NOTE` with its lines (`description`, `quantity`, `unit`, `unitPriceMinor|null`). The existing documents list with `customerId` + `docType` + `limit=1` is enough if it returns lines; otherwise a field on the suggestion response.
- Line `unit` (MUT-2143: `VarChar(32)`): the UI caps typing at 20 characters (`ux.md` §1), the server allows 32.
- `exitTime` `HH:mm` 24-hour, optional on the server; the UI always prefills it.

If MUT-2143 merges a different name or shape (for example a three-valued `deliveryNotes: true|false|null`), the builders map it to the four fields above in one adapter (`documentTypeSettingsOf(rules)` portal, `DocumentTypeSetting.fromRules` phone) and the rest of this file stands.

---

## 2. Portal (mini-crm, `src/hosted/**`), 1280 and 375 px

`canIssue` (MUT-2132) gates every entry, unchanged. Everything here is also behind the `DELIVERY_NOTES` flag (via `documentTypeSettings`).

### 2.1 Settings: Document types (profile settings › Invoicing)
- **Where:** `/p/$profileId/profiles/$editId/invoicing` renders `InvoicingSetupPage` (`src/hosted/pages/invoicing/InvoicingSetupPage.tsx`, embedded). Add a new section component `DocumentTypesSection` (`src/hosted/pages/invoicing/DocumentTypesSection.tsx`), placed **right after `IssuesElsewhereSection`** and before the workspace/steps.
- **Shown when:** business profile, not a Malafat-managed firm (`isManagedInMalafat` → the read-only page has nothing to switch), not issuing elsewhere (nothing is issued here), issuing setup exists, and `documentTypeSettings` has at least one row. During the intro (`!introSeen`) it is shown too: it doesn't depend on the setup steps.
- **Component:** `RowGroup label="أنواع المستندات"` (`YouRows.tsx`) with one `RowSwitch` per row of `documentTypeSettings`, in server order. Today one row: label **سندات التسليم**. No `sub`, no (i), no explainer line.
- **Owner only (existing pattern, `IssuesElsewhereSection`):** `writable = useWritableFor(profile) && profile.owned === true`. Others (co-owner without ownership flag, Bookkeeper, accountant) see the row with its value, `inert` (`aria-disabled`, focusable, no toggle).
- **Saving:** as `IssuesElsewhereSection`: while saving the switch shows the asked value (`busy`); on failure it returns to the server's value and shows the existing line «تعذّر الحفظ. حاول مجددًا.» (`role="status"`, `.hp-you-row-note`), reusing the elsewhere failure key's text under a new key `hosted.documentTypes.failed`. On success, invalidate the issuing-rules query so an open or next drawer follows at once.
- **Value shown:** `enabled`. The `source` is not shown (no "automatic" badge, no explainer): the person only needs on/off.
- **375 px:** the row wraps its label, never truncates; switch at the inline end; ≥ 44 px.
- **a11y:** `role="switch"`, `aria-checked`, name = label. Group is a `section` with `aria-label` and the visible `h2`.

### 2.2 Issue drawer (`IssueDocumentDrawer.tsx`): chips and More types
- Chips are MUT-2132's `SegmentedControl layout="chips"`. The delivery-note chip **«سند تسليم»** is the last type chip when `offer: CHIP`.
- **`offer: MORE`:** a last chip **«أنواع أخرى»** (More types). It is a button, not a radio: tapping it replaces itself, in place, with the chip(s) behind it (150 ms opacity cross-fade; instant under reduced motion) and moves focus to the first revealed chip, which is **not** selected (one more tap selects it: the person chooses the type). The reveal lasts for the drawer's life. `issue_more_types_opened {from}`.
  - Keyboard: More types sits outside the radiogroup's roving order (its own Tab stop after the group), so arrow keys never land on it.
- **`offer: HIDDEN`:** no chip, no More types.
- **Customer skipped (private sale):** no delivery-note chip and no More types (a note needs a customer), as with other customer-only types.
- **Suggestion (MUT-2151, unchanged):** a customer whose last opening document was a delivery note gets the chip preselected with the `suggested` icon, tooltip «آخر مستند لهذا الزبون». Re-ask on each customer change until a chip is tapped (D-1). A suggested type is always a chip (a note issued = goods signal, S1).

### 2.3 Drawer body when the delivery note is selected
Reshape in place (150 ms opacity cross-fade, never a slide; instant under reduced motion). Typing during the fade is accepted.
- **Gone:** payment block, VAT, totals with VAT, allocation line, due date.
- **Added, in this order after the customer:** **Address** («العنوان», prefilled from the customer, editable, may stay empty; what's typed is saved to the customer by the server) → **Date** («التاريخ», today) + **Exit time** («ساعة الخروج», prefilled with the time the drawer opened, `HH:mm`, 24-hour, Plex Mono, `<input type="time">` with `step=60`; the field shows 24-hour regardless of the browser locale: a text field with the `HH:mm` mask if the native control would show am/pm).
- **Lines:** columns **Description · Quantity · Unit** (`الوصف · الكمية · الوحدة`).
  - Quantity: decimal, > 0, up to 3 decimals, `inputmode="decimal"`, Western digits, Plex.
  - Unit: a `combobox` (input + listbox) with the profile's recent units, seeded «رأس», «كغم» (he «ראש», «ק״ג»; en head, kg), then free text ≤ 20. Empty unit prints «وحدة».
  - **Add prices** («إضافة الأسعار», `.hp-link-button` under the lines) adds Price and Amount columns and a total row with **no VAT row**; **Remove prices** («إزالة الأسعار») takes them away and clears their values.
- **Prefill (C):** when the delivery note is selected for a customer with an earlier note, and the lines are untouched, the lines become that note's lines (description, quantity, unit; prices and the Add prices state too if that note had them). The Lines heading shows the `suggested` icon (16 px, inline end, `aria-hidden`; heading's accessible name "Lines, from the last delivery note"; tooltip «من آخر سند تسليم»). Each prefilled quantity **selects its whole value on focus**, so typing replaces it. Focus itself follows MUT-2132 (first type chip after a customer pick); nothing jumps focus into the lines.
  - Switching to another type removes untouched prefilled lines; lines the person edited stay.
  - Changing the customer before any line edit re-prefills from the new customer's last note (or clears to one empty line).
  - No earlier note → one empty line, no icon.
- **Footer:** meta at the footer's start `رقم {n}` (the number it will get, Plex `<bdi>`); Cancel; primary **«إصدار سند تسليم»**. First note ever: `رقم 1 · تغيير` → **First number** field («الرقم الأول», integer ≥ 1); after the first note is issued, no Change.
- **Issued** → the document page opens with MUT-1584's just-issued ring on Send. No toast.

### 2.4 Drawer states (C + switch)
| State | Shows |
|---|---|
| S1 / S4 | delivery-note chip among the chips; no More types |
| S2 | More types chip last; delivery note behind it |
| S3 / S5 | neither |
| suggested (last to this customer was a note) | chip preselected + `suggested` icon; lines prefilled + icon |
| no address on the customer | Address empty, no error; Issue allowed |
| quantity 0 / empty | field error «أدخِل كمية أكبر من صفر.» on that line; Issue stays enabled and focuses the first error |
| switch turned off while the drawer is open (another tab) | the next rules read drops the chip; if the note was selected, selection moves to `defaultType` and the delivery fields go (no banner); if Issue was already pressed, the server's refusal → banner |
| refused (type not offered, server error) | rose banner at the top of the body: «لم يصدر سند التسليم. لم يتغيّر شيء.» + **إعادة المحاولة**. Never a toast |
| offline | shell offline bar; Issue disabled; fields stay editable |
| staff without issuing, accountant | no Issue entry (MUT-2132) |

### 2.5 Document page (`IssuedDocuments.tsx`, MUT-1584 B)
- Rail: back, h1 «سند تسليم» + `200-0007` (Plex `<bdi>`), status line `16 كانون الأول · 05:40` (date · exit time, Levantine month, 24-hour), facts: Customer, Address, **Quantities** (per unit, `12 رأس · 486.5 كغم`; never money unless prices were added, then the total without VAT as a fact «المجموع»).
- **No Next step** (no server step until MUT-2173). **Linked documents hidden** (chain < 2).
- Bar: Actions + main. Main = **Send** until sent, then **Download**.
- Actions: Send, Download, **Issue a similar document** («إصدار مستند مشابه», opens the drawer as a new note with this note's customer and lines, today's date and exit time; **hidden when the switch is off**, S3/S5), divider, **Cancel delivery note** («إلغاء سند التسليم», danger ink, existing cancel confirm).
- Cancelled: neutral `Badge` «ملغى» in the status line, PDF stamp, bar Download only.
- Accountant / read-only: Actions = Download; desk breadcrumb.
- PDF: as `ux.md` §4.3 (title, «ليست فاتورة ضريبية» bordered line, original/copy mark, customer + address, date + exit time, lines, total only with prices, **Issuer's signature** with the profile's signature image when set, **Received by**).

### 2.6 Lists
- **Income › Documents:** the filter chip row (All · Invoices · Receipts · **Delivery notes** «سندات التسليم») appears only when the business has issued at least one note (independent of the switch: old notes stay findable). Note rows: number, customer, date, and the quantity summary in the amount column, `--muted`, never in the total line. Cancelled: struck title + «ملغى».
- **Search:** «تعودة» finds delivery notes (alias).
- **To issue / Owed / Home / Glance / reports / VAT:** never a note.

### 2.7 Client page › Documents: the month line
- One plain line above the rows, `--text-label` `--muted`: «هذا الشهر: 12 سند تسليم · 64 رأس · 2,140 كغم».
- Counts this calendar month's non-cancelled notes to this customer (profile's time zone). Quantities summed **per unit as typed** (exact text match after trimming), most-used unit first, at most 3 units; never mixed, never money.
- Hidden when the customer has no note this month. Numbers Plex in `<bdi>`.

---

## 3. Phone (mutaba3a-flutter): iPhone 16, SE 375×667, iPad

### 3.1 Settings: Document types
- **Where:** Profile › Invoicing (`InvoicingSectionScreen` → `InvoicingSetupScreen`, `lib/presentation/screens/settings/invoicing/invoicing_setup_screen.dart`). New `document_types_section.dart` beside `issues_elsewhere_section.dart`, passed in the same `top:` slot **under** `IssuesElsewhereSection` (a `Column` of both), for `_workspace` and `_Intro`.
- **Component:** `ProfileFieldGroup(label: l10n.documentTypesSection)` with one `SwitchListTile` per row (`contentPadding: EdgeInsets.zero`, title `l10n.documentTypesDeliveryNotes`), no info button, no subtitle. Key `ValueKey('document-types-DELIVERY_NOTE')`.
- **Owner only (existing phone pattern):** shown only when `showsIssuesElsewhere(profile)` holds (business, `ownsItsRecords`) and not while issuing elsewhere, not on a firm (`FirmInvoicingScreen` has none), and `documentTypeSettings` is non-empty. Others don't see the group (the phone's existing rule; the portal shows it inert).
- **Saving:** `_pending` value while saving, `onChanged: null` while busy; on failure the stored value returns and the error line uses the existing «تعذّر الحفظ. حاول مجددًا.» text (new key `documentTypesSaveFailed`). Success invalidates the issuing-rules provider.
- **Large text:** the tile wraps its title; never truncated.

### 3.2 Issue screen (`issue_document_screen.dart`, `issue_cards.dart`)
- **Type card:** the delivery-note chip per `offer`; **More types** chip (`l10n.issueMoreTypes`) for `MORE`, which reveals its chips in place (`toggle` cross-fade, `reduceMotionFade`), none selected. At `textScaler ≥ 1.6` the chips are radios (MUT-2132); More types becomes a plain row below the radios.
- **Cards with a delivery note:** Customer → Type → **Lines** → **Delivery** (Address, Date, Exit time) → pinned **«إصدار سند تسليم»** (`ProfileActionBar`, ≥ 52 pt, banner slot above it). Payment card and VAT not shown.
- **Lines card:** each line Description, then Quantity (decimal keypad, `TextInputType.numberWithOptions(decimal: true)`) + Unit (field with a suggestion menu of recent units, `MenuAnchor` under the field) on one row; Add prices / Remove prices as a `TextButton` under the lines.
  - Prefill as the portal; the card heading carries the `suggested` icon (16 pt) and long-press tooltip «من آخر سند تسليم». A tap into a prefilled quantity selects all of it.
- **Exit time:** `showTimePicker` with `alwaysUse24HourFormat: true` (`MediaQuery` override), prefilled with the time the screen opened.
- **SE 375×667:** the Delivery card collapses to one line `16 كانون الأول · 05:40 · تغيير` so the lines sit above the fold; Issue stays pinned. At AX sizes the Delivery card is expanded (each field its own row).
- **States:** as the portal's §2.4 (banner above Issue for refusals; offline: Issue disabled, draft kept).

### 3.3 Document screen (`issued_document_screen.dart`, layout B)
- As the portal §2.5. Bar: Actions (`OutlinedButton`) + main `FilledButton`: **Send**, then **Share** after it has gone out. No Next step, no Linked documents. Actions popup: Send, Share, Download, Issue a similar document (hidden when the switch is off), divider, Cancel delivery note in the error role.

### 3.4 Lists and customer page
- Income › Documents filter chip «سندات التسليم» (only when any exist); rows show quantities in the amount slot (`MText.label` mono, `onSurfaceVariant`), never in totals.
- Customer page › Documents: the month line above the rows (`MText.caption`), same rule as §2.7.

### 3.5 iPad
- Issue screen in the 560 pt `ProfileColumn`; the Lines card keeps Quantity + Unit on the Description's row when it fits. Settings group in the same column. Portrait and landscape recorded for QA.

---

## 4. Copy deck (final draft; ar first; Arabic through `arabic-copy-pass`, English `/slopmonster`; on the Review Desk)

Portal keys `hosted.deliveryNote.*` and `hosted.documentTypes.*`; phone ARB names in the last column. «سند تسليم» = draft name (§ top).

| Portal key | ar | en | he | Phone ARB |
|---|---|---|---|---|
| `hosted.documentTypes.section` | أنواع المستندات | Document types | סוגי מסמכים | `documentTypesSection` |
| `hosted.documentTypes.deliveryNotes` | سندات التسليم | Delivery notes | תעודות משלוח | `documentTypesDeliveryNotes` |
| `hosted.documentTypes.failed` | تعذّر الحفظ. حاول مجددًا. | Couldn't save. Try again. | השמירה נכשלה. נסו שוב. | `documentTypesSaveFailed` |
| `hosted.deliveryNote.type` | سند تسليم | Delivery note | תעודת משלוח | `deliveryNoteType` |
| `hosted.deliveryNote.typePlural` (filter chip) | سندات التسليم | Delivery notes | תעודות משלוח | `deliveryNoteTypePlural` |
| `hosted.deliveryNote.moreTypes` | أنواع أخرى | More types | סוגים נוספים | `issueMoreTypes` |
| `hosted.deliveryNote.issue` | إصدار سند تسليم | Issue delivery note | הפקת תעודת משלוח | `deliveryNoteIssue` |
| `hosted.deliveryNote.address` | العنوان | Address | כתובת | `deliveryNoteAddress` |
| `hosted.deliveryNote.date` | التاريخ | Date | תאריך | `deliveryNoteDate` |
| `hosted.deliveryNote.exitTime` | ساعة الخروج | Exit time | שעת יציאה | `deliveryNoteExitTime` |
| `hosted.deliveryNote.delivery` (phone card title) | التسليم | Delivery | משלוח | `deliveryNoteDeliveryCard` |
| `hosted.deliveryNote.description` | الوصف | Description | תיאור | `deliveryNoteDescription` |
| `hosted.deliveryNote.quantity` | الكمية | Quantity | כמות | `deliveryNoteQuantity` |
| `hosted.deliveryNote.unit` | الوحدة | Unit | יחידה | `deliveryNoteUnit` |
| `hosted.deliveryNote.unitDefault` | وحدة | unit | יח׳ | `deliveryNoteUnitDefault` |
| `hosted.deliveryNote.unitHead` | رأس | head | ראש | `deliveryNoteUnitHead` |
| `hosted.deliveryNote.unitKg` | كغم | kg | ק״ג | `deliveryNoteUnitKg` |
| `hosted.deliveryNote.addPrices` | إضافة الأسعار | Add prices | הוספת מחירים | `deliveryNoteAddPrices` |
| `hosted.deliveryNote.removePrices` | إزالة الأسعار | Remove prices | הסרת מחירים | `deliveryNoteRemovePrices` |
| `hosted.deliveryNote.fromLast` (why-icon tooltip) | من آخر سند تسليم | From the last delivery note | מתעודת המשלוח האחרונה | `deliveryNoteFromLast` |
| `hosted.deliveryNote.numberMeta` | رقم {n} | No. {n} | מס׳ {n} | `deliveryNoteNumberMeta` |
| `hosted.deliveryNote.firstNumber` | الرقم الأول | First number | מספר ראשון | `deliveryNoteFirstNumber` |
| `hosted.deliveryNote.quantities` (fact label) | الكميات | Quantities | כמויות | `deliveryNoteQuantities` |
| `hosted.deliveryNote.notTaxInvoice` (PDF) | ليست فاتورة ضريبية | Not a tax invoice | אינה חשבונית מס | n/a (server PDF) |
| `hosted.deliveryNote.issuerSignature` (PDF) | توقيع المُصدِر | Issuer's signature | חתימת המנפיק | n/a |
| `hosted.deliveryNote.receivedBy` (PDF) | توقيع المستلم | Received by | חתימת המקבל | n/a |
| `hosted.deliveryNote.cancel` | إلغاء سند التسليم | Cancel delivery note | ביטול תעודת המשלוח | `deliveryNoteCancel` |
| `hosted.deliveryNote.refused` | لم يصدر سند التسليم. لم يتغيّر شيء. | The delivery note wasn't issued. Nothing changed. | תעודת המשלוח לא הופקה. שום דבר לא השתנה. | `deliveryNoteRefused` |
| `hosted.deliveryNote.monthLine` | هذا الشهر: {notes} · {quantities} | This month: {notes} · {quantities} | החודש: {notes} · {quantities} | `deliveryNoteMonthLine` |
| `hosted.deliveryNote.notesCount` (ICU plural) | `{n, plural, one {سند تسليم واحد} two {سندا تسليم} few {# سندات تسليم} many {# سند تسليم} other {# سند تسليم}}` | `{n, plural, one {# note} other {# notes}}` | `{n, plural, one {תעודה אחת} other {# תעודות}}` | `deliveryNoteNotesCount` |

Reused, no new key: Send «إرسال», Download «تنزيل», Share «مشاركة», Actions «الإجراءات», Issue a similar document «إصدار مستند مشابه», Cancelled «ملغى», Original «الأصل», Copy «نسخة», Try again «إعادة المحاولة», Change «تغيير», the quantity error «أدخِل كمية أكبر من صفر.», the Last for this customer tooltip (MUT-2132).

Removed from `ux.md`'s deck: `deliverGoods`, `deliverAgain`. Units in summaries are shown as typed after the number (`12 رأس`, he `12 ראש`): a unit label, no plural agreement (for the Arabic pass to confirm the tabular shorthand). Western digits, Levantine months, 24-hour times, no explainer lines.

---

## 5. Glossary rows to add or change (`docs/i18n/glossary.md`, same change as the strings)

| id | en | ar | he | change |
|---|---|---|---|---|
| delivery-note | Delivery note | **سند تسليم (draft; open decision vs شهادة إرسال)** | תעודת משלוח | change the ar cell only after Basel's pick; note: plural سندات التسليم / Delivery notes / תעודות משלוח; code 200; search alias «تعودة»; issued by MTB3A from MUT-2133 |
| document-types | Document types | أنواع المستندات | סוגי מסמכים | new; the settings group of switchable types |
| more-types | More types | أنواع أخرى | סוגים נוספים | new; not the ✦ "More" (المزيد) |
| quantity | Quantity | الكمية | כמות | new row (string exists) |
| unit | Unit | الوحدة | יחידה | new; unit of measure; default label وحدة / unit / יח׳ |
| unit-head | head | رأس | ראש | new; livestock count |
| unit-kg | kg | كغم | ק״ג | new |
| exit-time | Exit time | ساعة الخروج | שעת יציאה | new; Addendum 12 |
| not-tax-invoice | Not a tax invoice | ليست فاتورة ضريبية | אינה חשבונית מס | new; PDF |
| issuer-signature | Issuer's signature | توقيع المُصدِر | חתימת המנפיק | new; PDF |
| received-by | Received by | توقيع المستلم | חתימת המקבל | new; PDF |
| add-prices / remove-prices | Add prices / Remove prices | إضافة الأسعار / إزالة الأسعار | הוספת מחירים / הסרת מחירים | new |

`npm run i18n:glossary` must pass with the new keys.

---

## 6. /apple-design pass (each finding names its principle)

- **F1 · Response (§1).** Chips, More types and the settings switch react on press (portal `press`, phone `pressScale` 0.96). The switch shows the asked value at once while saving (optimistic), and returns only on failure.
- **F2 · Interruptibility (§3).** The body reshape and the More types reveal are opacity cross-fades; typing and tapping are accepted mid-fade. A late suggestion never moves a chip under a pressed pointer (MUT-2132 F1).
- **F3 · Spatial consistency (§7).** More types turns into its chips **where it was**; nothing slides in from elsewhere. Unit suggestions open under their field and close into it. Prefilled lines appear in the lines' own place, not as a separate "copy from last" block.
- **F4 · Agency (§16.2).** The person decides: the switch overrides the inference permanently; a revealed chip is not auto-selected; prefilled quantities are selected on focus so the 50th delivery is "check, retype, issue", and nothing is issued without pressing Issue. Turning the switch off never deletes or hides an issued note (records stay readable).
- **F5 · Simplicity (§16.6) and Purpose (§16.1).** One switch row, no explainer, no "automatic" badge: the person needs only on/off. More types appears only when something is behind it. No money UI on a note unless Add prices. The month line is one plain line, quantities only.
- **F6 · Familiarity (§16.4).** Settings uses the same `RowSwitch` / `SwitchListTile` as «I issue my invoices in another program» one row above. The time picker is the platform's, forced 24-hour; quantity uses the decimal keypad. The PDF looks like the paper note the butcher already signs.
- **F7 · Feedback, four kinds (§16).** Status: the month line, the footer's number. Completion: the just-issued ring (no toast). Warning: none new. Error: inline quantity error; the banner for a refusal; the switch's failure line in place.
- **F8 · Grouping & mapping (§16).** "Document types" sits in Invoicing next to the issuing choices it changes; the switch label is the plural type name, the same words as the filter chip.
- **F9 · Flexibility (§16.5).** At AX sizes chips become radios and More types a row; SE collapses the Delivery card to one line; lines become one card per line at `textScaler ≥ 1.6` (Description, then Quantity + Unit).
- **F10 · Reduced motion (§14).** Reshape, reveal and the just-issued ring become instant (portal) or `reduceMotionFade` (phone).
- **F11 · Craft (§16.7).** Numbers, quantities, exit times in Plex; `<bdi>`/`TextDirection` spans so `200-0007` and `486.5 كغم` never reorder in RTL.

---

## 7. Accessibility

- Settings switch: `role="switch"` + `aria-checked` (portal), `SwitchListTile` semantics (phone); inert for non-owners on the portal (`aria-disabled`, still focusable and read).
- More types: a `button` outside the chip radiogroup; after reveal, focus moves to the first revealed chip and the screen reader hears its name ("Delivery note, radio button, not selected"). Phone: `Semantics(button: true)`, then focus the first revealed chip (`FocusNode.requestFocus`).
- Quantity fields' names include the line: "Quantity, Awassi sheep" / «الكمية، خراف عواسي». Unit: `role="combobox"` with `aria-expanded`, `aria-controls` → listbox; phone `MenuAnchor` items are buttons.
- Exit time label "Exit time" and value read as "05:40" (24-hour), not "5:40 AM".
- Prefill icon is `aria-hidden`; the Lines heading's name says "from the last delivery note".
- Month line is plain text (not a live region). The PDF's "Not a tax invoice" is real text.
- Contrast: only semantic tokens/roles; the muted quantity column and month line pass AA in light and dark.
- Hit targets ≥ 44 px (portal) / ≥ 48 pt (phone), pinned Issue ≥ 52 pt.

---

## 8. Analytics (ship with the tickets; contract bump in `docs/analytics/events.json`, next minor after 2.182.0, phone sha fixture re-synced)

**Pick: `document_types_setting_changed`** (general, matching the server's general per-profile setting), **not** `delivery_notes_setting_changed` and not `ux.md`'s `delivery_note_turned_on`.

| Event | Props | When |
|---|---|---|
| `document_types_setting_changed` | `doc_type` (`delivery_note`), `on` (bool), `was_source` (`inferred`\|`person`) | the owner's switch save succeeds (not on failure) |
| `issue_more_types_opened` | `from` (MUT-2132 `IssueFrom`) | More types tapped |
| `document_issued` (existing) | adds for a note: `doc_type: delivery_note`, `prices_shown` (bool), `lines_prefilled` (bool), `lines_edited` (bool: any prefilled line changed), `lines_count` (int), `units_kind` (`seeded`\|`custom`\|`mixed`, never the typed text), `type_offer` (`chip`\|`more`), plus MUT-2132's `type_source`, `type_kept`, `suggested_type`, `buyer_step` | issue succeeds |
| `document_cancelled` (existing, if present) | `doc_type: delivery_note` | |

Typed unit text, descriptions and addresses are never sent. `surface` comes from the emitter.

---

## 9. Icons (our set only; RULES §4)

| Icon | Portal set | Phone set | Use |
|---|---|---|---|
| `suggested` (+ `-rtl`) | present | present | selected chip why-icon; Lines heading prefill mark |
| `issue-document` | present | present | MUT-2132 entries (unchanged) |
| **`delivery-note`** | **missing** | **missing** | document-type icon for note rows in lists and Linked documents (when row icons ship), the document page facts if type icons appear there. **Order through the moments pass.** Until it lands: slot left out, rows text-only; handoff "needs delivery-note icon". |

Nothing else C needs: chips, More types, Add prices and the settings switch are text; date/time fields use what the existing date fields use (`calendar` where present), no clock icon is introduced. Dropped with B: `deliver-goods`, `minus`.

---

## 10. Haptic candidates (for the moments pass; phone only)

| Moment | Candidate | Note |
|---|---|---|
| Tapping the delivery-note chip | selection tick | MUT-2132's chip tick, same frame; not new |
| More types reveals its chips | none | a reveal, not a commit (Utility) |
| Document types switch flips | selection tick on the frame the thumb moves | only if the app's other switches do; otherwise none (consistency) |
| Delivery note issued | success notification | reuse MUT-1584's just-issued haptic; never doubled |
| Exit time picked | none (platform picker's own) | |
| Refusal banner appears | error notification | only if the app's banner already has one |
| Suggestion or prefill arrives | **none** | not caused by the person (Causality) |

Stills/motion: none new; the just-issued moment is MUT-1584's.

---

## 11. Acceptance criteria per ticket

### MUT-2171 (portal, mini-crm)
1. Profile settings › Invoicing (`/p/$profileId/profiles/$editId/invoicing`) shows a **Document types** group («أنواع المستندات») right after the «الفواتير» elsewhere group, with one `RowSwitch` **Delivery notes** («سندات التسليم») per `documentTypeSettings` row, no sub-line and no (i). Hidden when the `DELIVERY_NOTES` flag is off (no rows), when the business issues elsewhere, on a Malafat-managed firm, and on personal profiles.
2. The switch shows `enabled` from `/v1/issuing/rules`. Only the owner (`owned === true` and writable) can toggle it; for anyone else it is inert (`aria-disabled`, focusable, value readable).
3. Toggling shows the asked value while saving; on failure it returns to the server's value and shows «تعذّر الحفظ. حاول مجددًا.» in place; on success the issuing-rules query is invalidated and an open issue drawer follows without reload (test).
4. Issue drawer, by `offer`: `CHIP` → the «سند تسليم» chip is the last type chip, no More types; `MORE` → a **More types** («أنواع أخرى») button chip is last and, when tapped, is replaced in place by the delivery-note chip, unselected, with focus on it; `HIDDEN` → neither. With the customer skipped, neither shows. Fixtures for S1–S5 (§0) render the right case; the client holds no inference logic (a test feeds each `offer` directly).
5. More types is outside the radiogroup's arrow-key order and fires `issue_more_types_opened {from}`.
6. A customer whose last opening document was a delivery note gets the chip preselected with the `suggested` icon and tooltip «آخر مستند لهذا الزبون» (MUT-2151 source `LAST_TO_CLIENT`); after a chip tap, changing the customer keeps the tapped type.
7. With the delivery note selected, the body shows Address (prefilled from the customer, may be empty), Date (today), Exit time (prefilled with the opening time, always shown as 24-hour `HH:mm`), and lines Description · Quantity · Unit; payment, VAT, due date and allocation are absent. The reshape is an opacity cross-fade, instant under `prefers-reduced-motion`.
8. Quantity accepts > 0 with up to 3 decimals (Western digits); 0 or empty shows «أدخِل كمية أكبر من صفر.» on that line and Issue focuses the first error. Unit is a combobox listing recent units with «رأس» and «كغم» seeded; free text capped at 20 characters.
9. **Add prices** adds Price and Amount columns and a total with no VAT row; **Remove prices** removes them and clears their values.
10. Prefill: for a customer with an earlier non-cancelled note and untouched lines, the lines are that note's lines (with prices if it had them) and the Lines heading carries the `suggested` icon with tooltip «من آخر سند تسليم»; each prefilled quantity selects its whole value on focus. Switching type removes untouched prefilled lines; a customer with no earlier note gets one empty line and no icon.
11. Footer: `رقم {n}` meta; the first note ever shows `رقم 1 · تغيير` with a First number field (integer ≥ 1); afterwards no Change. Primary reads «إصدار سند تسليم».
12. A refused issue (type not offered, server error) shows the rose banner «لم يصدر سند التسليم. لم يتغيّر شيء.» with Try again at the top of the body; never a toast. Offline: Issue disabled, fields editable.
13. After issuing, the document page opens with the just-issued ring on Send; h1 «سند تسليم» + number; status line `date · exit time` (Levantine month, 24-hour); facts Customer, Address, Quantities per unit; no Next step; no Linked documents.
14. Actions: Send, Download, Issue a similar document (hidden when the switch is off), divider, Cancel delivery note in danger ink. Cancelled: neutral «ملغى» badge, bar Download only. Accountant/read-only: Download only.
15. Income › Documents shows the Delivery notes filter chip only when the business has issued a note (also when the switch is now off); note rows show the quantity summary, never money, never in totals; «تعودة» finds notes. Notes never appear in To issue, Owed, Home, Glance, reports or VAT (test).
16. Client page › Documents shows «هذا الشهر: {notes} · {quantities}» above the rows: non-cancelled notes this month, quantities per unit as typed (at most 3, most-used first), hidden with none.
17. ar/en/he strings from the copy deck, RTL correct (numbers and quantities in `<bdi>`), light and dark from semantic tokens; at 375 px no horizontal scroll and every control ≥ 44 px.
18. Events: `document_types_setting_changed {doc_type, on, was_source}` on a successful save; `issue_more_types_opened {from}`; `document_issued` with `doc_type: delivery_note`, `prices_shown`, `lines_prefilled`, `lines_edited`, `lines_count`, `units_kind`, `type_offer` and MUT-2132's props. No typed text is sent. Contract bumped in `docs/analytics/events.json`.
19. No `delivery-note` icon renders until it exists in `assets/icons/source/` (handoff "needs delivery-note icon"); no stand-in icon.
20. Glossary rows of §5 added (Arabic name cell stays as decided by Basel; draft «سند تسليم»); `npm run i18n:glossary` passes. Release-QA features and passing specs: settings switch (owner + inert), chip/More types/hidden, prefill, issue and document page, list + month line.

### MUT-2172 (phone, mutaba3a-flutter)
1. Profile › Invoicing shows a **Document types** group (`ProfileFieldGroup`, «أنواع المستندات») under the «الفواتير» group with one `SwitchListTile` «سندات التسليم» (key `document-types-DELIVERY_NOTE`), no subtitle, no info button; on the intro screen too.
2. The group shows only where `showsIssuesElsewhere(profile)` holds (business, owns its records), not while issuing elsewhere, not on a Malafat firm, and only when `documentTypeSettings` has rows (`DELIVERY_NOTES` on). Others don't see it.
3. Toggling shows the asked value while saving (switch disabled); on failure the stored value returns with «تعذّر الحفظ. حاول مجددًا.»; on success the issuing-rules provider is invalidated and the issue screen follows (widget test).
4. Type card by `offer`: `CHIP` → the delivery-note chip last; `MORE` → a More types chip that is replaced in place by the delivery-note chip, unselected, focus moved to it (`reduceMotionFade` under Reduce Motion); `HIDDEN` → neither; skipped customer → neither. At `textScaler ≥ 1.6`, radios with More types as a row below. Same `offer` → same result as the portal (parity fixture S1–S5).
5. Suggestion and keep-after-tap as MUT-2171 #6; the why-icon shows the source on long-press.
6. With the delivery note selected: cards Customer → Type → Lines → Delivery (Address, Date, Exit time) → pinned «إصدار سند تسليم» (≥ 52 pt); no Payment card, no VAT. Exit time opens the platform time picker in 24-hour even when the device uses 12-hour.
7. Lines: Description, then Quantity (decimal keypad, > 0, up to 3 decimals) + Unit (suggestion menu with recent units, «رأس» and «كغم» seeded, free text ≤ 20) on one row; Add prices / Remove prices as MUT-2171 #9. At `textScaler ≥ 1.6` each line is a card (Description, then Quantity + Unit).
8. Prefill as MUT-2171 #10, with the `suggested` icon on the Lines card heading (long-press «من آخر سند تسليم»); tapping a prefilled quantity selects all of it.
9. SE 375×667: the Delivery card is one line `date · exit time · تغيير` until tapped, the first line of Lines is above the fold, Issue pinned; at AX3 the Delivery card is expanded.
10. First note: `رقم 1 · تغيير` with First number; refusal → banner above Issue with Try again; offline → Issue disabled, draft kept.
11. Document screen: just-issued ring on Send; h1, `date · exit time`, Customer, Address, Quantities; no Next step, no Linked documents. Bar: Actions + Send, then Share after it has gone out. Actions popup: Send, Share, Download, Issue a similar document (hidden when the switch is off), divider, Cancel delivery note in the error role. Cancelled: neutral `MBadge` «ملغى».
12. Income › Documents: «سندات التسليم» filter chip only when notes exist; rows show quantities (mono, `onSurfaceVariant`), never money or totals. Customer page › Documents: the month line as MUT-2171 #16.
13. Notes never appear in To issue, Owed, Home totals, reports or VAT (test).
14. ar/en/he ARB strings from the copy deck; RTL with `TextDirection` spans for numbers and quantities; light/dark from `MColors`/`MColorsDark`; VoiceOver names "Quantity, {description}"; exit time read as 24-hour.
15. iPad: the issue screen and settings group in the 560 pt column; portrait and landscape recorded.
16. Events as MUT-2171 #18 (emitter sets the surface); the phone's analytics contract follows the mini-crm bump (its branch merges first).
17. No `delivery-note` icon until it is in the phone's `assets/icons/source/`; handoff says "needs delivery-note icon".
18. Haptics only as decided by the moments pass (§10); none on suggestion or prefill arrival.

---

## 12. Changes vs what Basel picked

| # | Change | What a person sees differently | Back to Basel? |
|---|---|---|---|
| R1 | The switch reads **on** for a business with no signal yet (S2), because More types still offers the note there; "off" always means gone everywhere | A new business that has issued nothing yet sees «سندات التسليم» on in settings | **No**, but worth one line when he reviews: it keeps the switch truthful (on = can issue) and keeps C's "More types otherwise". The alternative (off in S2 while More types still offers it) would show a switch that doesn't match the drawer. |
| R2 | A proven-services business (5+ documents, all service lines) is inferred **off** (S3): no More types for it | Such a business sees no More types chip; the switch reads off; one tap on it brings the chip | No: C already said such a business "never sees it"; the switch now gives it a way back. |
| R3 | A revealed chip behind More types is not auto-selected | One more tap after More types | No: agency; matches "the person chose it" (`type_source: chosen`). |
| R4 | Issue a similar document is hidden while the switch is off | On an old note, after turning notes off, that action is gone | No: follows "off = hidden". |
| R5 | Group label "Document types" («أنواع المستندات»), separate from «الفواتير» | A new small group in Invoicing | No: Basel asked for a document-types switch list. |
| R6 | Analytics: `document_types_setting_changed` replaces `delivery_note_turned_on`; `units_kind` instead of the typed units | none | No (technical). |
| R7 | All A/B-only parts dropped (Deliver goods, Deliver again, stepper, minus and deliver-goods icons) | none beyond his pick | No. |

**Nothing changes what Basel picked.** R1 is the only interpretation call; it follows from C + "switch to turn on/off the document".

---

## 13. Notes for the planner
- Server (MUT-2143): `documentTypeSettings` with `enabled`, `source`, `offer` (§1); the inference (S1–S3); refusal of a `HIDDEN` type; never suggest a `HIDDEN` type; a route or field for the customer's last note with lines. Names follow its merged OpenAPI; the clients adapt in one function.
- Contract bump after 2.182.0 may clash with other branches: the later merge rebases (as MUT-2151/2152 did).
- Tech debt to file if not done now: line `unit` on other document types (a 305 for 486.5 kg wants "kg" too).
- Open decision for Basel (Review Desk with the copy): the Arabic name «سند تسليم» vs «شهادة إرسال».

---

## Moments pass (epic-ops moments-designer, 2026-12-17)
Brief folder `~/Work/tools/epic-ops/state/claude-design/MUT-2133-delivery-note/` (one brief for both epics): D1 `delivery-note` (still), D2 `order` (still); no motion, no new art. Epic Inbox `design` item `mut-2133-1217195151`. Until both icons land, every row list that can hold them stays iconless (every row or none). Haptics are phone only and are in the plan comments of MUT-2172 and MUT-2179; portal none; sound none.
