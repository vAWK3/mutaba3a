# MUT-694 keyword and page plan (ar, en, he)

Epic-ops builder, 2026-12-02. Feeds MUT-695, MUT-696, MUT-697 (content), MUT-683 (Hebrew glossary). Docs only. Basel signs off before the content tickets start (inbox item on MUT-694).

## 0. How the evidence was gathered, and its limits

No search-volume source exists: no Search Console data (MUT-691 not live), no paid tool. This plan contains no volume numbers. Each query carries a source mark:

- **G** an official gov.il page title or text read in a search result (the words the authority uses)
- **C** a competitor or reference page title (Morning / Green Invoice help centre and magazine, Kol Zchut, Qoyod) seen in a search result
- **I** inference from the person's situation (research.md section 2); a candidate to confirm
- Autocomplete, People also ask and Google Trends were **not** read (no real browser session in this run). Every query is therefore re-checked: column "Revisit" = after 4 weeks of Search Console (MUT-693), and before MUT-695..697 start writing, a 20 minute autocomplete pass on google.co.il for the Hebrew and Arabic head terms is recommended (Basel's phone is enough).

Rules checked in this document: no price, plan, limit or currency figure in any title or description; no "Israel" in any Arabic or English title or description; thresholds never in titles; one page per intent; ASCII slug shared by every language; descriptions under 155 characters; Arabic first, formal Modern Standard Arabic, Levantine month names when a date is written; audience "businesses", never "freelancers".

## 1. Terminology (concept x language)

Hebrew terms are exactly MUT-683's glossary (`docs/i18n/he-glossary.md`, 875079ee6). Arabic terms follow the product's own strings and the gov.il Arabic pages.

| Concept | ar | he | en | Source |
|---|---|---|---|---|
| Allocation number | رقم التخصيص | מספר הקצאה | allocation number | G: gov.il /ar/ page title "التحقق من تفاصيل فاتورة المزود بناء على رقم التخصيص", /he/ "אימות פרטי חשבונית הספק על סמך מספר הקצאה" |
| Tax Authority | سلطة الضرائب | רשות המסים | Tax Authority | G, product copy |
| Tax invoice | فاتورة ضريبية | חשבונית מס | tax invoice | glossary; Kol Zchut Arabic uses فاتورة ضريبية |
| Tax invoice-receipt | فاتورة ضريبية وإيصال | חשבונית מס קבלה | tax invoice-receipt | glossary (no slash) |
| Receipt | إيصال | קבלה | receipt | glossary |
| **Credit note** | **إشعار دائن** (decision, section 2) | חשבונית זיכוי | credit note | product strings, glossary |
| Payment request | طلب دفع | דרישת תשלום | payment request | glossary; never a tax invoice |
| Accountant | محاسب | רואה חשבון | accountant | glossary |
| Licensed dealer / exempt dealer | مشتغل مرخّص / مشتغل معفى | עוסק מורשה / עוסק פטור | licensed / exempt dealer | G (Arabic pages), glossary |
| VAT | ضريبة القيمة المضافة | מע״מ | VAT | glossary |
| Draft | مسودة | טיוטה | draft | glossary |

Hebrew search words not in the glossary, handed to MUT-683 as a comment (section 6): **חשבוניות ישראל** (the Tax Authority's model name, what searchers type), **חשבון עסקה** (deal account, a pre-invoice document; the glossary does not list it yet). Keep both out of product UI unless the glossary adds them.

## 2. Credit note in Arabic: the decision

**Recommendation: إشعار دائن** (plural إشعارات دائنة; written "إشعار الدائن" with the article in running text is acceptable).

- It is what MTB3A already prints and shows (documents, PDF labels, errors: "إشعار دائن عن {document}", "أُلغيت بإشعار دائن"), and what MUT-683's glossary gives for חשבונית זיכוי. A help page that says something else than the document the person holds would confuse.
- It is the regional standard for the concept: Arabic tax-software and guidance pages (Qoyod, ClearTax UAE "إشعار الدائن الضريبي") use it. Google's invoice schema Arabic uses the variant "إشعار ائتمان".
- No official source exists: the Tax Authority Arabic pages found do not use the term (G search of gov.il /ar/ returned nothing for credit notes), and Kol Zchut Arabic has no credit-note page found. So the source is "product usage plus regional standard", not the authority. The pages must not claim it is the authority's term.
- Rejected: إشعار ائتمان (reads as bank credit/loan to a native ear), فاتورة دائنة, فاتورة إلغاء (a credit note is not always a cancellation), إشعار خصم أو إضافة (Egyptian VAT wording, covers debit too).
- Search handling: the page's lead says once "إشعار دائن، ويُعرف أيضًا بإشعار الائتمان" so the variant is matched without making it the name. The Hebrew name stays חשבונית זיכוי.
- Native check: Basel (native) confirms at sign-off. Until he answers, content tickets use إشعار دائن.

## 3. Queries

Intent: know / do / compare / fix. "Page" is a slug from section 4. Queries are written the way a person types them; Arabic and Hebrew are primary.

### Cluster A: allocation number and the Tax Authority

| # | Lang | Query | Intent | Source | Page | Revisit |
|---|---|---|---|---|---|---|
| A1 | ar | ما هو رقم التخصيص | know | G (title word), I | what-is-an-allocation-number | yes |
| A2 | ar | رقم التخصيص للفاتورة الضريبية | know | G | what-is-an-allocation-number | yes |
| A3 | ar | متى يلزم رقم التخصيص | know | I, C (Morning "מתי נדרש") | allocation-number-when-required | yes |
| A4 | ar | كيف أحصل على رقم تخصيص | do | G (service title), I | connect-tax-authority | yes |
| A5 | ar | لماذا لم يصدر رقم التخصيص | fix | I, C (Morning troubleshooting) | allocation-number-not-issued | yes |
| A6 | he | מספר הקצאה | know | G | what-is-an-allocation-number | yes |
| A7 | he | מספר הקצאה לחשבונית | know | G, C (Morning "מספר הקצאה לחשבונית") | what-is-an-allocation-number | yes |
| A8 | he | חשבוניות ישראל | know | C (Morning landing), I | what-is-an-allocation-number (see exception question) | yes |
| A9 | he | מתי נדרש מספר הקצאה | know | C | allocation-number-when-required | yes |
| A10 | he | בקשת מספר הקצאה | do | G (service title), C | connect-tax-authority | yes |
| A11 | he | למה לא התקבל מספר הקצאה | fix | I, C | allocation-number-not-issued | yes |
| A12 | en | allocation number tax invoice | know | G (/en/ title), C | what-is-an-allocation-number | yes |
| A13 | en | when is an allocation number required | know | I | allocation-number-when-required | yes |
| A14 | en | connect invoicing app to the Tax Authority | do | I | connect-tax-authority | yes |

### Cluster B: invoice documents

| # | Lang | Query | Intent | Source | Page | Revisit |
|---|---|---|---|---|---|---|
| B1 | ar | الفرق بين فاتورة ضريبية وإيصال | compare | C (Kol Zchut, Qoyod pattern) | which-document-when | yes |
| B2 | ar | فاتورة ضريبية وإيصال | know | C (Kol Zchut title word) | tax-invoice-receipt | yes |
| B3 | ar | فاتورة ضريبية | know | C | tax-invoice | yes |
| B4 | ar | إيصال | know | C | receipt | yes |
| B5 | ar | إشعار دائن | know | I (section 2) | credit-note | yes |
| B6 | ar | طلب دفع أم فاتورة | compare | I | payment-request | yes |
| B7 | ar | كيف أصدر أول فاتورة | do | I | issue-first-invoice | yes |
| B8 | he | חשבונית מס קבלה | know | C (customer asks for it, research section 2) | tax-invoice-receipt | yes |
| B9 | he | ההבדל בין חשבונית מס לקבלה | compare | C (Midrag Q and A pattern) | which-document-when | yes |
| B10 | he | חשבונית מס | know | C | tax-invoice | yes |
| B11 | he | קבלה | know | I | receipt | yes |
| B12 | he | חשבונית זיכוי | know | glossary, I | credit-note | yes |
| B13 | he | דרישת תשלום | know | glossary, I | payment-request | yes |
| B14 | he | איך להוציא חשבונית ראשונה | do | I | issue-first-invoice | yes |
| B15 | en | tax invoice vs receipt | compare | I | which-document-when | yes |
| B16 | en | credit note | know | I | credit-note | yes |
| B17 | en | how to issue your first invoice | do | I | issue-first-invoice | yes |

### Cluster C: receipts and expenses (Arabic and English only)

| # | Lang | Query | Intent | Source | Page | Revisit |
|---|---|---|---|---|---|---|
| C1 | ar | كيف أحفظ الإيصالات للمحاسب | do | I | keep-receipts-for-your-accountant | yes |
| C2 | ar | مسح الإيصالات بالهاتف | do | I | scan-a-receipt | yes |
| C3 | ar | تسجيل مصروف من رسالة البنك | do | I | log-expense-from-bank-text | yes |
| C4 | ar | ضريبة القيمة المضافة على المصروفات | know | I, glossary | vat-on-expenses | yes |
| C5 | ar | إرسال تقرير الفترة إلى المحاسب | do | I | share-period-with-accountant | yes |
| C6 | en | keep receipts for my accountant | do | I | keep-receipts-for-your-accountant | yes |
| C7 | en | scan receipts with phone | do | I | scan-a-receipt | yes |
| C8 | en | share a period with my accountant | do | I | share-period-with-accountant | yes |

Hebrew for cluster C is out of v1 (epic Shape: Hebrew only for allocation and documents). Hebrew searchers for receipts are not served in v1.

## 4. Pages

Slug is ASCII and identical in every language: `/help/<slug>` (ar, x-default), `/en/help/<slug>`, `/he/help/<slug>`. Types per plans.md T2. Guide id is for how-to pages that render a guide from `src/content/guides/`. Titles are question-shaped, no price, no "Israel", no threshold. Descriptions under 155 characters. The Arabic is a working draft written for this plan; MUT-695..697 re-author it with a fresh Arabic-briefed agent (memory: Arabic copy rule), so the title and description below fix the intent and the keyword, not the final wording.

### Cluster A: allocation (MUT-695; he = yes)

| Slug | Type | Langs | Title ar | Title en | Title he | Links to | Guide |
|---|---|---|---|---|---|---|---|
| what-is-an-allocation-number | explainer | ar en he | ما هو رقم التخصيص للفاتورة الضريبية؟ | What is an allocation number? | מהו מספר הקצאה לחשבונית? | allocation-number-when-required, connect-tax-authority, allocation-number-not-issued | none |
| allocation-number-when-required | explainer (dated-rule block) | ar en he | متى يلزم رقم التخصيص؟ | When is an allocation number required? | מתי נדרש מספר הקצאה? | what-is-an-allocation-number, which-document-when, connect-tax-authority | none |
| connect-tax-authority | how-to | ar en he | كيف أربط حسابي بسلطة الضرائب للحصول على رقم التخصيص؟ | How do I connect to the Tax Authority? | איך מתחברים לרשות המסים לקבלת מספר הקצאה? | allocation-number-not-issued, issue-first-invoice | tax-authority |
| allocation-number-not-issued | qa | ar en he | لماذا لم يصدر رقم التخصيص لفاتورتي؟ | Why was no allocation number issued? | למה לא התקבל מספר הקצאה לחשבונית? | allocation-number-when-required, connect-tax-authority, which-document-when | none |

Descriptions (working drafts):
- what-is-an-allocation-number: ar "رقم التخصيص رقم تمنحه سلطة الضرائب للفاتورة الضريبية. ما معناه، ولمن يلزم، وأين يظهر على الفاتورة." / en "An allocation number is issued by the Tax Authority for a tax invoice. What it means, who needs it and where it appears." / he "מספר הקצאה הוא מספר שרשות המסים מקצה לחשבונית מס. מה משמעותו, מי צריך אותו ואיפה הוא מופיע."
- allocation-number-when-required: ar "متى تتطلب الفاتورة رقم تخصيص، وما أثر غيابه على خصم ضريبة المدخلات لدى المشتري." / en "When an invoice needs an allocation number, and what its absence means for the buyer's input VAT deduction." / he "מתי חשבונית דורשת מספר הקצאה, ומה משמעות היעדרו לניכוי מס תשומות של הקונה."
- connect-tax-authority: ar "خطوات ربط عملك بسلطة الضرائب في MTB3A حتى تحصل فواتيرك على رقم تخصيص تلقائيًا." / en "Connect your business to the Tax Authority in MTB3A so your invoices get an allocation number automatically." / he "חיבור העסק לרשות המסים ב-MTB3A כדי שחשבוניות יקבלו מספר הקצאה אוטומטית."
- allocation-number-not-issued: ar "أسباب شائعة لعدم صدور رقم التخصيص وما يمكن فعله في كل حالة." / en "Common reasons no allocation number was issued, and what to do in each case." / he "סיבות נפוצות לכך שלא התקבל מספר הקצאה ומה עושים בכל מקרה."

Law facts follow research.md section 4 and sit only in `dated-rule` blocks with "as of" date and Tax Authority source. The reconnect interval is MTB3A's behaviour, never cited to the Tax Authority. One discrepancy to resolve at write time: search results disagree on the 1 June 2026 step (official page: 5,000 from 1 June 2026; one guide page: 10,000 for the first half of 2026). Both agree on the latest figure; the writer reads gov.il directly (which refuses automated fetches) and MUT-698's reviewer confirms.

### Cluster B: documents (MUT-696; he = yes)

| Slug | Type | Langs | Title ar | Title en | Title he | Links to | Guide |
|---|---|---|---|---|---|---|---|
| which-document-when | explainer | ar en he | أي مستند أصدر: فاتورة ضريبية أم إيصال أم فاتورة ضريبية وإيصال؟ | Which document do I issue: tax invoice, receipt or invoice-receipt? | איזה מסמך להוציא: חשבונית מס, קבלה או חשבונית מס קבלה? | tax-invoice, tax-invoice-receipt, receipt, credit-note, payment-request | none |
| tax-invoice | explainer | ar en he | ما هي الفاتورة الضريبية؟ | What is a tax invoice? | מהי חשבונית מס? | which-document-when, allocation-number-when-required, credit-note | none |
| tax-invoice-receipt | explainer | ar en he | ما هي الفاتورة الضريبية والإيصال؟ | What is a tax invoice-receipt? | מהי חשבונית מס קבלה? | which-document-when, tax-invoice, receipt | none |
| receipt | explainer | ar en he | متى أصدر إيصالًا؟ | When do I issue a receipt? | מתי מוציאים קבלה? | which-document-when, tax-invoice-receipt | none |
| credit-note | explainer | ar en he | ما هو إشعار الدائن ومتى أصدره؟ | What is a credit note and when do I issue one? | מהי חשבונית זיכוי ומתי מוציאים אותה? | tax-invoice, which-document-when | none |
| payment-request | explainer | ar en he | ما هو طلب الدفع، وهل هو فاتورة؟ | What is a payment request, and is it an invoice? | מהי דרישת תשלום, והאם היא חשבונית? | which-document-when, tax-invoice | none |
| issue-first-invoice | how-to | ar en he | كيف أصدر أول فاتورة ضريبية؟ | How do I issue my first tax invoice? | איך מוציאים חשבונית מס ראשונה? | which-document-when, connect-tax-authority | issue-first-invoice |

Descriptions: each is one sentence "what it is, when it applies" in the same pattern as cluster A; MUT-696 writes them under 155 characters and they are checked by its content test. Merge note: `tax-invoice-receipt` and `which-document-when` stay separate (a definition query versus a comparison query); if Search Console shows them ranking for the same query after 4 weeks, merge the definition into the comparison page.

### Cluster C: receipts and expenses (MUT-697; ar en only)

| Slug | Type | Langs | Title ar | Title en | Links to | Guide |
|---|---|---|---|---|---|---|
| keep-receipts-for-your-accountant | explainer | ar en | كيف أحفظ الإيصالات لمحاسبي دون فوضى آخر الفصل؟ | How do I keep receipts for my accountant? | scan-a-receipt, share-period-with-accountant, vat-on-expenses | none |
| scan-a-receipt | how-to (phone) | ar en | كيف أمسح إيصالًا بالهاتف؟ | How do I scan a receipt with my phone? | keep-receipts-for-your-accountant, log-expense-from-bank-text | **none exists yet**: a guide file is needed (MUT-678 or MUT-697 decides; plans.md T1 says how-tos are guides) |
| log-expense-from-bank-text | how-to (phone) | ar en | كيف أسجل مصروفًا من رسالة البنك؟ | How do I log an expense from a bank text? | scan-a-receipt, keep-receipts-for-your-accountant | **none exists yet** (same) |
| vat-on-expenses | explainer (dated-rule only if a rule is cited) | ar en | ضريبة القيمة المضافة على المصروفات: ما الذي يلزم لإثباتها؟ | VAT on expenses: what proves it? | keep-receipts-for-your-accountant, allocation-number-when-required | none |
| share-period-with-accountant | how-to | ar en | كيف أرسل تقرير الفترة إلى محاسبي؟ | How do I send a period to my accountant? | keep-receipts-for-your-accountant, vat-on-expenses | accountant-access |

`scan-a-receipt` and `log-expense-from-bank-text` also name phone-only features; the pages say so (content-plan.md point 4). Total: 16 pages, 11 with Hebrew.

## 5. Checks against the rules

- Price, plan, limit: none in any title or description above. The only figures are in `dated-rule` blocks written later.
- "Israel": absent from every Arabic and English title and description. It appears only in Hebrew query A8 (the term `חשבוניות ישראל` is the Tax Authority's model name, not a place reference). See the exception question.
- One page per intent: each query maps to exactly one page; the one merge risk is noted under cluster B.
- Hebrew only for allocation and documents (11 pages); cluster C is ar en.
- Hebrew terms: every Hebrew term in the tables matches the glossary except the two flagged in section 1.
- Hebrew how-to pages (`connect-tax-authority`, `issue-first-invoice`) need a Hebrew guide text: MUT-678 renders guides, and a guide is "he" only when its content has `he` (MUT-682/689). If the guide has no Hebrew when MUT-696 ships, the page ships ar en and gets `he` later; the page list above states the target.

## 6. Hand-offs and open items

1. **MUT-683**: comment with the two Hebrew search words not in the glossary (`חשבוניות ישראל`, `חשבון עסקה`) and the Hebrew head queries A6..A11, B8..B14.
2. **MUT-695, MUT-696, MUT-697** write from section 4 once Basel signs off.
3. **MUT-678**: two how-to pages have no guide yet (scan a receipt, log an expense from a bank text).
4. **MUT-693**: the "Revisit" column is the first Search Console report's query list.
5. **Native check**: Arabic by Basel at sign-off (credit note, section 2); Hebrew by glossary, law pages' Hebrew by the MUT-698 reviewer (planner comment, Basel 2026-11-22).

## 7. Questions for Basel

1. **Credit note in Arabic.** Recommended: إشعار دائن (matches the product, regional standard, no official Arabic term exists). Alternative: إشعار ائتمان.
2. **The Hebrew name for the Tax Authority's model.** Hebrew searchers type `חשבוניות ישראל`. The epic rule says no "Israel" in page copy (it is the authority's official model name, not a place). Recommended exception: allowed in Hebrew queries, in the Hebrew body text of `what-is-an-allocation-number` only as the name of the model, and in `<title>` or description never; Arabic and English stay free of it. Alternative: never, accepting lost Hebrew queries for that term.
3. **Sign off the page list** (16 pages, 11 with Hebrew, slugs in section 4).
