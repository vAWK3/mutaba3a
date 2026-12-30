# MTB3A glossary (MUT-2026, epic MUT-2025)

**Draft, 2026-12-14. Nothing here ships until Basel approves it on the Review Desk.** One wording per concept per language, for every surface a person reads on a business profile: portal, phone app, website, help pages, step guides, PDFs, mail, push and store text. Machine-readable copy: `docs/i18n/glossary.json` (a superset of `he-glossary.json`, so the lint can move to it later; `he-glossary.*` and `scripts/i18n/glossary-lint.mjs` are unchanged for now).

Sources: planner settlements (`.claude/designs/mut-2025/settlements.md`), official-names research (`~/Work/tools/epic-ops/state/research/MUT-2025-official-names.md`, 2026-12-14), housekeeper inventories (Confluence 41975809 and 42041345), the Confluence glossary 33849346, `docs/i18n/he-glossary.md`, portal `src/hosted/i18n/{ar,en,he}.json` and phone `app_{ar,en,he}.arb` at mac-main f34fb57c4 / flutter 48a193837.

## Rules

1. **One wording per concept per language.** The row's word is the only label. "Replaces" lists what ships today and leaves in the copy sweep (MUT-2032). "Avoid" never appears.
2. **Documents carry the Tax Authority's own names** (VAT Law, uniform-file Annex 1, gov.il Arabic). Where no official Arabic exists, the market word is used and the row says so. Bare فاتورة / חשבונית / Invoice only where the type is already on screen.
3. **States are common words, not official terms.** The law names documents, not states; each state row gives its reason in the note. The document and the payment state are two facts, shown side by side.
4. **Formal accounting terms only on accountant surfaces** (register `accountant`, `surfaces: ["accountant"]`: the desk `/client-books`, ledger and accountant exports). Owner screens use the `common` word for the same thing.
5. **Arabic first, common words** (MSA, never a rare "more correct" word). زبون is a business's customer, عميل an accountant's client. «برنامج الاشتراك», never «باقة» or «خطة». «الملف» is a matter until projects ship; never «القضية». Levantine month names, Western digits, 24-hour times on every surface.
6. **Buttons:** Arabic uses the verbal noun (حفظ، إضافة، إرسال), the form most shipped strings already use and the Hebrew action-noun rule's twin; Hebrew keeps D15 (action nouns, plural imperative, never אתה/את); English uses the bare verb.
7. **Chips** use the masculine singular (محصَّل، مدفوع، ملغى / שולם, בוטל); a sentence agrees with its noun (فاتورة محصَّلة).
8. **Personal profiles keep today's words (MUT-2031, ADR-644)**, listed in "Personal profiles" at the end of this file. Rows marked **(P)** are shared with personal profiles and apply there too.
9. **Slash only in an official document name (Basel, 2026-12-14: "for slash, approve it only for official document names").** A `/` between words is allowed only inside a term marked `officialDocumentName` in `glossary.json`, written as the Tax Authority writes it (today one term: חשבונית מס/קבלה, فاتورة ضريبية/إيصال, Tax invoice/receipt). Nowhere else in ar/he/en: no «مدين/دائن», no "Paid/Collected", no list written with slashes. The generator asserts it; the lint enforces it (MUT-2026).
10. **Arabic source tier** (column "ar source"; second research pass 2026-12-14): **T1** Tax Authority / gov.il, **T2** Kol Zchut, **T3** Jordan official (ISTD, JoFotara, Jordanian law), **T4** common usage. The Arabic was picked in that order. ⚠ marks gov.il wording seen only in a title or search extract: it needs a gov.il browser check before the glossary is final.
11. **Drift guard.** A new string uses a row's word or adds a row here first, in the same change. `npm run i18n:glossary` reads `glossary.json`: every `replaces` and `avoid` word per language (ar, en, he) is a hit; a word marked with a context note in parentheses is not linted; a replaced word that is an `accountant` row's own wording is allowed on accountant surfaces (`clientBooks`, `client_books`, `desk`, accountant files). It reports and exits 0 until a sweep ticket (MUT-2035..2038) lists its surface in `FAIL_SURFACES`; `--fail` fails everywhere, `--json` prints the hits. `he-glossary.md/.json` are retired (the old rules live on as `scripts/i18n/fixtures/he-glossary-legacy.json`, the superset test).

## Arabic still unconfirmed (after the second research pass, 2026-12-14)

- **Needs a gov.il browser check** (seen only in a title or search extract): فاتورة ضريبية (tax invoice), فاتورة ضريبية/إيصال (code 320; Kol Zchut only, gov.il unconfirmed), رقم التخصيص, فاتورة المزود (gov.il's supplier-invoice wording; the glossary keeps فاتورة مورّد so one supplier word runs through the app), ضريبة الصفقات, ضريبة المدخلات, قبل ضريبة القيمة المضافة, تقرير دوري, فترة التقرير, نموذج 106. URLs: the research file's "For Basel's browser" list.
- **No Israeli Arabic source at all:** إشعار دائن (credit note; Jordan's JoFotara word, narrower there: returns only; here it means any reduction of a tax invoice).
- **Kol Zchut only, literal:** شهادة إرسال (delivery note).
- **Common usage only (T4), no official text:** عرض سعر, للتحصيل / محصَّل, للدفع / مدفوع, متأخر, شامل الضريبة, ذمم مدينة / ذمم دائنة, مدين / دائن. Israeli Arabic forums and accountants' sites gave no evidence either way: needs manual sampling.

## Term count

| Section | Terms |
|---|---|
| Brand and places | 32 |
| People | 10 |
| Profiles and account | 17 |
| Money basics (shared) | 18 |
| Income on a business profile (S6, S7) | 13 |
| Expenses and bills (S8) | 14 |
| Documents (official names: S1 to S5) | 27 |
| VAT and tax | 21 |
| Business types | 6 |
| Accountant register (accountant surfaces only: S9) | 19 |
| Accountant desk and sharing | 14 |
| Cheques | 12 |
| Payroll | 8 |
| Plans and billing | 13 |
| Notifications and help | 10 |
| Actions (buttons) | 42 |
| Phone navigation (MUT-2509) | 10 |
| **Total** | **284** |

## Settlements

Each conflict the housekeeper reported, and the ones the widened inventory added. S-numbers are the planner's (`settlements.md`); G-numbers are added here.

| # | Conflict | Decision | Reason |
|---|---|---|---|
| S1 | Pro-forma name: طلب دفع / דרישת תשלום / Payment request (title), חשבון עסקה (notice and bill kind), فاتورة أولية / مبدئية, the epic's حساب صفقة | **فاتورة صفقة / חשבונית עסקה / Transaction invoice**; notice «ليست فاتورة ضريبية / אינה חשבונית מס / Not a tax invoice» | The VAT Law (s.1, s.45) and uniform-file code 300 name it חשבונית עסקה; Kol Zchut says "חשבון עסקה is not in the law". حساب صفقة is in no source and حساب reads as account. Arabic is Kol Zchut's (secondary); gov.il Arabic unconfirmed. |
| S2 | Slash form of code 320: وإيصال / مع إيصال / slash; חשבונית מס קבלה / מס/קבלה; Tax invoice-receipt / Invoice-receipt / Tax invoice receipt | **فاتورة ضريبية/إيصال / חשבונית מס/קבלה / Tax invoice/receipt** | The Tax Authority writes it with a slash (code 320); «وإيصال» reads as two documents. Reverses MUT-683's no-slash rule: glossary and lint change together. No spaces round the slash, as Kol Zchut (the code table has spaces). |
| S3 | Bare إشعار / זיכוי as the document; חשבונית זיכוי vs the law's תעודת זיכוי vs code 330 | **إشعار دائن** always in full / **חשבונית מס זיכוי** / Credit note | Code 330 is the Tax Authority's document-type name; one name only. Bare إشعار is a notification; זיכוי stays the amount (credit). No Arabic source exists; إشعار دائن is the market word. |
| S4 | Bare فاتورة (130 portal strings) / חשבונית / Invoice for a tax invoice | **فاتورة ضريبية / חשבונית מס / Tax invoice**; bare form only where the type is on screen | Official name (gov.il Arabic «الفاتورة الضريبية»); Kol Zchut's فاتورة ضريبة avoided. |
| S6a | مستحق means Owed and Due | مستحق leaves owner screens entirely; Due date is **موعد الدفع** (Kol Zchut, second pass); تاريخ الاستحقاق only on accountant exports | The word is due in both directions (official-names research); the state needs a direction. |
| S6b | Owed words: Owed / Outstanding / Unpaid / Due; المستحق / مستحق / المستحقات / ديون (34) / ذمم; חוב פתוח / חובות פתוחים / חוב / יתרה לתשלום | **To collect / للتحصيل / לגבייה** (business profiles) | One state word that says who acts. ذمم and חייבים are accountant words (S9). Personal profiles keep Owed (MUT-2031). |
| S6c | Received in five Arabic forms (المستلَم, المستلم, مستلم, مقبوض, استلام), Settled / Paid / Paid in full, مسدّد / دُفع بالكامل, מסולק / שולם, Money in; phone Paid on vs portal Received on | **Collected / محصَّل / התקבל**; Partly collected; date **Collected on / تاريخ التحصيل / תאריך התשלום** | One word for the state, the tab and the page. The shadda on محصَّل separates collected from collector. Hebrew keeps התקבל and the printed date wording. |
| S6d | Overdue: تأخّر الدفع vs متأخر; he איחור vs באיחור | **متأخر / באיחור / Late** | Most-used form; English changed from Overdue by Basel, 2026-12-25; shown only when it is the case. |
| S7 | Not yet documented: بلا مستند / دون مستند, ללא מסמך / אין מסמך, No document / Without document; phone להנפקה | **To issue / للإصدار / להפקה** and **Without document / بلا مستند / ללא מסמך** | Two places, one wording each (MUT-1650 names). |
| S8 | Expenses: Unpaid / غير مدفوعة / לא שולמה; a scan called "receipt" before its kind is known | **To pay / Paid / Partly paid** (للدفع / مدفوع / مدفوع جزئيًا; לתשלום / שולם / שולם חלקית); a scan of unknown kind is a **Document / مستند / מסמך**; Needs receipt and Without receipt stay | Supplier side mirrors the income pair. Receipt means proof of payment only (Question 3). |
| S9 | Formal vs common register | Accountant surfaces: ذمم مدينة / חייבים, ذمم دائنة / זכאים, مدين / دائن, חובה / זכות, ضريبة المدخلات / מע״מ תשומות, **ضريبة الصفقات** / מע״מ עסקאות; owner screens the common words | The lint's חייבים ban becomes surface-scoped. **Override of S9:** gov.il Arabic says ضريبة الصفقات for output VAT, not ضريبة المخرجات. |
| S10 | VAT mode on an amount | **VAT included / شامل الضريبة / כולל מע״מ** and **Before VAT / قبل الضريبة / לפני מע״מ** | **Override of S10's "Plus VAT":** "לפני מע״מ" is the Tax Authority's wording for the net amount and is already the net label; one concept, one word. Hidden for exempt dealers. |
| G1 | Customer / client in English (portal Client 200, phone Customer 77; nav already Customers) | **Customer** on the business side, **Client** on the accountant side | Mirrors the Arabic split (Question 1). |
| G2 | Vendor (portal) vs Supplier (phone) | **Supplier / مورّد / ספק** | The bills, cheques and filters already say supplier; gov.il Arabic المزود is not the common word. |
| G3 | Hebrew cheque: צ'ק (68) vs שיק (4) | **שיק** | The VAT Law spells it שיק. |
| G4 | Cheque states: مُحصّل / صُرف / انصرف; مرتد / رجع / ارتدّ; הוחזר / חזר | **صُرف / נפרע** (Cleared), **مرتجع / חזר** (Bounced), **مودَع / הופקד** | محصَّل is now the income state; مرتجع is the common word for a bounced cheque. |
| G5 | Plan: خطة (5 + 3 + 3), bare برنامج, الاشتراك as the plan; he מסלול / מנוי / מינוי; plan names translated in Hebrew (מתחילים, התחלה, עצמאי, עסקי) | **برنامج الاشتراك** (short برنامج); subscription الاشتراك / מינוי; **plan names Latin in Hebrew** | MUT-1049. Subscription and plan are two things. |
| G6 | Statement: كشف حساب / كشف / بيان; he דף חשבון / כרטסת; bank statement had no term | **كشف حساب / דף חשבון / Statement**; **Ledger card / بطاقة الحساب / כרטסת לקוח** (accountant); **Bank statement / كشف حساب بنكي / דף חשבון בנק** | Statement is the customer page; the ledger card is the accountant's view. |
| G7 | Client books: כרטסות לקוחות (portal) vs ספרי לקוחות (phone, store) | **ספרי לקוחות** | כרטסת is the ledger card. |
| G8 | Hebrew Issue: הפקה / הנפקה (phone) / הוצאת (help) | **הפקה** (To issue להפקה) | הוצאת collides with expense הוצאה. |
| G9 | Arabic تحميل for upload, download and loading | **رفع** upload, **تنزيل** download, **إرفاق** attach; تحميل only in «جارٍ التحميل» | Three meanings in one word. |
| G10 | «متابعة» as the Continue button | **التالي** (Next) | «متابعة» is the Arabic brand name. |
| G11 | Category: فئة (portal) vs تصنيف (phone, Categories page) | **تصنيف** | The page title is already التصنيفات. |
| G12 | Brand in Hebrew: MTB3A in Latin letters, never מתאבעה (Basel 2026-12-19, overrides ADR-459) | **MTB3A** | Basel's decision, 2026-12-19. |
| G13 | Notification: he פוש (portal 17) vs התראה; en Push / Alert | **إشعار / התראה / Notification** | Plain word; פוש is jargon. |
| G14 | Recent vs Latest; Report he סיכום vs דוחות | **Recent / الأخيرة / אחרונים**; **Reports / التقارير / דוחות** (a summary is its own thing) | Phone and portal differ. |
| G15 | Owner and co-owner: شريك / مالك مشارك / صاحب; he שותף vs בעלים; en co-owner / partner | **Owner / مالك / בעלים**; **Co-owner / شريك / שותף** | Partner stays for the partner programme. |
| G16 | Bookkeeper role shown as محاسب | **مسؤول الحسابات** | محاسب is the accountant. |
| G17 | Awaiting claim: he ממתין לקבלה | **Awaiting setup / بانتظار التفعيل / ממתין להפעלה** | ממתין לקבלה reads as "waiting for a receipt"; "claim" is an in-app word nobody else uses. |
| G18 | Record / log / enter; add / new / create; edit / change / update; delete / remove; Retry / Try again (11 Arabic and Hebrew forms) | **Record, Add, Edit, Delete vs Remove, Try again** (one wording each) | One verb per action; Remove keeps the thing, Delete destroys it. |
| G19 | Total: المجموع / الإجمالي; he סה״כ / סה"כ / סך הכל | **المجموع / סה״כ** | Most used; Hebrew gershayim. |
| G20 | Due date: 3 Arabic and 3 Hebrew wordings | **موعد الدفع / לתשלום עד**; cheques keep **תאריך פירעון** | Documents already print לתשלום עד. |
| G21 | Credit as an amount: خصم / المخصوم / التخفيضات | **رصيد دائن / זיכוי** | خصم reads as a discount. |
| G22 | Malafat typed ملفات in 56 portal, 20 phone, 12 landing strings | **Malafat** in Latin; ملف / الملفات mean profiles | MUT-1050. |
| G23 | Scan: مسح / تصوير; סריקה / צילום; Scan / photograph / snap | **مسح / סריקה / Scan** | Most used and the market keyword; store text may still say photograph. |

## Questions for Basel

1. **English: Customer for a business's customer, Client for an accountant's client?** The app ships both words for the same person (portal Client, phone Customer; the nav already says Customers). *Recommended: yes*, the same split as Arabic زبون / عميل. Hebrew stays לקוח for both (your 2026-12-12 call).
2. **Quotes: "Issue from quote" instead of "Convert". Answered (Basel, 2026-12-17: "process should be clear"; MUT-2153).** تحويل / המרה already mean currency conversion and bank transfer. Action **Issue from quote / إصدار من عرض السعر / הפקה מהצעת המחיר**, states **Partly issued / صدر جزئيًا / הופקה חלקית** and **Issued / صدر / הופקה**. Rows `issue-from-quote`, `partly-issued`, `quote-issued`.
3. **Needs receipt / Without receipt keep "receipt" while an unread scan is a "document".** *Recommended: keep* (your MUT-1650 names): those two ask for proof of payment, which is a receipt, a tax invoice/receipt or a card slip. MUT-1647's existing «قراءة الإيصالات بالذكاء الاصطناعي؟ / Read receipts with AI?» would then read «قراءة المستندات… / Read documents with AI?».

## Open items (official wording not confirmed)

gov.il refuses automated reads, so these rest on search extracts or secondary sources. Someone with a browser should copy the exact Arabic from gov.il before release.

- Arabic of the transaction invoice (فاتورة صفقة) and of the tax invoice/receipt (فاتورة ضريبية/إيصال): Kol Zchut only.
- Arabic of the credit note, quote, payslip, cheque, company and delivery note: no official source; market words used.
- Output VAT: Hebrew מע״מ עסקאות is the accountant's word; the law text read has no such phrase (official Arabic ضريبة الصفقات is from a gov.il extract).
- VAT-included wording: כולל מע״מ rests on VAT Law s.47(b)(1) "כולל מס"; شامل الضريبة has no gov.il source.
- Whether the uniform file's Annex 1 has a revision newer than v1.31 (the 2026 addendum still cites 1.31).
- State words (all of S6, S7, S8) are not official terms by design.

## Passes run (2026-12-14)

- **arabic-copy-pass** over the ar column (classified as official names plus product UI). Checker `arabic_deslop.py --digits western`: 245 strings, 6/8 categories clean (after edits; the 3 remaining hits are the kept ones below). Kept on purpose: «شامل» (flagged as a marketing adjective; here it is the VAT phrase "including"), the shadda in محصَّل (collected vs collector) and the existing «فعّالًا». Changed: Skip «تخطٍّ» → «تخطي» (common spelling, no tashkeel); Bounced «مرتد» → «مرتجع» (common word, no second sense); credit amount «خصم» → «رصيد دائن»; output VAT ضريبة المخرجات → ضريبة الصفقات (gov.il). Skill conflict noted: the skill's UI rule prefers imperative buttons (احفظ); the product keeps the verbal noun (rule 6), which most shipped buttons use. Second-model pass **not completed**: no rival-family CLI (codex) on this Mac. Arabic stays draft until Basel or a native reviewer approves.
- **slopmonster** over the en column (labels and notes). Labels 5/5 clean. Notes 4/5 (47 semicolons in note cells): semicolons turned into full stops, then 5/5. Editorial: "Left" as a label → **Remaining** ("{amount} left" stays in sentences). Second-model pass **not completed** (no rival CLI).
- **Hebrew:** D15 kept (action nouns, plural address: הנתונים שלכם, השאלות שלכם); member חבר → חבר צוות (bare חבר reads as friend). Hebrew stays draft until MUT-689.

## Words that differ from in-flight tickets

- **MUT-1975 (quotes):** Quote / عرض سعر / הצעת מחיר, Valid until, Expired, Not a tax document match. Differs: its conversion targets read **Transaction invoice / فاتورة صفقة / חשבונית עסקה** (S1) and **Tax invoice/receipt** (S2); Convert / Converted / Partly converted → Issue from quote / Issued / Partly issued (Question 2, answered 2026-12-17); «ليس مستنداً ضريبياً» → «ليس مستندًا ضريبيًا» (one tanween spelling); «منتهي» kept (shipped «منتهٍ» retires).
- **MUT-1647 (AI reads):** its new strings already say مستند / מסמך (askHome). Differs: the existing agreement title «قراءة الإيصالات بالذكاء الاصطناعي؟ / Read receipts with AI? / לקרוא קבלות עם AI?» (Question 3), and "From the receipt — check it" (a document of unknown kind). Its «قراءات بالذكاء الاصطناعي» and «AI» in Hebrew match the ai-read row.

## Terms

Columns: register `common` (owner screens) or `accountant` (desk, ledger, exports). **(P)** = shared with personal profiles. "replaces" = variants shipping today (from the inventories and string files); "avoid" = never used.

### Brand and places (32)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| brand (P) | MTB3A | متابعة | MTB3A | common | - | none: ADR-173 | he: מתאבעה | ar: MTB3A (in Arabic text) · en: Mutaba3a | Basel 2026-12-19 overrides ADR-459: MTB3A in Latin letters in Hebrew, never a Hebrew name. |
| malafat (P) | Malafat | Malafat | Malafat | common | - | none: MUT-1050 | - | ar: ملفات (for the product) | Latin in plain text. Its own mark where images render. |
| home (P) | Home | الرئيسية | ראשי | common | - | none: product word | he: בית | - | Portal pill word and the phone's bar. The phone help says ראשי for the phone (MUT-2509; replaces its בית). Approved by Basel, 2026-12-25 (inbox mut-2510-1224191323). |
| needs-you | Waiting for you | بانتظارك | לטיפולך | common | - | none: product word | - | - | One name on the phone for Home's first section and the page behind the bell (MUT-2509): what only the person can move. Not Pending (someone else's answer) and not To-dos (MUT-2047, draft). Until `phone_nav` is on, the app says Needs you / يحتاجك. Approved by Basel, 2026-12-25 (inbox mut-2510-1224191323). |
| quick-actions | Quick actions | إجراءات سريعة | פעולות מהירות | common | - | none: product word | - | - | Home's row of entries. The entries keep their own labels (Issue a document, Scan a receipt, Cheque in, Expense). |
| income (P) | Income | الدخل | הכנסות | common | - | none: product word | ar: الإيرادات (owner screens) · en: Revenue, Sales | he: רווח · en: Profit | Nav label. The noun is دخل / הכנסה. Revenue words are accountant register (acct-revenue). |
| expenses (P) | Expenses | المصاريف | הוצאות | common | - | none: product word | ar: المصروفات · en: Spending | he: עלות, תשלום יוצא | Singular مصروف / הוצאה / Expense. |
| customers-nav | Customers | الزبائن | לקוחות | common | - | none: product word | en: Clients (business side) | - | The business side says Customer in English too (Question 1). |
| more (P) | More | المزيد | עוד | common | - | none: Basel 2026-12-10 (epic cross-ref D5) | ar: ميزات خاصة · he: תכונות מיוחדות · en: Special, Special features | - | The ✦ entry everywhere; "Special features" headings follow it. |
| settings (P) | Settings | الإعدادات | הגדרות | common | - | none: product word | en: Preferences | - |  |
| recent (P) | Recent | الأخيرة | אחרונים | common | - | none: product word | en: Latest | - | Portal said Latest, phone Recent. |
| messages (P) | Messages | الرسائل | הודעות | common | - | none: product word | - | - |  |
| reports (P) | Reports | التقارير | דוחות | common | - | none: product word | ar: ملخّص (as report) · he: סיכום (as report) | - | A summary is a different thing (monthly-summary). |
| documents-place | Documents | المستندات | מסמכים | common | - | none: product word | - | - |  |
| to-review (P) | To review | للمراجعة | לבדיקה | common | - | none: product word | ar: بانتظار (for review), مهام · he: ממתין (for review), משימות · en: Waiting, Pending (for review), To-dos | - | Waiting words stay only for someone else's answer (pending). On Home the groups are named by what they hold (review-expenses, review-income, review-unknown, review-statements); a bare To review is the whole inbox, or a status chip on an item already named (MUT-2092). |
| this-month | This month | هذا الشهر | החודש הזה | common | - | none: product word | - | - | The business Home figures block (ADR-641). Hidden by default. |
| show | Show | إظهار | הצגה | common | - | none: product word | - | - | Reveals the hidden month figures. Not Show all, which opens a list. |
| hide | Hide | إخفاء | הסתרה | common | - | none: product word | - | - | Hides the month figures again. |
| statement-day | Statement day of the month | يوم كشف الحساب في الشهر | יום דף החשבון בחודש | common | - | none: product word | - | - | The day a card or bank account usually has its statement (1 to 28), chosen or automatic. Never «يوم الكشف». |
| recent-documents | Recent documents | آخر المستندات | מסמכים אחרונים | common | - | none: product word | - | - | Business Home list. «آخر» is the construct form of the same word as recent (الأخيرة). |
| recent-customers | Recent customers | آخر الزبائن | לקוחות אחרונים | common | - | none: product word | - | - | Business Home list. A customer of the business is زبون. |
| review-expenses | Expenses to review | مصاريف للمراجعة | הוצאות לבדיקה | common | - | none: product word | - | - | A To review group (expense scans). Never a bare To review on Home. |
| review-income | Income to review | دخل للمراجعة | הכנסות לבדיקה | common | - | none: product word | - | - | A To review group (income documents). |
| review-unknown | Income or expense? | دخل أم مصروف؟ | הכנסה או הוצאה? | common | - | none: product word | - | - | A To review group: the direction is not known yet. |
| review-statements | Statements to review | كشوف الحساب للمراجعة | דפי חשבון לבדיקה | common | - | none: product word | - | - | A To review group (statement rows). Plural of كشف حساب is كشوف الحساب. |
| in-out (P) | In & out | الداخل والخارج | הכנסות והוצאות | common | - | none: product word | - | - |  |
| your-data (P) | Your data | بياناتك | הנתונים שלכם | common | - | none: product word | he: הנתונים | - | Hebrew needs the owner word. Plural address per D15. |
| help (P) | Help | مساعدة | עזרה | common | - | none: product word | - | - |  |
| guide (P) | Guide | الدليل | מדריך | common | - | none: product word | - | - | Plural الأدلة / מדריכים / Guides. |
| ask-for-help (P) | Ask for help | اطلب المساعدة | בקשת עזרה | common | - | none: product word | en: Contact support (in app) | - | Support is the team (support-team). The in-app action is Ask for help. |
| books-check | Books check | فحص الدفاتر | בדיקת הספרים | common | - | none: product word | - | - |  |
| invoice-inbox | Invoice inbox | صندوق الفواتير | תיבת חשבוניות | common | - | none: product word | ar: صندوق الوارد, صندوق · he: תיבת דואר, תיבה | - | Bare "inbox" only inside its own page. |

### People (10)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| customer (P) | Customer | زبون | לקוח | common | - | none: MUT-1433 | en: Client (business side) | ar: عميل (business side) · he: קליינט | The people a business sells to. Plural الزبائن / לקוחות. |
| client | Client | عميل | לקוח | accountant | - | none: MUT-1433 | - | ar: زبون (accountant side) · he: קליינט | An accountant's client (a client book). Hebrew keeps לקוח for both (Basel 2026-12-12). |
| supplier (P) | Supplier | مورّد | ספק | common | - | none: market word (gov.il ar says المزود: <https://www.gov.il/ar/service/verify-vendor-invoice-information)> | en: Vendor, Payee | ar: المزود · he: מוכר | Phone said Supplier, portal Vendor. Supplier is the word on bills and cheques. |
| owner | Owner | مالك | בעלים | common | - | none: product word | ar: صاحب (as role) | - | Plural المالكون / בעלים / Owners. |
| co-owner | Co-owner | شريك | שותף | common | - | none: product word | ar: مالك مشارك · en: Partner (as co-owner) | - | A co-owner acts as an owner on the books. "Partner" stays for the partner programme only. |
| accountant (P) | Accountant | محاسب | רואה חשבון | common | - | none: market word | - | he: חשב, מנה"ח |  |
| bookkeeper | Bookkeeper | مسؤول الحسابات | מנהל חשבונות | common | - | none: market word | ar: محاسب (as the Bookkeeper role) | - | The member role. محاسب is only the accountant. |
| member | Member | عضو | חבר צוות | common | - | none: product word | he: חבר | - | Hebrew bare חבר reads as friend. |
| employee | Employee | موظف | עובד | common | - | none: market word | en: Staff, Team member (payroll) | - | Plural الموظفون / עובדים. |
| support-team (P) | Support team | فريق الدعم | צוות התמיכה | common | - | none: product word | - | - | Staff show as the team, never by name (ADR-470). |

### Profiles and account (16)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| profile (P) | Profile | ملف | פרופיל | common | - | none: product word | ar: الملف الشخصي, حساب (as a profile) · en: Books (as a profile) | he: תיק, חשבון משתמש | Never call a profile an account (Model 2). |
| business-profile (P) | Business | أعمال | עסקי | common | - | none: product word | - | - | The profile kind. The plan named Business is plan-business. |
| opens-on | Opens on | يفتح على | נפתח במסך | common | - | none: product word | - | - | Settings › Ways to log: Home or Keypad. Not "Home page": two Home words in one row (MUT-2047, draft). |
| ways-to-log | Ways to log | طرق التسجيل | דרכי רישום | common | - | none: product word | he: דרכים לרישום · en: Ways to record | - | The Settings group (portal and phone). The same verb as the heading under it (MUT-2124, Basel 2026-12-18). |
| logging-starts-in | Logging starts in | التسجيل يبدأ في | הרישום מתחיל ב | common | - | none: product word | - | - | The heading of the default-profile list under Ways to log (MUT-2124). Hebrew ב attaches to the profile name that follows. |
| personal-profile (P) | Personal | شخصي | אישי | common | - | none: product word | - | - |  |
| hide-personal (P) | Hide personal expenses | إخفاء المصاريف الشخصية | הסתר הוצאות אישיות | common | - | none: product word | - | - | The switch on Personal's settings page (MUT-2121, copy approved by Basel 2026-12-17). Hidden Personal is omitted from every list, pick, total and count. |
| show-personal (P) | Show personal expenses | إظهار المصاريف الشخصية | הצג הוצאות אישיות | common | - | none: product word | - | - | Last row of the profile sheet while Personal is hidden (MUT-2121). |
| personal-hidden (P) | Personal expenses hidden | تم إخفاء المصاريف الشخصية | הוצאות אישיות הוסתרו | common | - | none: product word | - | - | The toast after hiding, with Undo (MUT-2121). |
| account (P) | Account | الحساب | חשבון | common | - | none: product word | - | - | The person's sign-in only. A bank account is bank-account. |
| business | Business | مصلحة | עסק | common | - | none: gov.il ar uses صاحب مصلحة | ar: العمل, منشأة, نشاط تجاري, مكتب (as any business) · en: Company (as any business) | he: משרד, חברה, פירמה | Any business. Firm stays a plan name. Company is a legal form (company). |
| matter | Matter | الملف | עניין | common | - | none: MUT-1051 | he: תיק | ar: القضية, ملف قضائي | Malafat's matters only (ADR-793, MUT-2612), and only on a profile connected to Malafat. A person's own is a project. With projects_v2 off the older screens say matter too. |
| project | Project | مشروع | פרויקט | common | - | none: MUT-1462 | - | - | Behind the projects_v2 flag. |
| group (P) | Group | مجموعة | קבוצה | common | - | none: product word | - | he: אשכול, גוש |  |
| event (P) | Event | مناسبة | אירוע | common | - | none: MUT-2470 | - | - | MUT-2470 (Basel 2026-12-24: Event, not Trip). Replaces group (expense groups) when MUT-2472/MUT-2473 ship. ar and he approved by Basel, 2026-12-24; مناسبة is the word now. |
| category (P) | Category | تصنيف | קטגוריה | common | - | none: product word | ar: فئة, الفئة | he: סיווג, תיוג | The Categories page already says التصنيفات. One singular to match. |
| password (P) | Password | كلمة المرور | סיסמה | common | - | none: product word | - | - |  |
| passkey (P) | Passkey | مفتاح المرور | מפתח גישה | common | - | none: product word | - | - |  |
| second-sign-in (P) | Second way to sign in | طريقة دخول ثانية | דרך נוספת להתחבר | common | - | none: product word | - | en: Backup in case Malafat fails | Beside Malafat sign-in: an addition, never insurance (memory rule). |

### Money basics (shared) (18)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| amount (P) | Amount | المبلغ | סכום | common | - | none: product word | ar: القيمة (as amount) · en: Value | he: כמות כסף |  |
| total (P) | Total | المجموع | סה״כ | common | - | none: product word | ar: الإجمالي · he: סה"כ | he: סך הכל, סכום כולל | Hebrew with gershayim ״. |
| balance (P) | Balance | الرصيد | יתרה | common | - | none: product word | - | he: מאזן | A running balance (statement, ledger). What is left on one item is remaining. |
| remaining (P) | Remaining | المتبقي | נותר | common | - | none: product word | en: Still owed, Left (as a label) | - | What is left on one item; "{amount} left" stays in a sentence. |
| opening-balance (P) | Opening balance | الرصيد الافتتاحي | יתרת פתיחה | common | - | none: product word | - | - |  |
| currency (P) | Currency | العملة | מטבע | common | - | none: product word | - | he: מטבע חוץ |  |
| exchange-rate (P) | Exchange rate | سعر الصرف | שער חליפין | common | - | none: product word | - | he: שער המרה |  |
| base-currency-amount (P) | Conversion | تحويل عملة | המרה | common | - | none: product word | - | he: קונברסיה | Showing an amount in the base currency only. Never for a trade or a quote. |
| currency-exchange (P) | Currency exchange | صرف العملات | החלפת מטבע | common | - | none: product word | ar: تحويل العملة · he: המרות · en: Conversion (trade), Convert | - | Guides and store still say conversion. |
| payment (P) | Payment | دفعة | תשלום | common | - | none: product word | ar: مدفوعات, سداد, تسديد | he: תשלומית |  |
| refund (P) | Refund | استرداد | החזר | common | - | none: product word | - | he: השבה |  |
| reference (P) | Reference | مرجع | אסמכתא | common | - | none: product word | - | he: רפרנס |  |
| notes (P) | Notes | ملاحظات | הערות | common | - | none: product word | - | he: הארות |  |
| entry (P) | Entry | قيد | רשומה | common | - | none: product word | - | - | One recorded income or expense line. |
| due-date (P) | Due date | موعد الدفع | לתשלום עד | common | T2 | none: market word | ar: تاريخ الاستحقاق, موعد الاستحقاق, الاستحقاق (alone) · he: מועד התשלום, תאריך פירעון (outside cheques) | - | Second research pass: Kol Zchut «موعد دفع» (T2 derived). مستحق leaves the owner screens entirely (it reads both ways). تاريخ الاستحقاق stays only on accountant exports. Cheques keep their own date (cheque-due-date). |
| overdue (P) | Late | متأخر | באיחור | common | T4 | none: market word | ar: تأخّر الدفع, متأخر السداد · he: איחור (as chip) · en: Overdue | he: פיגור | Shown only when it is the case. |
| not-yet-due (P) | Not yet due | لم يحن موعده | טרם הגיע מועדו | common | - | none: product word | ar: لم يستحق بعد · he: טרם מועד התשלום | - | مستحق leaves states (S6). |
| bank-transfer (P) | Bank transfer | تحويل بنكي | העברה בנקאית | common | - | none: market word | - | - | Transfer details: بيانات التحويل / פרטי העברה. |

### Income on a business profile (S6, S7) (13)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| to-collect | To collect | للتحصيل | לגבייה | common | T4 | none: market word | ar: المستحق, مستحق, المستحقات, عليه مستحقات, لم يُدفع, غير مدفوع, دين, ديون · he: חוב פתוח, חובות פתוחים, חוב, חובות, לא שולם (income), לתשלום (income state), פתוח · en: Owed, Outstanding, Unpaid (income), Due (state), Open (document settlement) | ar: ذمم (owner screens), مستحق (as a state) · he: חייבים (owner screens), לקוחות חייבים | Arabic مستحق means owed and due both ways. The pair names the direction. Personal profiles keep Owed (MUT-2031). |
| collected | Collected | محصَّل | התקבל | common | T4 | none: market word | ar: المستلَم, المستلم, مستلم, مستلَم بالكامل, مقبوض, المبلغ المستلم, مسدّد, مسدَّد, مسدّدة, دُفع بالكامل, الداخل (page title) · he: מסולק, מסולקת, שולם (income), התקבל במלואו, כסף נכנס · en: Received, Settled, Paid (income), Paid in full, Money in, Received in full | he: נגבה, הגיע, הכנסות כספים · en: Settled | One word for the state, the tab and the page. Arabic agrees with its noun (فاتورة محصَّلة). Chips use the masculine. |
| partly-collected | Partly collected | محصَّل جزئيًا | התקבל חלקית | common | - | none: market word | ar: مستلَم جزئيًا, مدفوع جزئيًا (income), دُفع جزئيًا · he: שולם חלקית (income) · en: Partly received, Partly paid (income) | - |  |
| collected-on | Collected on | تاريخ التحصيل | תאריך התשלום | common | - | none: product word | ar: تاريخ الاستلام, تاريخ الدفع (income) · he: תאריך הקבלה, התקבל ב-, התקבל בתאריך · en: Received on, Paid on | - | Hebrew keeps the printed document wording. Phone said Paid on, portal Received on. |
| billed | Billed | المفوتَر | חויב | common | - | none: product word | ar: المفوتر · he: חיוב (column) | - | The gross on an income row (ADR-426). |
| to-issue | To issue | للإصدار | להפקה | common | - | none: product word | he: להנפקה | - | Collected or to collect, with no document yet, where the profile issues here (S7). |
| without-document | Without document | بلا مستند | ללא מסמך | common | - | none: product word | ar: دون مستند · he: אין מסמך · en: No document | - | The bucket of entries nobody will issue for (S7). |
| needs-document | Needs a document | ينقصها مستند | חסר מסמך | common | - | none: product word | - | - |  |
| not-for-invoice | Not for invoice | خارج الفوترة | לא לחשבונית | common | - | none: product word | - | - |  |
| wont-be-paid (P) | Won't be paid | لن يُدفع | לא ישולם | common | - | none: product word | en: Write off | - | Writes off the unpaid rest (ADR-537). Plain words, not the accounting term. |
| record-payment (P) | Record payment | تسجيل دفعة | רישום תשלום | common | - | none: product word | ar: تسديد, سدّد · he: סילוק · en: Mark as paid, Settle | - | The one action that moves an amount toward Collected. |
| credit-amount | Credit | رصيد دائن | זיכוי | common | - | none: market word | ar: خصم, المخصوم, التخفيضات, رصيد لصالحك | ar: خصم (reads as discount) | An amount taken off what a customer owes. The document is credit-note. خصم reads as a discount. |
| issued-elsewhere | Issued elsewhere | صادرة من جهة أخرى | הופקה במקום אחר | common | - | none: product word | - | - | "We issue invoices in another system" (ADR-457). |

### Expenses and bills (S8) (14)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| expense (P) | Expense | مصروف | הוצאה | common | - | none: market word | - | he: עלות | Singular of expenses. |
| bill | Supplier bill | فاتورة مورّد | חשבונית ספק | common | T4 (gov.il T1 extract: فاتورة المزود) ⚠ needs a gov.il browser check | none: market word (gov.il he חשבונית הספק, ar فاتورة المزود: <https://www.gov.il/ar/service/verify-vendor-invoice-information)> | ar: فواتير (alone), فاتورة (as a bill) · he: חשבון, חשבונות, חשבון עסקה (as a bill kind), חשבוניות ספק · en: Bill (alone, outside its own page) | - | Something to pay. The paper behind it carries its own official name. Bills page: فواتير الموردين / חשבוניות ספקים / Bills. |
| to-pay | To pay | للدفع | לתשלום | common | T4 | none: market word | ar: غير مدفوعة, مطلوب · he: לא שולמה, לא שולם (bills) · en: Unpaid (bills), Due (bills) | - |  |
| paid | Paid | مدفوع | שולם | common | T4 | none: market word | ar: مدفوعة (chip) · he: שולמה (chip) | - | Money out only. Chips masculine. Sentences agree with their noun. |
| partly-paid | Partly paid | مدفوع جزئيًا | שולם חלקית | common | - | none: market word | ar: مدفوعة جزئياً, دُفع جزئياً · he: שולמה חלקית | - |  |
| document (P) | Document | مستند | מסמך | common | - | none: product word | ar: إيصال (scan of unknown kind) · he: קבלה (scan of unknown kind) · en: Receipt (a scan of unknown kind) | - | Any file before its kind is known (S8). A receipt is only proof of payment. |
| needs-receipt | Needs receipt | ينقصها إيصال | חסרה קבלה | common | - | none: product word | en: Needs a receipt | - | Asks for proof of payment: a receipt, tax invoice/receipt or card slip (Question 3). |
| without-receipt | Without receipt | بلا إيصال | ללא קבלה | common | - | none: product word | ar: لا يوجد إيصال, دون إيصال · he: אין קבלה · en: No receipt | - |  |
| to-attach | To attach | للإرفاق | לצירוף | common | - | none: product word | - | - |  |
| how-paid (P) | How was it paid? | كيف دُفعت؟ | איך שולם? | common | - | none: product word | - | - | Answers: Not paid yet / لم تُدفع بعد / טרם שולם. As last time. |
| card (P) | Card | بطاقة | כרטיס | common | - | none: product word | he: כרטיס אשראי (label) | - | Shown by its last 4 digits. |
| bank-account (P) | Bank account | حساب بنكي | חשבון בנק | common | - | none: product word | ar: حساب (as a bank account) | - | «إضافة حساب» read as a new sign-in account. |
| suggestion (P) | Suggestion | اقتراح | הצעה | common | - | none: product word | - | ar: ذكي, تلقائي · en: Recommendation, Prediction, AI (for suggestions) | Suggested supplier / category: المورّد المقترح / ספק מוצע. One tap takes it. |
| ai-read (P) | AI read | قراءة بالذكاء الاصطناعي | קריאת AI | common | - | none: product word | - | - | Metered per week on Starter (MUT-1647). The thing read is a document. |

### Documents (official names: S1 to S5) (27)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| quote | Quote | عرض سعر | הצעת מחיר | common | T4 | none: not a tax document (not in the uniform file) | - | ar: عروض أسعار (singular label) · en: Estimate, Proposal, Proposed | Never counted in To collect. Same as MUT-1975. |
| transaction-invoice | Transaction invoice | فاتورة صفقة | חשבונית עסקה | common | T2 | he: VAT Law s.1, s.45 <https://www.btl.gov.il/Laws1/00_0022_000000.pdf> ; uniform file code 300 <https://www.gov.il/BlobFolder/service/registration-software-designed-managing-computerized-accounting-system/he/Service_Pages_Income_tax_horaot-131.pdf> ; ar: secondary only (Kol Zchut <https://www.kolzchut.org.il/ar/إصدار_فاتورة_ضريبة،_فاتورة_صفقة_وإيصال)> | ar: طلب دفع, طلب الدفع · he: דרישת תשלום, חשבון עסקה · en: Payment request | ar: فاتورة أولية, فاتورة مبدئية, حساب صفقة · he: בקשת תשלום, חשבון עסקה · en: Pro-forma | The law's name for code 300. חשבון עסקה is vendor usage. Code keeps PAYMENT_REQUEST. |
| transaction-account-legacy | Transaction invoice | فاتورة صفقة | חשבונית עסקה | common | T2 | uniform file code 300 <https://www.gov.il/BlobFolder/service/registration-software-designed-managing-computerized-accounting-system/he/Service_Pages_Income_tax_horaot-131.pdf> | ar: فاتورة أولية · he: חשבון עסקה · en: Transaction account | - | Same document as transaction-invoice. Kept so the he-glossary row maps (MUT-694). |
| not-a-tax-invoice | Not a tax invoice | ليست فاتورة ضريبية | אינה חשבונית מס | common | - | VAT Law s.38, s.47 <https://www.btl.gov.il/Laws1/00_0022_000000.pdf> | ar: طلب دفع · ليس فاتورة ضريبية · he: חשבון עסקה · אינו חשבונית מס · en: Payment request · not a tax invoice | - | The notice under a transaction invoice's title: «فاتورة صفقة · ليست فاتورة ضريبية». |
| tax-invoice | Tax invoice | فاتورة ضريبية | חשבונית מס | common | T1 ⚠ needs a gov.il browser check | VAT Law s.1, s.47 <https://www.btl.gov.il/Laws1/00_0022_000000.pdf> ; gov.il ar <https://www.gov.il/ar/service/request-assignment-number-for-tax-invoice> ; code 305 | - | ar: فاتورة ضريبة · he: חשבונית מיסים, חשבונית מע״מ, חשבונית-מס | Bare Invoice / فاتورة / חשבונית only where the type is already on screen (S4). |
| tax-invoice-receipt | Tax invoice/receipt | فاتورة ضريبية/إيصال | חשבונית מס/קבלה | common | T2 (adjective T1) ⚠ needs a gov.il browser check | he: uniform file code 320 <https://www.gov.il/BlobFolder/service/registration-software-designed-managing-computerized-accounting-system/he/Service_Pages_Income_tax_horaot-131.pdf> ; Kol Zchut <https://www.kolzchut.org.il/he/הוצאת_חשבונית_מס,_חשבונית_עסקה_וקבלה> ; ar: secondary only (Kol Zchut <https://www.kolzchut.org.il/ar/إصدار_فاتورة_ضريبة،_فاتورة_صفقة_وإيصال)> | ar: فاتورة ضريبية وإيصال, فاتورة مع إيصال, فاتورة ضريبية-إيصال · he: חשבונית מס קבלה · en: Tax invoice-receipt, Tax invoice receipt, Invoice-receipt | ar: فاتورة ضريبية وإيصال (reads as two documents) · he: חשבונית מס-קבלה, חשבונית מס / קבלה (spaces) | One document. Slash as the Tax Authority writes it. No spaces, as Kol Zchut. Reverses MUT-683's no-slash rule (S2). |
| receipt (P) | Receipt | إيصال | קבלה | common | T2 | uniform file code 400 <https://www.gov.il/BlobFolder/service/registration-software-designed-managing-computerized-accounting-system/he/Service_Pages_Income_tax_horaot-131.pdf> ; Kol Zchut ar <https://www.kolzchut.org.il/ar/إصدار_فاتورة_ضريبة،_فاتورة_صفقة_وإيصال> | - | ar: وصل, سند قبض · he: אישור תשלום, קבלת תשלום | Proof that money was paid, issued or received. A scan of unknown kind is a document. |
| credit-note | Credit note | إشعار دائن | חשבונית מס זיכוי | common | T3 | he: uniform file code 330 <https://www.gov.il/BlobFolder/service/registration-software-designed-managing-computerized-accounting-system/he/Service_Pages_Income_tax_horaot-131.pdf> ; ar: unconfirmed (no source), market word | ar: إشعار (alone), إشعار الدائن · he: חשבונית זיכוי, זיכוי (as the document) | ar: فاتورة ائتمان, إشعار (alone) · he: הודעת זיכוי, תעודת זיכוי | Arabic always in full: bare إشعار is a notification. Plural إشعارات دائنة. זיכוי stays the amount (S3). |
| invoice-generic | Invoice | فاتورة | חשבונית | common | - | none: market word | - | - | Only where the type is already shown (a column of tax invoices, the Invoices tab). |
| delivery-note | Delivery note | سند تسليم | תעודת משלוח | common | T2 | uniform file code 200 <https://www.gov.il/BlobFolder/service/registration-software-designed-managing-computerized-accounting-system/he/Service_Pages_Income_tax_horaot-131.pdf> ; Kol Zchut ar «شهادة الإرسال» | شهادة إرسال | - | Basel chose «سند تسليم» on 2026-12-18 (MUT-2143, ux.md §6.1): the market's word; Kol Zchut's literal «شهادة إرسال» is replaced. Plural سندات التسليم. Issued behind DELIVERY_NOTES. |
| document-types | Document types | أنواع المستندات | סוגי מסמכים | common | - | none: product word | - | - | The settings group of switchable document types (Profile settings › Invoicing). MUT-2171. |
| more-types | More types | أنواع أخرى | סוגים נוספים | common | - | none: product word | - | - | The issue form's chip that reveals a type behind it; not the ✦ «المزيد». MUT-2171. |
| exit-time | Exit time | ساعة الخروج | שעת יציאה | common | - | none: product word | - | - | When the goods left, on a delivery note (Addendum 12). The Hebrew word «יציאה» is avoided alone (sign out); «שעת יציאה» is the term. MUT-2171. |
| quantity | Quantity | الكمية | כמות | common | - | none: product word | - | - | A line's quantity; with a unit on a delivery note (head رأس / ראש, kg كغم / ק״ג). MUT-2171. |
| allocation-number | Allocation number | رقم التخصيص | מספר הקצאה | common | T1 ⚠ needs a gov.il browser check | VAT Law s.47 ; gov.il <https://www.gov.il/he/service/request-assignment-number-for-tax-invoice> ; <https://www.gov.il/ar/service/request-assignment-number-for-tax-invoice> | - | he: מספר הקצאת, מספר אישור |  |
| israel-invoices | Israel Invoices | غير مستخدم | חשבוניות ישראל | common | - | gov.il programme name | - | - | Hebrew body text only, as the programme's name. Never in Arabic or English copy. |
| uniform-file | Uniform file | الملف الموحّد | קובץ אחיד | accountant | - | Tax Authority uniform structure <https://www.gov.il/BlobFolder/service/registration-software-designed-managing-computerized-accounting-system/he/Service_Pages_Income_tax_horaot-131.pdf> | - | - |  |
| document-number | Document number | رقم المستند | מס׳ מסמך | common | - | none: product word | - | he: מספר מסמך סידורי |  |
| draft (P) | Draft | مسودة | טיוטה | common | - | none: product word | ar: مسوّدة | he: דראפט |  |
| original | Original | الأصل | מקור | common | - | none: product word | - | - | The first print. |
| copy-mark | Copy | نسخة | העתק | common | - | none: product word | he: עותק (on a document) | - | The mark on later prints (MUT-1600). |
| cancelled (P) | Cancelled | ملغى | בוטל | common | - | none: product word | ar: أُلغي, ملغاة (chip), أُلغيت · he: בוטלה (chip) | - | Chips masculine. Sentences agree. |
| cancellation | Cancellation | إلغاء | ביטול | common | - | none: product word | - | - | A transaction invoice's cancellation record (CX-0002). |
| valid-until | Valid until | ساري حتى | בתוקף עד | common | - | none: product word | - | - | Quotes (MUT-1975). |
| not-a-tax-document | Not a tax document | ليس مستندًا ضريبيًا | אינו מסמך מס | common | - | none: product word | - | - | Quotes (MUT-1975) and statements. |
| expired | Expired | منتهي | פג תוקף | common | - | none: product word | ar: منتهٍ, انتهت | - | Quotes (MUT-1975). |
| issued-from-quote | Issued from quote | صادر من عرض السعر | הופק מהצעת מחיר | common | - | none: product word | - | - | The line on an issued document. |
| issue-from-quote | Issue from quote | إصدار من عرض السعر | הפקה מהצעת המחיר | common | - | none: product word | ar: تحويل · he: המרה · en: Convert | - | The action on a quote (Basel, 2026-12-17). Convert words already mean currency and bank transfer, so they never appear on a quote key (the lint checks). |
| partly-issued | Partly issued | صدر جزئيًا | הופקה חלקית | common | - | none: product word | ar: حُوِّل جزئيًا · he: הומרו חלקית · en: Partly converted | - | A quote with something left to issue. Hebrew filter chips take the plural: הופקו חלקית. |
| quote-issued | Issued | صدر | הופקה | common | - | none: product word | ar: حُوِّل · he: הומרה, הומרו · en: Converted | - | A quote with nothing left to issue. Hebrew filter chips take the plural: הופקו. |
| purchase-tax-invoice | Purchase tax invoice | فاتورة ضريبية للمشتريات | חשבונית מס רכש | accountant | - | uniform file code 700 <https://www.gov.il/BlobFolder/service/registration-software-designed-managing-computerized-accounting-system/he/Service_Pages_Income_tax_horaot-131.pdf> | - | - | Accountant exports only (S8). |

### VAT and tax (21)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| vat (P) | VAT | ضريبة القيمة المضافة | מע״מ | common | T1 | VAT Law <https://www.btl.gov.il/Laws1/00_0022_000000.pdf> | ar: ض.ق.م | he: מס ערך מוסף, מע"מ | Inside a VAT block the short «الضريبة» is fine (شامل الضريبة, الضريبة 18٪). |
| vat-included | VAT included | شامل الضريبة | כולל מע״מ | common | T4 | he: VAT Law s.47(b)(1) "כולל מס" | ar: شامل ضريبة القيمة المضافة (in a toggle) | - | One of the two VAT modes on an amount (S10). |
| before-vat | Before VAT | قبل الضريبة | לפני מע״מ | common | T1 ⚠ needs a gov.il browser check | gov.il "סכום העסקה לפני מע"מ" <https://www.gov.il/he/service/request-assignment-number-for-tax-invoice> ; gov.il ar قبل ضريبة القيمة المضافة | ar: المجموع قبل الضريبة, غير شامل الضريبة · he: + מע״מ, לא כולל מע״מ · en: Plus VAT, Excl. VAT, Net | - | The net amount and the second VAT mode: one wording (official), instead of S10's "Plus VAT". |
| vat-rate-line (P) | VAT {rate}% | الضريبة {rate}٪ | מע״מ {rate}% | common | - | none: product word | ar: ضريبة القيمة المضافة {rate}% | - |  |
| zero-rated (P) | Zero-rated | نسبة صفرية | שיעור אפס | common | - | VAT Law s.30 | - | - |  |
| vat-exempt (P) | Exempt | معفى | פטור | common | - | VAT Law s.31 | ar: معفاة (chip) | - | A line or expense with no VAT. The dealer type is exempt-dealer. |
| out-of-scope (P) | Out of scope | خارج نطاق الضريبة | מחוץ לתחולת המע״מ | common | - | none: product word | he: מחוץ להיקף המע״מ | - |  |
| deductible-vat | Deductible VAT | ضريبة قابلة للخصم | מע״מ לקיזוז | common | - | VAT Law s.38 (input tax needs a tax invoice) | - | - | Owner register for input VAT. Counted only from a tax invoice or tax invoice/receipt (S8). |
| vat-period | VAT period | فترة التقرير | תקופת מע״מ | common | T1 ⚠ needs a gov.il browser check | official: תקופת הדוח (VAT Law s.67) / فترة التقديم <https://www.gov.il/ar/service/reporting-or-payment-of-vat-reports> | ar: فترة الضريبة, فترة التقديم | - | gov.il Arabic «فترة التقرير» (T1 extract). |
| vat-report | VAT report | تقرير دوري | דוח מע״מ תקופתי | common | T1 ⚠ needs a gov.il browser check | VAT Law s.67 ; <https://www.gov.il/ar/service/reporting-or-payment-of-vat-reports> | ar: تقرير الضريبة الدوري | ar: إقرار (for VAT) | gov.il Arabic «تقرير دوري» (T1 extract). The detailed report is «تقرير مفصل». إقرار is for income-tax forms. |
| period (P) | Period | الفترة | תקופה | common | - | none: product word | - | - |  |
| tax-year (P) | Tax year | السنة الضريبية | שנת מס | common | - | Income Tax Ordinance | - | - |  |
| tax-authority (P) | Tax Authority | سلطة الضرائب | רשות המסים | common | - | gov.il | - | - |  |
| tax-details | Tax details | التفاصيل الضريبية | פרטי מס | common | - | none: product word | - | - |  |
| income-tax-track | Income tax track | مسار ضريبة الدخل | מסלול מס הכנסה | common | - | none: product word | - | - |  |
| withholding-file | Withholding file number | رقم ملف الخصومات | מספר תיק ניכויים | common | - | Income Tax: תיק ניכויים | - | - | Short column label: ملف الخصومات / תיק ניכויים. |
| vat-file-number | VAT file number | رقم ملف ضريبة القيمة المضافة | מספר תיק מע״מ | common | - | gov.il | - | - |  |
| dealer-or-company-number | VAT file or company number | رقم المشتغل أو رقم الشركة | מספר עוסק או ח.פ. | common | - | none: product word | ar: رقم الملف الضريبي أو الشركة · he: מספר עוסק או תאגיד, מספר עוסק או חברה, מספר עוסק או מספר תאגיד, מספר עוסק או ח״פ | - | Five wordings for one field (open item mut-1406). |
| id-number (P) | ID number | رقم الهوية | מספר זהות | common | - | Population registry | - | - | With a passport: رقم الهوية أو جواز السفر / מספר זהות או דרכון. |
| withholding-tax | Withholding tax | اقتطاع الضريبة من المصدر | ניכוי במקור | common | T3 | Income Tax Ordinance s.164; uniform file 1.31 C100 1224 | - | - | MUT-1322 (ADR-705): the part of a payment the client kept and paid to the Tax Authority; a percent (5%, 10% or another). Arabic «اقتطاع» as Jordan's income tax law; «خصم» stays the credit word. Draft until Basel approves. |
| withholding-certificate | Withholding tax certificate | شهادة اقتطاع الضريبة من المصدر | אישור ניכוי מס במקור | common | T4 | Tax Authority (Basel, 2026-12-08) | - | - | MUT-1322: what a client gives with the rate it withholds. Draft until Basel approves. |

### Business types (6)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| business-type | Business type | نوع المصلحة | סוג העסק | common | - | none: product word | he: סוג עסק | - | The legal form, below. |
| licensed-dealer | Licensed dealer | مشتغل مرخّص | עוסק מורשה | common | T1 | VAT Law s.1 ; gov.il ar <https://www.gov.il/ar/service/vat-apply-online> | - | ar: مرخص له |  |
| exempt-dealer | Exempt dealer | مشتغل معفى | עוסק פטור | common | T1 | VAT Law s.1 ; gov.il ar <https://www.gov.il/ar/service/request-open-exempt-dealer-via-internet> | - | ar: عامل معفى | Issues receipts only. Never sees VAT or tax-invoice words. |
| company | Company | شركة محدودة الضمان | תאגיד | common | Basel 2026-12-14 (common Israeli usage) | VAT Law s.1 "חבר בני אדם" (Companies Law: חברה) | he: חברה (business type) | - | The lint rules חברה out as "business". תאגיד as the Tax Authority form field. Arabic (Basel, 2026-12-14): «شركة محدودة الضمان», short form «م.ض.» after a company name, the common Israeli usage. Jordan's Companies Law says «شركة ذات مسؤولية محدودة». Not used. |
| nonprofit | Nonprofit | جمعية | עמותה | common | - | Associations Law | - | - |  |
| line-of-business | Line of business | مجال العمل | תחום פעילות | common | - | none: product word | - | - | Activity (services, retail). Not shipped. Never "business type" (MUT-1416). |

### Accountant register (accountant surfaces only: S9) (19)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| acct-receivables | Receivables | ذمم مدينة | חייבים | accountant | T4 | none: accounting term | - | - | Lint allows חייבים on accountant surfaces only. |
| acct-payables | Payables | ذمم دائنة | זכאים | accountant | T4 | none: accounting term | - | - |  |
| acct-output-vat | Output VAT | ضريبة الصفقات | מע״מ עסקאות | accountant | T1 ⚠ needs a gov.il browser check | gov.il ar <https://www.gov.il/ar/service/reporting-or-payment-of-vat-reports> | ar: ضريبة المخرجات | - | gov.il Arabic says ضريبة الصفقات. Overrides S9's ضريبة المخرجات. |
| acct-input-vat | Input VAT | ضريبة المدخلات | מע״מ תשומות | accountant | T1 ⚠ needs a gov.il browser check | VAT Law s.1 "מס תשומות" ; gov.il ar <https://www.gov.il/ar/service/reporting-or-payment-of-vat-reports> | - | ar: ضريبة الموارد |  |
| acct-debit | Debit | مدين | חובה | accountant | T4 | none: accounting term | - | - |  |
| acct-credit | Credit | دائن | זכות | accountant | T4 | none: accounting term | - | - |  |
| acct-revenue | Revenue | الإيرادات | הכנסות | accountant | - | none: accounting term | - | - |  |
| acct-cash-receipts | Cash receipts | المقبوضات | תקבולים | accountant | - | none: accounting term | - | - | Lint keeps תקבולים out of app copy. |
| ledger-card | Ledger card | بطاقة الحساب | כרטסת לקוח | accountant | - | none: market word | en: Ledger (alone) | - | Also on a customer's page. Its columns are acct-debit / acct-credit. |
| statement (P) | Statement | كشف حساب | דף חשבון | common | - | none: product word | ar: كشف (alone), بيان | he: דוח חשבון, תדפיס חשבון | The customer-facing page. Plural كشوف الحساب / דפי חשבון. |
| bank-statement (P) | Bank statement | كشف حساب بنكي | דף חשבון בנק | common | - | none: market word | en: Bank text | - | No term shipped before. |
| client-books | Client books | دفاتر العملاء | ספרי לקוחות | accountant | - | none: product word | he: כרטסות לקוחות | - | כרטסת is the ledger card. The phone and store already say ספרי לקוחות. |
| close-month | Close month | إغلاق الشهر | סגירת חודש | accountant | - | none: market word | ar: مقفل | - | Owner or accountant with a grant (MUT-1452). |
| general-ledger | Ledger | دفتر الأستاذ | ספר ראשי | accountant | - | none: accounting term | - | - | The books' view on the accountant's desk (MUT-1288). A customer's card stays Ledger card. Draft until Basel approves. |
| trial-balance | Trial balance | ميزان المراجعة | מאזן בוחן | accountant | - | none: accounting term | - | - | MUT-1288. Draft until Basel approves. |
| journal-entry | Journal entry | قيد يومية | פקודת יומן | accountant | - | none: accounting term | - | - | MUT-1288. The book of them: Journal / دفتر اليومية / יומן כללי. Never a bare entry: Entries are the owner's records. Draft until Basel approves. |
| chart-of-accounts | Chart of accounts | دليل الحسابات | מפתח חשבונות | accountant | - | none: accounting term | - | - | MUT-1288. Where a record goes: Posts to / يُرحَّل إلى / נרשם לחשבון. Draft until Basel approves. |
| account-card | Account card | بطاقة الحساب | כרטסת חשבון | accountant | - | none: accounting term | - | - | MUT-1288. A ledger account's movements; the customer's is ledger-card. Draft until Basel approves. |
| close-year | Close {year} | إغلاق السنة {year} | סגירת שנת {year} | accountant | - | none: accounting term | - | - | MUT-1288. As close-month: إغلاق, never إقفال. Draft until Basel approves. |

### Accountant desk and sharing (14)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| add-client | Add client | إضافة عميل | הוספת לקוח | accountant | - | none: product word | ar: إضافة زبون (on the desk) | - |  |
| awaiting-claim | Awaiting setup | بانتظار التفعيل | ממתין להפעלה | accountant | - | none: product word | ar: لم يُفعَّل بعد · he: ממתין לקבלה · en: Awaiting claim | - | ממתין לקבלה reads as "waiting for a receipt". |
| active (P) | Active | نشط | פעיל | common | - | none: product word | ar: فعّال, نشطة, على رأس العمل | - |  |
| client-number | Client number | رقم العميل | מספר לקוח | accountant | - | none: product word | - | - |  |
| take-card | Take card | أخذ البطاقة | קבלת כרטיס | accountant | - | none: product word | - | - |  |
| sharing (P) | Sharing | المشاركة | שיתוף | common | - | none: product word | - | - |  |
| invite (P) | Invite | دعوة | הזמנה | common | - | none: product word | ar: ادعُ محاسبك (button) | - |  |
| pending (P) | Pending | بانتظار القبول | ממתין לאישור | common | - | none: product word | ar: معلّق, بالانتظار · he: ממתין | - | Waiting for someone else's answer. |
| access-request | Access request | طلب وصول | בקשת גישה | accountant | - | none: product word | - | - | Not shipped (MUT-1426). |
| access-until | Access until {time} | وصول حتى {time} | גישה עד {time} | common | - | none: product word | - | en: Session, Remote control | 24-hour time. |
| end-access | End access | إنهاء الوصول | סיום הגישה | common | - | none: product word | - | - |  |
| conversation | Conversation | محادثة | שיחה | common | - | none: product word | - | - | One item is a message. |
| reply (P) | Reply | ردّ | תשובה | common | - | none: product word | - | - |  |
| block | Block | حظر | חסימה | common | - | none: product word | - | en: Report, Spam |  |

### Cheques (12)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| cheque (P) | Cheque | شيك | שיק | common | T2 | VAT Law s.1, s.47א <https://www.btl.gov.il/Laws1/00_0022_000000.pdf> (he "שיק") | he: צ'ק, צ׳ק | en: Check | The law's spelling. Plural شيكات / שיקים / Cheques. |
| post-dated-cheque (P) | Post-dated cheque | شيك مؤجّل | שיק דחוי | common | - | none: market word | ar: شيك آجل | - |  |
| cheque-deposited (P) | Deposited | مودَع | הופקד | common | - | none: market word | ar: مُودَع, أُودع, أودعته | - |  |
| cheque-cleared (P) | Cleared | صُرف | נפרע | common | - | none: market word | ar: مُحصّل (cheque), انصرف | - | محصَّل is income state only. |
| cheque-bounced (P) | Bounced | مرتجع | חזר | common | - | none: market word | ar: مرتد, رجع, ارتدّ · he: הוחזר | - | The common word; «مرتد» carries a second, religious sense. |
| cheque-to-clear (P) | To clear | بانتظار الصرف | ממתין לפירעון | common | - | none: product word | - | - |  |
| cheque-due-date (P) | Cheque date | تاريخ الشيك | תאריך פירעון | common | - | none: market word | - | - | The date written on the cheque. |
| cheque-number (P) | Cheque number | رقم الشيك | מספר שיק | common | - | none: market word | - | - |  |
| bank (P) | Bank | البنك | בנק | common | - | none: market word | - | - |  |
| branch (P) | Branch | الفرع | סניף | common | - | none: market word | - | - |  |
| account-number (P) | Account number | رقم الحساب | מספר חשבון | common | - | none: market word | - | - |  |
| cheque-book | Cheque book | دفتر شيكات | פנקס שיקים | common | - | none: market word | - | - | MUT-1541. |

### Payroll (8)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| payroll | Payroll | الرواتب | שכר | common | - | none: market word | - | - |  |
| payslip | Payslip | قسيمة الراتب | תלוש שכר | common | T2 | he: wage-protection law (Kol Zchut); ar none | ar: قسيمة راتب, تلوش, قسيمة (alone, outside a payslip column) · he: תלוש (alone) | - | Plural قسائم الرواتب / תלושי שכר. |
| salary | Salary | راتب | שכר | common | - | none: market word | - | - | As an expense: salary expense (MUT-1575). |
| form-101 | Form 101 | نموذج 101 | טופס 101 | common | T1 | gov.il <https://www.gov.il/ar/service/itc101> | ar: نموذج ١٠١ | - | Western digits. |
| form-106 | Form 106 | نموذج 106 | טופס 106 | common | T1 ⚠ needs a gov.il browser check | gov.il ar <https://www.gov.il/ar/service/itc-106> | - | - | Not shipped yet. |
| position | Position | المنصب | תפקיד | common | - | none: product word | - | - |  |
| start-date (P) | Start date | تاريخ البدء | תאריך תחילה | common | - | none: product word | - | - |  |
| end-date | End date | تاريخ الانتهاء | תאריך עזיבה | common | - | none: product word | ar: تاريخ الترك | - |  |

### Plans and billing (13)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| plan (P) | Plan | برنامج الاشتراك | מסלול | common | - | none: MUT-1049 | ar: خطة, الخطة, الاشتراك (as the plan) · he: מנוי (as the plan), מינוי (as the plan) | ar: باقة, خطة · he: תוכנית, חבילה · en: Tier | Short «برنامج» in chips and tight rows. |
| subscription (P) | Subscription | الاشتراك | מינוי | common | - | none: market word | he: מנוי | - | The paid relation, not the plan. |
| billing (P) | Billing | الاشتراك | חיוב | common | - | none: product word | ar: الدفع (billing page) | - | The page. Arabic names it by the subscription because الفوترة is Invoicing. |
| invoicing | Invoicing | الفوترة | הפקת מסמכים | common | - | none: product word | he: חשבוניות (as the area) | - |  |
| plan-starter (P) | Starter | البداية | Starter | common | - | none: MUT-1049 | he: מתחילים, התחלה | - | Plan names stay Latin inside Hebrew text: «מסלול Starter». |
| plan-solo (P) | Pro | احترافي | מקצועי | common | - | none: MUT-2630 | ar: مستقل (plan) · he: Solo, עצמאי | - | The one paid plan, per business (Basel, 2026-12-29). |
| plan-business (P) | Business | تجاري | Business | common | - | none: MUT-1049 | ar: أعمال (plan), مصلحة (plan) · he: עסקי, עסק (plan) | - |  |
| plan-firm (P) | Firm | مؤسسة | Firm | common | - | none: MUT-1049 | he: עסק (plan) | - |  |
| plan-accountant | Accountant | المحاسب | Accountant | common | - | none: product word | he: רואה חשבון (plan) | - |  |
| free-trial (P) | Free trial | تجربة مجانية | ניסיון חינם | common | - | none: product word | he: תקופת ניסיון חינמית, תקופת ניסיון חינם | en: Gift, Demo, Free forever |  |
| pilot (P) | Pilot | التجربة المبكرة | פיילוט | common | - | none: product word | ar: تجريبي, التجربة, تجربتك | - | The tester programme only. تجربة alone is the free trial. |
| change-plan (P) | Change plan | تغيير برنامج الاشتراك | שינוי מסלול | common | - | none: product word | en: Upgrade (button) | - |  |
| see-plans (P) | See plans | برامج الاشتراك | מסלולים | common | - | none: product word | - | - |  |

### Notifications and help (10)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| notification (P) | Notification | إشعار | התראה | common | - | none: product word | ar: تنبيه · he: פוש · en: Alert, Push | - | Plural الإشعارات / התראות. Never bare إشعار for a credit note. |
| reminder (P) | Reminder | تذكير | תזכורת | common | - | none: product word | en: Nudge | - |  |
| tip (P) | Tip | نصيحة | טיפ | common | - | none: product word | ar: تلميح | - | Plural نصائح / טיפים / Tips. |
| monthly-summary (P) | Monthly summary email | الملخّص الشهري بالبريد | סיכום חודשי בדוא״ל | common | - | none: product word | - | ar: النشرة البريدية · en: Newsletter |  |
| product-news (P) | Product news | أخبار المنتج | חדשות המוצר | common | - | none: product word | - | - |  |
| marketing-email (P) | Marketing email | الرسائل التسويقية | דוא״ל שיווקי | common | - | none: product word | - | - | The consent behind product news, offers and the weekly guide (MUT-2054). |
| weekly-guide (P) | Weekly guide | الدليل الأسبوعي | המדריך השבועי | common | - | none: product word | - | ar: النشرة · en: Newsletter |  |
| daily-check-in (P) | Daily check-in | سؤال آخر اليوم | שאלה יומית | common | - | none: product word | - | - |  |
| reply-by (P) | Reply by | الرد حتى | מענה עד | common | - | none: product word | - | en: SLA, Ticket, Case |  |
| your-questions (P) | Your questions | أسئلتك | השאלות שלכם | common | - | none: product word | he: השאלות שלך | - | D15: plural address. |
| loading (P) | Loading… | جارٍ التحميل… | נטען… | common | - | none: product word | - | - | The one place تحميل stays. |
| link-inactive (P) | This link is no longer active | هذا الرابط لم يعد فعّالًا | הקישור הזה כבר לא פעיל | common | - | none: product word | - | - |  |

### Actions (buttons) (42)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| save (P) | Save | حفظ | שמירה | common | - | none: product word | ar: احفظ | he: שמור, שמרו |  |
| cancel (P) | Cancel | إلغاء | ביטול | common | - | none: product word | ar: ألغِ | he: בטל |  |
| delete (P) | Delete | حذف | מחיקה | common | - | none: product word | ar: احذف | he: מחק, מחקו | Gone for good. |
| remove (P) | Remove | إزالة | הסרה | common | - | none: product word | ar: حذف (as remove), أزل | - | Off a list. The thing itself stays. |
| edit (P) | Edit | تعديل | עריכה | common | - | none: product word | ar: عدّل · he: שינוי (button) · en: Update (button) | he: ערוך | "Change" stays for one setting value (Change length). |
| add (P) | Add | إضافة | הוספה | common | - | none: product word | ar: أضف, إنشاء (a record) · he: יצירה (a record) · en: Create (a record), New (button) | he: הוסף | "New" stays as a label, not a button. |
| send (P) | Send | إرسال | שליחה | common | - | none: product word | ar: أرسل | he: שלח | To a person. Share makes a link. |
| share (P) | Share | مشاركة | שיתוף | common | - | none: product word | ar: شارك | he: שתף |  |
| issue (P) | Issue | إصدار | הפקה | common | - | none: product word | ar: أصدر · he: הנפקה, הוצאת (a document) · en: Generate | - | הוצאת collides with expense הוצאה. הנפקה was phone only. |
| record (P) | Record | تسجيل | רישום | common | - | none: product word | ar: سجّل, إدخال (a record) · he: הזנה (a record), תיעוד · en: Log, Enter (a record) | - | "Enter" stays for typing a field (Enter your password). |
| attach (P) | Attach | إرفاق | צירוף | common | - | none: product word | ar: أرفق (button) | - |  |
| upload (P) | Upload | رفع | העלאה | common | - | none: product word | ar: تحميل (upload), ارفع | - |  |
| download (P) | Download | تنزيل | הורדה | common | - | none: product word | ar: تحميل (download), نزّل | he: דאונלוד | تحميل meant upload, download and loading. |
| export (P) | Export | تصدير | ייצוא | common | - | none: product word | he: יצוא | - |  |
| scan (P) | Scan | مسح | סריקה | common | - | none: product word | ar: امسح, صوّر, تصوير · he: צילום, צלמו · en: Photograph, Snap | - | Most-used and the market keyword (مسح الفواتير). Store copy may say photograph. |
| undo (P) | Undo | تراجع | ביטול פעולה | common | - | none: product word | he: ביטול (snackbar) | - | An Undo button reads ביטול פעולה; plain ביטול is Cancel (Basel 2026-12-18). Every undo string follows it (MUT-2202). |
| done (P) | Done | تم | סיום | common | - | none: product word | ar: تمّ, مكتمل · he: בוצע, הושלם | he: גמרתי, הושלם בהצלחה |  |
| next (P) | Next | التالي | הבא | common | - | none: product word | ar: متابعة · en: Continue | ar: متابعة (button: it is the brand) · he: המשך | «متابعة» is the Arabic brand name. |
| back (P) | Back | رجوع | חזרה | common | - | none: product word | - | he: חזור |  |
| close (P) | Close | إغلاق | סגירה | common | - | none: product word | ar: أغلق | - |  |
| confirm (P) | Confirm | تأكيد | אישור | common | - | none: product word | ar: أكّد | - |  |
| approve (P) | Approve | موافقة | אישור | common | - | none: product word | ar: اعتماد | - |  |
| decline (P) | Decline | رفض | דחייה | common | - | none: product word | - | - |  |
| accept (P) | Accept | قبول | אישור | common | - | none: product word | - | - | Invites only. A request is allowed (Allow / السماح / אישור). |
| move (P) | Move | نقل | העברה | common | - | none: product word | he: העבר | - |  |
| archive (P) | Archive | أرشفة | העברה לארכיון | common | - | none: product word | - | - |  |
| restore (P) | Restore | استعادة | שחזור | common | - | none: product word | ar: استعِد | - |  |
| reverse (P) | Reverse | عكس | היפוך | common | - | none: product word | ar: إبطال | - | Takes back a payment. Cancel is for documents and dialogs. |
| search (P) | Search | بحث | חיפוש | common | - | none: product word | - | - |  |
| show-all (P) | Show all | عرض الكل | הצגת הכל | common | - | none: product word | - | - | Opens the full list of a section; no count. Matches the shipped groupShowAll. |
| filter (P) | Filter | تصفية | סינון | common | - | none: product word | - | - |  |
| preview (P) | Preview | معاينة | תצוגה מקדימה | common | - | none: product word | - | - |  |
| print (P) | Print | طباعة | הדפסה | common | - | none: product word | - | - |  |
| try-again (P) | Try again | حاول مجددًا | נסו שוב | common | - | none: product word | ar: إعادة المحاولة, أعد المحاولة, حاول مرة أخرى, حاول مجدداً · he: ניסיון חוזר, ניסיון נוסף, לנסות שוב · en: Retry | he: נסה שוב, נסי שוב |  |
| sign-in (P) | Sign in | تسجيل الدخول | התחברות | common | - | none: product word | ar: دخول, سجّل الدخول · en: Log in, Login | he: כניסה, לוגין |  |
| sign-out (P) | Sign out | تسجيل الخروج | התנתקות | common | - | none: product word | - | he: יציאה, לוגאאוט |  |
| skip (P) | Skip | تخطي | דילוג | common | - | none: product word | ar: تخطٍّ, تخطَّ | - | Common spelling, no tashkeel (arabic-copy-pass). |
| not-now (P) | Not now | ليس الآن | לא עכשיו | common | - | none: product word | - | ar: إلغاء (as Not now) |  |
| later (P) | Later | لاحقًا | אחר כך | common | - | none: product word | ar: لاحقاً · he: מאוחר יותר, בהמשך | - |  |
| turn-off (P) | Turn off | إيقاف | כיבוי | common | - | none: product word | ar: أوقفه | - |  |
| fewer-like-this (P) | Fewer like this | أقل من هذا النوع | פחות מסוג זה | common | - | none: product word | ar: أقل من هذا · he: פחות כאלה | - |  |
| copy-action (P) | Copy | نسخ | העתקה | common | - | none: product word | ar: انسخ | - | Copies text. A document's copy mark is copy-mark. |
| linked-documents (P) | Linked documents | مستندات مرتبطة | מסמכים קשורים | common | - | none: product word |  | - | Approved with MUT-2132. The list on a document, a bill and an expense. |
| link-document (P) | Link a document | ربط مستند | קישור מסמך | common | - | none: product word |  | - | Action row and pane title. Verbal noun. |
| link-to (P) | Link to… | ربط بـ… | קישור ל… | common | - | none: product word |  | - | Action on a To review file. |
| unlink (P) | Unlink | إزالة الربط | הסרת הקישור | common | - | none: product word |  | - | Avoid «إلغاء الربط»: إلغاء is the cancelled-document word (ملغى). |
| unlinked (P) | Unlinked | أُزيل الربط | הקישור הוסר | common | - | none: product word |  | - | Toast after Unlink. |
| linked-state (P) | Linked | مرتبط | מקושר | common | - | none: product word |  | - | A file already linked to this target. |
| attach-as-receipt (P) | Attach as receipt | إرفاق كإيصال | צירוף כקבלה | common | - | none: product word |  | - | Filing; clears Needs receipt. Uses attach (إرفاق). |
| matches (P) | Matches | يطابق | תואם | common | - | none: product word |  | - | Picker group heading. |
| order (P) | Order | طلبية | הזמנה | common | - | none: product word |  | ar: أمر شراء | A buyer's order (purchase order). Avoid «أمر شراء» (formal, rare) and «طلب» (also request). |

## Navigation (MUT-2445)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| nav-unassigned | Unassigned | غير مصنّفة | לא משויכים | common | - | none: MUT-2445 | - | - | Files nobody recognised. A client with no manager keeps بلا مسؤول / ללא אחראי. Approved by Basel, 2026-12-24. |
| nav-money | Money | المال | כספים | common | - | none: MUT-2445 | - | - | A group in the sidebar. Approved by Basel, 2026-12-24. |
| nav-plan | Plan | التخطيط | תכנון | common | - | none: MUT-2445 | - | - | A group in the sidebar, never the subscription. Approved by Basel, 2026-12-24. |
| nav-business | Business | المصلحة | העסק | common | - | none: MUT-2445 | - | - | The page about the organization. Approved by Basel, 2026-12-24. |
| nav-all-places | All places | كل الصفحات | כל העמודים | common | - | none: MUT-2445 | - | - | The narrow screen's menu of pages. Approved by Basel, 2026-12-24. |

## Phone navigation (MUT-2509)

The phone's two bars, + menu and Business page. Approved by Basel, 2026-12-25 (inbox mut-2510-1224191323). The other places use their rows above (Home, Income, Expenses, Business, Money, Your year, You, Messages, Documents).

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| nav-goals | Goals | الأهداف | יעדים | common | - | none: MUT-2509 | - | - | You's first place on the bar. Approved by Basel, 2026-12-25 (inbox mut-2510-1224191323). |
| nav-events | Events | المناسبات | אירועים | common | - | none: MUT-2509 | - | - | You's place on the bar; the plural of event. Approved by Basel, 2026-12-25 (inbox mut-2510-1224191323). |
| waiting-news | News | المستجدات | עדכונים | common | - | none: MUT-2509 | - | - | The Waiting for you filter for what needs no answer. Approved by Basel, 2026-12-25 (inbox mut-2510-1224191323). |
| add-scan-receipt | Scan a receipt | تصوير إيصال | סריקת קבלה | common | - | none: MUT-2509 | - | - | On the + menu. Approved by Basel, 2026-12-25 (inbox mut-2510-1224191323). |
| add-record-by-hand | Record by hand | تسجيل يدوي | רישום ידני | common | - | none: MUT-2509 | - | - | On the + menu; holding + opens it. Approved by Basel, 2026-12-25 (inbox mut-2510-1224191323). |
| add-goal | Set aside for a goal | توفير لهدف | לחסוך ליעד | common | - | none: MUT-2509 | - | - | On You's + menu. Approved by Basel, 2026-12-25 (inbox mut-2510-1224191323). |
| business-books | Books | الدفاتر | ספרים | common | - | none: MUT-2509 | - | - | A row of the Business page. Books by month: الدفاتر حسب الشهر, ספרים לפי חודש. Approved by Basel, 2026-12-25 (inbox mut-2510-1224191323). |
| business-people | People | الأشخاص | אנשים | common | - | none: MUT-2509 | - | - | A row of the Business page. Approved by Basel, 2026-12-25 (inbox mut-2510-1224191323). |
| business-set-up | Set up | الإعداد | הגדרה | common | - | none: MUT-2509 | - | - | A group of the Business page. Approved by Basel, 2026-12-25 (inbox mut-2510-1224191323). |
| add-a-business | Add a business | إضافة مصلحة | הוספת עסק | common | - | none: MUT-2509 | - | - | In the switcher. The plural of business is مصالح, never الأعمال. Approved by Basel, 2026-12-25 (inbox mut-2510-1224191323). |

## Personal profiles (MUT-2031, ADR-644)

A personal profile keeps the words below, with the `business_terms` flag on or off. Every wording is one the portal's `en`/`ar`/`he` dictionaries (`src/hosted/i18n/{en,ar,he}.json`) ship today; nothing here is new. Not counted in the term count. `glossary.json` carries no rows for it, so the lint never reads these words as variants. Pinned by `src/hosted/pages/__tests__/PersonalUnchanged.test.tsx`. The business word for each row is the one named in its row above (S6b, S8).

| id | en | ar | he | dictionary key | business profile reads |
|---|---|---|---|---|---|
| owed | Owed | المستحق (kind chip: مستحق) | חוב פתוח | `hosted.invoices.tabs.owed`, `hosted.income.kindOwed` | To collect (to-collect) |
| owed-list | Owed | المستحق | חובות פתוחים | `hosted.deeper.receivables.label` | To collect |
| received | Received | المستلَم (kind chip: مستلَم) | התקבל | `hosted.invoices.tabs.received`, `hosted.income.kindReceived` | Collected |
| partly-received | Partly received | مستلَم جزئيًا | התקבל חלקית | `hosted.status.item.PARTIALLY_PAID` | Partly collected |
| settled | Settled | مسدّد | מסולק | `hosted.status.item.PAID`, `hosted.status.customer.SETTLED` | Collected |
| outstanding | Outstanding (a customer who owes) | عليه مستحقات | חוב פתוח | `hosted.status.customer.OUTSTANDING` | To collect |
| spent | Spent | المصروف | הוצאות (in a sentence: הוצא) | `hosted.reports.hero.spent` (Reports) | no change |
| add-income | + Add income | + إضافة دخل | + הוספת הכנסה | `hosted.income.add` | no change |

Rules for a personal profile: no document requirement, no document state, no VAT mode, no Bills, so no To pay / Paid / Partly paid and no "Without document". Money is totalled per currency (ADR-004), as everywhere.

**Resolved (Basel, 2026-12-18):** one Arabic spelling per word: مسدّد (shadda only) for settled/paid and مستلَم (fatha) for received, so the received amount stays distinct from the person receiving it (مستلِم). Every shipped string uses these.

## Expense categories: groups, templates and new entries (MUT-2136, ADR-648)

Server data (`server/src/expenses/presets.ts`, `category-groups.ts`, `templates.ts`): names the API sends in the viewer's language, not dictionary strings. Approved by Basel on the Review Desk (`text-MUT-2136`, 2026-12-18). Not counted in the term count; `glossary.json` carries no rows for them. The category word itself stays **تصنيف** (row `category`); the word Group/مجموعة belongs to expense groups (MUT-266), so group headers carry no noun.

| id | en | ar | he | note |
|---|---|---|---|---|
| employee-expenses | Employee Expenses | مصاريف الموظفين | הוצאות עובדים | Next to Salaries; work clothes and workers' meals go here. Never matched as Salaries. |
| salaries | Salaries | رواتب وأجور | שכר | Arabic was معاشات; the old wording still resolves (retired list). |
| group-workplace | Workplace | مكان العمل | מקום העבודה | |
| group-workers | Workers | الموظفون | עובדים | Plural of row `employee`. |
| group-vehicles | Vehicles & transport | المركبات والنقل | רכב והובלה | |
| group-tech | Tech | أجهزة وبرامج | טכנולוגיה | |
| group-fees | Fees & insurance | رسوم وتأمين | עמלות וביטוח | Was "Services & fees" before Services became a template. |
| group-marketing | Marketing | التسويق | שיווק | |
| group-wholesale | Wholesale | تجارة الجملة | סיטונאות | The Wholesale template's group. |
| group-services | Services | خدمات | שירותים | The Services template's group; Malafat firms' legal entries show here. |
| group-animals | Animals | المواشي | בעלי חיים | Farm template. |
| group-upkeep | Farm upkeep | صيانة المزرعة | אחזקת המשק | Farm template. |
| group-other | Other | أخرى | אחר | Always last. |
| template-general | General business & retail | تجارة عامة ومفرّق | עסק כללי וקמעונאות | "Start from" choice. |
| template-wholesale | Wholesale | تجارة الجملة | סיטונאות | |
| template-services | Services | خدمات | שירותים | Architects, lawyers, accountants, engineers. |
| template-farm | Farm & livestock | مزرعة ومواشي | חקלאות ובעלי חיים | Sheep (Basel, 2026-12-18). |

Template entries (wholesale, services, farm) are listed with their three names in `presets.ts` (`WHOLESALE_ENTRIES`, `SERVICES_ENTRIES`, `FARM_ENTRIES`), copied from the Review Desk file `state/review/mut-2136-categories-expense-form-copy.md`.

## Website and saved items (MUT-2005)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| price-list | Price list | قائمة الأسعار | מחירון | common | - | none: MUT-2217 | - | - | The page of saved items (name, price, currency, VAT). Draft until Basel approves. |
| end-of-month | End of month | آخر الشهر (جاري) | סוף החודש (שוטף) | common | - | Commercial term | - | ar: شوطف | A payment term counted from the last day of the invoice month: جاري+60 / End of month + 60 / שוטף+60. The Hebrew loanword never appears in Arabic or English (MUT-2020). Draft until Basel approves. |
| portal (P) | Portal | البوابة | פורטל | common | - | none: product word | - | - | The web app at app.mtb3a.com, beside the phone app. Hebrew added for the website home (MUT-2262). Draft until Basel approves. |
| two-step-sign-in (P) | Two-step sign-in | الدخول بخطوتين | אימות דו-שלבי | common | - | none: product word | - | - | The portal already ships this Hebrew. Used on the website home (MUT-2262). Draft until Basel approves. |
| create-account (P) | Create an account | إنشاء حساب | פתיחת חשבון | common | - | none: product word | - | - | The signup action. Hebrew follows the help centre (MUT-692). The portal still ships יצירת חשבון, which the copy sweep aligns. Website home (MUT-2262). Draft until Basel approves. |
| request-account (P) | Request an account | طلب حساب | בקשת חשבון | common | - | none: product word | - | - | Asks us for an offer when signup is closed. Hebrew follows the help centre (MUT-692). Website home (MUT-2262). Draft until Basel approves. |

## Collections (MUT-2321)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| collection-file | Collection file | ملف التحصيل | תיק גבייה | common | - | none: MUT-2321 | - | - | The bundle for one customer: agreement, proof, contact attempts, notice. Not «القضية»; «الملف» alone stays a matter, so always say ملف التحصيل. |
| reminder-steps | Reminder steps | خطوات التذكير | שלבי תזכורת | common | - | none: MUT-2321 | - | - | Four steps per customer. Reminder (P) is already تذكير / תזכורת. |
| reminder-friendly | Friendly reminder | تذكير ودّي | תזכורת ידידותית | common | - | none: MUT-2321 | - | - | Step 1. |
| reminder-firm | Firm reminder | تذكير حازم | תזכורת נחרצת | common | - | none: MUT-2321 | - | - | Step 2. Hebrew word needs a native check (alt: תקיפה). |
| reminder-final | Final reminder | تذكير أخير | תזכורת אחרונה | common | - | none: MUT-2321 | - | - | Step 3. Replaces the draft «Final notice / إنذار أخير»: «إنذار» is kept for pre-legal only. |
| pre-legal-notice | Pre-legal notice | إنذار قبل إجراء قانوني | התראה לפני הליכים | common | - | none: MUT-2321 | - | - | Step 4, the formal notice. Formal term: lawyer confirms the Arabic and Hebrew wording (Tax-Authority-style source rule: copy, not coin). |
| contact-log | Contact log | سجلّ التواصل | יומן פניות | common | - | none: MUT-2321 | - | - | List of what the business did to reach the customer. |
| contact-attempt | Contact attempt | محاولة تواصل | ניסיון פנייה | common | - | none: MUT-2321 | - | - | One entry: call, meeting, registered letter, or a sent step. Plural محاولات التواصل. |
| registered-letter | Registered letter | بريد مسجّل | דואר רשום | common | - | none: MUT-2321 | - | - | Postal receipt is إيصال البريد المسجّل / אישור דואר רשום. |
| chasing | Chasing | المطالبات | מעקב גבייה | common | - | none: MUT-2321 | - | - | Tab name (layout B only). Not المتابعة: that is the product's name. |
| promised-to-pay | Promised to pay | وعد بالدفع | הבטחה לשלם | common | - | none: MUT-2321 | - | - | Contact outcome. |
| disputes-amount | Disputes the amount | اعتراض على المبلغ | חולק על הסכום | common | - | none: MUT-2321 | - | - | Pause reason. |
| payment-plan-instalments | Payment plan | دفع بالتقسيط | הסדר תשלומים | common | - | none: MUT-2321 | - | - | Pause reason; «خطة» stays out per the plan-word rule. |

## Budget (MUT-1513)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| budget | Budget | الموازنة | תקציב | common | - | none: MUT-1513 | - | - | What a profile plans for a financial year. Basel 2026-12-19: never «الميزانية» (balance sheet), never Plan (the subscription). |
| budget-line | Line | بند | סעיף | common | - | none: MUT-1513 | - | - | One planned amount on a budget. Draft until Basel approves. |
| budget-draft | Draft | مسودة | טיוטה | common | - | none: MUT-1513 | - | - | A budget no owner approved yet. Draft until Basel approves. |
| not-budgeted | Not budgeted | خارج الموازنة | מחוץ לתקציב | common | - | none: MUT-1513 | - | - | Spent or received with no line that month. Draft until Basel approves. |
| every-month | Every month | كل شهر | כל חודש | common | - | none: MUT-1513 | - | - | Budget group: an amount in each month. Draft until Basel approves. |
| not-every-month | Not every month | ليس كل شهر | לא כל חודש | common | - | none: MUT-1513 | - | - | Budget group: amounts in some months only. Draft until Basel approves. |
| between-your-profiles | Between your profiles | بين ملفاتك | בין הפרופילים שלך | common | - | none: MUT-1513 | - | - | Money planned from one of a person’s profiles to another; no verb, «تحويل» means conversion or a bank transfer. Draft until Basel approves. |
| financial-year | Financial year | السنة المالية | שנת הכספים | common | - | none: MUT-1513 | - | - | Twelve months from the profile’s start month. Draft until Basel approves. |
| over-budget | Over by {amount} | تجاوز {amount} | חריגה של {amount} | common | - | none: MUT-1513 | - | - | Shown only when a line is over. Draft until Basel approves. |

## You and goals (MUT-2445)

| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |
|---|---|---|---|---|---|---|---|---|---|
| you-place | You | أنت | אני | common | - | none: MUT-2445 | - | - | The person's own place in the app: goals, money, year. Not a profile. The profile is Personal until each surface moves. Approved by Basel, 2026-12-24. |
| savings-goal | Goal | هدف | יעד | common | - | none: MUT-2445 | - | - | Something a person saves for. Approved by Basel, 2026-12-24. |
| set-aside | Set aside | توفير | לחסוך | common | - | none: MUT-2445 | - | - | Put money toward a goal. Never spending. Not «تخصيص»: that is the allocation number. Approved by Basel, 2026-12-24. |
| pay-yourself | Pay yourself | سحب شخصي | משיכה פרטית | common | - | none: MUT-2445 | - | - | Money an owner takes from the business. Never an expense. Approved by Basel, 2026-12-24. |
| your-year | Your year | سنتك | השנה שלי | common | - | none: MUT-2445 | - | - | The next 12 months and the income that covers them. Approved by Basel, 2026-12-24. Hebrew is השנה שלי (was השנה שלך), approved by Basel, 2026-12-25 (inbox mut-2510-1224191323). |
| safety-cushion | Safety cushion | مبلغ للطوارئ | כרית ביטחון | common | - | none: MUT-2445 | - | - | A goal kind: money kept for the unexpected. Approved by Basel, 2026-12-24. |
| money-in | Money in | الوارد | כסף שנכנס | common | - | none: MUT-2622 | - | - | You's word; a business keeps Income. Approved by Basel, 2026-12-26. |
| money-from | From | من | ממי | common | - | none: MUT-2622 | - | - | Who the money came from. Text, never a customer. Approved by Basel, 2026-12-26. |
| salary-in | Salary | راتب | משכורת | common | - | none: MUT-2622 | - | - | Money in. The salary a business pays stays שכר. Approved by Basel, 2026-12-26. |
| from-my-business | From my business | من مصلحتي | מהעסק שלי | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
| rent-in | Rent | إيجار | שכר דירה | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
| pension-benefits | Pension or benefits | تقاعد أو مخصّصات | פנסיה או קצבה | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
| investments-in | Investments | استثمارات | השקעות | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
| gift-in | Gift | هدية | מתנה | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
| money-other | Other | غير ذلك | אחר | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
| add-salary | Add salary | إضافة راتب | הוספת משכורת | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
| employer | Employer | جهة العمل | מעסיק | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
| payday | Payday | يوم الراتب | יום המשכורת | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
| day-of-month | Day of the month | اليوم من كل شهر | היום בחודש | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
| last-day-of-month | Last day of the month | آخر يوم في الشهر | היום האחרון בחודש | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
| repeats-monthly | Repeats every month | يتكرر كل شهر | חוזר כל חודש | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
| tenant-property | Tenant or property | المستأجر أو العقار | שוכר או נכס | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
| received-answer | Received | وصل | התקבל | common | - | none: MUT-2622 | - | - | The monthly answer. Approved by Basel, 2026-12-26. |
| not-received | Not received | لم يصل | לא התקבל | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
| coming-months | For the coming months too | للأشهر القادمة أيضًا | גם לחודשים הבאים | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
| in-statement | In the statement | في كشف الحساب | בדף החשבון | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
| money-kind | Kind | النوع | סוג | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
| no-kind | No kind | بلا نوع | ללא סוג | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
| add-kind | Add a kind | إضافة نوع | הוספת סוג | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
| expected-money | Expected | المتوقّع | צפוי | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
| no-money-yet | No money in yet | لا يوجد وارد بعد | עדיין לא נכנס כסף | common | - | none: MUT-2622 | - | - | Approved by Basel, 2026-12-26. |
