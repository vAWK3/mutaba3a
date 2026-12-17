# MUT-2175 Linked papers: layout A, refined

ux-architect (epic-ops), after the pick, 2026-12-17. **This file wins over `ux.md`** where they differ. Reads with `ux.md` (IA, journey, research), `plan.md` (rules, tickets, technical notes), `wireframes.html` (A), `../mut-2132/ux.md` and `plan/mut-2132:.claude/designs/mut-2132/ux-refined.md` §1.9, §2.5 (the Linked documents list this extends), `DESIGN.md` (portal), `mutaba3a-flutter/mutaba3a/DESIGN.md` (phone), `docs/i18n/glossary.md`.

**Basel's pick** (2026-12-17 21:45): "for linked outside papers go with A".
**What A means here (the planner's reading, kept):**
- A **Link a document** row ends Linked documents on the issued document, the supplier bill and the expense. It opens a two-step pane (file, then kind). The primary button names the outcome (LP-5).
- **Link to…** on To review files is the second way in. It was the recommendation's addition, taken from B.
- C's matching **only ranks**: a "Matches" group in both pickers, with the kind preselected. There is no suggestion row on the target and nothing unprompted.
- The portal drop target on the section stays.

**Removed from `ux.md`:**
- C's suggestion row: the dashed row, «في للمراجعة», the ✕ Dismiss and LP-11.
- `linked.attachToPaymentShort`, `suggest.where`, `suggest.dismiss`.
- The events `paper_link_suggestion_shown` and `paper_link_suggestion_dismissed`.
- B's "the page only lists" (A's page has the Link row).
- B's "Link to…" on Documents library items (§4.3).

**Delivery note's Arabic:** «سند تسليم» replaces «شهادة إرسال ⚠» everywhere below. This is a **draft pending Basel's decision** (MUT-2133 delivery-note pick; it leans that way and is recommended). If he picks another word, only the glossary row and the kind strings change.

Arabic is a draft until approved on the Review Desk (`arabic-copy-pass`; English `/slopmonster`).

---

## 0. Words, icons, rules used below

**Rules** (plan.md, unchanged):
- A paper carries no money. It is never counted, never a VAT document, and never clears Needs receipt by itself. It is never a next step and never part of `chain[]`.
- Money links stay where they are: credit applications, bill payments and the issued-document chain.
- Nothing links without a person's tap.
- Unlinking returns the file to where it came from (To review or Documents), and offers Undo.

**Kinds** (chips, this order): Delivery note · Order · Tax invoice · Receipt · Credit note · Other. A paper with no number shows its kind alone. An `Other` with no number reads «مستند» / Document / מסמך.

**Icons (our set only):** see §8. Rows have no leading icons (§1.2 rule 5).

---

## 1. Linked documents, extended (both surfaces)

### 1.1 What the list holds

| Target | Rows, in this order | Current row |
|---|---|---|
| **Issued document** | `chain[]` (server order, MUT-2142/2156), then papers in link order | This document: inert, `aria-current` (unchanged §1.9) |
| **Supplier bill** | 1. The bill's own file(s). 2. The receipt filed on each payment's posted expense, by payment date. 3. Each applied supplier credit note. 4. Papers in link order. | The bill's own file, marked current. It **opens the file viewer** (refinement R1). With no file, there is no current row. |
| **Expense** | Applied supplier credit notes, then papers in link order | None. The expense's own receipts stay in their own block and are **not repeated** (R2). |

### 1.2 Row anatomy (extends MUT-2132 §1.9, no new parts)
1. **Title:** kind + number (number in Plex mono `<bdi>`). A paper uploading or not yet read shows «صورة · 07:40» / «PDF · 07:40» (phone `receiptsTitlePhoto` pattern).
2. **Second line** (`--text-label`, `--muted` / `MText.caption`):
   - money rows: date · amount (unchanged);
   - paper rows: **date · file type** («PDF» or «صورة»), never an amount (LP-4);
   - a paper without a date shows the file type alone.
3. **Trailing:** the mirrored chevron. Uploading and reading rows show progress or the loader there instead (§3).
4. **Tap:**
   - money rows open as today: the chain document, the bill payment's receipt in the viewer, the credit note's file in the viewer;
   - paper rows open the **paper viewer** (§2.4).
5. **Leading icons:** a list renders leading icons only when **every** row in it has an icon. Until `delivery-note` and `order` exist, no list that can hold papers shows icons. This keeps rows aligned; there is no empty placeholder box.

### 1.3 Visibility (replaces MUT-2142/2156's "hidden when chain < 2" when `linked_papers` is on)

| Can write | Rows other than current | Shows |
|---|---|---|
| yes | 0 | **The Link a document row alone, no heading**, where the list would be (LP-2) |
| yes | ≥ 1 | Heading + rows + Link a document as the last row |
| no (accountant, staff without rights, locked plan, plan read-only) | 0 | Nothing |
| no | ≥ 1 | Heading + rows, no Link row |
| flag off | any | Exactly MUT-2142/2156 behaviour |

At most 50 rows (server limit, papers included). No paging.

### 1.4 Placement

| | Issued document | Supplier bill | Expense |
|---|---|---|---|
| **Portal** | Rail after Next step (≥ 760 px); after the PDF below 760 (unchanged) | `BillDrawer` details: **replaces** today's "Receipt" section (`hosted.bills.detail.receipt`), after Payments and Credits | `ExpenseDrawer` edit mode: after the `ReceiptUploader` block and the Credits section, before the footer |
| **Phone** | `issued_document_screen.dart`, under the PDF after Next step (MUT-2156's `linked_documents_group.dart`) | The bill's sheets: **Record payment sheet** (`bill_payment_sheet.dart`, after the credit section) and the **posted-bill sheet** (`showPostedBill`). The phone has no bill page (R8). | The expense's edit form sheet (`expense_form_sheet.dart`), after the receipt row (`entry_receipts.dart`) |
| **iPad** | Same 560 pt column | Beside the list, where `bill_credit_section.dart` sits | Same |

---

## 2. Flows

### 2.1 Link from the target (A)

1. **Linked documents › Link a document.**
   - Portal: `RowButton tone="action"` (the last row; alone, with no heading, when empty).
   - Phone: the last row of the grouped list, `primary` text, no chevron.
2. **Choose the file.**
   - **Portal:** a **pane swap** inside the drawer (no drawer on a drawer), 150 ms opacity cross-fade.
     - Bill: `?billPane=link`, a new `BILL_PANES` value.
     - Expense: `?expensePane=link`, a new search param.
     - Document panel (`hp-drawer-document`): the pane replaces the panel body.
     - Document deep-link page (`/documents/issued/$id`): a `Drawer`.
     - Back returns to the list with focus on the Link row.
   - **Phone:** a **picker sheet** (MUT-342) over the current screen or sheet. The precedent is `attach_expense_sheet.dart` over the review sheet. It rises from the row and goes back to it.
   - Three sources, in this order:
     1. **Upload:**
        - Portal: «رفع ملف» opens the file chooser. The pane body is also a drop strip (Choose files stays on a phone browser).
        - Phone: today's three, Scan · Photo · File or PDF, in the To attach order, with their existing strings.
     2. **From To review** · count: waiting files, newest first, each with the reader's kind + number when read.
        - A **Matches** group (يطابق) is pinned on top for files whose supplier or customer **and** number or amount match this target (shared matcher, `server/src/matching/document-match.ts`). It is hidden when empty.
        - No To review files: the source row reads its label with «0» and is inert.
     3. **From Documents:** the profile's stored files (receipts library and outside papers), search on top, newest first.
        - It never lists documents MTB3A issued: those link through the chain.
        - A file already linked **to this target** shows disabled with the trailing «مرتبط». A file linked elsewhere is allowed, with no warning.
3. **Kind and details** (portal: the same pane, next state; phone: the same sheet pushes its second page, `FormSheetFrame`):
   - Preview on top (an image or the PDF's first page, 160 px / 160 pt high, `object-fit: contain`).
   - **Kind:** chips (`SegmentedControl layout="chips"`, `role="radiogroup"`; phone wrapping `ChoiceChip`s, radios at `textScaler ≥ 1.6`).
     - The reader's kind is preselected when it read one, or when the file came from Matches. Otherwise nothing is selected and the primary stays disabled until a kind is chosen.
     - If the reader's kind arrives after the person tapped a chip, the tap wins (only-if-untouched).
   - **Number** and **Date:** optional, filled by the reader with the ✓ read marker (MUT-537 review rows).
   - **Payment** (only when the outcome is "Attach to the payment" and the bill has **more than one** payment that needs a receipt): a radio group, one row per payment («14 كانون الأول · ₪ 15,000»). The one matching the read amount or date is chosen; otherwise the newest (R5).
   - **Primary button** (LP-5). It names the outcome and re-labels live as the kind changes:

     | Target | Kind | Primary | What it does |
     |---|---|---|---|
     | any | Delivery note, Order, Other; or any kind on an issued document | **Link** («ربط») | Makes the paper link |
     | Expense that needs a receipt | Receipt or Tax invoice | **Attach as receipt** («إرفاق كإيصال») | Today's filing onto this expense; clears Needs receipt |
     | Expense that already has a receipt | Receipt or Tax invoice | **Link** | Paper link (kind kept) |
     | Bill with a payment that needs a receipt | Receipt or Tax invoice | **Attach to the {date} payment** («إرفاق بدفعة {date}») | Files it on that payment's posted expense |
     | Bill with none waiting | Receipt or Tax invoice | **Link** | Paper link |
     | Bill (open, supplier credits on) | Credit note | **Apply to this bill** («خصم من هذه الفاتورة») | Files the credit note as a supplier credit (MUT-1800), then swaps to today's `BillCreditPane` with it chosen. Phone: `ApplyCreditBlock` in place. |
     | Expense (supplier credits on) | Credit note | **Apply to this expense** («خصم من هذا المصروف») | The same, through the expense credit route (`target: expense`, MUT-1809). Portal: `BillCreditPane`'s body generalised to `target: bill \| expense` (R6). |
     | Bill paid or closed, or credits off | Credit note | **Link** | Paper link |

   - Secondary: Back (portal pane header ‹; phone sheet header back). The ✕ closes the whole flow.
4. **Done:**
   - The pane swaps back, or the sheet returns to its row.
   - The new row is in place, tinted once (`.row-flash`; phone the same `primaryContainer` tint, 600 ms). **No toast:** the row is the feedback (DESIGN.md "After a save").
   - Attach outcomes: the receipt shows as its money row and the Needs receipt chip clears as today.
   - Apply outcomes: today's "credit recorded" line and toast with Undo (MUT-1809), unchanged.
5. **Leaving early:** with an Upload source, the person may press Link before the upload lands.
   - The pane closes and the row shows «جارٍ الرفع…» with progress. The server makes the link when the upload completes (plan note N1).
   - The redirect outcomes (attach, apply) wait for the upload: the primary is busy until the upload lands.

### 2.2 Portal drop target (kept from A)
- Dragging files over the Linked documents section, or over the Link row when the list is empty, outlines it: 2 px dashed `--accent`, `--radius`, with «أفلت للربط» / "Drop to link" / "שחררו לקישור" centred. The outline goes on `dragleave` or on drop.
- **One file:** the pane opens on step 3 with that file. The upload starts at once.
- **Several files:** step 3 for each in turn, with «1 من 3» / "1 of 3" / "1 מתוך 3" in the pane header (R7). ✕ stops; files already linked stay linked.
- The section only accepts a drop when the Link row would show (can write, online, flag on). Otherwise there is no outline and the browser default is prevented.
- Keyboard and screen-reader users reach the same thing through the Link row; the drop target is never the only way.

### 2.3 Link to… from To review (B's entry, kept)
1. **Where:**
   - **Portal:** the receipt review page (`/expenses/receipts/$receiptId`, `ReceiptReview.tsx`), in the actions menu next to Move (`ReceiptRefileMenu`), and the To review row's menu in Expenses › Receipts (`ReceiptsTable`).
   - **Phone:** the receipt viewer's menu for a To review receipt (`receipt_viewer_screen.dart`), and the review sheet's secondary actions.
   - It is not on Home's To review group: that lane stays one-tap Confirm (calm).
2. **Target search:**
   - Portal: a `Drawer` titled «ربط بـ…» (the review page is a page, so one drawer is allowed). Phone: a picker sheet with search, like `attach_expense_sheet.dart`.
   - Search field «ابحث باسم أو رقم أو مبلغ», focused on open (portal) and not auto-focused (phone, so the keyboard doesn't cover Matches). It filters as the person types, with a 150 ms debounce.
   - **Matches** first (the same matcher, ±30 days), then **Supplier bills**, **Expenses**, **Issued documents**, each newest first, 20 per group with «عرض المزيد».
   - Each result: kind + number (bills: «فاتورة مورّد 4410»; expenses: the title or vendor), second line: name · date · amount.
   - No results: «لا نتائج» in `--muted`, nothing else.
3. **Choosing a target** goes to **step 3 of §2.1** with that target's button rules (the same component).
4. **Done:**
   - Portal: `SavedNotice` «رُبط بـ{type} {number} · عرض». Show opens the target with the new row tinted.
   - Phone: a SnackBar with the same text and Show (`actionSnackBarPersists`).
   - The file leaves To review. The review page moves to the next waiting file, as Move does today.

### 2.4 Paper viewer and Unlink
- **Opening a paper row:**
  - Portal: a pane swap in the drawer (`?billPane=paper&paper=<id>`, `?expensePane=paper&paper=<id>`; on the document page, a pane in the panel or a `Drawer`).
  - Phone: `openReceiptViewer` in paper mode.
- **Contents:** title kind + number; `ReceiptPreview` (image Fit / Actual size, or the PDF); facts (Date, file type); Download.
  - A file the server serves download-only shows its name + Download, no preview (plan note N2).
- **Unlink** («إزالة الربط»):
  - Portal: a secondary text button at the pane footer's start.
  - Phone: an item in the viewer's ⋯ menu.
  - No confirm dialog (LP-6).
- **After Unlink:** the viewer closes, the row leaves the list (height collapses 200 ms; reduced motion: instant), and the toast says «أُزيل الربط · تراجع».
  - Portal: `Toast` with `action`, `motion="undo"`, `drain`, 6 s.
  - Phone: a SnackBar with Undo, `actionSnackBarPersists`.
- **Undo** puts the row back in its old place with one tint.
- **The file is never deleted.** It returns to where it came from: To review if it came from there; otherwise Documents (LP-7).
- **Money rows have no Unlink.** They are undone where they were made: Reverse a payment, Remove a credit application.
- There is no editing of a paper's kind, number or date in v1: Unlink and link again (R10).

### 2.5 Edges

| Case | What happens |
|---|---|
| Same file already on this target | Disabled in both pickers with «مرتبط» |
| One delivery note for two bills | Allowed, no warning |
| Target cancelled (issued) | List shows; Link allowed |
| Bill deleted | Its papers return to Documents (server); nothing to show |
| Another profile's files | Never offered (pickers are per profile) |
| Offline | Link row, the drop target and Unlink are disabled (`aria-disabled`, focusable; portal offline banner / phone offline bar says why). The list reads from cache. A phone scan made offline still queues to To review as today. |
| Upload fails | Row «لم يُرفع» in `--error` / `error` ink; the whole row is Try again; Remove in the row's menu (portal) / swipe-to-end Remove (phone) |
| Link refused (server) | Banner slot at the top of the pane/sheet: «تعذّر الربط. حاول مرة أخرى.» The pane stays with the choice kept; no row is added. |
| Reader fails or is off | Kind unselected, number and date empty; the person picks a kind; the primary works |
| Signed-out portal | Same UI over the local routes (`src/hosted/local/`) |
| Accountant / read-only | List only; viewer without Unlink; no Link to… in To review |

---

## 3. State inventory

| Place | State | Portal | Phone |
|---|---|---|---|
| **Linked documents** | Loading | Hidden until read (no skeleton for the list) | Hidden until read (bloom loader is the only loader) |
| | Empty, can write | Link row alone, no heading | Same |
| | Empty, read-only | Nothing | Nothing |
| | Rows | Heading, rows (§1.1), Link row last | Same |
| | Paper uploading | Row: kind if chosen else «صورة · 07:40», «جارٍ الرفع…», 4 px `hp-progress` under the row text | Same text, bloom loader in the trailing slot |
| | Paper reading | «جارٍ القراءة…» in `--accent` | «جارٍ القراءة…» in `primary`, loader trailing |
| | Read | Title becomes kind + number, one `row-flash`; polite live region "Delivery note 5534" | Same tint; `SemanticsService.announce` |
| | Upload failed | «لم يُرفع», row = Try again | Same |
| | Drag over (portal) | Dashed outline + «أفلت للربط» | n/a |
| | Unlinked | Row gone; toast with Undo | Row gone; SnackBar with Undo |
| | Offline | Link row disabled; list from cache | Same |
| | Error loading | Section hidden; the page works (as MUT-2142) | Same |
| **Link pane / sheet** | File step | Upload / From To review · n / From Documents; Matches pinned when any | Same |
| | File step, list loading | Skeleton rows of final size (portal) | Bloom loader after `loaderDelay` |
| | Kind step | Preview, kind chips, number, date, [payment], primary per LP-5 | Same |
| | Kind step, preview loading | Preview box at final size, `--surface-2` | Same box, loader after delay |
| | Saving | Primary busy (`aria-busy`, label kept, spinner per DESIGN.md), never removed | Primary disabled + bloom loader inside |
| | Refused | Banner slot, choice kept | Same |
| | Several dropped files | «1 من 3» in the header | n/a |
| **Link to… picker** | Open | Search + Matches + groups | Same |
| | Searching | Results replace groups; no spinner under 300 ms | Same |
| | No results | «لا نتائج» | Same |
| | Done | `SavedNotice` · Show | SnackBar · Show |
| **Paper viewer** | Loaded | Preview, facts, Download, Unlink | Viewer, ⋯ › Unlink |
| | Download-only file | Name + Download, Unlink | Same |
| | Read-only | No Unlink | No Unlink item |

---

## 4. Copy deck (ar · en · he). Draft; Arabic via `arabic-copy-pass`, English `/slopmonster`

### 4.1 New strings

| Portal key (`hosted.linkedDocs.*`) | Phone ARB | ar | en | he |
|---|---|---|---|---|
| `add` | `linkedPaperAdd` | ربط مستند | Link a document | קישור מסמך |
| `linkTo` | `linkedPaperLinkTo` | ربط بـ… | Link to… | קישור ל… |
| `link` | `linkedPaperLink` | ربط | Link | קישור |
| `unlink` | `linkedPaperUnlink` | إزالة الربط | Unlink | הסרת הקישור |
| `unlinked` | `linkedPaperUnlinked` | أُزيل الربط | Unlinked | הקישור הוסר |
| `undo` | `linkedPaperUndo` | تراجع | Undo | ביטול פעולה |
| `linkedTo` (ICU `{type} {number}`) | `linkedPaperLinkedTo` | رُبط بـ{type} {number} | Linked to {type} {number} | קושר ל{type} {number} |
| `show` | `linkedPaperShow` | عرض | Show | הצגה |
| `source.upload` | (phone reuses the MUT-342 picker's Scan · Photo · File or PDF strings) | رفع ملف | Upload a file | העלאת קובץ |
| `source.toReview` (ICU `{count}`) | `linkedPaperFromToReview` | من «للمراجعة» · {count} | From To review · {count} | מ«לבדיקה» · {count} |
| `source.documents` | `linkedPaperFromDocuments` | من المستندات | From Documents | ממסמכים |
| `matches` | `linkedPaperMatches` | يطابق | Matches | תואם |
| `already` | `linkedPaperAlready` | مرتبط | Linked | מקושר |
| `kind` | `linkedPaperKind` | نوع المستند | Document type | סוג מסמך |
| `number` | `linkedPaperNumber` | الرقم | Number | מספר |
| `date` | `linkedPaperDate` | التاريخ | Date | תאריך |
| `payment` | `linkedPaperPayment` | الدفعة | Payment | תשלום |
| `attachAsReceipt` | `linkedPaperAttachAsReceipt` | إرفاق كإيصال | Attach as receipt | צירוף כקבלה |
| `attachToPayment` (ICU `{date}`) | `linkedPaperAttachToPayment` | إرفاق بدفعة {date} | Attach to the {date} payment | צירוף לתשלום מ־{date} |
| `applyToBill` | `linkedPaperApplyToBill` | خصم من هذه الفاتورة | Apply to this bill | קיזוז מהחשבונית הזו |
| `applyToExpense` | `linkedPaperApplyToExpense` | خصم من هذا المصروف | Apply to this expense | קיזוז מההוצאה הזו |
| `fileType.pdf` | `linkedPaperFilePdf` | PDF | PDF | PDF |
| `fileType.photo` | `linkedPaperFilePhoto` | صورة | Photo | תמונה |
| `uploadFailed` | `linkedPaperUploadFailed` | لم يُرفع | Didn't upload | לא הועלה |
| `linkFailed` | `linkedPaperLinkFailed` | تعذّر الربط. حاول مرة أخرى. | Couldn't link. Try again. | הקישור נכשל. נסו שוב. |
| `search` | `linkedPaperSearch` | ابحث باسم أو رقم أو مبلغ | Search by name, number or amount | חיפוש לפי שם, מספר או סכום |
| `noResults` | `linkedPaperNoResults` | لا نتائج | No results | אין תוצאות |
| `more` | `linkedPaperMore` | عرض المزيد | Show more | הצגת עוד |
| `groups.bills` | `linkedPaperGroupBills` | فواتير الموردين | Supplier bills | חשבוניות ספקים |
| `groups.expenses` | `linkedPaperGroupExpenses` | المصاريف | Expenses | הוצאות |
| `groups.issued` | `linkedPaperGroupIssued` | المستندات الصادرة | Issued documents | מסמכים שהופקו |
| `drop` (portal only) | | أفلت للربط | Drop to link | שחררו לקישור |
| `dropCount` (ICU `{n} {total}`, portal only) | | {n} من {total} | {n} of {total} | {n} מתוך {total} |
| `untitled` | `linkedPaperUntitled` | مستند | Document | מסמך |

### 4.2 Kinds

| Portal key | Phone ARB | ar | en | he |
|---|---|---|---|---|
| `hosted.receipts.kind.DELIVERY_NOTE` (new) | `linkedPaperKindDeliveryNote` | **سند تسليم** (pending Basel) | Delivery note | תעודת משלוח |
| `hosted.receipts.kind.ORDER` (new) | `linkedPaperKindOrder` | طلبية | Order | הזמנה |
| `hosted.receipts.kind.TAX_INVOICE` (exists) | `linkedPaperKindTaxInvoice` | فاتورة ضريبية | Tax invoice | חשבונית מס |
| `hosted.receipts.kind.RECEIPT` (exists) | `linkedPaperKindReceipt` | إيصال | Receipt | קבלה |
| `hosted.receipts.kind.CREDIT_NOTE` (exists) | `linkedPaperKindCreditNote` | إشعار دائن | Credit note | חשבונית מס זיכוי |
| `hosted.receipts.kind.OTHER` (exists) | `linkedPaperKindOther` | أخرى | Other | אחר |

### 4.3 Reused
- **Linked documents heading:** reuse the key MUT-2142 / MUT-2156 add (مستندات مرتبطة / Linked documents / מסמכים קשורים). Don't add a second key.
- **Portal:** `hosted.receipts.uploading`, `hosted.receipts.reading`, `hosted.states.unreachable.retry` (Try again), `hosted.receipts.preview.download`, `common.close`.
- **Phone:** `receiptsUploading`, `receiptsReading`, `receiptsTitlePhoto` (the «صورة · {time}» title), the MUT-342 picker's Scan / Photo / File or PDF.

**Copy notes.**
- There are no explainer lines anywhere. Not "Papers don't count as money", not "This helps your accountant". The button verbs carry the only rule a person needs.
- **Arabic review:** «ربط بـ…» and «رُبط بـ{type}» put a tatweel before a variable. Ask `arabic-copy-pass` to confirm, or offer «رُبط مع» as the fallback. Hebrew «קושר ל{type}» joins the prefix without a space, as Hebrew does.

---

## 5. Glossary rows to add (`docs/i18n/glossary.md` + `glossary.json`, same change; `npm run i18n:glossary`)

| id | en | ar | he | register | Note |
|---|---|---|---|---|---|
| linked-documents (P) | Linked documents | مستندات مرتبطة | מסמכים קשורים | common | Approved with MUT-2132. Add here if MUT-2142 hasn't. |
| link-document (P) | Link a document | ربط مستند | קישור מסמך | common | Action row and pane title. Verbal noun. |
| link-to (P) | Link to… | ربط بـ… | קישור ל… | common | Action on a To review file. |
| unlink (P) | Unlink | إزالة الربط | הסרת הקישור | common | Avoid ar «إلغاء الربط» (إلغاء is the cancelled-document word, ملغى). |
| unlinked (P) | Unlinked | أُزيل الربط | הקישור הוסר | common | Toast. |
| linked-state (P) | Linked | مرتبط | מקושר | common | A file already linked to this target. |
| attach-as-receipt (P) | Attach as receipt | إرفاق كإيصال | צירוף כקבלה | common | Filing; clears Needs receipt. Uses `attach` (إرفاق). |
| matches (P) | Matches | يطابق | תואם | common | Picker group heading. |
| order | Order | طلبية | הזמנה | common | A buyer's order (purchase order). Avoid ar «أمر شراء» (formal, rare), «طلب» (also "request"). |
| delivery-note (**change**) | Delivery note | **سند تسليم** (was شهادة إرسال) | תעודת משלוח | common | **Pending Basel** (MUT-2133 pick). Plural سندات تسليم. Avoid ar «إشعار تسليم» (إشعار is already credit note and notifications). Keep the ⚠ in "Arabic still unconfirmed" until he answers. |

---

## 6. /apple-design pass (each finding names its principle)

**F1 · Response (§1).**
- The Link row, kind chips and the primary press in on pointer-down (portal `press`; phone `pressScale` 0.96, 120 ms).
- The drop outline appears on the first `dragenter` frame.
- A Matches file is clickable on its first frame; ranking never re-orders a list under a pointer that is down (the late arrival is ignored while pressed).

**F2 · Interruptibility (§3).**
- Pane swaps are opacity-only cross-fades (150 ms) that never lock input: Back during the fade reverses from the current opacity.
- The phone sheet follows the drag and can be dismissed mid-rise.
- Pressing Link during an upload doesn't wait: the row carries the rest (§2.1.5).

**F3 · Spatial consistency (§7).**
- The pane swaps in from the inline end and returns to the Link row, with focus back on it.
- The phone sheet rises from the row and returns to it.
- The paper viewer opens from its row and Back lands on that row.
- Undo puts the row back in the same slot.
- Papers sit after the money rows in link order, so existing rows never move when one is added.

**F4 · Feedback, four kinds (§16).**
- **Status:** «جارٍ الرفع…» / «جارٍ القراءة…» on the row.
- **Completion:** the row's single tint. No toast when the row is on screen; `SavedNotice` · Show when it isn't (Link to…).
- **Warning:** none new.
- **Error:** the banner slot, or «لم يُرفع» on the row.

**F5 · Forgiveness / Agency (§16.2).**
- Unlink has no confirm and offers Undo.
- Unlinking never deletes the file, and the file goes back where it came from.
- The kind the reader picks is only preselected, and a tap overrides it.

**F6 · Restraint / Purpose (§16.1).**
- No suggestion row, badge, count or Home item.
- Matching only orders the pickers.
- Link to… lives on To review only, not on every library item.
- The expense list doesn't repeat its own receipts (R2).
- One filled button per pane.

**F7 · Familiarity (§16.4).**
- The primary names its outcome, as every MTB3A save button does («Save ₪45 expense»).
- The apply-credit and file-receipt paths are the existing ones, never a second way to do the same thing.

**F8 · Grouping & mapping (§16).**
- The Link row is the last row of the list it adds to.
- The drop target is the list itself.
- The payment radio appears only when the outcome needs a payment.

**F9 · Wayfinding (§16).**
- The pane title says the step («ربط مستند»), and the kind step shows the file it is about.
- Back is always one press; ✕ always leaves the flow.
- Link to… ends with Show, so the person can go to where the file went.

**F10 · Materials (§12).** Nothing new floats. The drop outline sits on the solid drawer surface. The phone picker sheet is the standard sheet, with no glass on glass.

**F11 · Reduced motion (§14).**
- The tint becomes a 200 ms opacity fade of the fill (`reduceMotionFade`).
- The row collapse on Unlink becomes instant.
- Pane swaps stay cross-fades (no slide), and the sheet rise becomes a fade.

**F12 · Flexibility (§16.5).**
- Chips wrap and are never truncated. At `textScaler ≥ 1.6` they become radios.
- On SE 375×667 the kind step's primary stays pinned above the keyboard (`ProfileActionBar` pattern), and the preview shrinks to 120 pt when the keyboard is up.

## 7. Accessibility
- **Link row:** accessible name «ربط مستند» / "Link a document"; it is a button, not a link.
  - Disabled offline: `aria-disabled="true"`, still focusable, `aria-describedby` → the offline banner.
  - Phone: Semantics `enabled: false` with the hint from the offline bar.
- **Paper row:** name "Delivery note 5534, 10 December, photo".
  - Uploading: "…, uploading". Reading: "…, reading". Failed: "Photo 07:40, didn't upload, try again".
  - Current row (bill file): "…, this bill's file".
- **Kind chips:** `role="radiogroup"` labelled «نوع المستند». Arrow keys move the selection, mirrored in RTL. Phone `Semantics(inMutuallyExclusiveGroup)`.
- **Primary:** its label is the outcome. When it re-labels on a kind change, a polite live region repeats the new label once.
- **Drop target:** the visual only; the Link row is the keyboard path. Dropped files are announced: "3 files, 1 of 3".
- **Toast / SnackBar:** a polite live region. Undo is reachable by keyboard (portal toast focus order) and by VoiceOver (persisting SnackBar).
- **Picker search:** a labelled `input type="search"`. The results count is announced politely ("12 results"); group headings are `h3` / Semantics header.
- **Targets:** ≥ 44 px / 44 pt everywhere; rows ≥ 56. The phone's Link row sits low in the sheet, within one-handed reach.
- **Reading order** on the issued document: unchanged §1.9, with the Link row last in Linked documents.
- **Contrast:** `--muted` second lines already meet 4.5:1 (DESIGN.md). The error ink is `--error` on `--bg`.

## 8. Icons (our set only)

| Icon | Portal `assets/icons/source/` | Phone `assets/icons/source/` | Used for |
|---|---|---|---|
| `link` | ✓ | ✓ | Link to… menu item; the Link row's leading slot is **text-only** (rows are iconless) |
| `upload` | ✓ | ✓ | Upload source |
| `scan` | ✓ | ✓ | Phone Scan source |
| `photo` | ✓ | **✗ on main** (only on unmerged `feature/mut-2109-photo-icon`) | Phone Photo source. Until MUT-2109 merges, the phone keeps today's picker icon for Photo; don't add one. |
| `file` | ✓ | ✓ | File or PDF source; From Documents |
| `search` | ✓ | ✓ | Picker search field |
| `close` | ✓ | ✓ | Pane/sheet ✕ |
| `offline` | ✓ | ✓ | Offline banner/bar (existing) |
| `undo` | ✓ | ✓ | Not drawn on the toast (text action); listed for parity |
| `attach` | ✓ | ✓ | Not used (the primary is text) |
| `inbox` / `needs-review` | ✓ | ✓ | From To review source leading icon (`needs-review`, as To review uses today) |
| `quote`, `transaction-invoice` | ✓ (merged 1bd5f889e) | ✓ | Chain rows, once rows get icons |
| `tax-invoice`, `receipt`, `credit-note` | ✓ | ✓ | Rows, once rows get icons |
| `bill` | **✗** | ✓ | Not needed: the bill's own row uses its document kind |

**Missing; order through the moments pass:**
1. **`delivery-note`**: the kind's row icon. It also serves MUT-2133.
2. **`order`**: the kind's row icon.

Until both exist, no list that can hold papers renders leading icons (§1.2 rule 5). The handoff says "needs delivery-note, order icons".

## 9. Haptic candidates (phone; the moments pass decides)

| Moment | Candidate | Note |
|---|---|---|
| Tapping a kind chip | selection tick | same frame as the fill |
| Link done, the row tints | light impact | on the frame the sheet returns and the row tints (Harmony). One per link, not per row of a batch. |
| Attach as receipt / to payment done | the existing receipt-filed haptic, if any | don't add a second |
| Apply credit done | existing MUT-1812 behaviour | don't double it |
| Unlink | none | the SnackBar is enough. Reversible, not a commit (Utility). |
| Undo | none | |
| Choosing a target in Link to… | selection tick | |
| Upload failed / link refused | warning notification | a real problem, once |
| Reader preselects a kind / Matches appear | **none** | not caused by the person (Causality) |

No new stills or motion are needed for A. The empty state is one row, not an illustration.

## 10. Analytics (one set: plan.md's three names)

The events are `paper_linked`, `paper_unlinked` and `linked_documents_opened`. `ux.md`'s `paper_link_created`, `paper_link_redirected`, `paper_link_removed` and `paper_link_suggestion_*` are **dropped**. One contract minor bump goes with whichever ticket merges first, and the phone's sha fixture is re-synced. There is no `surface` property: the emitter carries it.

| Event | When | Properties |
|---|---|---|
| `paper_linked` | The link pane's primary succeeded, or Undo restored a link | `target: issued\|bill\|expense`, `kind: delivery_note\|order\|tax_invoice\|receipt\|credit_note\|other`, `via: page\|link_to\|drop\|undo`, `source: upload\|to_review\|documents\|null` (null for undo), `outcome: linked\|attached_receipt\|attached_payment\|apply_credit`, `reader_kind_kept: bool\|null` (null when nothing was read), `match_rank: int\|null` (1-based position in Matches; null when not from Matches) |
| `paper_unlinked` | Unlink pressed | `target`, `kind` (an Undo after it shows as `paper_linked {via: undo}`) |
| `linked_documents_opened` | A row is opened from Linked documents on a **bill or expense**, or a **paper** row on an issued document | `target`, `row: paper\|receipt\|credit_note\|bill_file`, `kind`, `position` (1-based). Money rows on an issued document keep MUT-2142's `document_chain_opened`. |

- `outcome: apply_credit` fires when the person leaves the link pane for the apply pane. The credit itself is counted by the existing MUT-1809 event.
- `via: undo` is the one addition to the brief's `page|link_to|drop`. It is the only way to see how often an Unlink is taken back without a fourth event.

---

## 11. Changes vs what Basel saw (A in `wireframes.html`)

None changes the shape he picked. All are refinements or narrowings:

| # | Change | Why |
|---|---|---|
| R1 | The bill's own file is the current row but **opens the viewer** (not inert like an issued document's current row) | Today's "Receipt" section, which this list replaces, opens it; inert would lose access to the bill's file |
| R2 | The expense list **doesn't repeat** its own receipt (the wireframe showed it as the current row) | The receipt block sits just above it; the same file twice is clutter |
| R3 | "Link to…" only on **To review**, not on Documents library items; "From Documents" stays as a source in A's pane | Restraint: waiting files are the batch case; a filed file is already on a record |
| R4 | Delivery note «سند تسليم» replaces «شهادة إرسال ⚠» | Planner's instruction; **pending Basel** |
| R5 | A **Payment** radio in the kind step when a bill has several payments needing a receipt | The wireframe had one payment; several must not be guessed silently |
| R6 | "Apply to this expense" uses `BillCreditPane`'s body generalised to expenses | The portal has no expense apply pane today; one way to apply a credit |
| R7 | Several dropped files go through the kind step one at a time ("1 of 3") | The wireframe showed one file |
| R8 | Phone bill: the list lives in the Record payment sheet and the posted-bill sheet | The phone has no bill page (ux.md said "Bill screen") |
| R9 | Rows are iconless until `delivery-note` and `order` exist (rule: every row or none) | `quote` / `transaction-invoice` now exist; mixed rows would misalign |
| R10 | No editing a paper's kind, number or date in v1 | Unlink + link again covers it; less to build |

## 12. Notes for the planner (technical choices taken; not Basel's)
- **N1 · Link when the upload lands.**
  - MUT-2176/2177's link routes accept a link created against an upload in flight (the upload's `complete` carries `{targetType, targetId, kind, number?, date?}`), so a person can leave the pane before the upload finishes.
  - The file then never passes through To review.
  - Memory store twin, plus a test.
- **N2 · Income-side papers are `Attachment` rows.**
  - ADR-028's download-only rule now holds for Malafat attachments only.
  - MTB3A-uploaded attachments are scanned (ADR-381), so serve them inline after `CLEAN`, like expense receipts (ADR-193 d2). Record this in ADR-640.
  - Until then the viewer falls back to name + Download (§2.4).
- **N3 · Matcher routes.** The "suggestions" routes in MUT-2176/2177 return a ranked list for the pickers' Matches group only. No client renders them unprompted.
- **N4 · Portal search params.**
  - `BILL_PANES` gains `link` and `paper` (`paper=<id>`).
  - `ExpenseDrawer` gains `expensePane=link|paper`. It renders the pane in place of its body, as `BillDrawer` does.
- **N5 · `DocumentKind`** gains `DELIVERY_NOTE` and `ORDER` (MUT-2177). The reader's keyword tables add «سند تسليم», «شهادة إرسال», «תעודת משלוח», «طلبية», «הזמנה», "PO" so both Arabic words read.
- **N6 · Analytics contract.** Bump once (§10) and re-sync the phone fixture after.

---

## 13. Refined acceptance criteria

### MUT-2178 · Portal (mini-crm)
1. With `linked_papers` off, the issued document page, `BillDrawer` and `ExpenseDrawer` render exactly as before this ticket (snapshot/DOM test per surface).
2. With the flag on and write access, **Linked documents** shows on:
   - the issued document (rail after Next step ≥ 760 px; after the PDF < 760 px);
   - `BillDrawer` details, replacing the "Receipt" section;
   - `ExpenseDrawer` edit mode, after the receipt block and Credits.

   Its last row is the `RowButton` **Link a document** («ربط مستند»).
3. With write access and no rows other than the current one, only the Link row renders, with **no heading**. Read-only (accountant, staff without rights, locked plan) with no rows: nothing renders. Read-only with rows: heading and rows, no Link row.
4. **Row order:**
   - Issued document: `chain[]` in server order, then papers in link order.
   - Bill: own file (current), payment receipts by payment date, applied credit notes, papers.
   - Expense: applied credit notes, then papers. It never repeats the expense's own receipts.
5. **Paper rows:**
   - Title: kind + number (number in `<bdi>` mono). Second line: date · file type («PDF» or «صورة»), **never an amount**.
   - With no number, the kind alone. `OTHER` without a number reads «مستند».
6. The bill's current row opens its file in the viewer pane. The issued document's current row stays inert (`aria-current="page"`).
7. **No leading row icons** in any Linked documents list while the `delivery-note` or `order` icon is missing from `assets/icons/source/` (test: rule "every row has an icon or none do").
8. **Pane swaps:**
   - Link a document swaps the drawer body to the link pane: `?billPane=link` on bills, `?expensePane=link` on expenses, the panel body in `hp-drawer-document`, a `Drawer` on `/documents/issued/$documentId`.
   - Back returns focus to the Link row.
   - No drawer opens on a drawer.
9. **File step:** three sources in order (Upload a file, From To review · n, From Documents).
   - A **Matches** group sits on top of From To review when the matcher returns any; it is hidden otherwise.
   - A file already linked to this target is disabled with «مرتبط».
   - From Documents never lists MTB3A-issued documents.
10. **Kind step:**
    - Preview; kind chips as `role="radiogroup"` (arrow keys, mirrored in RTL, wrapping at 375 px, never truncated); optional Number and Date with the ✓ read marker.
    - The reader's or match's kind is preselected. Otherwise none is, and the primary is disabled.
    - A chip tapped before the reader lands is kept.
11. **The primary names the outcome** (table test across fixtures):
    - Link, for Delivery note / Order / Other on any target, and any kind on an issued document.
    - **Attach as receipt** for Receipt / Tax invoice on an expense that needs a receipt. It files it, and Needs receipt clears.
    - **Attach to the {date} payment** for Receipt / Tax invoice on a bill with a payment needing a receipt. It files on that payment's posted expense. With 2+ such payments, a Payment radio appears, the read-amount match is chosen, else the newest, and the label follows the choice.
    - **Apply to this bill** / **Apply to this expense** for Credit note when supplier credits are on and the target is open. It swaps to `BillCreditPane` (generalised to `target: expense`) with the new credit chosen.
    - Link otherwise.
12. **After Link:**
    - The pane swaps back, and the new row is present and tinted once (`.row-flash`).
    - **No toast**. A polite live region announces the row.
    - The paper never adds to any total, the VAT figures, or Needs receipt (fixture: bill totals and the Needs receipt count are unchanged).
13. **Upload source:**
    - Pressing Link before the upload lands closes the pane. The row shows «جارٍ الرفع…» with a 4 px `hp-progress`, then «جارٍ القراءة…», then kind + number with one tint.
    - A failed upload shows «لم يُرفع» in `--error`; the row is Try again, with Remove in its menu.
    - The attach and apply outcomes keep the primary busy until the upload lands.
14. **Drop target:**
    - Dragging files over the section (or the lone Link row) shows the dashed `--accent` outline with «أفلت للربط».
    - Dropping one file opens the kind step with it. Dropping 3 walks them in turn with «1 من 3».
    - No outline and no drop when read-only, offline or flag off.
15. **Paper row** opens the viewer pane (`?billPane=paper&paper=<id>`, `?expensePane=paper&paper=<id>`, or the document panel/drawer):
    - Preview (`ReceiptPreview`), or name + Download when the file is download-only.
    - Date, file type, Download, and **Unlink** as a secondary text button.
    - Read-only: no Unlink.
16. **Unlink:**
    - Pressing it (no confirm) closes the viewer and removes the row, and shows the toast «أُزيل الربط» with **Undo** (`motion="undo"`, drain, 6 s).
    - Undo restores the row in its old position with one tint.
    - The file is not deleted: a To review file is back in To review; an uploaded one is in Documents.
    - Money rows (payment receipts, credit notes, the bill file) have no Unlink.
17. **Link to…:**
    - It appears in the receipt review page's actions menu and the To review row's menu (Expenses › Receipts), and not on Home's To review group.
    - It opens a `Drawer` «ربط بـ…» with search «ابحث باسم أو رقم أو مبلغ» (focused) and groups Matches, Supplier bills, Expenses, Issued documents (20 each, «عرض المزيد»). «لا نتائج» shows when empty.
    - Choosing a target shows the same kind step and button rules as #10–#11.
    - Done shows `SavedNotice` «رُبط بـ{type} {number} · عرض». The file leaves To review, and the review page moves to the next waiting file.
18. **Offline:** the Link row, the drop target, Unlink and Link to… are disabled (`aria-disabled`, focusable, described by the offline banner). The list still renders from cache.
19. **A refused link** shows «تعذّر الربط. حاول مرة أخرى.» in the pane's banner slot, keeps the choices, and adds no row.
20. **Signed-out portal:** the same flows pass over the local routes (`src/hosted/local/`) in the integration suite.
21. **Strings:**
    - All strings come from `hosted.linkedDocs.*` and `hosted.receipts.kind.DELIVERY_NOTE|ORDER` in ar/en/he (§4). The heading reuses MUT-2142's key.
    - Delivery note reads «سند تسليم» (pending Basel).
    - The glossary rows in §5 are added, and `npm run i18n:glossary` reports no new hit.
22. **Analytics:**
    - `paper_linked {target, kind, via: page|link_to|drop|undo, source, outcome, reader_kind_kept, match_rank}`.
    - `paper_unlinked {target, kind}`.
    - `linked_documents_opened {target, row, kind, position}` for bill/expense rows and issued-document paper rows (issued-document money rows keep `document_chain_opened`).
    - The names are in `docs/analytics/events.json` (one minor bump).
23. **Accessibility:**
    - Every target is ≥ 44 px.
    - Paper rows carry names like "Delivery note 5534, 10 December, photo".
    - The primary's re-label is announced once.
    - Undo is keyboard-reachable.
    - Reduced motion turns the tint into a fade, and the Unlink collapse is instant.
24. **Release QA:** features in `qa/features/portal/linked-papers.yaml` (link from bill, attach to payment, apply credit, link from issued document, drop, Link to…, unlink + Undo, read-only) with tagged specs in `qa/specs/portal/linked-papers.spec.ts`. They are written, not run (sprint mode).

### MUT-2179 · Phone (mutaba3a-flutter)
1. With `linked_papers` off, `issued_document_screen.dart`, the Record payment sheet, the posted-bill sheet and the expense edit form sheet render as before (golden/widget tests).
2. With the flag on and write access, **Linked documents** (a grouped list, rows ≥ 56 pt) shows:
   - under the PDF on the issued document (after Next step);
   - in the Record payment sheet after the credit section, and in the posted-bill sheet;
   - in the expense form sheet after the receipt row.

   Its last row is **Link a document** («ربط مستند», `primary` text, no chevron). On iPad it sits beside the list, where `bill_credit_section.dart` sits.
3. The visibility and row-order rules match MUT-2178 #3–#5: Link row alone with no heading when empty; nothing when read-only and empty; the expense never repeats its own receipt; paper rows show date · file type and never an amount.
4. The bill's current row opens `openReceiptViewer`. The issued document's current row has `primaryContainer` fill, "current" semantics, and is not tappable.
5. **No leading row icons** while `delivery-note` or `order` is missing (the every-row-or-none rule, unit-tested).
6. **Link a document** opens a picker sheet (MUT-342) from the row:
   - Sources in order: Scan · Photo · File or PDF (existing strings and icons; Photo keeps today's icon until MUT-2109's `photo` merges), From To review · n with **Matches** on top when any, From Documents.
   - Already-linked files are disabled with «مرتبط».
7. **Kind step** (second page, `FormSheetFrame`):
   - Preview; wrapping `ChoiceChip`s, which become a radio list at `textScaler ≥ 1.6`; Number and Date optional with the read marker.
   - The reader's or match's kind is preselected; a chip tapped first is kept.
   - The primary is a pinned `FilledButton` ≥ 52 pt that stays above the keyboard on SE 375×667. The preview shrinks to 120 pt with the keyboard up.
8. **The primary's label and outcome** follow the same table as MUT-2178 #11:
   - Link / Attach as receipt / Attach to the {date} payment (with the Payment radio for 2+) / Apply to this bill / Apply to this expense.
   - Apply opens `ApplyCreditBlock` in place with the new credit chosen.
   - The parity fixture gives the same label as the portal for the same target and file.
9. **After Link:**
   - The sheet returns to its row; the new row is tinted once (600 ms; Reduce Motion: `reduceMotionFade`); there is no SnackBar.
   - `SemanticsService.announce` reads the row.
   - Bill totals and Needs receipt are unchanged by a paper.
10. **Upload source:**
    - Link before the upload lands closes the sheet. The row shows «جارٍ الرفع…» with the bloom loader trailing, then «جارٍ القراءة…», then kind + number with one tint.
    - Failure shows «لم يُرفع»; the row is Try again; swipe toward the end removes it.
    - The attach and apply outcomes keep the primary busy (bloom loader inside) until the upload lands.
11. **A paper row** opens `openReceiptViewer` in paper mode. The ⋯ menu has **Unlink** (absent when read-only).
12. **Unlink:**
    - No dialog. The viewer closes, the row leaves, and a SnackBar «أُزيل الربط» with **Undo** shows (`actionSnackBarPersists`).
    - Undo restores the row in place with one tint.
    - The file returns to To review or Documents and is never deleted. Money rows have no Unlink.
13. **Link to…:**
    - It is in the receipt viewer's ⋯ menu for a To review receipt and in the review sheet's secondary actions.
    - It opens a picker sheet with search «ابحث باسم أو رقم أو مبلغ» (not auto-focused). Groups: Matches, Supplier bills, Expenses, Issued documents (20 each, «عرض المزيد»). «لا نتائج» shows when empty.
    - Choosing a target shows the kind step (#7–#8).
    - Done shows a SnackBar «رُبط بـ{type} {number}» with **Show**, which opens the target with the row tinted. The file leaves To review.
14. **Offline:** the Link row, Unlink and Link to… are disabled (the offline bar says why). The list renders from the cached target. A scan made offline still queues to To review as today, and nothing link-related is queued.
15. **A refused link** shows «تعذّر الربط. حاول مرة أخرى.» in the sheet's banner slot with the choices kept.
16. **Strings:**
    - All strings are the `linkedPaper*` ARB keys in ar/en/he (§4). The heading reuses MUT-2156's key.
    - Delivery note reads «سند تسليم» (pending Basel).
    - `receiptsUploading`, `receiptsReading` and `receiptsTitlePhoto` are reused, not duplicated.
17. **Analytics:** the same three events and properties as MUT-2178 #22, sent through the phone emitter. The phone's analytics sha fixture matches the bumped contract.
18. **Accessibility:**
    - Dynamic Type to AX5 without truncation (chips become radios; the primary label wraps and is never cut).
    - VoiceOver: "Delivery note 5534, 10 December, photo"; "Link a document, button"; Undo reachable on the persisting SnackBar.
    - Targets are ≥ 44 pt.
19. **Haptics** wait for the moments pass. None ship in this ticket unless its result names them (§9 lists the candidates).
20. **Release QA:** specs written for iPhone 16 and SE (link a delivery note to a bill from To review, attach a receipt to a payment, unlink + Undo, Link to… from the viewer, read-only), not run (sprint mode).

---

## Moments pass (epic-ops moments-designer, 2026-12-17)
Brief folder `~/Work/tools/epic-ops/state/claude-design/MUT-2133-delivery-note/` (one brief for both epics): D1 `delivery-note` (still), D2 `order` (still); no motion, no new art. Epic Inbox `design` item `mut-2133-1217195151`. Until both icons land, every row list that can hold them stays iconless (every row or none). Haptics are phone only and are in the plan comments of MUT-2172 and MUT-2179; portal none; sound none.
