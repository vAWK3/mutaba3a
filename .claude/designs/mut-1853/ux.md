# MUT-1853 · Tax details required, both ways (UX)

Epic MUT-1401 · ux-architect · 2026-12-12 · status: **three alternatives, waiting for Basel's pick**
Wireframes: `wireframes.html` in this folder (toggles: A/B/C, ar/en, light/dark, Owner/Bookkeeper, Online/Offline/Conflict; four clickable flows; desktop portal and phone side by side).

Arabic in this file is a **draft** for `arabic-copy-pass`; English needs a `/slopmonster` pass.

---

## 1. What changes, in one paragraph

Two rules that the server enforces on every surface:
1. **A business client needs its tax number** (ח.פ / ע.מ, 9 digits, check digit). A new business client can't be saved without it, and no tax invoice, invoice-receipt or credit note is issued to a business client without it. Person clients are not affected. Receipts and payment requests are never blocked (planner default, pending Basel).
2. **A business profile needs its own tax details before it issues anything**: business type, the registration number that type uses, the legal name, plus what issuing already asks for (address, city, phone or email). Personal profiles are not affected. Income-tax track is not required.

The three alternatives differ in **where** the gap shows, **when** existing records are caught, and **what a person who can't fix it sees**.

## 2. Information architecture

| Object | ar | en | he | Where it lives |
|---|---|---|---|---|
| Client (a business's customer) | زبون | Client | לקוח | Clients (pill / bottom bar), Add client drawer / sheet, the client's page Details card |
| Client kind | شخص / مصلحة | Person / Business | אדם / עסק | the segmented control at the top of the client form |
| Client tax number | رقم المشتغل أو رقم الشركة | VAT file or company number | מספר עוסק או ח.פ. | the client form; in A also inline in the issue drawer |
| Business details (the profile's tax identity) | تفاصيل المصلحة | Business details | פרטי העסק | profile chip › the profile's settings page › Business details (`/p/$id/profiles/$id/business`); phone: profile › Business details screen. Model 2: it belongs to the profile, never under You |
| Business type | نوع المصلحة | Business type | סוג העסק | Business details; the existing one-time prompt (phone) / Home card (portal) |
| Registration number (by type) | رقم الهوية (مرخّص، معفى) · رقم الشركة (ח.פ.) · رقم المشتغل أو رقم الشركة (شراكة، جمعية) | ID number (ת.ז.) · Company number (ח.פ.) · VAT file or company number | מספר זהות · ח.פ. · מספר עוסק או ח.פ. | Business details. Reuses existing strings; no new label for partnership or nonprofit |
| Legal name | الاسم القانوني | Legal name | שם משפטי | Business details |
| Issue drawer / screen | إصدار مستند | Issue a document | הפקת מסמך | Income › Documents, a client's page, To issue, Owed rows |

Entry points where the rule can bite: Add client (drawer, sheet), the client's Details card / edit sheet, the issue drawer / screen (from Income, a client, an Owed row, To issue), **Issue all** for due documents (batch), signed-out (local) portal, and the accountant desk (offices with a write grant edit a client's customers).

## 3. Journey

- **First time (owner, new profile).** Business type may be "Later" at setup. Nothing asks again until the moment it matters: the first tax invoice (A), the first Issue press (B), or the first time the profile opens after release (C).
- **Hundredth time.** Once filled, nothing shows anywhere: no badge, no "complete" mark (status only when wrong).
- **Existing data after release.** Basel's own books: about every business client he has entered without a number, and his profile's legal name, are gaps on day one. A meets them one by one at invoicing; B at the next save and the next Issue; C all at once, up front.
- **Across devices.** Portal and phone share the rule and the wording; the phone issues from a full-screen issue screen and edits clients in a sheet.

## 4. The three alternatives

### A · Fix it where you are (inline) — **recommended**
Thesis: what is missing appears inside the thing you're doing, next to what it belongs to, and is saved by the action you already meant to take.
- **New business client:** the number field is required. Save stays pressable; pressing it without a number puts «أدخل الرقم.» on the field and moves focus there (validation on the field, not a disabled button that never says why). The number field moves above the name on Business, because a valid number fills the name from the registry (shared decision D2).
- **Existing business client without a number:** untouched until invoiced. Editing its phone saves. When it is picked in the issue drawer for a tax invoice, invoice-receipt or credit note, the number field appears right under the client. Issue saves the number to the client, then issues (one server call or two in order; planner's call). Switching the document to Receipt hides the field.
- **Profile missing details (owner, co-owner):** a compact card at the top of the issue drawer body (the banner slot, DESIGN.md), only the missing fields: business-type chips, the number that type uses, legal name, and address/city/contact only if missing. Issue saves them to Business details, then issues. The card never shows again.
- **Bookkeeper (and anyone without edit on tax details):** the card is read-only: «ناقص: …», «يُكملها مالك الملف: نور حداد», one button «تذكير المالك» (push + mail to owners, no names on the lock screen). Issue is disabled; Preview the PDF still works; the draft is kept.
- **Issue all:** items that are refused for a missing client number stay in the result list with their own number field and an Issue button; the rest go out.
- **Phone:** the same inside the issue screen (fields under the client; the card above the document type).
- Best at: fewest steps, nothing to navigate, the draft never at risk, asks when the number is in hand (the person is about to send the invoice). Costs: profile fields inside the issue drawer (a small form duplicated from Business details), and old records are not surfaced ahead. Learns from: Stripe Invoicing (missing customer fields in the draft), Apple Pay (fix the address inside the sheet).

### B · One stop before issuing (go-to list)
Thesis: Issue checks first; a short list names each missing item and opens the screen that fixes it, then returns to the kept draft.
- **New client:** as A.
- **Existing business client:** a small «بلا رقم» chip on its Clients row (status only for the problem state); **any** save of it requires the number.
- **Issue with gaps:** the drawer swaps its body to the «قبل الإصدار» pane (panes-in-a-drawer pattern, like `CorrectionPane`). Each row opens its fix: a client row opens that client's form in the same drawer (back arrow to the list); Business details opens the profile's settings page, Business details section, with the missing fields flagged «مطلوب للفوترة» and a «العودة إلى المستند» link that reopens the drawer with the draft. "Taken straight to the screen that fixes it" is literal here.
- **Bookkeeper:** the Business details row is not a link; it shows what's missing, who fills it and «تذكير المالك».
- **Phone:** a bottom sheet with the list; client rows open the client sheet; Business details pushes the Business details screen with Back to the document as its primary button.
- Best at: one place for every fix; reuses today's screens; fits Issue all. Costs: an extra step and a round trip; the draft must survive navigation (portal: URL key + kept draft; phone: route stack); a chip on the Clients list.

### C · Ahead of time (proactive)
Thesis: ask before it's needed so issuing never surprises.
- **Profile:** a one-time prompt on opening a business profile that lacks details (extends today's business-type prompt / Home card) with Save and Later. Until filled, «إصدار مستند» is disabled with one line «يُتاح الإصدار بعد إكمال: تفاصيل المصلحة» and a link. Bookkeepers get no prompt; the same line names the owner, with Remind.
- **Clients:** a «بلا رقم (n)» filter on Clients; each filtered row has «إضافة الرقم» (a drawer / sheet with only the number). In the issue picker such clients are dimmed with «إضافة الرقم» inline. Plus B's rule at next save.
- Best at: no surprise at issue time; cleans old data in one sitting. Costs: asks for what may never be needed (a business client never invoiced), nags, marks rows; a disabled Issue button is a dead end for a bookkeeper.

## 5. Recommendation: A

- **Human-usable principle 2, "Nothing to set up: ask only what can't be known, at the moment it matters."** The number matters only when a tax document is issued; A asks exactly then, beside the client it belongs to. Also **4, "Survives interruptions"**: the draft never leaves the drawer.
- **/apple-design: Simplicity (not minimalism) + Grouping & mapping, "validate inline, not on submit".** The control sits next to what it affects; no round trip (B breaks wayfinding with a page change mid-task), no up-front nagging (C spends attention on things that may never be needed, against Purpose and Calm).
- What A gives up: existing gaps don't surface ahead of time. If Basel wants that, take **one** element of C: the Clients filter «بلا رقم (n)» (no prompt, no dimmed picker). Offered as Q2b.

Judged against /apple-design:
| Principle | A | B | C |
|---|---|---|---|
| Purpose (spend attention only where it pays) | asks at the moment of need | asks at Issue, then sends you away | asks up front, also for unused records |
| Agency / forgiveness | nothing blocks other work; Receipt still issues | same | Issue disabled until done (owner can still choose Later, then is stuck) |
| Feedback: validate inline | on the field, in place | in a list, then on the field elsewhere | before the task |
| Wayfinding (where am I, how do I get back) | never leaves the drawer | page change + Back to the document | prompt + disabled button + link |
| Spatial consistency | card and field appear where they belong | pane swap in the drawer, settings page out and back | sheet from Home, unrelated to the task |
| Simplicity | one place, one action (Issue) | two places, three actions | three surfaces |

## 6. Flows by person (all alternatives unless noted)

| Who | Client number | Profile details |
|---|---|---|
| **Owner** | fills it (form; A inline; B via list; C via filter/picker) | fills them (A card; B settings page; C prompt or settings page) |
| **Co-owner** | same as owner | same as owner (co-owners are partners) |
| **Bookkeeper** | assumed able to edit clients (planner to confirm against the role table), so fills it like an owner | can't edit tax details: sees what's missing, who fills it, Remind the owner; Issue disabled, draft kept, Preview the PDF works |
| **Accountant office with a write grant** | editing a client's customer: the same required field (new, or next save in B/C). Offices never issue, so the issue-time paths never reach them | never edits the profile's tax identity: nothing to show (no desk chip; see Q7) |
| **Individual accountant (MUT-1410)** | as office | can edit the client's tax identity from the desk's Full details; the same required fields are flagged there «مطلوب للفوترة». No new surface |
| **Malafat-managed firm** | rule applies to the firm's clients (picker can't create clients there; existing clients only) | address/city/contact come from Malafat: those items keep today's Malafat missing list with its fix link; type, number and legal name are MTB3A's and use the alternative's own surface. A shows both in one card: MTB3A fields inline, Malafat items as rows with «فتح في Malafat» (existing link) |
| **Signed-out portal (local)** | same rule (the server's routes run in the browser), registry lookup unavailable: the check digit alone validates (existing "registry did not answer" line is not shown offline-local; planner) | same rule, owner is always the person |
| **Offline (phone, portal losing the network)** | the check digit validates locally, so the field error shows offline; Save/Issue are disabled with «غير متصل» (existing) | A's card fields stay editable; Issue disabled with «غير متصل»; nothing is lost |
| **Second device at the same time** | the client gets a number elsewhere while the drawer is open: on Issue the server has it; A's inline field disappears after the refetch. Two different numbers: 409 → «تغيّر في مكان آخر.» on the field, latest value loaded (existing pattern) | details filled on another device: card/list item disappears on refetch (drawer re-reads setup on focus and on refusal). Version clash on Business details: «تغيّر في مكان آخر.» (existing) |
| **Old phone build** | server refuses a business client save without a number: old build shows its generic «لم تُحفظ» line; issuing returns the new refusal reason, which old builds show as the generic issue failure | profile gaps come back as today's `ISSUING_SETUP_INCOMPLETE` (old builds already send the person to the setup); recommend no minimum-build bump, accept the generic line on old builds for client numbers for one release (Q8) |

Exempt dealer (עוסק פטור) issues receipts and payment requests only, so the client-number rule never reaches them. If an owner picks «مشتغل معفى» in A's card while drafting a tax invoice, the document type switches to Receipt and the existing `EXEMPT_DEALER_TAX_INVOICE` line explains nothing more is needed.

## 7. State inventory

**Client form (drawer / sheet / Details card)**
- Person: unchanged (number optional, label «رقم الهوية أو رقم المشتغل»).
- Business, empty number, untouched: label + hint «تسعة أرقام.»; no error.
- Business, Save pressed with empty number: «أدخل الرقم.» on the field, focus moves there. (A: only for a new client or a switch to Business; B/C: also for any save of an existing one.)
- Business, wrong check digit: existing «هذا الرقم غير صحيح. يُرجى التحقق من الأرقام.»
- Business, looking up / found / not in registry / registry down / inactive: existing lines.
- Business abroad (Q3 proposal): link «مصلحة خارج البلاد» under the field; chosen → country field instead of the number.
- Offline: Save disabled, «غير متصل». Conflict (409): existing changed-elsewhere line.

**Issue drawer / screen**
- No gaps: unchanged.
- A, client without number + tax document: number field under the client; empty on Issue → field error; valid → registry line; Receipt / payment request → field hidden.
- A, profile gaps, owner: card with only the missing fields; Issue → errors in place «مطلوب للفوترة»; filled → Issue saves then issues.
- A, profile gaps, bookkeeper: read-only card, Remind the owner → «أُرسل التذكير»; Issue disabled.
- A, Malafat firm: the card adds today's Malafat rows.
- B: Issue → «قبل الإصدار» pane (1–n rows); a row → fix pane / page; back → list (fixed rows gone) → draft when the list is empty.
- C: picker rows dimmed with «إضافة الرقم»; Issue disabled on the page with the blocked line.
- Offline, conflict, plan limit, allocation number, 2FA: unchanged; the banner slot keeps one banner at a time (offline wins over the card's attention border).

**Business details (settings section / phone screen)**
- Complete: unchanged, no mark.
- Missing required: the section row in the settings list carries `[D1 icon: missing]` (B, C, and A after a bookkeeper's reminder); missing fields flagged «مطلوب للفوترة» (existing string).
- B: «العودة إلى المستند» link when opened from the list.
- Bookkeeper: read-only (existing).

**Clients list**
- A: unchanged.
- B: «بلا رقم» chip on business rows without a number.
- C: «الكل · بلا رقم (n)» filter; filtered empty state: the filter disappears when n = 0.

**Issue all (batch)**
- Issued rows: «صدرت». A refused row: «ينقصه الرقم» chip + its own number field + Issue (A); B: the row links to the client; C: the row has «إضافة الرقم».

**Push / mail (Remind the owner)**
- To owners and co-owners: «{profile}: أكمِل تفاصيل المصلحة للإصدار». Opens Business details. No person's name on the lock screen.

## 8. Copy deck (new strings only; existing keys reused are listed after)

Arabic is a draft for `arabic-copy-pass`. Keys are portal (`src/hosted/i18n`); the phone ARB key follows in brackets.

| # | Key | ar | en | he | Alt |
|---|---|---|---|---|---|
| 1 | `hosted.client.business.taxIdRequired` (`customerTaxIdRequired`) | أدخل الرقم. | Enter the number. | הזינו את המספר. | all |
| 2 | `hosted.issue.refusals.CUSTOMER_TAX_ID_REQUIRED` (`issueRefusalCustomerTaxId`) | أدخل رقم الزبون. | Enter the client’s number. | הזינו את מספר הלקוח. | all (server reason; fallback where no field is on screen) |
| 3 | `hosted.issue.batch.needsNumber` (`issueBatchNeedsNumber`) | ينقصه الرقم | Needs the number | חסר מספר | all (Issue all) |
| 4 | `hosted.taxIdentity.missing` (`taxIdentityMissing`) | ناقص: {items} | Missing: {items} | חסר: {items} | all (bookkeeper) |
| 5 | `hosted.taxIdentity.ownerFills` (`taxIdentityOwnerFills`) | يُكملها مالك الملف: {names} | An owner fills these: {names} | הבעלים ממלאים: {names} | all (bookkeeper) |
| 6 | `hosted.taxIdentity.remind` (`taxIdentityRemind`) | تذكير المالك | Remind the owner | תזכורת לבעלים | all |
| 7 | `hosted.taxIdentity.reminded` (`taxIdentityReminded`) | أُرسل التذكير | Reminder sent | התזכורת נשלחה | all |
| 8 | push/mail `notifications.taxDetailsReminder` | {profile}: أكمِل تفاصيل المصلحة للإصدار | {profile}: complete the business details to issue | {profile}: השלימו את פרטי העסק כדי להפיק | all |
| 9 | `hosted.issue.before.title` (`issueBeforeTitle`) | قبل الإصدار | Before you issue | לפני ההפקה | B |
| 10 | `hosted.issue.backToDocument` (`issueBackToDocument`) | العودة إلى المستند | Back to the document | חזרה למסמך | B |
| 11 | `hosted.clients.noTaxId` (`customersNoTaxId`) | بلا رقم | No number | ללא מספר | B, C (C appends « ({count})») |
| 12 | `hosted.clients.addTaxId` (`customersAddTaxId`) | إضافة الرقم | Add number | הוספת מספר | C |
| 13 | `hosted.taxIdentity.completePrompt` (`taxIdentityCompletePrompt`) | أكمِل تفاصيل المصلحة | Complete your business details | השלימו את פרטי העסק | C |
| 14 | `hosted.client.business.abroad` (`customerBusinessAbroad`) | مصلحة خارج البلاد | Business abroad | עסק בחו״ל | proposal (Q3) |
| 15 | `hosted.client.business.country` (`customerCountry`) | الدولة | Country | מדינה | proposal (Q3) |

Count: **15 new keys** in total; **A needs 8** (1–8), plus 2 if Q3 is accepted. B needs 1–11; C needs 1–8, 11–13.
Changed: phone `issueCustomerTaxId` «رقم الشركة أو المشتغل (اختياري)» loses «(اختياري)» for business clients on tax documents, and the phone's client-form label `customerTaxId` «الرقم الضريبي» should become the portal's «رقم المشتغل أو رقم الشركة» (same thing, two names today; flag for arabic-copy-pass).

Reused, no change: `hosted.client.business.taxId`, `.taxIdHint`, `.invalid`, `.foundCompany`, `.registryDown`, `.changedElsewhere`; `hosted.taxIdentity.title`, `.type`, `.types.*`, `.legalName`, `.idNumber`, `.companyNumber`, `.vatOrCompany`, `.errors.ISSUER_FIELD_REQUIRED` («مطلوب للفوترة»), `.offline`, `.changedElsewhere`, `.saved`, `.later`; `hosted.invoicing.blocked`, `hosted.invoicing.steps.details`; `hosted.invoicing.details.address/city/phone`; `common.save/cancel`.

No explainer sentences anywhere: no "why we need this", no "this is saved to the client", no "required by the Tax Authority".

## 9. Analytics (add to `docs/analytics/events.json` first; never a number, a name or an address)

| Event | When | Properties |
|---|---|---|
| `customer_saved` (existing) | add `tax_id_added: boolean` | kind, created, **tax_id_added**, **where**: `form` \| `issue_inline` (A) \| `before_issue` (B) \| `picker` \| `list` (C) |
| `customer_tax_id_required_shown` | the field error or inline field is shown | surface: `customer_form` \| `issue` \| `batch` \| `picker` \| `list`, reason: `new` \| `next_save` \| `issuing` |
| `document_issue_refused` (existing) | new code values `customer_tax_id_required`, `profile_tax_details_required` (new minor) | doc_type, code |
| `tax_details_required_shown` | the card / list item / prompt / blocked line is shown | surface: `issue_card` \| `before_issue` \| `prompt` \| `issue_disabled`, role: `owner` \| `co_owner` \| `bookkeeper`, missing_count |
| `tax_identity_answered` (existing) | add `at: issue` (A) and `at: before_issue` (B) | business_type, at |
| `tax_details_owner_reminded` | bookkeeper presses Remind | missing_count |
| `customers_no_tax_id_filter_used` (C only) | the filter is turned on | count bucket |

Emitters: portal, ios, android.

## 10. Decisions (shared by all alternatives)

| # | Decision | Principle |
|---|---|---|
| D1 | Save stays pressable; a missing or wrong number shows on the field and takes focus. (The phone's `_canSave` disabling changes to match.) | Apple Feedback: validate inline; human-usable 8 (a disabled button says nothing) |
| D2 | On Business, the number field comes before the name: a valid number fills the name from the registry. | human-usable 2 (infer, don't ask) |
| D3 | The rule covers tax invoice, invoice-receipt, credit note. Receipts and payment requests are never blocked. Income-tax track is not required. | Purpose: block only what the law needs (pending Basel, planner default) |
| D4 | Only the missing fields are asked, never the whole Business details form, in A and C's prompt. | Simplicity; human-usable 3 |
| D5 | Nothing marks a complete record; the missing mark is a small icon or chip, never a column. | Basel: status only when wrong; Calm |
| D6 | Whoever can't fix it sees who can and one action (Remind), never a dead end. | Wayfinding: never trap the user |
| D7 | The draft survives any block (A: never leaves; B: kept across the trip; C: n/a). | human-usable 4 |
| D8 | Server enforces; clients mirror. New refusal reason for the client number; profile gaps stay under `ISSUING_SETUP_INCOMPLETE` so old builds keep working. | Responsibility; old builds |
| D9 | Lock-screen reminder carries the profile name only, no person's name (ADR-352 still holds for this case). | Responsibility (privacy) |

## 11. Open product questions (each with a recommendation)

1. **Which alternative?** Recommend **A**.
2. **Existing business clients without a number:** caught only when invoiced (A) or at their next save of any field (B/C)? Recommend **only when invoiced**: blocking a phone-number edit punishes the wrong moment. 2b: add C's «بلا رقم (n)» filter to A? Recommend **not now**; add it if PostHog shows many refusals.
3. **Business clients abroad** (no Israeli number; export invoices at 0% VAT): allow «مصلحة خارج البلاد» with a country instead? Recommend **yes**, otherwise people will mark them Person to get past the rule (drawn dashed in flow 1).
4. **Remind the owner** for bookkeepers (push + mail): recommend **yes**; without it a bookkeeper hits a wall with nothing to do.
5. **Number before name** on the business form: recommend **yes** (D2).
6. **Credit notes to a client issued before the rule** (original tax invoice had no number): require the number on the credit note too? Recommend **yes**, same rule, the inline field asks once.
7. **Accountant offices:** show the client's missing Business details on the desk? Recommend **no** (they can't fix it, and the client sees it at issuing).
8. **Old phone builds:** accept a generic error for one release, or raise the minimum build? Recommend **accept** (no payers yet; testers update).
9. **Issue all** with gaps in A: fix inline in the results (drawn) vs skip and list. Recommend **inline**.

## 12. What each alternative costs to build (rough)

- **A:** server: client-number rule on save (create / kind switch) and on issue; profile-details rule folded into the issuing setup check; accept client number + profile fields with the issue request (or two calls in order). Portal: inline field in `IssueDocumentDrawer`, `MissingDetailsCard` (a slice of the Business details form, read-only variant), Remind endpoint + push/mail, batch row field. Phone: the same in `issue_document_screen.dart`. **M** on each of server, portal, phone.
- **B:** server as A (without the combined write) plus "missing items" in the setup/preview response. Portal: before-issue pane, client pane inside the drawer, kept draft across navigation (URL key + local draft), Back to the document on the settings page, Clients chip. Phone: sheet + route return + draft keep. **M–L** (the draft round trip is the risky part).
- **C:** server as B plus a "clients without number" count/filter. Portal: Home prompt (extend the MUT-1409 card), disabled Issue + line everywhere Issue appears (Income, client page, Owed rows, To issue), picker dimmed rows with inline add, Clients filter. Phone: prompt sheet, disabled actions in several places, filter. **L** (many entry points to disable).

## 13. Rule checks on the brief

- Brief A says "Save disabled until valid". That hides the reason (Basel's minimal-copy + status-when-wrong rules point the other way); drawn with Save pressable and the error on the field (D1).
- Brief A puts the profile card in "the issue drawer's footer area". DESIGN.md puts any notice at the top of the drawer body (the banner slot); the footer stays for actions. Drawn at the top of the body.
- Brief C's "Issue action disabled" on every entry point and a one-time prompt on opening the profile lean against "Calm" and "no self-declaration forms" (it asks before there is a need). Kept as drawn because it's the alternative, flagged here.
- English UI uses "Client" for «زبون» (that is what `en.json` says today); the brief says customer. No change proposed.
- The phone and the portal name the client's number differently today («الرقم الضريبي» vs «رقم المشتغل أو رقم الشركة»); one name should win before this ships (copy deck note).
- Today there are two places with business-type and address data: `hosted.invoicing.details.*` (issuer details, with its own dealer type) and `hosted.taxIdentity.*` (Business details). A's card must write to one source; the planner should confirm which (technical).

## 14. Art and motion placeholders (for the moments-designer, after the pick)

- `[D1 icon: missing]` the mark on A's card heading, B's settings row, C's blocked line. From our own icon set; none drawn here.
- `[icon: offline]`, `[icon: alert]` existing.
- Moments to consider: the inline field appearing under the client (A), the card collapsing after a successful Issue (A), the pane swap (B). No new illustrations.
