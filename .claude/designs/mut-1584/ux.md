# MUT-1584 Issued document: one place for its actions and state — UX

ux-architect (epic-ops), 2026-12-09. Inputs: `research.md`, the epic's Shape, glossary page 38862849, guide 38830081, `IssuedDocuments.tsx` (`IssuedDocumentPage`), `MoreActionsMenu.tsx`, `RecordPaymentDrawer.tsx`, the phone `issued_document_screen.dart`, `DESIGN.md`, MColors. Wireframes: `wireframes.html` (three alternatives, portal + phone). Status: **Basel picked B on 2026-12-09 19:35** and answered Q1, Q2, Q4–Q8 (all as recommended). B is refined in §11–§14; A and C stay below as history. Arabic and Hebrew strings are drafts for `arabic-copy-pass`; English for `/slopmonster`.

**Picked: B (document first, bottom action bar).** My recommendation was A; kept here for the record: it meets all three acceptance criteria with the parts we already have (`Badge`, `Button`, `MoreActionsMenu`, the Record payment drawer, MUT-1411's Send drawer), it is the pattern people know from Stripe, Zoho and morning, and on the phone the main button sits in the thumb zone.

---

## 1. Information architecture

### Objects and names

| Object | en | ar (draft) | he (draft) | Where it comes from |
|---|---|---|---|---|
| Issued document | the document's own title, e.g. Tax invoice 1047 | فاتورة ضريبية 1047 | חשבונית מס 1047 | `docTitle` (shipped) |
| Payment state | Unpaid · Partly paid · Paid · Overdue · Cancelled · Cancelled by credit note | لم يُدفع · دُفع جزئياً · دُفع بالكامل · تأخّر {n} يوماً · أُلغي · أُلغي بإشعار دائن | לא שולם · שולם חלקית · שולם · באיחור {n} ימים · בוטל · בוטל בחשבונית זיכוי | MUT-1605 `settlement` + `overdue` |
| Delivery state | Sent · Shared · Not sent | أُرسل · تمّت المشاركة · لم يُرسَل | נשלח · שותף · לא נשלח | MUT-1605 `delivery` |
| Status line | (no visible label) | | | MUT-1589 |
| Main button | the one filled button; its label is the action | | | MUT-1590 |
| Actions menu | Actions | الإجراءات | פעולות | MUT-1590, `MoreActionsMenu` |

**Arabic gender.** The doc types differ in gender (فاتورة f., إيصال / طلب دفع / إشعار m.), and the table today says مفتوحة / مسدّدة. The draft uses passive impersonal verbs (لم يُدفع، دُفع جزئياً، أُرسل), which never need to agree with the type. Hebrew uses the same impersonal form (לא שולם, שולם חלקית). `arabic-copy-pass` must confirm.

**One word per state (proposal, product question Q5):** **Paid** everywhere. It replaces web "Settled" / مسدّد / מסולק and phone "Paid in full". **Unpaid** replaces "Open" / مفتوحة / פתוח on the documents table (Q6), so a tax invoice and a payment request use the same list. Overdue is a modifier of Unpaid or Partly paid, never a separate stored state (as at FreshBooks and Stripe).

### Where it lives (unchanged routes)
- Portal: `/p/$profileId/documents/issued/$documentId` (`IssuedDocumentPage`), opened from Income › Documents, a client's documents, a payment request's linked documents, and right after issuing (`?issued=true`).
- Phone: `IssuedDocumentScreen`, from This client's documents, the documents list and after issuing.
- Entry points do not change in this epic. List chips (MUT-1585) reuse the same state words and the same chip component.

### What links to what
- Status line → the client (name is a link to the client page, as today).
- Credit note → its original ("Credits Tax invoice 1047" link); the original → its credit notes.
- Payment request → the documents issued for its payments (the existing block).
- Partly paid / Paid → the receipts that paid it (the linked list; v1 shows them only for payment requests as today; tax-invoice receipts are listed when MUT-1605 returns them, otherwise later with MUT-1586).

---

## 2. Journey

| Moment (research §1) | Surface | First action today | First action after this epic |
|---|---|---|---|
| Just issued, customer on the phone or in front of them | phone, portal | Download the original, then switch to WhatsApp/Gmail | **Send** (flag on) or **Share** (phone, flag off): the main button, 1 tap |
| "Send it again, I lost it" | phone, portal | Download, attach | Actions › Send again (2 taps); phone: Actions › Share |
| Customer paid | phone, portal | find "Record a payment and issue a receipt" among 5 equal buttons | **Record payment** is the main button once the document was sent or shared (1 tap) |
| Chasing a late payer | portal | open, read text facts, guess | Overdue chip with days, Still owed in the line; main = Record payment; Send again in Actions |
| Accountant asks for the PDF / a number | portal | Download | Accountant sees the status line, View the PDF, Download |
| Billing the same thing again | portal | Issue a similar document (ghost button) | Actions › Issue a similar document |

The hundredth time: the person opens the page and reads one line (state, what is owed, whether it went out). Their next step is already the filled button. Everything rare is behind Actions.

---

## 3. Flows

### F1 Open a document (every time)
1. Page opens. Status line first (chip + Still owed + due or overdue + delivery), then title, then facts.
2. Main button chosen by the rule table (§5). Actions menu beside it.
3. Loading: the status line and button are skeleton shapes of the same size, so nothing jumps; the button is disabled until state arrives (never shows a guessed action).

### F2 Just issued (`hp-issued-moment`, today's `?issued=true`)
- Today: art + "{document} was issued" + "Download the original to send it to the client." The second line is an instruction, which breaks *no explainer hints*. **Drop it.**
- After: the moment keeps the art placeholder `[D? still: doc issued]` and the title line only, and the page's own main button carries the next step. Flag on → **Send** (focused); phone flag off → **Share**; portal flag off and owed → **Record payment** (Q2 rule; note Download is in Actions in 2 taps).
- MUT-1582's after-issue send popup is a separate epic. If it ships, it and this moment must not both ask: the popup replaces the moment's focus on Send, not adds to it. **Flag for MUT-1582's planner.**

### F3 Send (flag `DOCUMENT_SEND` on, MUT-1411/1435 drawer reused, not redesigned)
1. Main button **Send** (when nothing has gone out) or Actions › **Send again**.
2. Opens MUT-1400 §F9's drawer (portal) / MUT-1439's sheet (phone): To prefilled from the client's email, the consent checkbox only when no consent is on record (MUT-1184), Send.
3. Success: drawer closes, the status line's delivery part changes to "Sent · 9 Dec 14:32 · rami@…" on the same frame (row flash `.row-flash` on the line; no extra toast). The main button re-evaluates (→ Record payment if owed, → Download / Share if not).
4. Failure: the drawer's banner "Not sent. Try again." (F9). The line stays "Not sent" (a bounced send never reads Sent; Shape risk 1).
5. Flag off: Send and Send again do not exist anywhere; "Not sent" is not shown (see Q8).

### F4 Share (phone)
1. Main button **Share** (flag off, nothing out yet) or Actions › Share.
2. Produces a counted copy (as `issuedSharePdf` does today), opens the system share sheet anchored to the button.
3. When the share sheet returns completed, the line reads "Shared · 9 Dec 14:32" (Q1). Cancelled share sheet → nothing changes.

### F5 Record payment (MUT-1591)
1. Main button **Record payment** (when owed and already sent/shared, or flag off on the portal), or Actions › Record payment.
2. Opens the existing `RecordPaymentDrawer` (settle-and-issue, ADR-280), prefilled with `outstanding` in the document's currency, method, date (today), payment account. Title "{amount} left" (shipped).
3. On a payment request the same drawer issues the invoice-receipt (or a receipt for an exempt dealer), as today.
4. Success: drawer closes; the status line changes (Partly paid with the new Still owed, or Paid) with the row flash; `SavedNotice`-style toast "Receipt 2051 issued · Show" (Show opens the new receipt). The main button re-evaluates.
5. Over-amount: the drawer blocks Record (shipped `settleLine` tone "over"). Race (422): the drawer re-reads and shows the new outstanding (shipped).

### F6 Download, Print, View the PDF
- **View the PDF** (MUT-1583): opens the full-screen viewer tab; never a counted copy. Also the PDF thumbnail in the page (A, C) or the page body (B) opens it.
- **Download**: counted copy, file saves; busy state on the menu item / button, failure toast `pdfFailed` (shipped).
- **Print**: counted copy via the copy endpoint; opens the browser print dialog on the produced PDF. The second print reads העתק on the paper. Portal only; on the phone printing is in the share sheet.

### F7 Correct, repeat, cancel
- **Issue a credit note**: Actions; tax invoice and invoice-receipt with something left to credit (shipped rule `canCredit`). Opens `IssueDocumentDrawer` (CREDIT_NOTE). Afterwards the original reads Partly paid / Paid / Cancelled by credit note per MUT-1605.
- **Issue a similar document**: Actions; every type except a credit note. Opens `IssueDocumentDrawer` prefilled. New document, today's date.
- **Cancel payment request…**: Actions, last item, danger tone; payment request not cancelled and not paid. Opens the shipped in-place cancel section under the action bar (reason, danger button). Blocked while an invoice-receipt refers to it: the item stays and the section says the shipped `cancelBlocked` line (an `inert`-style item that tells why, DESIGN.md rows rule).

### Edges (every alternative)
| Edge | What the person sees |
|---|---|
| Loading | skeleton status line + disabled button shape; PDF area skeleton |
| Not found / no access | shipped `hosted.issue.notFound` + back link; phone shipped `issuedLoadFailed` + Retry |
| Action failed (download, print) | toast `pdfFailed` (error tone) |
| Send failed | drawer banner "Not sent. Try again." (F9) |
| Offline (portal: the shell's offline state; phone: offline bar) | status line shows the last-known state; main button and server-producing items (Send, Record payment, Download, Print, Share) disabled; View the PDF works only if already cached. No extra copy beyond the shell's "Offline" |
| Signed-out portal (local mode) | Send is absent (no email from a device-only portal), same as flag off |
| Accountant (read-only grant) | status line + facts; main = **Download**; Actions holds View the PDF only (portal); phone: main Share, Actions holds View the PDF. No money or send actions. No "Not sent" (not their business) |
| Payment request cancelled | chip Cancelled; the shipped cancellation line ("Cancelled by {number} · {date} · reason"); main = Download / Share; Actions: View, Print, Issue a similar document |
| Credit note | no payment chip; chip "Credit note" (neutral) + "Credits Tax invoice 1047" link + delivery; main follows the delivery rule (Send / Download / Share) |
| Receipt, invoice-receipt | always Paid (paid at issue); main = Send (flag on, nothing out) else Download / Share |
| Foreign currency | every amount in the document's own currency (`$1,250.00`), never converted on this page (ADR-004); today's page wrongly formats everything in ILS (Shape risk 4) |
| Overdue | chip "Overdue · 12 days" (rose, `badge-overdue`), word + number carry it, not colour; Still owed beside it; main = Record payment if already out, else Send / Share |
| Partly paid | chip "Partly paid" (neutral) + "Still owed ₪2,340.00 of ₪4,680.00" |
| Second device | the state comes from the server; a payment recorded on the phone shows on the portal on the next focus refetch (shipped query behaviour) |

---

## 4. State inventory

Dimensions: doc type (305 tax invoice · 300 payment request · 320 invoice-receipt · 400 receipt · 330 credit note) × payment (Unpaid · Partly paid · Overdue · Paid · Cancelled) × delivery (Not sent · Sent · Shared) × role (owner/bookkeeper · accountant) × flag (on · off) × surface (portal · phone).

| Doc type | Payment states it can be in | Status line shows |
|---|---|---|
| Tax invoice 305 | Unpaid, Partly paid, Overdue (with either), Paid, Cancelled by credit note | chip · Still owed X of Y · Due D / Overdue N days · delivery |
| Payment request 300 | Unpaid, Partly paid, Overdue, Paid, Cancelled | same + the shipped covered bar and linked documents block |
| Invoice-receipt 320 | Paid, Cancelled by credit note | chip Paid · delivery |
| Receipt 400 | Paid | chip Paid · delivery |
| Credit note 330 | none (`settlement` null) | chip Credit note · Credits {original} · delivery |

Delivery part: Sent → "Sent · {date} {time} · {to}"; Shared → "Shared · {date} {time}"; Not sent → "Not sent" only when Send is available (flag on, owner). Times 24-hour, Levantine months in Arabic (`getLocale`), Western digits.

Main button states: enabled · busy (own spinner, label kept) · disabled offline · skeleton while loading. Menu: closed · open (grows from the button, `hp-grow-from-end`) · item busy.

---

## 5. Main-button rule (MUT-1590 portal, MUT-1592 phone)

Evaluated top to bottom; first match wins. "Out" = delivery Sent or Shared. "Owed" = settlement Unpaid or Partly paid (overdue or not).

| # | Condition | Portal main | Phone main |
|---|---|---|---|
| 1 | Accountant (read-only) | Download | Share |
| 2 | Offline | (last rule's label, disabled) | (same, disabled) |
| 3 | Cancelled, or cancelled by credit note | Download | Share |
| 4 | Not out, Send available (flag on, signed in) | **Send** | **Send** (MUT-1439 sheet) |
| 5 | Not out, Send not available, phone | — | **Share** |
| 6 | Owed | **Record payment** | **Record payment** |
| 7 | Nothing owed (Paid, receipt, invoice-receipt, credit note) | Download (Q2, decided) | Share (Q2, decided) |

Everything not chosen as main is in Actions, so send, payment and download are each at most 2 taps (acceptance criterion 1).

**Actions menu (owner), in order, hiding the item that is the main button:** Record payment (owed) · Send / Send again (flag on) · Share (phone) · View the PDF · Download (portal) · Print (portal) · Issue a similar document (not a credit note) · Issue a credit note (`canCredit`) · This client's documents (phone; the portal links the client name) · Cancel payment request… (danger, last; request not cancelled or paid).

**Accountant menu:** View the PDF (portal: Download is the main; phone: Share is the main).

---

## 6. Copy deck (minimal; ar/he drafts)

| Key | en | ar | he |
|---|---|---|---|
| state.unpaid | Unpaid | لم يُدفع | לא שולם |
| state.partly | Partly paid | دُفع جزئياً | שולם חלקית |
| state.paid | Paid | دُفع بالكامل | שולם |
| state.overdue | Overdue · {n} days | تأخّر {n} يوماً *(plural template: يوماً واحداً / يومين / 3–10 أيام / 11+ يوماً)* | באיחור · {n} ימים |
| state.cancelled | Cancelled | أُلغي | בוטל |
| state.credited | Cancelled by credit note | أُلغي بإشعار دائن | בוטל בחשבונית זיכוי |
| state.creditNote | Credit note | إشعار دائن | חשבונית זיכוי |
| line.owed | Still owed {amount} | المتبقي المستحق {amount} | חוב פתוח {amount} |
| line.owedOf | Still owed {amount} of {gross} | المتبقي المستحق {amount} من {gross} | חוב פתוח {amount} מתוך {gross} |
| line.due | Due {date} | الاستحقاق {date} | לתשלום עד {date} |
| line.credits | Credits {document} | يُلغي {document} | מזכה את {document} |
| delivery.sent | Sent · {date} {time} · {to} | أُرسل · {date} {time} · {to} | נשלח · {date} {time} · {to} |
| delivery.shared | Shared · {date} {time} | تمّت المشاركة · {date} {time} | שותף · {date} {time} |
| delivery.notSent | Not sent | لم يُرسَل | לא נשלח |
| action.menu | Actions | الإجراءات | פעולות |
| action.send | Send | إرسال | שליחה |
| action.sendAgain | Send again | إرسال مرة أخرى | שליחה חוזרת |
| action.share | Share | مشاركة | שיתוף |
| action.pay | Record payment (Q4, decided) | تسجيل دفعة | רישום תשלום |
| action.view | View the PDF (shipped) | عرض ملف PDF | הצגת ה-PDF |
| action.download | Download (Q7, decided) | تنزيل | הורדה |
| action.print | Print | طباعة | הדפסה |
| action.similar | Issue a similar document (shipped) | إصدار مستند مماثل | הפקת מסמך דומה |
| action.credit | Issue a credit note (shipped) | إصدار إشعار دائن | הפקת חשבונית זיכוי |
| action.cancelRequest | Cancel payment request… (shipped) | إلغاء طلب الدفع… | ביטול דרישת תשלום… |
| action.clientDocs | This client's documents (shipped, phone) | مستندات هذا العميل | המסמכים של הלקוח |
| moment.title | {document} was issued (shipped) | صدر {document} | {document} הופקה |
| moment.body | *(removed)* | | |
| toast.receiptIssued | {document} issued · Show | صدر {document} · عرض | {document} הופקה · הצגה |

No line explains what Sent, Shared or a copy means. Send's failure and consent strings belong to MUT-1411 (F9).

---

## 7. Decisions

| # | Decision | Principle | Research behind it |
|---|---|---|---|
| D1 | One filled main button chosen from state; all other actions in one Actions menu | Fewest decisions (3) | Stripe "actions follow status" [V]; QBO "Receive payment" + dropdown [S] |
| D2 | State is one line at the top, before facts; same words as the list | Says only what's needed (8); one status everywhere | Stripe list/details badge mismatch warning [V] |
| D3 | Send before payment when nothing has gone out; payment once it has | Starts where they are (1): the first moment after issuing is sending | morning puts send first-class [V]; research §1 moments (a)(c) |
| D4 | Shared ≠ Sent (Q1); no "Viewed" | Calm (5), honest state | research steal/avoid 5; morning WhatsApp copy vs email original [V] |
| D5 | "Not sent" shows only when MTB3A can send | Calm (5): never nag about something the person can't do here | — |
| D6 | Record payment reuses `RecordPaymentDrawer`, prefilled with what is owed, in the doc's currency | Nothing to set up (2); money keeps its currency (ADR-004) | morning prefills the balance on follow-ups [V] |
| D7 | Cancel payment request stays in place (shipped section), last in the menu, danger tone | Familiarity; in-place confirm (DESIGN.md) | Stripe void is terminal, page stays reachable [V] |
| D8 | Drop the moment's instruction line | No explainer hints (memory) | — |
| D9 | Phone main button pinned at the bottom (A, B) | Accessible (9): one-handed reach; phone banners sit above the pinned primary (DESIGN.md) | — |
| D10 | Accountant sees state + View/Download only | Shape; ADR-473 roles | — |
| D11 | Analytics: `issued_document_action { action, doc_type, state, surface }` on every main-button and menu choice (action ∈ send, send_again, share, record_payment, view_pdf, download, print, similar, credit_note, cancel_request, client_docs; surface ∈ portal, phone; plus `main: bool` recommended as a property so we learn whether the rule picks right) | Never skip analytics | — |

---

## 8. The three alternatives (wireframes.html)

| | A — Header: status + main + Actions | B — Document first, sticky action bar | C — Next-step card + timeline |
|---|---|---|---|
| Thesis | The page header says the state and carries the one next action; facts and a PDF thumbnail below | The PDF itself is the page; state rides on it; actions in a bar pinned at the bottom | The page leads with "what's next" as a card (amount, state, main + one second action) and a 3-step line Issued → Sent → Paid |
| Best at | Familiar (Stripe, Zoho); fits today's page; least new code | "Is this the right document?" at a glance; phone thumb reach on both buttons | Reading progress; chasing late payers |
| Costs | PDF only as a thumbnail | An inline PDF renderer on portal and phone (MUT-1583 is a tab, not inline); heavier page; facts pushed to a rail | Timeline overlaps the document log (MUT-1586); a second action on the card is a second decision; more copy |
| Learns from | Stripe details page, Zoho ••• | morning / Apple Files preview + toolbar | Shopify order timeline, Stripe invoice timeline [K] |

**Recommendation was A; Basel picked B (2026-12-09).**

---

## 9. Product questions for Basel

- **Q1 — decided (Basel, 2026-12-09):** phone share = "Shared · {date}"; Sent only for what MTB3A emailed.
- **Q2 — decided:** main when Send isn't available and nothing is owed: Download (portal) / Share (phone).
- **Q3 — decided:** layout **B**.
- **Q4 — decided (Basel, 2026-12-09, as recommended):** The button reads **Record payment** (ar تسجيل دفعة, he רישום תשלום); the drawer's title still says the receipt it issues. Today's label "Record a payment and issue a receipt" is too long for a main button at 375 px and in Arabic.
- **Q5 — decided (Basel, 2026-12-09, as recommended):** One word for the paid state on web and phone: **Paid** (دُفع بالكامل / שולם), retiring "Settled" and "Paid in full".
- **Q6 — decided (Basel, 2026-12-09, as recommended):** "Unpaid" replaces "Open" on the documents table so a tax invoice and a payment request use one list.
- **Q7 — decided (Basel, 2026-12-09, as recommended):** "Download" instead of "Download the original": since only the first produced copy is the original, the label would be wrong from the second download on.
- **Q8 — decided (Basel, 2026-12-09, as recommended):** "Not sent" shows only while MTB3A can send (flag on); with the flag off the line shows only Shared (phone).

## 10. Memory-rule check
- Minimal copy / no explainer hints: the moment's instruction line is removed (D8); no line under chips.
- Icons only from our set: the wireframes use labelled placeholders only; needed icons for the builder: doc-type icons (exist: `DocTypeIcon`), send, share, record payment, download, print, view, similar, credit note, cancel. Any not in `assets/icons/source` → Claude Design via the moments pass; builders leave the slot out.
- Arabic default, Levantine dates, 24 h: wireframes open in Arabic, كانون الأول, 14:32.
- Design desktop + phone: both, per alternative.
- Account vs profile nav: the page is inside a profile (profile chip shows the business); nothing here touches the You island.
- No totals on home: not touched.
- Conflict found: none with memory. One with shipped copy: `issuedBody` is an explainer (removed here).

---

# Refinement of B (after Basel's pick, 2026-12-09)

Everything above still holds (IA, journey, flows F1–F7, main-button rule, copy deck, decisions) except where this part says otherwise. The wireframe page now shows only B; A and C are greyed out in the switcher and live in commit `aa127b2ae`.

## 11. B, settled

### 11a. How the PDF renders inline
**Portal.** `pdfjs-dist` in a lazy chunk (loaded only by this page, as `src/hosted/local/` is), drawing each page into a `<canvas>` at the PDF column's width × `devicePixelRatio`. There is no browser PDF toolbar. The source is the server's **uncounted view copy** (`GET …/documents/{id}/pdf`: it is marked העתק, signed and cached server-side; the page never calls `POST …/pdf`, so opening the page never counts a copy). Clicking or pressing Enter on a page opens the MUT-1583 viewer tab (`viewPdfInTab`). Re-render on resize, debounced to the next animation frame and only when the column width changes by 8 px or more.

**Phone.** `pdfrx` (PDFium, already in `pubspec.yaml`) renders the same view copy inline, each page as an image at the screen width minus 32 pt. Tapping a page opens the full-screen pdfrx viewer (the phone's View the PDF).

**States of the PDF area (both surfaces):**

| State | What shows | Facts, status, bar |
|---|---|---|
| Loading | one page-shaped skeleton at the A4 ratio (210:297), `--surface-2`, a soft pulse; static under reduced motion | already shown, so nothing waits on the PDF |
| Loaded | the pages, white paper with a soft shadow (`--shadow-2`), 16 px between pages | — |
| Failed, or signing unavailable | a page-shaped dashed box: "The PDF didn't load." and **Retry** | stay; the main button and Actions still work (Download and Print go through the copy endpoint and can work while the view copy fails) |
| Offline, cached | the last-loaded rendering (kept in memory for the session: portal as an object URL in the query cache, phone in pdfrx's document cache) | buttons disabled as in §3 |
| Offline, not cached | a page-shaped box with the document's title only | same |
| Long document (2+ pages) | pages stack and scroll; pages beyond the first render when within one viewport of the screen (IntersectionObserver / `ListView.builder`); a placeholder page holds the space so nothing jumps | the rail (desktop) stays sticky; the phone's strip stays sticky |
| Very long (> 20 pages, rare) | the same, rendering at most 3 pages ahead | — |

### 11b. Portal at narrow width (375–760 px)
- One existing breakpoint, 760 px (DESIGN.md). At or above it: two columns, PDF (max 760 px, centred) at the start, rail (320 px, sticky) at the end. Below it: one column, the rail first (title, status line, facts, payment-request block), then the PDF at full width.
- The bottom bar spans the content at every width. Below 760 px its buttons share the width: Actions at its natural width, the main button fills the rest.
- Once the status line has scrolled out of view (IntersectionObserver on the line), the bar's start shows the compact state: the chip and, above 480 px, the amount still owed. It leaves when the line comes back. On a wide screen the rail is sticky, so the bar never repeats the state.

### 11c. The bottom bar
| Page state | Bar (inline-start → inline-end) |
|---|---|
| Owner, any state | [compact state, only on a narrow portal while the status line is off screen] · Actions · **main** (rule §5) |
| Accountant | Actions (holds View the PDF) · **Download** (phone: **Share**) |
| Cancelled / cancelled by credit note | Actions · **Download** / **Share** |
| Loading | two button-shaped skeletons (no guessed label) |
| Offline | the same buttons, disabled (the shell's offline bar says why) |
| Not found / error | no bar |
| Just issued | the main button carries a 3 px `--accent-subtle` ring and takes focus; the moment line sits above the rail / strip and scrolls away |
| Drawer or sheet open | the bar stays under the scrim; nothing floats over a drawer's footer |
| Cancel payment request… open | the shipped in-place section opens at the top of the rail (phone: as today's sheet), not inside the bar |

- **Always visible while scrolling:** the bar (both surfaces); on the phone also the status strip; on a wide portal the rail.
- **Material:** at rest the bar is solid `--surface` with a 1 px `--border` top. When content scrolls under it, it becomes translucent (`backdrop-filter: blur(20px)`, 80% surface) so the PDF reads as passing beneath; solid under `prefers-reduced-transparency` and `prefers-contrast: more`.
- **Phone, home indicator:** the bar sits in `SafeArea(top: false)` with 10 pt above the buttons and the bottom inset (34 pt on iPhone 16) below them; the scroll view adds the bar's height as bottom padding, so the last page and the payment-request block scroll fully above it.
- **Phone, keyboard:** the page has no text field, so the keyboard appears only inside a sheet (Send, Record payment, Cancel), and the sheet lifts itself (`MediaQuery.viewInsets`) over the bar. The bar never rides on the keyboard.
- **Portal on a phone browser:** `padding-bottom: max(12px, env(safe-area-inset-bottom))`; the bar is `position: sticky` at the bottom of `<main>`, not `fixed` to the visual viewport, so a mobile keyboard in a drawer doesn't push it up.
- **Menu:** Actions opens upward from its button (`hp-grow-from-end`, origin at the button's bottom edge) and returns to it; Escape or an outside press closes it and focus goes back to the button. Menus are text-only (MoreActionsMenu has no icon slot; the phone uses the same text list in a popup anchored to the button).

### 11d. VoiceOver and keyboard order
The reading order is not the visual order on a wide portal. It is:
1. Back link ("Documents").
2. Just-issued line, when present (`role="status"`).
3. Title (`h1`).
4. Status line (`role="status"`, so a change after Send or Record payment is announced once).
5. Facts (`dl`, including Delivery), the payment-request block.
6. The PDF as **one** element, however many pages: `role="img"` with the label **"{document} PDF"** (ar «ملف PDF ل{document}», he «PDF של {document}»), focusable, Enter opens the viewer. Each canvas inside is `aria-hidden`; the facts above already carry its content, so no page-by-page text is read. One tab stop and one swipe, so nothing after it is buried.
7. The bar (`role="toolbar"`, labelled "Actions"): Actions, then the main button.
- Why the bar is last and not before the PDF: the bar is laid out as the last row of the page's flex column (the scroll region above it holds the rail and the PDF). Putting it earlier in the DOM would make a sticky-bottom element sit in the middle of the flow on a narrow screen. With the PDF collapsed to one element, the bar is three stops after the facts.
- Wide portal: CSS `order` draws the PDF at the start and the rail at the end; DOM order is rail, then PDF. No positive `tabindex`.
- Phone: `Semantics(sortKey)` in the same order: strip → facts card → PDF (`Semantics(label: '{document} PDF', button: true)`, children excluded) → payment-request block → bar.

### 11e. Dynamic Type at the largest size (phone, AX5)
- **Strip:** stops being sticky (it would take a third of the screen) and scrolls with the page; the chip wraps on its own line, then the amount and due date wrap. Status stays first in reading order.
- **Facts card:** label above value, not side by side.
- **Bar:** stays one row. The main button keeps its label and fills the width; Actions becomes an icon button (`[icon: more]`, label "Actions" for VoiceOver, large content viewer on long press). If the main label still doesn't fit, it wraps to two lines; it is never cut.
- **PDF:** unchanged (it is paper; pinch and the full-screen viewer serve zoom).

### 11f. New copy (ar/he drafts)
| Key | en | ar | he |
|---|---|---|---|
| pdf.failed | The PDF didn't load. | لم يُحمَّل ملف PDF. | ה-PDF לא נטען. |
| pdf.label | {document} PDF | ملف PDF ل{document} | PDF של {document} |
| facts.delivery | Delivery | الإرسال | שליחה |
| (reused) Retry | Retry | إعادة المحاولة | ניסיון חוזר |

## 12. /apple-design pass on B

| # | Finding | Principle | Change |
|---|---|---|---|
| AD1 | The wide-screen bar repeated the status line that the sticky rail already shows: two places for one fact | Simplicity (16.6): every element earns its place | The bar shows the compact state only when the status line is off screen (narrow portal) |
| AD2 | The phone strip (and the rail's line) carried delivery as well as payment: four facts in one line, in a translucent strip over white paper | Simplicity; Materials (12): never stack light translucency over light content | Status line = chip + owed + due/overdue; delivery moves to a "Delivery" row in the facts right under it, on both surfaces |
| AD3 | A translucent strip and bar at rest over the white PDF hurt legibility | Materials (12): scroll edge effects only where content actually passes under | Strip and bar are solid at rest and turn translucent only while content scrolls beneath; solid under reduced transparency / more contrast |
| AD4 | A multi-page PDF as page images would bury the actions behind every page for a screen reader and the keyboard | Accessibility (14); Wayfinding (16) | The PDF is one labelled element ("{document} PDF"), pages `aria-hidden`; order in §11d: status → facts → PDF → bar |
| AD5 | Actions menu and sheets must come from their trigger at the bottom | Spatial consistency (7) | Menu grows upward from the Actions button and returns to it; phone sheets rise from the bottom edge and go back down; portal drawers keep the shipped inline-end spring |
| AD6 | Press feedback on the page itself | Response (1): feedback on pointer-down | Page scales to 0.995 on press (no scale under reduced motion); buttons 0.97 as shipped (`press`) |
| AD7 | After Send / Record payment the state changed silently in a far corner | Feedback (16): completion | The status line (or strip) tints `--accent-subtle` and fades over 1.2 s on the same frame the drawer closes; under reduced motion a 150 ms fade; the line's `role="status"` announces it. Haptic on the phone: one light impact on success, from the moments pass |
| AD8 | The page skeleton guessed nothing, but the PDF skeleton was a grey block | Craft (16.7) | Page-shaped skeleton at the A4 ratio so the real page lands in the same box with no jump |
| AD9 | Icons on menu items were decoration that needed new Claude Design icons | Purpose (16.1); icons only from our set | Menus text-only; the only new icon on this page is `more` (phone, largest text) |
| AD10 | The just-issued moment competed with the PDF for the first look | Fewest decisions; Hierarchy | Moment = one line above the rail/strip, focus on the main button; it scrolls away |
| AD11 | Reduced motion | Reduced motion (14) | Menu pop: opacity only; skeleton pulse off; drawer / sheet: 150 ms fade |
| AD12 | Typography: the title at 26 px in the rail | Typography (15): tighten large text | `--text-title` with −0.01 em tracking and 1.2 leading in the rail; body untouched |

## 13. State inventory deltas (B vs §4)
- **PDF area:** loading (A4 skeleton) · loaded (1 page / stacked pages, lazy) · failed or signing unavailable (Retry) · offline cached · offline not cached (title box).
- **Bar:** compact state shown / hidden (narrow portal, status line off screen) · solid at rest / translucent while scrolled · skeleton buttons while loading · absent on error · under scrim while a drawer or sheet is open.
- **Phone strip:** solid at rest / translucent while scrolled · sticky (default text) / scrolling (AX sizes).
- **Phone facts card:** gains Delivery as a row (Sent / Shared / Not sent).
- **Actions button:** text (default) / icon-only with VoiceOver label (phone, AX sizes).
- **Portal layout:** two columns (≥ 760 px) / one column, rail first (< 760 px).

## 14. Changes from what Basel saw in B
These alter what he picked; the planner sends them back to him once.
1. **The desktop bar no longer shows the status** (he saw the chip and the amount owed at the bar's start). The sticky rail shows it; the bar shows it only on a narrow window once the status line has scrolled away (AD1).
2. **The status line no longer shows the delivery** ("Sent · date · email"), on the phone strip and the portal rail alike. Delivery is now a row ("Delivery") in the facts just under it, still visible without a menu (AD2).
3. **Menus have no icons** (he saw icon placeholders beside each item); text only, as the existing MoreActionsMenu (AD9).
4. **The PDF preview carries the העתק mark**, because it is the server's uncounted view copy.
5. **Strip and bar are solid at rest** and turn translucent only when content scrolls under them (he saw glass from the start, AD3).
6. **At the largest text size the phone's Actions button becomes an icon** and the strip stops being sticky (§11e). These are new states; he hasn't seen them.
