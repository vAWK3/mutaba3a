# MUT-1400 gaps: UX for MUT-1451 (documents gallery) and MUT-1582 (business customers, send after issuing)

ux-architect (epic-ops), 2026-12-09. **Basel picked A for both tickets (2026-12-09, "take all recommendations"); all nine answers in §3 stand as recommended. This document is now the refined A; §5–§8 hold the changes since the pick, the /apple-design pass, the build outlines and the moments list.** The server half of MUT-1582 is MUT-1621 (Customer.kind, contactName, the Attn line, IssuerDetails.offerSendAfterIssue). Inputs: MUT-1451, MUT-1582 and their links (1411, 1412, 1435, 1184, 1406, 1438, 1439, 1584/1590), `.claude/designs/mut-1400/` (layout B picked: table + drawer, no confirm step), `.claude/designs/mut-1584/ux.md` (bar + "issued" moment), mac-main bf6b7ba8a code (`ClientBookPage`, `ClientReceiptPane`, `ReceiptCard`, `ReceiptPreview`, `ReceiptsGallery`, `ClientInvoices`, `ClientBusinessDetails`, `IssuedActionBar`, the server's `writability.ts`, `receipts.ts`, `issuing.ts`, `external-invoices.ts`, `attachments.ts`), phone `customer_edit_sheet.dart`, `issued_document_screen.dart`. Research: `research.md`. Wireframes: `wireframes.html` (section 1 = MUT-1451, section 2 = MUT-1582; A/B/C each; ar/en; light/dark; states).

Already decided, not re-asked: Hebrew לקוח for both; «رقم المشتغل أو رقم الشركة» / «מספר עוסק או ח.פ.» as the one combined label (MUT-1406); no confirm/approve step; drawer-first; icons only from our set (wireframes use labelled placeholders); minimal copy, no explainer lines; 24-hour times, Levantine months.

---

## Part 1. MUT-1451: the client's documents as a gallery

### 1.0 Server finding (the ticket's open risk): no new endpoint is needed

An accountant reads a shared profile through the profile routes; `accountantMayRead` (server/src/auth/writability.ts) opens every GET whose scopes are all in `ACCOUNTANT_DOMAINS` (`expenses, payments, attachments, summaries, conversions, customers, projects, issuing, bills`), minus `ACCOUNTANT_EXCLUDED_ROUTES`.

| Documents | Endpoint (scope) | Accountant | Gallery use |
|---|---|---|---|
| Expense receipts, the whole library (filed and to review), outside the entries list | `GET /v1/receipts` (expenses:read), filters `filingStatus`, `invoiceFrom/invoiceTo`, `uploadedFrom/To`, `invoice=none`, `sort`, cursor, `matchingCount` on page 1 | **yes** | Out side. `ReceiptCard` already reads it. |
| Receipt thumbnail / original | `GET /v1/receipts/{id}/download` (expenses:read; server thumbnail incl. PDFs, MUT-1332) | **yes** | Card image and preview. |
| Counts | `GET /v1/receipts/counts` (expenses:read) | **yes** | (counts per filing status; the In/Out count line comes from `matchingCount` + the issued list) |
| Zip of selected receipts | `POST /v1/receipts/zip-ticket` (listed in `ACCOUNTANT_READ_POSTS`, MUT-1336) | **yes** | Not in v1 (the period downloads already exist). |
| Issued documents | `GET /v1/issued-documents?from&to` (issuing:read) | **yes** (ClientInvoices uses it) | In side. |
| Issued document PDF | `GET /v1/issued-documents/{id}/pdf` (issuing:read; not a counted copy) | **yes** (`api.viewPdf`) | Preview. |
| Invoices issued elsewhere (MUT-1294) | `GET /v1/issuing/external-invoices`, `…/{id}/file` (issuing:read) | **yes** | In side. |
| Income-invoice inbox (MUT-507) | `/v1/income-invoices*`, `/v1/invoice-copies*` | **no** (ADR-448 d2, excluded) | Not shown. |
| Payment / customer attachments | `GET /v1/attachments?paymentId|customerId|projectId` (attachments:read) | yes, but only per parent, no period list | Not in v1 (open question Q3). |

So: **Out = `GET /v1/receipts`; In = issued documents + invoices issued elsewhere.** This is the same content as the period's documents zip (MUT-1170: `receipts/` + `issued/`). The portal merges two or three cursor lists client-side by date. Technical notes for the planner (not Basel's): period → `invoiceFrom/invoiceTo` (receipts with no invoice date fall outside a period; add a second `invoice=none` + `uploadedFrom/To` page so none vanish); the merge pages by date across sources (take the next page of whichever source is oldest-first exhausted); `ReceiptCard` and `ReceiptPreview` already take a `profileId` and work under the accountant's profile header; no OpenAPI change. Recommended (not required) later: a thin `GET /v1/clients/{profileId}/documents` aggregate only if the merge proves slow.

### 1.1 IA

| Object | ar | en | he |
|---|---|---|---|
| Documents (the gallery's things) | المستندات | Documents | מסמכים |
| Table / Gallery | جدول / معرض | Table / Gallery | טבלה / גלריה |
| All / Income / Expenses (the In / Out filter) | الكل / الدخل / المصاريف | All / Income / Expenses | הכל / הכנסות / הוצאות |
| Receipt (Out) | إيصال | Receipt | קבלה |
| Issued document (In) | its type: فاتورة ضريبية 1047 | Tax invoice 1047 | חשבונית מס 1047 |
| Issued elsewhere (In) | صادرة من مكان آخر | Issued elsewhere | הופק במקום אחר |
| To review (an unfiled receipt) | للمراجعة | To review | לבדיקה |

**Why Income / Expenses and not In / Out:** the page's side filter already says «المصاريف» and «الدخل»; new words for the same split would be two vocabularies on one page (Says only what's needed). The URL keeps `kind=income|expense`, shared by Table and Gallery, so switching views keeps the filter.

**Where:** `/client-books/$profileId` (the client's book). Recommended A: in the Entries view, a `Table | Gallery` control at the end of the main column's header, `?layout=gallery` in the URL. In Gallery, the side Type checkboxes are replaced by the All / Income / Expenses segmented control above the grid (one control, same `kind` param). Period, totals, payables and downloads stay in the side pane. The Invoices and Payroll views are unchanged.

Entry points: the client book page (desk row › Full details is MUT-1412; the book itself is the existing link from the desk). The gallery opens on the last-used layout for this browser (URL first, then a per-viewer `localStorage` convenience).

### 1.2 Journey
- **End of VAT period:** Suha opens Haddad Studio's book, Quarter, Gallery, Expenses. She steps through 22 receipts with → in the preview, checking vendor, amount and date against the photo; one shows "To review": the client hasn't filed it yet, she will ask (MUT-1561 inquiries is the later link).
- **A missing invoice question:** Income, this month: four tiles: three tax invoices and one issued elsewhere. She opens 1047's PDF, done.
- **The hundredth time:** the URL remembers `layout=gallery&kind=expense&preset=quarter`; she bookmarks it.

### 1.3 Flows

**G1 Switch to Gallery.** Table | Gallery → the grid replaces the entries table; filter state kept; focus stays on the control; event `client_documents_view { view }`.

**G2 Filter.** All / Income / Expenses (segmented, `kind`); period from the side pane. The count line under the control: All → "38 documents · 16 income · 22 expenses"; filtered → "22 documents". Changing the filter resets paging; the grid keeps its scroll top.

**G3 Load.** Newest first (document date: invoice date for receipts, issue date for issued). 48 per page; "Show more" (the existing button pattern, as the table) rather than infinite scroll: an accountant counts. Cards ask for their thumbnail only once in view (`useSeen` in `ReceiptCard`).

**G4 Open.** A card opens the preview (A: drawer `?doc=<kind>:<id>` over the page, read-only; ‹ › and ←/→ step through the filtered list, "3 / 38"). Receipt: `ReceiptPreview` (Fit / Actual size, Open full size, Download). Issued: the PDF in a frame (`api.viewPdf` blob), Download. Escape/✕/scrim close; focus returns to the card.

**G5 Not previewable.** A file with no thumbnail and that the browser can't show (missing thumbnail and failed original, an unsupported type) → a file-name tile on the card (`receipt-0412.pdf`) and, in the preview, the name with Download only.

**G6 No longer shared.** Any read answering 404 (`isClientGone`) → the existing "no longer shared" state of the page (Scene `share-ended`, back to Client books). An open preview closes.

### 1.4 States (gallery)

| State | Shows |
|---|---|
| Loading | 8 card skeletons (existing `Skeleton` style) |
| Normal | cards; count line |
| Empty, unfiltered (no documents in the period) | "No documents in this period." |
| Empty, filtered | "No income documents in this period." / "No expense receipts in this period." |
| Error | existing `Unreachable` + Retry |
| Not previewable | file-name tile; preview has Download only |
| To review | small neutral chip «للمراجعة» on the card |
| No longer shared | existing NoLongerShared |
| Offline | the shell's offline state; loaded thumbnails stay; Download disabled |
| Preview loading / failed | `BrandLoader` / "Couldn't load this file." + Download |

Phone and iPad: follow-up ticket (MUT-1438 covers the desk; a phone gallery follows). The narrow portal (≤ 600 px): two-column grid, the segmented control full width, the preview as a bottom sheet with swipe between documents.

### 1.5 Copy deck (MUT-1451)

| Key | ar | en | he |
|---|---|---|---|
| clientBooks.layout.table / gallery | جدول / معرض | Table / Gallery | טבלה / גלריה |
| clientBooks.side.all / income / expenses | الكل / الدخل / المصاريف | All / Income / Expenses | הכל / הכנסות / הוצאות |
| clientBooks.docs.countAll | {n} مستندًا · {in} دخل · {out} مصاريف | {n} documents · {in} income · {out} expenses | {n} מסמכים · {in} הכנסות · {out} הוצאות |
| clientBooks.docs.count | {n} مستندًا | {n} documents | {n} מסמכים |
| clientBooks.docs.empty | لا مستندات في هذه الفترة. | No documents in this period. | אין מסמכים בתקופה הזו. |
| clientBooks.docs.emptyIncome | لا مستندات دخل في هذه الفترة. | No income documents in this period. | אין מסמכי הכנסה בתקופה הזו. |
| clientBooks.docs.emptyExpenses | لا إيصالات مصاريف في هذه الفترة. | No expense receipts in this period. | אין קבלות הוצאה בתקופה הזו. |
| clientBooks.docs.toReview | للمراجعة | To review | לבדיקה |
| clientBooks.docs.elsewhere | صادرة من مكان آخر | Issued elsewhere | הופק במקום אחר |
| clientBooks.docs.position | {i} من {n} | {i} of {n} | {i} מתוך {n} |
| clientBooks.docs.previous / next | السابق / التالي | Previous / Next | הקודם / הבא |
| clientBooks.docs.failed | تعذّر تحميل الملف. | Couldn't load this file. | לא ניתן לטעון את הקובץ. |
| (reused) download, close, loadMore, gone.*, Unreachable | existing keys | | |

Arabic plural forms via ICU (`{n, plural, …}`; مستند/مستندان/مستندات/مستندًا). Copy goes through `arabic-copy-pass` before build; review on the Review Desk.

### 1.6 Analytics (register in `docs/analytics/events.json`, emitter portal, no names, amounts or ids)
- `client_documents_view { view: table|gallery }` on switching.
- `client_documents_filtered { side: all|income|expenses }` (debounced 1 s, as `trackReceipts`).
- `client_document_opened { side: income|expenses, source: receipt|issued|external, previewable: bool, via: card|step }`.

### 1.7 QA scenarios (`qa/features/portal/client-books.yaml`)
- `documents-gallery` — Table → Gallery; cards show; count line; reload keeps Gallery (URL).
- `documents-filter` — Income → only issued / elsewhere tiles, count "4 documents"; Expenses → only receipts; empty filtered state on a month with no income.
- `documents-preview-step` — open a receipt, → steps to the next, "2 of 22", Escape returns focus to the card.
- `documents-not-previewable` — seeded receipt without a thumbnail and a failing original → file-name tile, Download only.
- `documents-revoked` — owner stops sharing while the gallery is open → no-longer-shared state.

### 1.8 Alternatives (wireframes section 1)

| | Thesis | Best at | Costs | Learns from |
|---|---|---|---|---|
| **A (picked)** | The ticket as written: Table / Gallery inside Entries; one All / Income / Expenses control; a preview drawer that steps ‹ ›. | Reuses `ReceiptCard`, `ReceiptPreview`, `Drawer`, the URL search; one new control; checks a period card by card. | The grid is flat (no month headers); stepping is the only fast path. | Xero Files toggle, Dext in/out, morning's issued tiles |
| B | Documents as its own view (Entries · Documents · Invoices · Payroll), a dense contact sheet under month headers, a full-screen viewer with a filmstrip. | Scanning a year: months read at a glance; the viewer is the biggest image. | A fourth view beside Invoices (which already lists issued documents); a full-screen viewer is a new pattern (not drawer-first). | Apple Photos, Dext viewer |
| C | Master-detail: a narrow list of documents and a large preview beside it; ↑/↓ move. | The fastest sequential check on a wide screen, no open/close. | Small thumbnails; on the narrow portal it degrades to a list + pushed preview; a second layout to maintain beside the owner's gallery. | Hubdoc |

Recommendation: **A.** It is what the acceptance criteria describe, reuses the owner's components (the ticket asks for it), stays drawer-first, and its ‹ › stepping gives most of C's speed. Take one thing from B if Basel wants it: month headers inside the grid when the period is longer than a month.

---

## Part 2. MUT-1582: business customers and the send after issuing

### 2.1 IA

| Object | ar | en | he |
|---|---|---|---|
| Customer (a business's own) | زبون (today عميل; MUT-1433 owns the rename) | Customer | לקוח |
| Person / Business (kind) | شخص / مصلحة | Person / Business | אדם / עסק |
| Business name | اسم المصلحة | Business name | שם העסק |
| Contact name | اسم جهة الاتصال | Contact name | איש קשר |
| VAT file or company number (existing `taxId`) | رقم المشتغل أو رقم الشركة | VAT file or company number | מספר עוסק או ח.פ. |
| Setting | اعرض الإرسال بعد الإصدار | Offer to email after issuing | להציע שליחה במייל אחרי הפקה |
| Send (MUT-1411 drawer) | أرسل بالبريد | Send by email | שליחה במייל |

**Data (planner, technical):** `Customer.kind: PERSON | BUSINESS` (new, default derived on backfill: a `taxId` → BUSINESS, else PERSON) and `Customer.contactName` (nullable). `name` stays the display and printed name (= business name for BUSINESS). Company number check: the existing taxId validator (9 digits, check digit; ID and company numbers share the algorithm). Setting: `IssuerDetails.offerSendAfterIssue: boolean` default false (per business profile), behind `DOCUMENT_SEND`. Extra recipients are per send (not saved) in v1.

**Where:**
- Customer form: the Add customer drawer and the customer page's Details card (MUT-1411's card, which this extends: kind, business name, contact name).
- Customer card (page head and pickers): business name, then the contact name on the second line ("Rami Haddad").
- Setting: Invoicing settings (the business profile's documents settings, next to `defaultDocumentsPreference`).
- Send: the issued document page (MUT-1590 bar; main button Send while unsent).

### 2.2 The rule with MUT-1590 (no second ask)

After issuing, the portal lands on `/p/$id/documents/issued/$docId?issued=true` (the "issued" moment, MUT-1584 F2), whose main button is **Send** while unsent.
- **Setting off:** exactly MUT-1584 (moment + main button Send). No popup.
- **Setting on (A):** the moment opens MUT-1411's Send drawer by itself, instead of focusing the main button. This *is* the page's first Send prompt, not a second one. Closing it sends nothing, the page stays with its normal main button (Send), and nothing else asks again: no toast, no re-open on reload (`?issued=true` is consumed).
- Phone (MUT-1439 + follow-up): the same rule on `IssuedDocumentScreen`: setting on → the Send sheet rises after the issued moment.

### 2.3 Flows

**C1 Add / edit a customer (A).** Person | Business at the top (Person default for a new customer; existing customers per backfill). Business: Business name, VAT file or company number (typing a full 9-digit company number runs the MUT-642 lookup, which fills an empty Business name and address), Contact name, Email, Phone, Address. Person: Name, ID or VAT file number, Email, Phone, Address. Switching kind keeps typed values. Invalid number → "Not a valid number" under the field; Save disabled.

**C2 Turn the setting on.** Invoicing settings › "Offer to email after issuing" switch. Off by default. With `DOCUMENT_SEND` off the row is absent.

**C3 After issuing, setting on.**
1. Issue succeeds → issued page → Send drawer opens (from the bar's main button, back to it on close).
2. **To:** the customer's email as a chip (Contact name shown beside it for a business); "+ Add email" field below: typing an address and Enter/comma/blur makes a chip; invalid → the field stays red with "Not a valid email", no chip; duplicates ignored; max 5 recipients (planner can tune).
3. **No email on the customer:** To is an empty field with focus; the first address typed gets "Save to customer" (checked, MUT-1435 `saveToCustomer`; never overwrites).
4. **Consent (MUT-1184):** for each address with no GIVEN consent, the chip carries a checkbox row under To: "rami@… agreed to get documents by email". Send stays disabled until every unchecked-consent address is either ticked or removed. Nothing goes to an address without it.
5. **Send** ("Send to 2") → one action; per recipient a `POST /v1/issued-documents/{id}/send` (MUT-1435 takes one `to`; the portal fans out with one idempotency key per address). Sending: button busy. All sent → drawer closes, the status line tints and reads "Sent · rami@… +1 · 14:32" (MUT-1584 AD7). Partly failed → drawer stays, the failed chip turns rose "Not sent", "Try again" resends only those.
6. **Close (✕, Escape, scrim):** sends nothing; page as MUT-1584 with main Send.

Edges: offline → Send disabled (drawer still opens; shell offline state). 429 rate limit → "Too many sends. Try again later." 409 consent (race) → that chip shows its consent row. Accountant or signed-out portal → no setting, no drawer. A document issued with no customer (walk-in) → To empty, no Save to customer.

### 2.4 States

| Screen | States |
|---|---|
| Customer form | Person · Business · lookup found (name filled) · invalid number · saving · conflict (existing) · save failed |
| Customer card | Person (name) · Business (business name + contact) · no email yet |
| Invoicing setting | off (default) · on · absent (flag off) |
| Send drawer (after issue) | with email · no email (save to customer) · extra emails · invalid extra · consent needed (per address) · sending · sent (drawer closes, status line) · partly failed · failed · rate limited · offline |
| Issued page after close | main Send, no second prompt |

### 2.5 Copy deck (MUT-1582; send strings shared with MUT-1411 F9)

| Key | ar | en | he |
|---|---|---|---|
| customer.kind.person / business | شخص / مصلحة | Person / Business | אדם / עסק |
| customer.businessName | اسم المصلحة | Business name | שם העסק |
| customer.contactName | اسم جهة الاتصال | Contact name | איש קשר |
| customer.name | الاسم | Name | שם |
| tax.vatOrCompany | رقم المشتغل أو رقم الشركة | VAT file or company number | מספר עוסק או ח.פ. |
| customer.idOrVat (person) | رقم الهوية أو رقم المشتغل | ID or VAT file number | ת.ז. או מספר עוסק |
| customer.email / phone / address | البريد / الهاتف / العنوان | Email / Phone / Address | דוא״ל / טלפון / כתובת |
| client.invalid | رقم غير صحيح | Not a valid number | מספר לא תקין |
| settings.offerSend | اعرض الإرسال بالبريد بعد الإصدار | Offer to email after issuing | להציע שליחה במייל אחרי הפקה |
| send.title | أرسل بالبريد | Send by email | שליחה במייל |
| send.to | إلى | To | אל |
| send.add | أضف بريدًا | Add email | הוספת מייל |
| send.invalidEmail | بريد غير صحيح | Not a valid email | מייל לא תקין |
| send.saveToCustomer | احفظه للزبون | Save to customer | לשמור ללקוח |
| send.consent | {email} وافق على استلام المستندات بالبريد | {email} agreed to get documents by email | {email} הסכים/ה לקבל מסמכים במייל |
| send.goN | أرسل إلى {n} | Send to {n} | שליחה ל-{n} |
| send.go | أرسل | Send | שליחה |
| send.sent | أُرسلت · {email} · {time} | Sent · {email} · {time} | נשלח · {email} · {time} |
| send.sentMore | أُرسلت · {email} +{n} · {time} | Sent · {email} +{n} · {time} | נשלח · {email} +{n} · {time} |
| send.notSent | لم تُرسَل | Not sent | לא נשלח |
| send.failed | لم تُرسَل. حاول مجددًا. | Not sent. Try again. | לא נשלח. נסו שוב. |
| send.retry | حاول مجددًا | Try again | לנסות שוב |
| send.rateLimited | إرسالات كثيرة. حاول لاحقًا. | Too many sends. Try again later. | יותר מדי שליחות. נסו מאוחר יותר. |

(B's extra: issue.issueAndSend أصدر وأرسل / Issue and send / הפקה ושליחה; issue.issueOnly أصدر فقط / Issue only / הפקה בלבד. C's extra: send.later لاحقًا / Later / אחר כך; customer.contacts جهات الاتصال / Contacts / אנשי קשר; customer.getsDocs يستلم المستندات / Gets documents / מקבל מסמכים.)

The email itself (subject, body, no amounts in the subject) is MUT-1435's mail copy, not changed here.

### 2.6 Analytics
- `customer_saved { kind: person|business, has_contact: bool, has_email: bool, surface }` (existing customer save event extended if one exists; otherwise new).
- `send_after_issue_setting { on: bool }`.
- `document_sent { channel: email, recipients: 1-5, place: after_issue|page, surface }` (extends the shape's `document_sent { channel }`).
- `after_issue_send_closed { sent: false }` when the auto-opened drawer closes without sending (tells us whether the setting helps).
- `issued_document_action` (MUT-1590) unchanged; the auto-open is not an action.

### 2.7 QA scenarios
`qa/features/portal/invoicing.yaml`:
- `customer-business-form` — Business, company number 515… (lookup fills the name), contact name, email → card shows business name and contact.
- `customer-number-invalid` — wrong check digit → "Not a valid number", Save disabled.
- `send-after-issue-off` — setting off → issue → page with main Send, no drawer.
- `send-after-issue-email` — setting on → issue → drawer with the customer's email → Send → status line "Sent · …".
- `send-after-issue-extra` — add a second address (one invalid first) → "Send to 2" → both recorded.
- `send-after-issue-no-email` — customer without email → type it, Save to customer → sent; customer card now shows it.
- `send-after-issue-consent` — address without consent → Send disabled until ticked.
- `send-after-issue-close` — close the drawer → nothing sent, main Send, reload doesn't re-open.
Phone (follow-up of MUT-1439): `qa/features/ios/issuing.yaml` `send-after-issue-email`, `customer-business-form`.

### 2.8 Alternatives (wireframes section 2; the form part and the send part can be mixed)

| | Customer form | After issuing | Best at | Costs | Learns from |
|---|---|---|---|---|---|
| **A (picked)** | Person / Business switch at the top; labels follow the kind. | The setting makes the page's own Send drawer open by itself; extra emails as chips; consent per address. | One ask (satisfies the MUT-1590 note by construction); reuses MUT-1411's drawer; leaves `IssueDocumentDrawer` alone (mini-crm-83 is changing it). | A new `kind` field and backfill. | Zoho, morning, Stripe |
| B | No kind: Name, then "+ Contact name" (progressive); a business is whatever has a number or a contact. | "Issue and send" inside the issue drawer: recipients row above the footer when the setting is on; nothing after. | Fewest steps (one button issues and sends). | Touches `IssueDocumentDrawer` while mini-crm-83 changes it; consent inside an already long drawer; a failed send after a successful issue needs its own state in the issue drawer; labels can't say "Business name". | QuickBooks "Save and send", morning's issue form |
| C | Business card + a Contacts card (people, each with "Gets documents"), Xero-style. | No popup: an inline Send card at the top of the issued page, recipients ticked from the contacts, Send / Later. | Several contacts per business, ready for later. | More model (contacts table), more UI than the ticket asks; the inline card competes with the bar's main Send (two Sends on one page). | Xero contact persons |

Recommendation: **A** for both parts. Reasons: (1) it is the only option where the after-issue ask and the page's Send are literally the same control, which is what the MUT-1584 planner asked for; (2) Fewest decisions: the form asks one question (Person or Business) and the labels do the rest; (3) zero overlap with the issue drawer being rebuilt by mini-crm-83; (4) MUT-1411's drawer is extended (chips, consent per address), not duplicated.

---

## 3. Product questions (all answered by Basel on 2026-12-09 as recommended)

1. **MUT-1451 filter words:** In / Out (ticket) vs Income / Expenses (the page's existing words). Recommend **Income / Expenses**.
2. **MUT-1451 unfiled receipts:** show receipts the owner hasn't filed yet ("To review") in the accountant's gallery? Recommend **yes, with a «للمراجعة» chip** (the library is shared; the accountant checks completeness).
3. **MUT-1451 income attachments:** files attached to payments/customers (`/v1/attachments`) are readable but have no period list. Recommend **leave out of v1**; In = issued documents + invoices issued elsewhere (same as the documents zip). The income-invoice inbox stays excluded (ADR-448).
4. **MUT-1451 layout:** A, B or C. Recommend **A**.
5. **MUT-1582 print the contact on the document?** Recommend **yes, "Attn: {contact}" (לידי / لعناية) under the business name** on issued PDFs when set; otherwise the field only serves the send. (Touches the PDF template: MUT-566 rules allow it; one line.)
6. **MUT-1582 existing customers' kind:** recommend **backfill: a taxId → Business, else Person**; the owner can switch.
7. **MUT-1582 extra recipients:** saved on the customer for next time, or per send? Recommend **per send in v1** (no new customer field; Stripe-style CC later if asked).
8. **MUT-1582 setting wording:** the ticket says "After issuing, email the document to the customer", which reads like an automatic send. Recommend **"Offer to email after issuing"** (it opens Send; nothing goes without a click, per the ticket's scope).
9. **MUT-1582 layout:** A, B or C. Recommend **A**.

## 4. Placeholders for the moments-designer
Superseded by §8 (none needed).
- Haptics (phone follow-ups): light on stepping between documents; success on Send (MUT-1439 already has it).


---

## 5. Changes since the pick

Marked **[visible]** where it alters what Basel saw in the A frames; the rest is behaviour he could not see in a static frame.

### MUT-1451
1. **[visible]** The count line moved onto the same row as All / Income / Expenses (end side), instead of a line under it. Grouping & mapping; one less row above the grid.
2. **[visible]** An issued-document tile shows type, number and (when so) «صادرة من مكان آخر» only; the customer appears once, in the line under the tile (it was shown twice).
3. Previous is disabled on the first document and Next on the last; on the narrow portal the sheet rubber-bands at both ends.
4. Stepping slides the preview in the direction of travel (←/→ mirrored in RTL: in Arabic and Hebrew, ← is Next); a press during a slide retargets.
5. Thumbnails fade in (150 ms) when loaded; the skeleton has the card's shape.
6. Narrow portal: sideways drag between documents follows the finger 1:1; a downward flick closes the sheet.

### MUT-1582
1. **[visible]** After a successful send on an owed invoice, the bar's main button becomes **Record payment** (MUT-1590 rule 2: not out → Send; owed → Record payment). The earlier frame showed Download.
2. **[visible]** The customer card dropped the «مصلحة» chip next to the name; the contact line («جهة الاتصال: رامي حداد») already says it is a business.
3. **[visible]** An extra address is validated on Enter, comma or blur, not while typing. The earlier frame showed "Not a valid email" mid-typing; now there are two states: typing (no error) and invalid after Enter.
4. Added states: rate limited (banner, Send disabled) and offline (Send disabled, shell offline state).
5. Phone: the Send sheet rises from the bar's Send button and drags down to close; closing sends nothing. Success haptic on the frame the status line tints.

## 6. /apple-design pass (refined A)

### MUT-1451
| # | Principle | Finding → change |
|---|---|---|
| 1 | Response | Card `:active` scale .98 on pointer-down; the preview's ‹ › react on press. |
| 2 | Spatial consistency | Drawer in from the inline end, out the same way; focus returns to the opening card; the sheet (narrow) comes up from the bottom and returns there. |
| 3 | Interruptibility | Stepping animates from the current position; a second press retargets instead of queueing. |
| 4 | Direct manipulation | Narrow sheet: 1:1 horizontal drag between documents, rubber-band at the ends, flick-down dismiss with momentum projection (decision by velocity sign). |
| 5 | Grouping & mapping | Filter + count in one row directly above the grid (change 1). |
| 6 | Simplicity | Customer shown once per issued tile (change 2); no new words: the page's own Income / Expenses. |
| 7 | Wayfinding | "3 of 38"; Escape/✕/scrim close; ‹ Client books stays. |
| 8 | Materials (dim to focus) | Preview drawer keeps the scrim: checking one document is a focused task. |
| 9 | Craft | Numbers in Plex Mono, tabular, LTR-isolated in RTL rows; Levantine months; amounts never wrap. |
| 10 | Reduced motion | Slides and the drawer become a 150 ms cross-fade. |

### MUT-1582
| # | Principle | Finding → change |
|---|---|---|
| 1 | Purpose | One ask: the setting changes only whether the page's own Send opens by itself (no second prompt, no toast, no re-open on reload). |
| 2 | Spatial consistency | Desktop drawer from the inline end; phone sheet from the bar's Send button, back to it. |
| 3 | Feedback: validation inline | Addresses checked at Enter/comma/blur (change 3); company number check digit as the field loses focus. |
| 4 | Grouping & mapping | Each consent tick under its address; "Send to 2" counts what will go. |
| 5 | Feedback: completion | Drawer closes on the same frame the status line tints; phone success haptic on that frame (Harmony); main button moves on (change 1). |
| 6 | Agency / forgiveness | Partly failed: ✓ on what went, Try again only for the failed one; a removed chip can be typed back; closing sends nothing. |
| 7 | Simplicity | No «مصلحة» chip on the card (change 2); Person/Business is the only question in the form; labels follow it. |
| 8 | Familiarity | Chips for recipients (mail clients); the same drawer as Send from the page (MUT-1411). |
| 9 | Craft | Emails and numbers LTR inside RTL; contact name `dir="auto"`. |
| 10 | Reduced motion | Drawer/sheet fade 150 ms. |

## 7. Build outlines (portal)

### MUT-1451 — Client books: documents gallery (portal)
- **Files:** `src/hosted/pages/client-books/ClientBookPage.tsx` (layout control, gallery branch, hide Type checkboxes in Gallery), new `ClientDocumentsGallery.tsx` (grid, filter row, count, paging), new `ClientDocumentPreview.tsx` (drawer, stepping), `clientBooksRules.ts` (`layout` and `doc` in `ClientBookSearch`; merge-by-date helper), `src/hosted/data/clientBooksQueries.ts` (`useClientDocuments(profileId, period, kind)`: `api.listReceipts` with `invoiceFrom/To` + an `invoice=none` page by upload date, `api.issuedDocuments`, external invoices list), router search schema for `/client-books/$profileId`, i18n ar/en/he, `docs/analytics/events.json`, `portalAnalytics.ts`.
- **Reuse:** `ReceiptCard` (thumbnail, `useSeen`, image/PDF/file-name), `ReceiptPreview` (Fit / Actual size, Open full size, Download), `Drawer`, `SegmentedControl`, `Skeleton`, `Unreachable`, `isClientGone` + `NoLongerShared`, `api.viewPdf` + the PDF frame as in `ClientInvoices`, the load-more `Button` pattern. No new server endpoint (§1.0).
- **ACs:** (1) Table / Gallery in Entries, `?layout=gallery`; (2) every READY receipt and every issued / issued-elsewhere document in the period, newest first, 48 a page, Show more; (3) All / Income / Expenses = the `kind` param shared with Table, count line as §1.5; (4) empty unfiltered / filtered, loading, error, offline; (5) not previewable → file-name tile, Download only; (6) «للمراجعة» chip on unfiled receipts; (7) preview drawer `?doc=`, ‹ › and ←/→ (mirrored in RTL), "i of n", focus back to the card; (8) 404 → no longer shared; (9) ar/en/he, RTL, reduced motion, 44 px targets; (10) no write endpoints; (11) events §1.6; (12) lint, typecheck, `test:run`, build (Node 22).
- **QA ids** (`qa/features/portal/client-books.yaml`): `documents-gallery`, `documents-filter`, `documents-preview-step`, `documents-not-previewable`, `documents-revoked`.
- **Size:** M. **Build:** sonnet. **Flag:** none needed (read-only, inside an existing page); optional `CLIENT_DOCUMENTS_GALLERY` if the planner wants a dark launch.

### MUT-1582 — Business customers and send after issuing (portal; server = MUT-1621)
- **Files:** `src/hosted/components/AddClientDrawer.tsx` (Person / Business, the new fields), `src/hosted/components/ClientBusinessDetails.tsx` and `src/hosted/pages/views/ClientDetailPage.tsx` (card: business name + contact line; edit form with kind), `src/hosted/components/ClientPicker.tsx` (second line = contact name), `src/hosted/pages/invoicing/InvoicingSteps.tsx` (the setting row beside the documents preference), `src/hosted/pages/views/IssuedDocuments.tsx` (issued page: on `?issued=true` and setting on, open the Send drawer instead of focusing the main button; consume the param), MUT-1411's Send drawer (extend: recipient chips, extra addresses, consent per address, partial failure, fan-out), `src/hosted/api/client.ts` types (from MUT-1621's OpenAPI), i18n ar/en/he, `docs/analytics/events.json`.
- **Reuse:** `Drawer`, `SegmentedControl`, `Input`, the taxId validator + `useBusinessLookup` (MUT-642: fills an empty business name), `IssuedActionBar` (unchanged), MUT-1411's Send drawer and `useSendDocument` (MUT-1435), MUT-1184 consent check (409 `DIGITAL_CONSENT_REQUIRED`), `trackPortal`.
- **ACs:** (1) form Person / Business; Business = business name, VAT file or company number (check digit, lookup), contact name, email, phone, address; Person = name, ID or VAT file number, email, phone, address; switching keeps typed values; (2) card shows business name + "Contact: {name}"; (3) Invoicing settings row "Offer to email after issuing", default off, absent while `DOCUMENT_SEND` is off; (4) setting off → MUT-1584's page unchanged; on → the Send drawer opens on arrival, no other prompt; reload doesn't re-open; (5) To prefilled; extra addresses as chips, validated on Enter/comma/blur, max 5, duplicates ignored; (6) no email → field + "Save to customer" (never overwrites); (7) any address without consent → its tick; Send disabled until ticked or removed; (8) one Send → one `POST …/send` per address, own idempotency key each; partial failure keeps the drawer, Try again resends only failures; (9) success → drawer closes, status line "Sent · {first} +{n} · {time}" tints, main → Record payment when owed; (10) close sends nothing; (11) rate limit, offline, 409 states; (12) accountant and signed-out: no setting, no drawer; (13) events §2.6; (14) ar/en/he, RTL, emails LTR; (15) behind `DOCUMENT_SEND`; lint, typecheck, `test:run`, build (Node 22).
- **QA ids** (`qa/features/portal/invoicing.yaml`): `customer-business-form`, `customer-number-invalid`, `send-after-issue-off`, `send-after-issue-email`, `send-after-issue-extra`, `send-after-issue-no-email`, `send-after-issue-consent`, `send-after-issue-close`.
- **Depends on:** MUT-1621 (server fields + setting + Attn line), MUT-1411 (the Send drawer), MUT-1435 / MUT-1184 (send + consent), MUT-1590 (bar). **Size:** M. **Build:** sonnet.

### Phone parity note for MUT-1439 (mutaba3a-flutter)
MUT-1439 builds the customer Details card and Send by email. To match MUT-1582 it should also (or a small follow-up should):
- `customer_edit_sheet.dart`: a Person / Business `SegmentedButton` at the top; Business shows business name, VAT file or company number (existing lookup fills the name), contact name, email, phone, address; models mirror MUT-1621's API version (cited).
- `customer_details_tab.dart`: business name, then "Contact: {name}".
- Invoicing settings (phone): the same "Offer to email after issuing" switch, reading `offerSendAfterIssue` (one setting per profile, shared with the portal).
- `issued_document_screen.dart` / `issued_moment.dart`: setting on → the Send sheet rises from the bar's Send after the issued moment; drag down or ✕ closes and sends nothing; success haptic on the frame the status tints; main then Record payment when owed. Extra addresses as chips, consent per address, partial failure as the portal.
- ARB ar/en/he parity with §2.5; `flutter analyze` + affected tests via the heavy queue; QA ids `qa/features/ios/issuing.yaml` `send-after-issue-email`, `customer-business-form`.

## 8. Moments for Claude Design

**None.** The gallery's empty states are text, like the client book's table today; not-previewable uses the existing `file` icon (`assets/icons/source/file.svg`); ‹ › are text buttons (a `chevron` icon exists if wanted); the issued moment keeps its existing art; the Send drawer has no art. Haptics (phone): success on send (MUT-1439 already has it), light on stepping between documents (phone gallery follow-up).
