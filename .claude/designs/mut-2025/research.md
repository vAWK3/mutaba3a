# MUT-2025 research: official names and state words on business profiles

Date 2026-12-14. Method: live fetches of gov.il PDFs and vendor help pages; web search is lossy, so anything not fetched is marked "unverified". Patterns only, no text copied from vendors.
Gaps: gov.il Arabic service pages returned 403 to the fetcher; Rivhit, EZcount, iCount (statuses) and Wafeq/Daftra statuses could not be read. Arabic dev-doc pages of Daftra are 403.

## 1. Official document names

Primary source: Tax Authority "הוראות להפקת קבצים במבנה אחיד", version 1.31 of 10.05.2009, Appendix 1 "טבלת סוגי מסמכים" (field 1203, document type) [verified https://www.gov.il/BlobFolder/service/registration-software-designed-managing-computerized-accounting-system/he/Service_Pages_Income_tax_horaot-131.pdf]. The 2019 verification-output guide repeats codes 100/200/210/300/305 [verified https://www.gov.il/BlobFolder/generalpage/construction-single-format-generation-module/he/Guides_IncomeTax_Construction-single-format-generation-module-2019.pdf]. A newer spec version may exist; the 1.31 table is the one I could read (unverified whether later versions changed names).

Appendix 1 table, verbatim (sales side): 100 הזמנה; 200 תעודת משלוח; 205 תעודת משלוח סוכן; 210 תעודת החזרה; 300 חשבונית/חשבונית עסקה; 305 חשבונית-מס; 310 חשבונית ריכוז; 320 חשבונית מס / קבלה; 330 חשבונית מס זיכוי; 340 חשבונית שריון; 345 חשבונית סוכן; 400 קבלה; 405 קבלה על תרומות; 410 יציאה מקופה; 420 הפקדת בנק. Purchase side: 500 הזמנת רכש; 600 תעודת משלוח רכש; 610 החזרת רכש; 700 חשבונית מס רכש; 710 זיכוי רכש. 800+ stock/opening.
Note in the spec: a document's accounting meaning follows its type, not its sign (tax invoice = income; credit invoice positive value = income reduced).

| Our concept | Official he (uniform file) | Code | Official ar | Repo glossary today | Disagreement |
|---|---|---|---|---|---|
| Quote | none. הצעת מחיר is not in Appendix 1; the only pre-invoice sales type is 100 "הזמנה" (order) | none | unverified (apps use عرض سعر) | not in he-glossary | Not a tax document, never in BKMVDATA. Morning classes it non-accounting [verified https://www.greeninvoice.co.il/help-center/all-documents-types/] |
| Order | הזמנה | 100 | unverified | absent | - |
| Delivery note | תעודת משלוח | 200 | unverified | absent | - |
| Transaction invoice / pro forma | חשבונית/חשבונית עסקה (code table); statute and Kol Zchut say "חשבונית עסקה"; apps say "חשבון עסקה" | 300 | kolzchut ar: فاتورة صفقة [verified https://www.kolzchut.org.il/ar/...إصدار_فاتورة_ضريبة،_فاتورة_صفقة_وإيصال] | חשבון עסקה = فاتورة أولية | DISAGREES: official is חשבונית עסקה; חשבון עסקה is vendor usage (Morning, others). ar «فاتورة أولية» (proforma) differs from the Arabic official-ish «فاتورة صفقة» |
| Payment request | דרישת תשלום (generic; not a code). Morning: payment demand is made via חשבון עסקה or חשבונית מס | none (our code 300 in journal.ts) | unverified | דרישת תשלום = طلب دفع | Not an official document name; flag. Repo journal.ts maps "300 payment request" |
| Tax invoice | חשבונית מס (code table writes "חשבונית-מס" with hyphen; statute text "חשבונית מס") | 305 | فاتورة ضريبة (kolzchut ar) ; gov.il ar service titles use فاتورة ضريبية [verified title via search https://www.gov.il/ar/service/request-assignment-number-for-tax-invoice] | חשבונית מס / فاتورة ضريبية | agrees (he). ar: kolzchut uses ضريبة, gov.il service title uses ضريبية; gov.il wins |
| Tax invoice receipt | חשבונית מס / קבלה, WITH slash (spaces around it in the table). Kol Zchut: חשבונית מס/קבלה [verified https://www.kolzchut.org.il/he/הוצאת_חשבונית_מס,_חשבונית_עסקה_וקבלה] | 320 | kolzchut ar: فاتورة ضريبة/إيصال | חשבונית מס קבלה, no slash, ruled out: מס/קבלה, מס-קבלה | DISAGREES. Official has the slash. Morning writes "מס-קבלה" with hyphen (vendor). Glossary rule "no slash" contradicts the spec |
| Receipt | קבלה | 400 | إيصال (kolzchut ar) | קבלה / إيصال | agrees |
| Credit note | חשבונית מס זיכוי | 330 | kolzchut ar page did not mention it; unverified. Wafeq/others: إشعار دائن | חשבונית זיכוי / إشعار دائن | DISAGREES. Official 330 is "חשבונית מס זיכוי". Kol Zchut, Morning and EZcount say "חשבונית זיכוי" (vendor/common) |
| Allocation number | מספר הקצאה (service "בקשה למספר הקצאה לחשבונית מס") | n/a | رقم تخصيص [verified title https://www.gov.il/ar/service/request-assignment-number-for-tax-invoice] | מספר הקצאה / رقم التخصيص | agrees. Note programme "חשבוניות ישראל" is shown on gov.il English as "I-Invoices"; glossary maps ar to "غير مستخدم" (fine) |

Dealer rules [verified https://www.kolzchut.org.il/he/הוצאת_חשבונית_מס,_חשבונית_עסקה_וקבלה, cites חוק מע"מ סעיפים 45-47 and הוראות ניהול פנקסי חשבונות]:
- עוסק מורשה: חשבונית מס (creates VAT liability), חשבונית מס/קבלה only when payment arrives, חשבונית עסקה (no VAT liability), קבלה on every payment.
- עוסק פטור: only קבלה; no tax invoice, no tax invoice/receipt; a transaction invoice is optional, not required. Arabic: معفى issues only إيصال [verified kolzchut ar].
- חברה: same as עוסק מורשה for documents (Morning page lists חברה bע"מ with authorised dealer documents; unverified on the statute).
- Credit note for an exempt dealer: unverified (an exempt dealer issues no tax invoice, so a credit is not defined; Wafeq-style credit notes do not apply).
Statute names (from search, not fully read): תקנות מס הכנסה (ניהול פנקסי חשבונות), התשל"ג-1973; תקנות מס ערך מוסף (ניהול פנקסי חשבונות), התשל"ו-1976 [unverified wording, via search summary]. I could not read "הוראות ניהול ספרים" text itself, so the slash claim rests on the uniform-file spec and Kol Zchut, not on that instruction.

Local code check: server/src/jurisdictions/il/uniform-file/journal.ts uses 300 payment request, 305 tax invoice, 320 invoice-receipt, 330 credit note, 400 receipt, which matches the official table except 300's official name (חשבונית/חשבונית עסקה). Account codes (100 customers, 200 VAT out, 210 VAT in, 400 income) are our chart of accounts, unrelated to document codes; do not mix the two number spaces in copy.

## 2. State words

Formal accounting: חייבים (accounts receivable), זכאים (accounts payable), הכנסות, תקבולים, תשלומים. The uniform-file spec itself speaks of document types and amounts, not states; I found no Tax Authority text defining "open/paid" for a document (unverified).
Vendor practice (what owners actually see):
- Morning: report titled "חיובים פתוחים"; also "דוח חייבים" and "רשימת לקוחות חייבים"; overdue = "נמצא בחריגה"; payment date "מועד התשלום"; a document "stays open" (פתוחה) until receipts cover the full amount; follow-up document pre-fills "סכום היתרה לתשלום" [verified https://www.greeninvoice.co.il/help-center/due-report/ and https://www.greeninvoice.co.il/help-center/partial-receipt/].
- Tax Authority/legal: "דמי מקדמה" (advance payment) is a separate concept (also מקדמות מס הכנסה); in apps it is a receipt or tax invoice receipt issued before delivery. Unverified in a live page.
- Kol Zchut: a transaction invoice is a payment demand; payment is evidenced by the receipt [verified].
Implication: the legally clean state is derived from the chain: tax invoice (305) open until receipts (400) or 320 cover it; 320 is born paid; 300 is not a debt until a 305 exists (VAT liability and income recognition differ). שולם/שולם חלקית/פתוח are vendor words, not official, which is fine for UI.

## 3. Similar apps

| App | Doc names | State labels | Quote counted? | VAT entry | Expenses | Link |
|---|---|---|---|---|---|---|
| Morning (חשבונית ירוקה) | הצעת מחיר, חשבון עסקה, חשבונית מס, חשבונית מס-קבלה, חשבונית זיכוי, קבלה, תעודת משלוח, הזמנה; groups "accounting" vs "non-accounting" (quote, transaction account, delivery note, order are non-accounting) | open until receipts cover total; "חיובים פתוחים", "חייבים", "בחריגה" | No: non-accounting | not read | not read | https://www.greeninvoice.co.il/help-center/all-documents-types/ [verified] |
| iCount | English UI names: Invoice (payment request), Receipt, Receipt with Tax (= tax invoice receipt) | only "open invoice" seen | unverified | unverified | unverified | https://icount.net/help/... [verified page, thin] |
| Rivhit (ריווחית) | unverified (no page reached) | unverified | unverified | unverified | unverified | - |
| EZcount | unverified (third-party listings only) | unverified | unverified | unverified | unverified | https://financa.co.il/חשבוניות-דיגיטליות/ |
| SUMIT | not read | not read | not read | Default: prices before VAT; setting in Revenue module general settings, also per document (bottom of document); display setting separate [via search summary of SUMIT help https://intercom.help/sumit/he/articles/5796968, page not fetched directly: partly unverified] | not read | - |
| Qoyod (قيود) | ar: عروض الأسعار, فاتورة مبيعات, سند قبض عميل, إشعار دائن (cannot be deleted once approved) | invoice statuses: مسودة، معتمدة، مدفوعة جزئياً، مدفوعة، متأخرة; payment words «دفعت», «الدفعة المتبقية»; receivables word «المستحقات»; a «في انتظار التحويل» chip appears in marketing | unverified (has partial quote to invoice) | not read (KSA, VAT inclusive/exclusive option unverified) | purchase invoice "دفع فاتورة المشتريات أو جزء منها" | https://www.qoyod.com/accounting-software/core-accounting-for-business-owners/sales-module/ , https://www.qoyod.com/knowledge-base/سداد-الفاتورة-بأكثر-من-طريقة-ج/ [verified] |
| Daftra (دفترة) | Estimates (عروض أسعار), Refund Receipts/Credit Notes, Advance Payment Invoices | automatic payment statuses plus user-defined manual statuses and tags; also separate manual statuses for estimates | unverified | unverified | unverified | https://docs.daftra.com/en/?p=3893 [verified menu only; body 403 partial] |
| Wafeq (وافق) | credit note linked to an invoice (also used to write off bad debt); statuses Draft/Approved on credit notes | invoice statuses unverified | unverified | unverified | unverified | https://help.wafeq.com/hc/en-sa/articles/20902285358876 [verified] |
| Zoho Books | invoice statuses Draft, Pending Approval, Accepted, Rejected, Sent, Partially Paid, Paid, Overdue | as left | unverified (quote page not read) | unverified | unverified | https://www.zoho.com/ae/books/kb/invoices/quotes-invoices-status.md [verified] |
| Xero / QuickBooks | not fetched | Xero: Draft, Awaiting approval, Awaiting payment, Paid (from memory, unverified) | unverified | unverified | unverified | - |

Honest gap: Rivhit, EZcount, iCount, Xero, QuickBooks need a hands-on trial or direct help-center read; none could be verified here.

## 4. Content: Arabic words

Observed in Arabic apps: Qoyod uses مدفوعة / مدفوعة جزئياً / متأخرة / مسودة / معتمدة, المستحقات for receivables, عروض الأسعار, إشعار دائن, سند قبض. Kol Zchut Arabic uses فاتورة ضريبة، فاتورة صفقة، إيصال، فاتورة ضريبة/إيصال [verified]. gov.il Arabic uses رقم تخصيص, فاتورة ضريبية, مشتغل مرخّص / مشتغل معفى.
Not verified in any live page: Arabic for تحصيل/«للتحصيل», «محصَّل», «للدفع». They are plain common words and fit the Levantine owner (my judgment, not a source).
Candidate table for the planner (judgment, to be run through arabic-copy-pass; Basel/native review pending):

| Concept | Candidate ar | Why | Avoid |
|---|---|---|---|
| receivable on a business profile | للتحصيل | everyday, short | الذمم المدينة (too formal) |
| received (paid in) | محصَّل or مدفوع | Qoyod/gov say مدفوعة for invoice paid | المستلَم is outgoing-flavoured, reads like parcel |
| unpaid | غير مدفوعة | Daftra/Qoyod pattern (Qoyod page did not show it; unverified) | - |
| partly paid | مدفوعة جزئياً | verified Qoyod | - |
| overdue | متأخرة | verified Qoyod | - |
| quote | عرض سعر | Qoyod عروض الأسعار | - |
| transaction invoice | فاتورة صفقة | kolzchut ar; proforma is for foreign trade | فاتورة أولية: current glossary, not what the Tax Authority-facing sources use |
| credit note | إشعار دائن (market) vs «فاتورة ضريبة زكوي»: unverified official | Qoyod/Wafeq use إشعار دائن | فاتورة ائتمان (literal) |
| receipt | إيصال | official | وصل (colloquial; kolzchut uses it once) |
| tax invoice receipt | فاتورة ضريبة/إيصال | kolzchut ar | - |

## 5. VAT included vs plus VAT

- Legal: a tax invoice must show the price before VAT, the VAT amount and the total separately; if a unit price includes VAT it must say so [verified in part: Kol Zchut he page: "המחיר ללא המס (סכום המס בנפרד והמחיר הכולל)"]. A transaction invoice need not show VAT (same page). Exact regulation article not read; unverified.
- Rate used in code today is the repo's concern (VAT 18% from 2025; SUMIT help notes the rate updates by document date: via search summary, unverified).
- SUMIT: default entry is before VAT, switchable globally and per document [via help article search summary].
- Exempt dealer: no VAT line at all on receipts; documents carry no VAT [verified Kol Zchut].
- Other apps' defaults: unverified.
Recommendation: on עוסק מורשה/חברה documents, offer "before VAT" default and a per-document toggle; on פטור, hide VAT entirely.

## 6. Steal / avoid

Steal
1. Derive state from the document chain; invoice "stays open until receipts cover the full amount" (Morning). Our rule: 305 open until 400s sum to total; 320 is born paid.
2. Group documents as accounting vs non-accounting (Morning). Quotes/orders/delivery notes/300 never count toward Owed or revenue.
3. Pre-fill the balance on the follow-up receipt (Morning "סכום היתרה לתשלום"), partial payments as receipts under the invoice.
4. Qoyod's status order: draft, approved, partly paid, paid, overdue; only overdue is a problem state, matching our "status only when wrong".
5. Daftra: separate quote statuses from invoice payment statuses.
Avoid
1. Zoho's approval states (Pending Approval/Accepted/Rejected) on a solo-freelancer product: clutter.
2. Treating the quote as a debt (counted in "owed").
3. Wafeq's credit-note-as-write-off: a bad-debt write-off needs a credit-note chain we do not offer; keep refund and write-off apart.
4. Using the vendor word "חשבון עסקה" or "חשבונית זיכוי" as if official; use the official names where a document title is shown (see table).
5. Letting an exempt dealer see "tax invoice" or "VAT" anywhere.

## Open items for the planner
- Decide the document titles: official (חשבונית מס / קבלה, חשבונית מס זיכוי, חשבונית עסקה) vs current glossary; glossary and the lint rule "ruled out: חשבונית מס/קבלה" must be edited together (he-glossary.json plus .md).
- Decide Arabic for transaction invoice (فاتورة صفقة vs فاتورة أولية) and credit note.
- Confirm a newer uniform-file spec version (1.31 is from 2009) and whether 300's name changed.
