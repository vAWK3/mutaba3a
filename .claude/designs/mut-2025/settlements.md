# MUT-2025 planner settlements (2026-12-14, draft for Basel's glossary approval)

The rule Basel wrote in the epic: document names are the Tax Authority's own names, exactly; state labels are official but common words; formal accounting terms only on accountant surfaces; the document and the payment state are two facts. Each settlement below applies that rule. All of it is a draft until Basel approves the glossary (MUT-2026). Sources: `research.md` (uniform-file spec v1.31 Appendix 1, Kol Zchut he/ar), `code-survey.md`, the housekeeper inventory (Confluence 41975809), and `~/Work/tools/epic-ops/state/research/MUT-2025-official-names.md` once it lands (it wins where it cites a newer or more official source).

## S1 Code 300 (pro-forma / payment request)
- Official: **חשבונית עסקה** (uniform file 300 "חשבונית/חשבונית עסקה"; VAT law and Kol Zchut "חשבונית עסקה"). Kol Zchut Arabic: **فاتورة صفقة**. English: **Transaction invoice**.
- Shipped: דרישת תשלום / طلب دفع / Payment request. The epic's "חשבון עסקה / حساب صفقة" is vendor usage (Morning), not the law's name.
- Settlement: the document's name is חשבונית עסקה / فاتورة صفقة / Transaction invoice on every surface; the printed notice under it stays "not a tax invoice" (אינה חשבונית מס / ليست فاتورة ضريبية / Not a tax invoice). "Payment request", דרישת תשלום, طلب دفع, חשבון עסקה, فاتورة أولية/مبدئية, حساب صفقة go to "avoid". The Confluence glossary's old worry (it reads as a tax invoice) is answered by the notice line, which the law already requires.
- Risk: renames a shipped document type on the portal, phone, PDFs and help pages. Code keeps `PAYMENT_REQUEST` (internal name, never shown).

## S2 Code 320 slash form
- Official: **חשבונית מס / קבלה** (uniform file; Kol Zchut "חשבונית מס/קבלה"); Kol Zchut Arabic **فاتورة ضريبة/إيصال**; gov.il Arabic service titles use ضريبية.
- Settlement: he **חשבונית מס/קבלה** (slash, no spaces, as Kol Zchut); ar **فاتورة ضريبية/إيصال**; en **Tax invoice/receipt**. This reverses the he-glossary rule (MUT-683) that ruled the slash out: the glossary and lint change together. One document, so never "فاتورة ضريبية وإيصال" (reads as two documents) and never "Invoice-receipt".

## S3 Code 330 credit note
- Official he: **חשבונית מס זיכוי** (uniform file 330). No official Arabic found; market **إشعار دائن**.
- Settlement: he חשבונית מס זיכוי; ar **إشعار دائن** always in full (bare إشعار means notification); en **Credit note**. Avoid חשבונית זיכוי (vendor), bare זיכוי as a document name (it stays the verb/amount "credit"), إشعار alone.

## S4 Tax invoice 305, receipt 400
- he חשבונית מס, ar **فاتورة ضريبية** (gov.il), en Tax invoice. Bare فاتورة / חשבונית / Invoice only where the type is already on screen (a column of tax invoices), never as a type name.
- he קבלה, ar إيصال, en Receipt (the document). وصل, سند قبض avoided.

## S5 Quote
- No official name (not in the uniform file). Market: הצעת מחיר / عرض سعر / Quote, as MUT-1975 uses. Settlement: keep. Not a tax document. Its own statuses are MUT-1975's (Open, Partly converted, Converted, Expired, Cancelled). The epic's "Proposed" is not used as a word: it collides with fee proposals (`proposed` in summaries) and MUT-1975 doesn't need it. A quote's amount is simply never in To collect.

## S6 مستحق meaning both Owed and Due; the income state pair
- Settlement, business profiles: the amount state is **To collect / Collected**: ar **للتحصيل / محصَّل**, he **לגבייה / התקבל**, en **To collect / Collected**. Partly: ar **محصَّل جزئيًا**, he **התקבל חלקית**, en **Partly collected**.
- مستحق leaves state labels entirely; it stays only inside the date label **تاريخ الاستحقاق** (Due date, he לתשלום עד on documents). "Due" as a state (status.item.DUE) becomes للتحصيل / לגבייה / To collect.
- Retired for business profiles: Owed / المستحق / חוב פתוח, Received / المستلَم (all five spellings) as a state, Settled / مسدّد / מסולק, Outstanding, Unpaid (income side), Paid in full, Money in as a state. Personal profiles keep today's words (MUT-2031).
- Overdue: ar **متأخر**, he **באיחור**, en **Overdue** (one form; تأخّر الدفع retired). Shown only when it is the case (status-only-when-wrong).

## S7 Not yet documented
- Two places, already shipped (MUT-1650), one wording each: **To issue** (ar للإصدار, he להפקה; phone להנפקה retired) and **Without document** (ar بلا مستند, he ללא מסמך; دون مستند, אין מסמך, "No document" retired).

## S8 Expenses
- Supplier side states: **To pay / Paid / Partly paid**: ar **للدفع / مدفوع / مدفوع جزئيًا**, he **לתשלום / שולם / שולם חלקית**, en **To pay / Paid / Partly paid**. Bills keep the Bill model (ADR-480, every business profile). "Unpaid" / غير مدفوعة / לא שולמה retired.
- A supplier's documents use the same official names as S1-S4. Purchase-side uniform names (700 חשבונית מס רכש) are accountant-only.
- Scanned file before its kind is known: **document** (ar مستند, he מסמך). "Receipt" is the payment proof. "Needs receipt" and "Without receipt" (Basel's MUT-1650 names) stay: they ask for payment proof (receipt, tax invoice/receipt, card slip). *Question inside the glossary approval.*
- VAT on expenses: owner register **Deductible VAT** (ar **ضريبة قابلة للخصم**, he **מע״מ לקיזוז**); counted only from a tax invoice or tax invoice/receipt (VAT law: input VAT needs a tax invoice). Accountant register **Input VAT** (ar ضريبة المدخلات, he מע״מ תשומות).

## S9 Accountant register (desk, ledger, accountant PDFs only)
- Receivables ذمم مدينة / חייבים; Payables ذمم دائنة / זכאים; Output VAT ضريبة المخرجات / מע״מ עסקאות; Input VAT ضريبة المدخلات / מע״מ תשומות; Debit/Credit مدين/دائن / חובה/זכות. The he-glossary rule that rules out חייבים becomes surface-scoped (allowed on accountant surfaces, ruled out elsewhere).

## S10 VAT entry on an Owed (MUT-2028)
- **VAT included** (ar شامل الضريبة, he כולל מע״מ) / **Plus VAT** (ar + الضريبة → «غير شامل الضريبة», he לפני מע״מ / + מע״מ). One wording per language chosen in the glossary. Hidden for עוסק פטור (no VAT on any document; Kol Zchut).

## S11 Rules kept from memory
- زبون = a business's customer, عميل = an accountant's client; Hebrew לקוח for both. «برنامج الاشتراك», never «باقة». «الملف» is the profile; مشروع / Project / פרויקט for projects. Common Arabic words only. Levantine month names, Latin digits. 24-hour times. MTB3A / متابعة / מתאבעה names (ADR-173, ADR-459).

## What changes for in-flight work
- MUT-1975 (quotes, mini-crm-a0): its words match S5 (عرض سعر / הצעת מחיר / Quote). Its conversion targets name the payment request: under S1 they read **فاتورة صفقة / חשבונית עסקה / Transaction invoice**, and its "Invoice-receipt" reads **Tax invoice/receipt** (S2). Pending Basel.
- MUT-1647 (AI reads, mini-crm-a0): it says "receipt" for any scan; under S8 a scan whose kind is unknown is a "document" (مستند / מסמך). Pending Basel.
