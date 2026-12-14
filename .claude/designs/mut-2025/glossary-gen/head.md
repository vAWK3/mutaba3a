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
8. **Personal profiles are out of scope (MUT-2031)** and keep today's words. Rows marked **(P)** are shared with personal profiles and apply there too.
9. **Slash only in an official document name (Basel, 2026-12-14: "for slash, approve it only for official document names").** A `/` between words is allowed only inside a term marked `officialDocumentName` in `glossary.json`, written as the Tax Authority writes it (today one term: חשבונית מס/קבלה, فاتورة ضريبية/إيصال, Tax invoice/receipt). Nowhere else in ar/he/en: no «مدين/دائن», no "Paid/Collected", no list written with slashes. The generator asserts it; the lint enforces it (MUT-2026).
10. **Arabic source tier** (column "ar source"; second research pass 2026-12-14): **T1** Tax Authority / gov.il, **T2** Kol Zchut, **T3** Jordan official (ISTD, JoFotara, Jordanian law), **T4** common usage. The Arabic was picked in that order. ⚠ marks gov.il wording seen only in a title or search extract: it needs a gov.il browser check before the glossary is final.
11. **Drift guard.** A new string uses a row's word or adds a row here first, in the same change. Today `npm run i18n:glossary` checks the Hebrew ruled-out words and the زبون/عميل split; once Basel approves, the lint reads `glossary.json` (every `avoid` per language, the `accountant` scope by key prefix) and the vocabulary tests pin the state words on portal and phone.

## Arabic still unconfirmed (after the second research pass, 2026-12-14)

- **Needs a gov.il browser check** (seen only in a title or search extract): فاتورة ضريبية (tax invoice), فاتورة ضريبية/إيصال (code 320; Kol Zchut only, gov.il unconfirmed), رقم التخصيص, فاتورة المزود (gov.il's supplier-invoice wording; the glossary keeps فاتورة مورّد so one supplier word runs through the app), ضريبة الصفقات, ضريبة المدخلات, قبل ضريبة القيمة المضافة, تقرير دوري, فترة التقرير, نموذج 106. URLs: the research file's "For Basel's browser" list.
- **No Israeli Arabic source at all:** إشعار دائن (credit note; Jordan's JoFotara word, narrower there: returns only; here it means any reduction of a tax invoice).
- **Kol Zchut only, literal:** شهادة إرسال (delivery note).
- **Common usage only (T4), no official text:** عرض سعر, للتحصيل / محصَّل, للدفع / مدفوع, متأخر, شامل الضريبة, ذمم مدينة / ذمم دائنة, مدين / دائن. Israeli Arabic forums and accountants' sites gave no evidence either way: needs manual sampling.
- **Ltd in Israeli Arabic:** «شركة ذات مسؤولية محدودة» (Jordan) vs «محدودة الضمان»: unconfirmed.

## Term count

| Section | Terms |
|---|---|
{{COUNTS}}
| **Total** | **{{TOTAL}}** |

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
| S6d | Overdue: تأخّر الدفع vs متأخر; he איחור vs באיחור | **متأخر / באיחור / Overdue** | Most-used form; shown only when it is the case. |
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
| G12 | Brand in Hebrew: מתאבעה (ADR-459) found 0 times; MTB3A ships | **מתאבעה** | Basel's decision (ADR-459); the sweep brings it in. |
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
2. **Quotes: "Issued from quote" instead of "Convert".** تحويل / המרה already mean currency conversion and bank transfer, and the vocabulary test bans تحويل/המרה on currency-exchange keys. *Recommended:* action **Issue from quote / إصدار من عرض السعر / הפקה מהצעת המחיר**, states **Partly issued / صدر جزئيًا / הופקה חלקית** and **Issued / صدر / הופקה**. This changes MUT-1975's Convert, Converted and Partly converted.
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

- **MUT-1975 (quotes):** Quote / عرض سعر / הצעת מחיר, Valid until, Expired, Not a tax document match. Differs: its conversion targets read **Transaction invoice / فاتورة صفقة / חשבונית עסקה** (S1) and **Tax invoice/receipt** (S2); Convert / Converted / Partly converted → Question 2; «ليس مستنداً ضريبياً» → «ليس مستندًا ضريبيًا» (one tanween spelling); «منتهي» kept (shipped «منتهٍ» retires).
- **MUT-1647 (AI reads):** its new strings already say مستند / מסמך (askHome). Differs: the existing agreement title «قراءة الإيصالات بالذكاء الاصطناعي؟ / Read receipts with AI? / לקרוא קבלות עם AI?» (Question 3), and "From the receipt — check it" (a document of unknown kind). Its «قراءات بالذكاء الاصطناعي» and «AI» in Hebrew match the ai-read row.

## Terms

Columns: register `common` (owner screens) or `accountant` (desk, ledger, exports). **(P)** = shared with personal profiles. "replaces" = variants shipping today (from the inventories and string files); "avoid" = never used.
{{TABLE}}
