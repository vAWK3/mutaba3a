# Linked papers: UX, IA, flows, copy (three alternatives)

ux-architect (epic-ops), 2026-12-17. Reads with `wireframes.html` (this folder), `../mut-2132/ux-refined.md` §1.8, §1.9, §2.5 (the Linked documents list this extends), `DESIGN.md` (portal), `mutaba3a-flutter/mutaba3a/DESIGN.md` (phone), `docs/i18n/glossary.md`.

**Basel, 2026-12-17:** "we should also have possibility to link other docs from outside of the system to there, and also same to expenses (link a bill and a receipt for example), or delivery note and credit note to an expense and invoice."

**Planner's fixed direction:** money links stay where they are (credit applications, bill payments, issued-document chains). A **paper link** carries no money: it ties an outside file to an issued document, a supplier bill or an expense. Each of those three pages shows one **Linked documents** list: money-linked documents (derived) plus linked papers. A paper has a kind, an optional number and date (the reader fills them when it can), and can be unlinked with Undo. A credit note on a bill goes through the existing apply-credit flow. A paper never counts as money and never clears Needs receipt by itself.

Status: **draft for Basel's pick** (A, B or C). Arabic is a draft until approved on the Review Desk.

---

## 1. Information architecture

### 1.1 Objects and names

| Object | ar | en | he | What it is |
|---|---|---|---|---|
| Linked documents (the list) | مستندات مرتبطة | Linked documents | מסמכים קשורים | Approved with MUT-2132. Now also on bills and expenses. |
| Linked paper (internal name only) | (a row in the list) | (a row in the list) | (a row in the list) | An outside file tied to a target. People see only its kind and number; the word "paper" never shows. |
| Target | (not shown) | (not shown) | (not shown) | An issued document, a supplier bill (فاتورة مورّد), or an expense (مصروف). |
| Paper kinds | شهادة إرسال ⚠, طلبية, فاتورة ضريبية, إيصال, إشعار دائن, أخرى | Delivery note, Order, Tax invoice, Receipt, Credit note, Other | תעודת משלוח, הזמנה, חשבונית מס, קבלה, חשבונית מס זיכוי, אחר | ⚠ شهادة إرسال is Kol Zchut's literal form, **unconfirmed as natural usage** (glossary row `delivery-note`). Order is new (§7). |

**Not a new place.** Linking adds no page, tab or count. It lives inside the three pages people already open, plus (B and the recommendation) one action on files that wait in To review (للمراجعة) and the Documents library (المستندات).

### 1.2 What the list holds on each target

Order is always: the money chain first (server order), then papers in the order they were linked. The current row (this page's own document) is marked `current`, as in MUT-2132 §1.9.

| Target | Money rows (derived, unchanged rules) | Paper rows |
|---|---|---|
| **Issued document** | `chain[]`: quote, transaction invoice, tax invoice, receipts, credit notes | Customer's order, a delivery note issued in another app, anything else |
| **Supplier bill** | The bill's own file (current row, its kind and the supplier's number), the receipt filed on each payment's posted expense (makes today's indirect bill → receipt visible), each applied supplier credit note | Delivery notes, the supplier's order confirmation, other |
| **Expense** | Its own filed file (current row), each applied supplier credit note | Delivery notes, order, other |

**Row anatomy (extends §1.9, no new parts).**
- Title: kind + number (`<bdi>` Plex mono). A paper with no number shows the kind alone; an `Other` paper with no number reads «مستند» / Document / מסמך (glossary `document`).
- Second line: money rows keep date · amount. **Paper rows: date · file type** («PDF» or «صورة» / Photo / תמונה). No amount ever: a paper carries no money (LP-4).
- Tap: a money row opens its document or record, as today. A paper row opens the file viewer (portal: a pane in the drawer or a drawer on the document page; phone: the receipt viewer, `openReceiptViewer`).
- No leading icons yet (MUT-2132 §0: the list ships iconless until `quote`, `transaction-invoice`, `delivery-note`, `order` all arrive).

### 1.3 Placement

| Surface | Issued document | Supplier bill | Expense |
|---|---|---|---|
| Portal | Rail after Next step (≥ 760 px); after the PDF below 760 (unchanged §1.9) | `BillDrawer`: replaces today's "Receipt" section, after Payments and Credits | `ExpenseDrawer`: after the receipt block, before the footer |
| Phone | Under the PDF (`issued_document_screen.dart`, §2.5) | Bill screen, after Payments and the credit section | Expense sheet, after "View receipt" |
| iPad | Same column (560 pt) | Same | Same |

### 1.4 Entry points

| Entry | A | B | C |
|---|---|---|---|
| "Link a document" row at the end of the list (the target page) | **yes** | no | **yes** (manual path) |
| Portal: drop a file on the Linked documents section | **yes** | no | yes |
| "Link to…" on a To review file / Documents library item | no (recommended addition) | **yes** | no |
| Quiet suggestion row in the list when a read file matches | no | no | **yes** |
| Share sheet / email forward | files land in To review as today; then B's "Link to…" | same | same, then the suggestion |

---

## 2. Journey

**Ahmad, owner of مزرعة الوادي (sells sheep; buys feed and livestock), Arabic, mostly portal, phone in the yard.**

- **Morning, the yard.** A truck from مستورد الأغنام م.ض. brings 40 lambs with delivery note 5534. He photographs it with Scan. It goes to To review, the reader reads «شهادة إرسال 5534 · مستورد الأغنام».
- **Same day, the office.** The supplier's bill 4410 arrives by email; he forwards it, files it as a supplier bill. In the bill he wants the delivery notes beside it, because his accountant asks "where are the delivery notes for this bill?".
  - A: opens the bill → Linked documents → **Link a document** → From To review → the photo, kind already Delivery note → **Link**.
  - B: opens To review → the photo → **Link to…** → bill 4410 is first under "Matches" → done.
  - C: opens the bill → a quiet row already waits: «شهادة إرسال 5534 · في للمراجعة» **Link** ✕ → one tap.
- **A week later.** He pays ₪ 15,000 by transfer. The supplier mails a receipt. He links it to the bill: because the payment still needs a receipt, the button reads **Attach to the 14 Dec payment** and it is filed there (Needs receipt clears through today's filing, not through the link).
- **Returns.** Two lambs died; the supplier sends a credit note. Linking it as Credit note switches to today's **Apply** pane (MUT-1800). No second way to apply a credit.
- **Selling.** His customer مزرعة الكرمل sends purchase order PO-4471; he issues tax invoice 305-0052 from the quote. He links the order and the delivery note he made in another app to 305-0052, so the accountant sees quote → transaction invoice → tax invoice → order → delivery note in one list.
- **The accountant (read-only).** Opens any of the three pages and sees the same list. No link row, no unlink.
- **The hundredth time.** The reader recognises the supplier's delivery notes; A preselects the kind; B ranks the right bill first; C has the row waiting.

---

## 3. Flows (A, recommended shape; B and C differences after)

### 3.1 A · Link from the target

1. **Linked documents › Link a document** (`RowButton tone="action"`, last row). With no other linked rows the heading is not shown: the action row sits alone where the list would be (LP-2).
2. **Choose the file** (portal: a pane swap inside the current drawer; on the document deep-link page, a `Drawer`; phone: picker sheet, MUT-342).
   - **Upload** (رفع): portal Choose files + drop strip; phone Scan · Photo · File or PDF (today's three, same order as To attach).
   - **From To review** (من «للمراجعة») · count: the waiting files, newest first, the reader's kind and number on each, those matching this target's supplier or customer pinned under "Matches" (يطابق).
   - **From Documents** (من المستندات): the library, search on top.
3. **Kind and details** (portal: same pane; phone: form sheet).
   - The file's preview on top.
   - **Kind:** chips (wrapping; radios at ≥ 1.6× text on the phone, as MUT-2132 §2.4). The reader's kind is chosen when it read one; otherwise none is chosen.
   - **Number** and **Date**: filled by the reader with the read marker (✓, as review rows); both optional.
   - **Primary button** says what will happen (LP-5):
     - default: **Link** (ربط);
     - Receipt (or tax invoice/receipt, card slip) on an **expense without a receipt**: **Attach as receipt** (إرفاق كإيصال) → today's filing; clears Needs receipt;
     - Receipt on a **bill whose payment needs a receipt**: **Attach to the {date} payment** (إرفاق بدفعة {date}) → filed on that payment's posted expense;
     - Credit note on a **bill or expense**: **Apply to this bill** / **Apply to this expense** (خصم من هذه الفاتورة / خصم من هذا المصروف) → opens today's apply pane (`BillCreditPane`, phone `bill_credit_section.dart`) with the file prefilled.
4. **Done.** The pane closes back to the list (portal: the pane swaps back; phone: sheet returns to its trigger). The new row tints (`.row-flash`, phone the same tint). No toast: the row is the feedback (DESIGN.md "After a save").
5. **Upload in progress.** The row appears at once with «جارٍ الرفع…» and a 4 px progress bar, then «جارٍ القراءة…» while the reader works, then its kind and number. The person can leave: the link is made on the server when the upload lands (survives interruptions).

### 3.2 Unlink

- Open the paper row → viewer → **Unlink** (إزالة الربط), a text action in the viewer's actions (portal: pane footer, secondary; phone: the viewer's menu).
- The viewer closes, the row leaves, toast «أُزيل الربط · تراجع» (6 s portal with drain bar; phone SnackBar with `actionSnackBarPersists`). No confirm dialog.
- The file is **not deleted**. It returns to where it came from: an upload made from the link flow goes to the Documents library; a file taken from To review goes back to To review (LP-7).
- Money rows have no Unlink: they are undone where they were made (cancel the payment, remove the credit application, cancel the document).

### 3.3 B · Link from the paper

1. To review row (portal: Expenses › Receipts › To review, and Home's To review group; phone: the To review list and the viewer) or a Documents library item → **Link to…** (ربط بـ…).
2. Target search (portal: `Drawer`; phone: picker sheet with search): «ابحث باسم أو رقم أو مبلغ». Results grouped: **Matches** (same supplier or customer, number or amount read on the file, ±30 days), then Supplier bills, Expenses, Issued documents. Each result: kind + number, second line name · date · amount.
3. Choose the target → kind step (same as A step 3, same button rules) → **Link**.
4. "Linked to supplier bill 4410 · Show" (`SavedNotice`, the target is not on screen). The file leaves To review.
5. The target page shows the list only; no Link row. Unlink is the same viewer action.

### 3.4 C · Suggest the link

1. Any file read by the reader (To review, library, an email forward) whose supplier or customer **and** a number or amount match exactly one target makes a **suggestion** on that target.
2. On the target, the suggestion is the last row of Linked documents, above **Link a document**: kind + number, second line «في للمراجعة» · date, trailing **Link** and a ✕ (dismiss). Dashed outline, no fill, no badge, no count anywhere else (calm).
3. **Link** links it at once with the read kind (no kind step), tints the row and moves it into the list. ✕ removes it for good for that pair.
4. A suggested receipt on a bill whose payment needs a receipt reads **Attach to the payment**; a suggested credit note reads **Apply** and opens the apply pane.
5. Manual path is A's row.

### 3.5 Edges (all alternatives)

| Case | What happens |
|---|---|
| Duplicate file | Same file already linked to this target: the file step shows it disabled with «مرتبط» ("Linked"). Linked to another target: allowed (one delivery note can serve two bills), no warning. |
| File filed on an expense already | Not in To review, so not offered. In Documents it shows; linking it to another target is allowed (link ≠ filing). |
| Target cancelled | Issued: a cancelled document's list still shows; Link still allowed (the accountant may want the return note). Bill deleted: its paper links go with it; files go back to the library. |
| Another profile's file | Not offered: To review and Documents are per profile. |
| Plan read-only / locked | No Link row, no Unlink (same rule as other writes). |
| Signed-out portal (this device) | Same UI over the local routes (the server's Hono routes run in the browser). |
| Huge list | Server limit 50 rows (as `chain[]`). Papers count towards it. |
| Offline | Link row and Unlink disabled; the offline banner says why (portal) / offline bar (phone). The list reads from cache. A phone scan made offline still queues to To review as today. |
| Reader fails | Kind not chosen, number and date empty; the person picks a kind; Link works. |

---

## 4. State inventory

| Place | State | Shows |
|---|---|---|
| Linked documents | Loading | Hidden until read (phone: no skeleton list; portal: hidden as §1.8 "Error") |
| | Empty (one document, no papers) | A, C: the "Link a document" row alone, no heading. B: nothing |
| | Money rows only | As MUT-2132 §1.9, plus (A, C) the Link row last |
| | With papers | Money rows, then paper rows (date · file type) |
| | Paper uploading | Row: kind if chosen, «جارٍ الرفع…», 4 px progress (portal `hp-progress`), phone bloom loader in the trailing slot |
| | Paper reading | «جارٍ القراءة…» (phone bloom loader); title by time ("Photo · 07:40") until read |
| | Read | Title becomes kind + number; one tint (`row-flash`); the live region announces "Delivery note 5534" |
| | Upload failed | Row: «لم يُرفع» in `--error`, whole row is Try again; Remove in the row's menu |
| | Link failed | Banner slot (top of drawer body) «تعذّر الربط. حاول مرة أخرى.»; the row is not added |
| | Suggestion (C) | Dashed row with Link and ✕ |
| | Unlinked | Row gone; toast with Undo |
| | Offline | Link row disabled (`inert`, says why on focus); viewer's Unlink disabled |
| | Read-only (accountant, staff without rights, locked plan) | List only; viewer without Unlink |
| Link pane / sheet | File step | Three sources; To review count; Matches pinned |
| | Kind step | Preview, chips, number, date, primary per LP-5 |
| | Saving | Primary busy (`aria-busy`, phone bloom loader), never removed |

---

## 5. Copy deck (ar · en · he). Draft; Arabic per `docs/i18n/arabic-copy.md` (MSA, common words, verbal noun on buttons)

| Key | ar | en | he |
|---|---|---|---|
| linked.heading (exists) | مستندات مرتبطة | Linked documents | מסמכים קשורים |
| linked.add | ربط مستند | Link a document | קישור מסמך |
| linked.linkTo | ربط بـ… | Link to… | קישור ל… |
| linked.link (button) | ربط | Link | קישור |
| linked.unlink | إزالة الربط | Unlink | הסרת הקישור |
| linked.unlinked (toast) | أُزيل الربط | Unlinked | הקישור הוסר |
| undo (exists) | تراجع | Undo | ביטול פעולה |
| linked.linkedTo (B notice) | رُبط بـ{type} {number} | Linked to {type} {number} | קושר ל{type} {number} |
| show (exists) | عرض | Show | הצגה |
| linked.source.upload | رفع ملف | Upload a file | העלאת קובץ |
| linked.source.scan (exists) | مسح | Scan | סריקה |
| linked.source.photo (exists) | صورة | Photo | תמונה |
| linked.source.file (exists) | ملف أو PDF | File or PDF | קובץ או PDF |
| linked.source.toReview | من «للمراجعة» | From To review | מ«לבדיקה» |
| linked.source.documents | من المستندات | From Documents | ממסמכים |
| linked.matches | يطابق | Matches | תואם |
| linked.already | مرتبط | Linked | מקושר |
| linked.kind (exists as docType) | نوع المستند | Document type | סוג מסמך |
| kind.deliveryNote | شهادة إرسال ⚠ | Delivery note | תעודת משלוח |
| kind.order | طلبية | Order | הזמנה |
| kind.taxInvoice (exists) | فاتورة ضريبية | Tax invoice | חשבונית מס |
| kind.receipt (exists) | إيصال | Receipt | קבלה |
| kind.creditNote (exists) | إشعار دائن | Credit note | חשבונית מס זיכוי |
| kind.other (exists) | أخرى | Other | אחר |
| number (exists) | الرقم | Number | מספר |
| date (exists) | التاريخ | Date | תאריך |
| linked.attachAsReceipt | إرفاق كإيصال | Attach as receipt | צירוף כקבלה |
| linked.attachToPayment | إرفاق بدفعة {date} | Attach to the {date} payment | צירוף לתשלום מ־{date} |
| linked.attachToPaymentShort (C's suggestion row) | إرفاق بالدفعة | Attach to the payment | צירוף לתשלום |
| linked.applyToBill | خصم من هذه الفاتورة | Apply to this bill | קיזוז מהחשבונית הזו |
| linked.applyToExpense | خصم من هذا المصروف | Apply to this expense | קיזוז מההוצאה הזו |
| file.pdf | PDF | PDF | PDF |
| file.photo | صورة | Photo | תמונה |
| uploading (exists) | جارٍ الرفع… | Uploading… | מעלה… |
| reading (exists) | جارٍ القراءة… | Reading… | קורא… |
| uploadFailed | لم يُرفع | Didn't upload | לא הועלה |
| tryAgain (exists) | إعادة المحاولة | Try again | ניסיון נוסף |
| linkFailed (banner) | تعذّر الربط. حاول مرة أخرى. | Couldn't link. Try again. | הקישור נכשל. נסו שוב. |
| search (B) | ابحث باسم أو رقم أو مبلغ | Search by name, number or amount | חיפוש לפי שם, מספר או סכום |
| suggest.where (C) | في «للمراجعة» | In To review | ב«לבדיקה» |
| suggest.dismiss (C, a11y) | تجاهل | Dismiss | התעלמות |
| groups (B) | فواتير الموردين · المصاريف · المستندات (exist) | Bills · Expenses · Documents | חשבוניות ספקים · הוצאות · מסמכים |

No explainer lines anywhere: no "Papers don't count as money", no "Linked papers help your accountant". The button verbs (LP-5) carry the only rule a person needs.

**Accessible names.** Paper row: "Delivery note 5534, 10 December, photo". Suggestion row: "Suggested: Delivery note 5534, in To review. Link. Dismiss." Link row: "Link a document". Unlink toast is a polite live region.

---

## 6. Decisions

| # | Decision | Principle (ux-architect §, /apple-design) | Research |
|---|---|---|---|
| LP-1 | **One list.** Papers join Linked documents; no second "Attachments" section. | 3 Fewest decisions; 8 Says only what's needed | QuickBooks keeps files in a separate Attachments box per transaction plus an Attachments list with a Links column: two places to look. Odoo shows the bill ↔ PO link only in the chatter. We keep one list. |
| LP-2 | Empty: no heading, only the Link row (A, C). | 5 Calm; restraint | — |
| LP-3 | Papers after the money chain, in link order. The chain's order stays the server's. | Spatial consistency (rows don't move under the finger) | — |
| LP-4 | Paper rows show date · file type, never an amount, even when the reader read one. | 8; money keeps its currency and meaning (ADR-004) | — |
| LP-5 | **The primary button names the outcome**: Link / Attach as receipt / Attach to the {date} payment / Apply to this bill. Proof of payment on something that needs it is filed, not linked; a credit note goes to Apply. | 3 Fewest decisions (no "link or attach?" question); don't duplicate money flows | Xero's Files inbox: "Add to" a transaction; users asked for attaching to existing bills because creating a new one was the only path (Xero product ideas). |
| LP-6 | Unlink without a confirm, Undo in the toast. | 3 Undo instead of "are you sure?"; forgiveness | — |
| LP-7 | Unlink never deletes the file; it returns to the library (or To review). | 4 Survives mistakes | QuickBooks: unlinked files stay in the Attachments list. |
| LP-8 | Kind chips preselected from the reader; number and date optional. | 2 Nothing to set up | MUT-537 review rows (✓ read marker). |
| LP-9 | Portal: the link step is a **pane swap inside the drawer** on bills and expenses (no drawer on a drawer); a `Drawer` only on the document deep-link page. | Drawer-first; spatial consistency (the pane returns to its trigger) | DESIGN.md VAT drawer pane swap; `BillCreditPane`. |
| LP-10 | Portal drop target: dropping a file on the Linked documents section starts step 3 with that file. | 1 Starts where they are; direct manipulation | QuickBooks: drag into the attachments box. |
| LP-11 | C's suggestion needs a supplier/customer match **and** an exact number or amount match to one target; never a badge, count, push or Home item. | 5 Calm; loud only for real problems | Xero auto-match (beta) attaches silently; we ask with one tap instead of attaching on our own. |
| LP-12 | Accountant and staff without write rights see the list, never the Link row or Unlink. | Same rule as every write | — |

### Research notes (patterns only)
- **QuickBooks Online**: per-transaction attachments; a global Attachments list with a Links count column; unlinked files can be uploaded first and linked later; filtering unlinked files is weak (community threads). Lesson: keep "waiting" files in a real queue (our To review) and show links on the record.
- **Xero**: Files inbox with "Add to" new transaction; attaching an inbox file to an existing bill had to be done from inside the transaction; auto-match in beta (AU/NZ). Lesson: both directions are wanted (A + B), and matching helps ranking.
- **Odoo**: Documents app can create a record from a PDF; linking a PDF to an existing record has no simple button (forum: Studio workaround); bill → PO link lives in the chatter. Lesson: generic links without a visible list get lost.
- **Morning (Green Invoice), iCount, Rivhit**: issuing a document "based on" another carries the link on the income side (our `chain[]`); expense-side attachments are files on the expense. We found no public help page showing linking an outside delivery note to an invoice in these three (not verified). Israeli public-sector buyers do require delivery notes beside an invoice (MoD supplier annex, 2017), which is the income-side use case.

---

## 7. Proposed glossary rows (add in the same change; `npm run i18n:glossary`)

| id | en | ar | he | Note |
|---|---|---|---|---|
| link-document (P) | Link a document | ربط مستند | קישור מסמך | Action row and the pane's title. Verbal noun. |
| link-to (P) | Link to… | ربط بـ… | קישור ל… | B's action on a file. |
| unlink (P) | Unlink | إزالة الربط | הסרת הקישור | Never «إلغاء الربط»: إلغاء is the cancelled-document word (ملغى). |
| unlinked (P) | Unlinked | أُزيل الربط | הקישור הוסר | Toast. |
| order | Order | طلبية | הזמנה | A buyer's order (purchase order). Not «أمر شراء» (formal, rare); not «طلب» (also "request"). |
| linked-state (P) | Linked | مرتبط | מקושר | A file already linked here. |
| attach-as-receipt (P) | Attach as receipt | إرفاق كإيصال | צירוף כקבלה | Filing, clears Needs receipt. |
| matches (P) | Matches | يطابق | תואם | Group heading in pickers. |
| delivery-note (exists) | Delivery note | شهادة إرسال | תעודת משלוח | First UI use. **Unconfirmed** Arabic: ask a native reviewer whether «شهادة إرسال» or «إشعار تسليم» / «سند تسليم» is what Arab-Israeli traders say; keep the row ⚠ until then. |

---

## 8. Icons

The list stays iconless (MUT-2132 §0). Used, in the set: `link` (Link row: optional, text-only by default), `upload`, `scan`, `photo`, `file`, `search`, `close` (C's dismiss), `offline`, `undo`.
**Needs icons** (order through the moments pass): **`delivery-note`**, **`order`** (with the existing `quote`, `transaction-invoice` gaps, all four needed before rows get leading icons). C's suggestion row uses no icon (the dashed outline marks it). The wireframe shows only labelled placeholders.

---

## 9. /apple-design check (per alternative)

- **Response:** Link presses in on pointer-down (portal `press`, phone `pressScale` 0.96); the new row appears on the same frame the pane closes.
- **Spatial consistency:** A's pane swaps in from the inline end and returns to the Link row; the phone sheet rises from the row and goes back to it. B's notice "Show" lands the person on the target with the row tinted. C's suggestion row slides into the list position it will take.
- **Forgiveness:** Unlink is Undo, no confirm; files are never deleted by unlinking.
- **Restraint:** no counts, no badges, no new tab; C's suggestion is one dashed row.
- **Reduced motion:** tint and slide become a cross-fade (`reduceMotionFade`).
- **Haptics (decided by the moments pass):** candidate a light tick on Link (phone).

---

## 10. The three alternatives

| | A · Link from the page | B · Link from the paper | C · Suggest the link |
|---|---|---|---|
| Thesis | The place you look at is where you add: a "Link a document" row ends the list and opens a two-step pane (file → kind). | Files are linked where they wait: To review and Documents get "Link to…" with a smart target search; the page only lists. | The reader proposes: a read file that matches shows on its target as one quiet row with Link; manual = A's row. |
| Best at | Income side (PO, delivery note from another app), one-off links, the accountant's request "attach the delivery note to this bill" | Batches: ten delivery-note photos from the yard, linked one after another from the queue | Repeat suppliers whose papers carry the bill number; zero typing |
| Costs | Starting from a waiting photo means opening the target first | No way to start from the bill; empty pages give no hint; a search step every time | Reader accuracy; matching rules to build and tune; a suggestion may sit unused |
| Learns from | QuickBooks attachment box on the transaction; MUT-2132 list | Xero Files inbox "Add to"; QuickBooks Attachments list | Xero auto-match (beta); our MUT-1362 duplicate matching |

### Recommendation: **A, with B's "Link to…" on To review and Documents as the second entry, and C's matching used only to rank** (Matches group in both pickers, kind preselected).
- A covers all three targets and the income side, where files rarely wait in To review.
- B's entry costs one action and a picker that A already needs in reverse; it serves the yard-photo batch.
- C's unprompted row is the riskiest part (false matches next to money rows on a legal document page) and the least needed until we see how often links are made. Ship the matching as ranking now; promote it to a suggestion row later if `paper_link_created {via}` shows people pick the top match most of the time.

### Analytics (to add to `docs/analytics/events.json` with the tickets)
- `paper_link_created {target: issued|bill|expense, kind, via: page|link_to|suggestion|drop, source: upload|to_review|documents, reader_kind_kept: bool, rank}`
- `paper_link_redirected {to: attach_receipt|attach_payment|apply_credit}`
- `paper_link_removed {target, kind, undone: bool}`
- C only: `paper_link_suggestion_shown`, `…_dismissed`.
