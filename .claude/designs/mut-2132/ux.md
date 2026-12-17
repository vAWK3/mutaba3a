# MUT-2132 Issue first: UX, IA and flows

ux-architect (epic-ops), 2026-12-17. Inputs: `shape.md`, `research.md`, `flow-map.md`, `code-survey-portal.md`, `code-survey-phone.md`, MUT-2140/2141/2142, `DESIGN.md`, `docs/i18n/glossary.md`, `mut-1956-customer-first.md`, `mut-1975-quote.md` §13, `mut-1584/ux.md` (document page, B picked), `mut-2041/ux.md` (phone business Home, Record sheet). Wireframes: `wireframes.html` (A/B/C, portal 1280 + iPhone 16, ar/en/he, light/dark, 16 scenes; checked in jsdom over 288 frames and in headless Chromium: no console errors).

**Status:** **A picked** by Basel (inbox `mut-2140-1217181854`, 2026-12-17 19:30). The pick also approves the words Next step / الخطوة التالية / השלב הבא and Linked documents / مستندات مرتبطة / מסמכים קשורים, and four defaults: (1) a tapped type stays when the customer changes; (2) "why suggested" is an icon only (tooltip / long-press); (3) phone customer page = Issue document first, Record payment second, New Owed in the menu; (4) personal profiles keep money first. The refinement of A (components, states, a11y, /apple-design pass, changes vs the pick, MUT-2085 contract, per-ticket AC deltas) is **`ux-refined.md`**; where the two differ, `ux-refined.md` wins. Decided before this pass (not re-asked): transaction invoice = فاتورة صفقة / חשבונית עסקה; Issue from quote (never Convert), Partly issued / Issued; Next step / الخطوة التالية / השלב הבא; Linked documents / مستندات مرتبطة / מסמכים קשורים; To issue, Without document; زبون for a business's customer.

---

## 1. Information architecture

### Objects and names

| Object | en | ar | he | Source |
|---|---|---|---|---|
| The main action | Issue document | إصدار مستند | הפקת מסמך | glossary `issue`; already the phone's quick action |
| The secondary action | Record without document | تسجيل بلا مستند | רישום ללא מסמך | glossary Record (G18) + Without document (S7); **new composed string** |
| Document type (field) | Document type | نوع المستند | סוג מסמך | existing |
| Suggested type | (no label; the chip is selected, an icon carries why) | | | new behaviour |
| Why it was suggested (icon tooltip) | Customer's preference · Last for this customer · Your last document | تفضيل الزبون · آخر مستند لهذا الزبون · آخر مستند أصدرته | העדפת הלקוח · האחרון ללקוח הזה · המסמך האחרון שלכם | **new**, behind an icon only |
| Next step (section) | Next step | الخطوة التالية | השלב הבא | approved with the pick |
| Linked documents (section) | Linked documents | مستندات مرتبطة | מסמכים קשורים | approved with the pick |
| Quote action / states | Issue from quote · Partly issued · Issued | إصدار من عرض السعر · صدر جزئيًا · صدر | הפקה מהצעת המחיר · הופקה חלקית · הופקה | Basel 2026-12-17 |
| Document types | Quote · Transaction invoice · Tax invoice · Tax invoice/receipt · Receipt · Credit note | عرض سعر · فاتورة صفقة · فاتورة ضريبية · فاتورة ضريبية/إيصال · إيصال · إشعار دائن | הצעת מחיר · חשבונית עסקה · חשבונית מס · חשבונית מס/קבלה · קבלה · חשבונית מס זיכוי | glossary S1–S5 |

A step's button says the verb (Issue from quote, Record payment); the document it makes and the amount sit right under it ("Transaction invoice · ₪ 29,000"). So the person always reads where they are (the page title and the Linked documents list) and what comes next (the step and its document), the wording Basel asked for, without a sentence explaining the chain.

### Entry points (Issue document becomes the main action on a business that issues here)

`canIssue` = owner or staff with issuing rights, business profile, invoicing on, not `issuesInvoicesElsewhere`. Where `canIssue` is false, every place below stays as today (scenes *Issues in another system*, *Staff without issuing*).

| Place | Today | After (A) | Suggested type comes from |
|---|---|---|---|
| Portal Income header (`IncomePage.tsx` L60-85) | Add primary, Issue secondary | **Issue document** filled; Record without document as a text button beside it | customer picked in the drawer; before that, business last |
| Portal customer page (`ClientDetailPage.tsx`) | Add primary | **Issue document** filled, customer preset; Record without document beside it | customer |
| Portal Owed row (`ReceivablesList.tsx:150-168`) | "Issue tax invoice", always TAX_INVOICE (bug) | the row action opens the drawer with the customer's suggested type (exempt: never a tax invoice) | customer |
| Portal Received row (`PaymentsList.tsx`) | via `issueStartForDue` | unchanged route; type from the same server suggestion | customer + payment (320/400 only) |
| Portal To issue (`DocumentsDuePage.tsx`) | row Issue, Issue all | unchanged; "No customer" rows open the MUT-1956 step | customer |
| Portal ✦ corner (`SpecialCorner.tsx`) | Issue tile, blank start | Issue tile opens the same drawer (customer step first) | as Income |
| Portal Home (MUT-2131/2145) | Add income only | the Home epic places **Issue document**; this epic supplies the action + suggestion | as Income |
| Phone Record sheet (`record_entries.dart`) | Income: Issue first; Home: Scan then Issue | **Issue document** first and filled on both; Record without document last, quiet | customer step |
| Phone Home quick actions (`quick_actions_section.dart`) | Issue first | unchanged position; opens on the customer step | customer step |
| Phone customer page (`customer_actions_bar.dart`) | Record payment, New Owed, Issue last | **Issue document** first, customer preset; Record payment second; New Owed in its menu | customer |
| Phone capture keypad (`capture_issue_pill.dart`) | secondary pill | unchanged: the keypad is the personal/keypad home, money first; after save the MUT-1957 card offers the document with the suggested type | customer of the entry |
| Document page Actions / next step (new) | Convert, Record payment | next step (§3.3) | flow map |

Nothing about Income › Documents layout, the Without document bucket or To attach changes.

### What links to what
- Document → its Linked documents (from the chain root, issue order), each opens its own page (portal: same document panel / page; phone: pushes the document screen).
- Next step → the issue drawer (portal) / issue screen (phone) prefilled: customer, lines or the remaining share, open amount, `originalId` / `quote` / `fromEntry`.
- Customer step → MUT-1951 Add customer view → back to the drawer with the customer chosen.

---

## 2. Journey (the sheep farm)

| Moment | Surface | Today | After |
|---|---|---|---|
| A butcher orders 20 sheep on the phone, pays later | phone, in the yard | + → Income → fill → save → maybe Issue offer → pick type | + → **Issue document** → tap «ملحمة الأخوين» (recents) → transaction invoice already chosen → lines → Issue. 4 taps + lines |
| A regular pays the open part by transfer | portal, evening | find the invoice, Record payment, pick a type | Owed row or the document → bar's **Record payment** → Tax invoice/receipt for the open amount, prefilled |
| Feast week: 40 sheep quoted to one butcher, half taken now | portal | quote, Convert 50% | quote page → **Issue from quote** (Transaction invoice, ₪ 29,000 remaining) |
| Accountant asks "where does 305-0044 stand?" | portal | search receipts, credits | open 305-0044 → Linked documents: receipt 400-0058, credit note 330-0003, remaining ₪ 6,000 |
| A cheque was recorded on Owed without a receipt | phone or portal | To issue, later | the document's main step: **Issue for the recorded payment** |
| The hundredth time | both | type each time | the chip is already right; the person only checks the lines |

---

## 3. Flows (A, the recommended alternative; B and C differences in §8)

### 3.1 Issue first (portal drawer, phone issue screen)

1. **Issue document** from any entry point. The drawer (portal, 480px, inline end) / issue screen (phone) opens **on the customer step** (MUT-1956): search, Recent (3), Add customer, Skip (private sale) where the type allows it.
   - From a customer page or a row that knows the customer: the step is already answered; the drawer opens with the customer chip.
2. The **Document type** chips show only the types this business may issue (pack `issues`), the suggestion selected. Before a customer is picked, the suggestion is the business's last opening type; picking a customer re-suggests for that customer **until the person taps a chip**. After a tap, the person's choice stays even if they change the customer (fewest surprises).
3. The selected chip carries the `[icon: suggested]` only for the three learned sources (client preference, last to this client, the business's last); tooltip (portal) / long-press (phone) says which. The profile's own default preference, a pack default, a preset or step type and a chosen type get no icon (`ux-refined.md` §0).
4. Lines, payment, details as today (fold cards on the phone). Issue button names the type ("Issue transaction invoice").
5. After issue: the document page opens with the MUT-1584 just-issued moment; its next step is already in the bar.

**Suggestion order (server, MUT-2151, five sources):** (1) `PREFERENCE`: customer `documentsPreference` (TAX_INVOICE_FIRST → Tax invoice; PAYMENT_REQUEST_FIRST → Transaction invoice; ON_PAYMENT → Tax invoice/receipt; NO_DOCUMENT → falls through) → (2) `LAST_TO_CLIENT`: last **opening** type issued to that customer → (3) `LAST_BY_BUSINESS`: last opening type issued by the business → (4) `PROFILE_PREFERENCE`: the profile's default documents preference (issuer details `defaultDocumentsPreference`) → (5) `DEFAULT`: pack `defaultType`. The suggested icon shows for (1)–(3) only. Opening = not issued as a next step of another document (credit notes, receipts against an invoice and documents issued from a quote don't count). Never a type the business may not issue.

| Case | What shows | Scene |
|---|---|---|
| Returning customer with a saved preference | Transaction invoice selected, icon: Customer's preference | `issue-pref` |
| Returning customer, no preference | last opening type to them (Tax invoice/receipt), icon: Last for this customer | `issue-last` |
| New customer (Add view, MUT-1951) | business last (Tax invoice/receipt), icon: Your last document | `issue-new` |
| No customer: Skip (private sale) | only types that allow it: Receipt (and Tax invoice/receipt when issuing from a Received entry); the field folds to «بيع خاص»; over the allocation threshold the approved MUT-1951 line | `issue-skip` |
| Exempt dealer | chips: Quote · Transaction invoice · Receipt; no VAT line; preference TAX_INVOICE_FIRST maps to Transaction invoice | `issue-exempt` |
| Company / nonprofit | same as licensed dealer | `issue-company` (first document ever: default, no icon) |
| Business issues elsewhere | no Issue anywhere; Add income primary; To attach | `elsewhere` |
| Staff without issuing rights | no Issue; today's Add income; document pages read-only: Linked documents shown, no next step, no step in Actions | `staff` |
| Accountant (desk) | not affected (ClientBook keeps Record income) | — |
| Signed out (local mode) | invoicing off; not affected | — |
| Offline phone | the suggestion uses the cached customer preference and the last cached document; the server re-checks on send and, if the type is not allowed, the existing refusal shows (no silent change) | — |
| Suggestion endpoint fails | the client falls back to `defaultType` from `/v1/issuing/rules` (already cached), no icon; `type_source = default` | — |
| Starter cap reached | the existing cap notice; quotes still allowed (MUT-1975) | — |

### 3.2 Record without document
Text button beside Issue (portal), last quiet row of the Record sheet (phone). Opens today's Add income drawer / income entry. The MUT-1957 result card still offers a document afterwards. No second confirmation.

### 3.3 Next step on a document (flow-map.md)

The page is MUT-1584 B (PDF first, rail on desktop, bottom bar). In A:
- **Bar main button = the main next step**, labelled by its verb; under the rail's **Next step** heading, the document it makes and the amount ("Transaction invoice · ₪ 29,000").
- **Other legal steps** are the first group of the Actions menu (each with its document and amount on a second line), then the usual Send / View the PDF / Download / Issue a similar document. Cancel stays last in danger ink.
- **No next step** → no Next step heading; the bar falls back to MUT-1584 §5 (Send if not out, Record payment does not apply, else Download / Share).

| Document | Main | Others | Scene |
|---|---|---|---|
| Quote, partly issued (QT-0007, ₪ 29,000 left) | Issue from quote → customer's preferred target, remaining amount | other targets; Cancel quote | `doc-quote` |
| Quote, issued in full / cancelled | none | — | — |
| Quote, expired | none (nothing pressed) | Issue from quote, per target | — |
| Transaction invoice, part paid (300-0012) | Record payment → Tax invoice/receipt for what is paid | none from the server (Cancel transaction invoice stays in Actions as today) | `doc-ti` |
| ~~Transaction invoice → Tax invoice for the open amount~~ | **not offered**: waits on the accountant's Q2 (flow-map) | | — |
| Tax invoice, something to collect, credited in part (305-0044) | Record payment → Receipt, ₪ 6,000 | Issue credit note | `doc-credit` |
| Tax invoice, payment recorded elsewhere (305-0046) | **Issue for the recorded payment** → Receipt `fromEntry`, nothing counted twice | Record payment for what is still open (if any); Issue credit note | `doc-elsewhere` |
| Tax invoice, collected in full (305-0040) | none | (Credit note stays in Actions, not as a step) | `doc-paid` |
| Tax invoice/receipt, Receipt against an invoice, Credit note | none | — | — |
| ~~Receipt with no tax document (registered) → Tax invoice~~ | **not offered**: waits on the accountant's Q1 (flow-map) | — | — |
| Exempt: Transaction invoice (300-0004) | Record payment → Receipt | Cancel | `doc-exempt` |

The clients render exactly what the server's `nextSteps {main, others}` and `chain[]` send (MUT-2152); no step logic on a device. Cancel items are today's Actions items, not server steps.

Part payments: every step offers the amount still open; each payment its own document. The step re-reads after any payment anywhere (MUT-660 documents-due), so a payment recorded on Owed, the client page or a cheque updates it on next load / query invalidation.

Starting the next document: client, lines (or the quote's share line), the open amount and the link (`originalId`, `quote`, `fromEntry`) are filled; the type is the step's, shown as the selected chip with no suggestion icon (the step chose it). The person can change any line; the server refuses an amount above what is open (existing refusal copy).

### 3.4 Linked documents
- A grouped list in the rail (phone: below the PDF), from the chain root, in issue order, the current document tinted (selected lavender). Rows are bare: type icon, type + number, date · amount. **A state word only where something is not normal: Cancelled** (neutral badge, row title struck through). A credit note is itself a row, so "credited" needs no chip.
- Hidden when the chain is only this document.
- Each row opens its document (portal: replaces the panel / page, Back returns; phone: push).
- Accountant: read-only, same list.

### 3.5 Edges (all flows)
| Edge | Behaviour |
|---|---|
| Loading suggestion | chips render with the cached default selected, no icon; swap to the suggestion when it arrives **only if the person hasn't tapped**; no jump in layout (same chips) |
| Loading next step / chain | the Next step heading and the list are skeletons of their final size; the bar's main button is a skeleton (MUT-1584: never a guessed label) |
| Error reading the chain | section hidden; next step still from its own field; the page works |
| Offline | bar buttons disabled (MUT-1584); Linked documents from cache |
| `DOCUMENT_FLOW` off | today's page (Convert → Issue from quote rename still applies when quotes are on) |
| Two devices | the step is computed on read; a step taken elsewhere disappears on refresh; an issue for an already-closed amount is refused by the server (existing refusal) |
| Undo | issuing is final (ADR-260): no undo; the drawer's Cancel and the visible type are the guard. Cancel / credit are the existing flows |
| Dynamic Type AX5 (phone) | chips wrap to one per line; step meta wraps under the button |
| VoiceOver | chips are a radio group "Document type"; the selected one reads "Transaction invoice, selected, suggested: customer's preference" (the icon's label joins the chip's); Linked documents is a list with "current" on this document |

---

## 4. State inventory

| Screen | States |
|---|---|
| Income header | can issue (Issue + Record without document) · issues elsewhere (Add income + To attach) · staff no rights (Add income) · loading (button skeletons) |
| Issue drawer / screen | customer step (empty search, results, no results → Add «…», Skip shown/hidden) · customer chosen · Skip chosen (folded) · type suggested (icon) · type default (no icon) · type chosen (no icon) · type list per business (5 / 3 / Skip: 1) · over threshold line · cap reached · sending (button busy) · refused (banner at top of body) · offline (phone: issues on reconnect as today) |
| Document page: Next step | main + others · main only · none · loading · error (hidden) · read-only (staff/accountant: hidden) |
| Document page: Linked documents | 2+ documents · with cancelled rows · current tinted · hidden (single) · loading · error (hidden) |
| Record sheet (phone) | business can issue · issues elsewhere · staff |
| Customer page | can issue · cannot |

---

## 5. Analytics (PostHog 304889; contract `docs/analytics/events.json` 2.181.0, MUT-2151 + MUT-2152; never names, numbers, amounts; the emitter carries the surface, so no `surface` property)

| Event | When | Properties | Answers |
|---|---|---|---|
| `issue_document_started` (portal emitter added; phone exists) | drawer / screen opens | `from`: income_page · more · capture · income_header · customer_page · owed_row · received_row · to_issue · special_corner · home · record_sheet · home_quick_action · next_step · document_menu · result_card · capture_keypad; `suggested_source`: preference · last_to_client · last_by_business · profile_preference · default · none | issuing starts from Issue, not income-then-issue |
| `record_without_document_tapped` (new) | Record without document | `from` (same enum) | how often the secondary path is used |
| `issue_type_changed` (new) | the person taps a different chip | `suggested_type`, `to_type`, `type_source` | which suggestions are wrong, even when the person abandons |
| `document_issued` (add props) | issued | `type_source`: preference · last_to_client · last_by_business · profile_preference · default · preset · chosen · next_step; `type_kept` (bool); `suggested_type`; `buyer_step`: chosen · added · skipped · preset (**not** `customer_step`: the contract bans "customer" in property names) | ≥ 80% kept |
| `document_next_step_shown` (new) | document page shows a main step (once per view) | `from_type`, `to_type`, `others_count`, `business_type` | denominator |
| `document_next_step_taken` (new) | a step is started | `from_type`, `to_type`, `action`: issue · record_payment · issue_from_quote; `main` (bool); `via`: bar · menu · card · chain | follow-ons from the step vs blank form |
| `document_chain_opened` (new) | a linked row opened | `from_type`, `to_type`, `position` | linked documents are used |

---

## 6. Copy deck (minimal; drafts until Basel approves; Arabic through `arabic-copy-pass`, English `/slopmonster`, at the copy ticket)

| Key (portal `hosted.issueFirst.*` / phone `issueFirst*`) | ar | en | he | New? |
|---|---|---|---|---|
| `issueDocument` | إصدار مستند | Issue document | הפקת מסמך | exists |
| `recordWithoutDocument` | تسجيل بلا مستند | Record without document | רישום ללא מסמך | new (glossary words) |
| `docType` | نوع المستند | Document type | סוג מסמך | exists |
| `source.preference` | تفضيل الزبون | Customer's preference | העדפת הלקוח | new, icon label |
| `source.lastToCustomer` | آخر مستند لهذا الزبون | Last for this customer | האחרון ללקוח הזה | new, icon label |
| `source.lastByBusiness` | آخر مستند أصدرته | Your last document | המסמך האחרון שלכם | new, icon label |
| `issueType` (button) | إصدار {type} | Issue {type} | הפקת {type} | composed |
| `nextStep` | الخطوة التالية | Next step | השלב הבא | approved |
| `linkedDocuments` | مستندات مرتبطة | Linked documents | מסמכים קשורים | approved |
| `issueFromQuote` | إصدار من عرض السعر | Issue from quote | הפקה מהצעת המחיר | approved |
| `partlyIssued` / `issued` | صدر جزئيًا / صدر | Partly issued / Issued | הופקה חלקית / הופקה | approved |
| `recordPayment` | تسجيل دفعة | Record payment | רישום תשלום | exists |
| `issueForRecordedPayment` | إصدار للدفعة المسجّلة | Issue for the recorded payment | הפקה לתשלום שנרשם | new |
| ~~`issueTaxInvoice`~~ | | | | dropped: its step (after a transaction invoice) is not offered (accountant Q2); any other `ISSUE` step uses `issueType` |
| `issueCreditNote` | إصدار إشعار دائن | Issue credit note | הפקת חשבונית מס זיכוי | exists (wording per glossary) |
| `cancelQuote` / `cancelTransactionInvoice` | إلغاء عرض السعر / إلغاء فاتورة الصفقة | Cancel quote / Cancel transaction invoice | ביטול הצעת המחיר / ביטול חשבונית העסקה | rename of "Cancel payment request" (glossary) |
| `stepMeta` | {type} · {amount} | {type} · {amount} | {type} · {amount} | data |
| `cancelled` (row badge) | ملغى | Cancelled | בוטל | exists |
| `skip` / `privateSale` | تجاوز (بيع خاص) / بيع خاص | Skip (private sale) / Private sale | דלגו (מכירה פרטית) / מכירה פרטית | MUT-1956 drafts |
| B only: `otherSteps` | خطوات أخرى | Other steps | שלבים נוספים | new |

No explainer lines anywhere. Digits Western; dates Levantine months (كانون الأول).

---

## 7. Decisions (A), each with its principle and the research behind it

| # | Decision | Principle (ux-architect §"human-usable") | Research |
|---|---|---|---|
| D1 | Issue document is the one filled button; Record without document is a text button | 3 Fewest decisions; 5 Calm | Morning's single "הפקת מסמך" plus; QuickBooks/Zoho lead with the document |
| D2 | Customer first, then the type follows the customer until touched | 2 Nothing to set up; 3 | none of the apps read remembers per customer (research "Avoid 7"): our differentiator |
| D3 | The suggestion is a preselected chip; why it was chosen sits behind an icon | 8 Says only what's needed (memory: source notes behind an icon) | — |
| D4 | Pack default gets no icon; a step-chosen type gets no icon | 8 | — |
| D5 | Next step = the bar's main button, named by its verb, with the target document and amount under the heading | 3; 6 Feels physical (the action sits in the thumb zone, MUT-1584 B) | Morning plus-on-row follow-on, Zoho Convert button |
| D6 | Other steps in Actions, first group | 3 (progressive disclosure) | Morning actions menu |
| D7 | Linked documents always visible as one grouped list; state badge only on Cancelled | 5; memory no-clutter + status-only-when-wrong | fixes Morning's hidden "מסמכים מקושרים", Xero's missing link |
| D8 | Remaining amount carried into the next document, editable | 4 Survives interruptions (pay in parts over weeks) | Morning partial receipt, iCount balance-reduces |
| D9 | Exempt dealers never see a tax invoice chip or step | 7/8 (only what applies) | Morning's per-dealer chains |
| D10 | Issues-elsewhere and staff without rights: no change | 5 | — |

---

## 8. The three alternatives (wireframes.html)

| | **A · Issue + type chips (picked 2026-12-17)** | B · Type launcher | C · Customer first + chain stepper |
|---|---|---|---|
| Thesis | One Issue button; the type is a chip row with the suggestion chosen; the next step is the bar's main button; linked documents a grouped list | The button names the document (split button + launcher sheet); next step a card; linked documents behind a count row | Picking the customer sets the type; the document carries its chain as a stepper with the next document as a dashed node |
| Best at | fewest new parts (MUT-1584 bar + drawer); grouped, bare rows; preference always applied after the customer | one tap for the regular butcher from his page | reading "where am I" in quote → transaction invoice → tax invoice/receipt |
| Costs | the full type list is always visible (5 chips) | on Income/Home the type is fixed before the customer, so the preference cannot help there; two filled buttons on the document page (step card + bar); linked documents one tap deeper | chains branch (quote issued in parts, a credit) but a stepper is a line: cramped on a 375 phone (see `doc-quote`); customer rows carry a type line (more text per row); the type hides behind Change |
| Learns from | Morning, Zoho | Morning type picker, iCount New pop-up | QuickBooks progress summary, Shopify timeline |
| Portal / phone size | M / M | M / M (+ launcher both) | L / L (stepper both) |

**Recommendation: A (picked by Basel 2026-12-17).** It groups (one Linked documents list, other steps under Actions) and keeps rows bare, which is how Basel has picked before (MUT-1360, MUT-1496); it uses the document page he already picked (MUT-1584 B) without a second filled button; and the customer's preference applies wherever the customer is known, which is the point of MUT-2141.

---

## 9. Rules from memory a flow had to bend
- **Source note "behind an icon"** (feedback-minimal-ui-copy): kept, so the dispatch's "quiet why label" is an icon with a tooltip, not visible text. The wireframe shows the tooltip open only so it can be reviewed.
- **Icons only from our set**: the set has `tax-invoice`, `tax-invoice-receipt`, `receipt`, `credit-note`, `search`, `add`, `cheque`, `link`, `tip`. Missing: **quote**, **transaction-invoice**, **issue-document** (the Issue button may go without an icon), **suggested** (`tip` may fit; meaning to confirm). These are placeholders in the wireframe; the moments-designer orders them through Claude Design.
- **Status only when wrong**: Cancelled in the chain gets a neutral badge because MUT-2142 requires cancelled documents to show "as they are"; this is the one state chip on a healthy screen.
- **No totals on Home**: untouched (amounts only on single documents and steps).

---

## 10. Product questions: answered (Basel, 2026-12-17, with the pick)
1. **A, B or C** (MUT-2140): **A.**
2. **Type follows the customer after a tap?** **No**: a tapped type stays (approved default 1).
3. **"Why" icon?** **Icon only**, tooltip / long-press (default 2). Shown for the three learned sources only; not for the profile's own preference or a default (`ux-refined.md` §0).
4. **Receipt first, tax invoice after (registered business)**: **not offered**; waits on the accountant's Q1. The server leaves the row out (MUT-2152); the UI shows nothing.
5. **Transaction invoice → Tax invoice before payment**: **not offered**; waits on the accountant's Q2. Removed from `doc-ti`.
6. **Phone customer page order**: **yes**: Issue document, Record payment, New Owed in the menu (default 3).
7. **Capture keypad keeps money first on personal**: **yes** (default 4).

Still open, not Basel's to answer here: the accountant's Q1–Q3 (flow-map) and Basel's flow-map review (inbox `mut-2152-1217181249`), which gates turning `DOCUMENT_FLOW` on only.
