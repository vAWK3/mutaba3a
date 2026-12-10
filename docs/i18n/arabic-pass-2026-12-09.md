# Arabic pass: guides, help, phone app, stores (2026-12-09)

Applied on Basel's word, after the landing pass (`landing-ar-pass-2026-12-09.md`). Method: `arabic-copy-pass`, one edit-only agent per surface, my verification and tests. Approved by Basel on 2026-12-09 "for now" (the applied changes only); a native review is still welcome. Held items and open decisions below stay open.

## Applied

| Surface | Read | Changed | Where |
|---|---|---|---|
| Guides (15 + 1 draft) | 117 strings | 2 | `src/content/guides/share-a-bank-text.json`: quoted «تخطَّ» and the no-amount message now equal the app's labels |
| Help pages (13) | 164 | 4 | allocation-number-not-issued (فواصل → شرطات, matches EN "dashes"), what-is-an-allocation-number (active → passive, matches EN), which-document-when (تلقائي → افتراضي, matches EN "default"), log-expense-from-bank-text (quote equals the app message) |
| Phone app `app_ar.arb` | 3,097 | 69 | em dashes, straight quotes, Arabic-Indic digits, يتم/تم + مصدر, انقر → اضغط in hints, إطفاء → إيقاف, dialect → MSA in support and voice strings, ملفات → Malafat, tanween spelling |
| iOS and Play listings | 10 files | 3 | iOS subtitle: «عملاؤك» → «فواتيرك» (English says invoices); both descriptions: «عميل/العملاء» → «زبون/الزبائن» for a business's customer (MUT-1433); all fields within store limits |

Phone: `app_localizations_ar.dart` regenerated; `assets/guides/guides.json` rebuilt from the guides (`npm run guides:phone`, sha256 e0034878…, 2 lines); test and QA-feature literals updated (`rhythm_sheet`, `invoice_copies_row`, `issued_documents_screen`, `receipt_email` tests; `receipts_review_arabic_scenario`, `support_rtl_small_test`, `qa/features/ios/reminders.yaml`). Affected Flutter tests pass; website content and landing tests pass.

## Held back (meaning unclear, needs Basel or a native reviewer)

- `booksCheckActR3`, `booksCheckToastR3`: agent proposed «وافق وأدرِج» → «اعتمِد». Confirm R3 is an approval, not a filing step.
- `invoiceInboxSummary`: «تُخطّيت» → «تُركت» proposed.
- Not changed, English/Arabic mismatches: `settleClientOutcomeSkipped` (EN "Skipped", AR «غير محدد»), `settleClientOutcomeNotReached` («لا يصله المبلغ» unclear), `accountWaysGroup` («طرق التسجيل» ambiguous: log in or log entries).

## Open decisions

1. **زبون / عميل is already a rule (MUT-1433):** زبون = a business's customer, عميل = an accountant's client (and Malafat's). The passes keep it. An Arabic glossary file and lint still do not exist (Hebrew has them). iOS keywords still carry «عملاء» for search; ASO call.
2. **Official terms** to verify against the Tax Authority's Arabic pages: سلطة الضرائب، مشتغل (مرخّص/معفى)، رقم مشتغل، the VAT rate names, رقم التخصيص, إشعار دائن. The 5,000 ₪ rule wording in `allocation-number-when-required` ("above" vs "reaches") is open in `EDITOR-NOTES.md`.
3. `credit-note` help lead adds «ويُعرف أيضًا بإشعار الائتمان», which is in neither the English nor the portal. Keep or drop.
4. `connect-claude` guide lead: «Claude الخاص بك» (word for word); shorter option «يستطيع Claude قراءة سجلاتك…».
5. Names: «متابعة» vs "MTB3A" in the Arabic store name and body; confirm plan names مستقل / تجاري / مؤسسة equal the in-app names; ملفات تجارية (`pilotStarterBusinesses`) vs أنشطة تجارية (`takeoverPlanLimit`).
6. Tanwin spelling mixed (جداً / جدًا) outside the strings touched; ض.ق.م vs الضريبة in books check; voice phrases (`voicePhrase*`) are spoken text, check against the recogniser.
7. QA: the changed strings appear in recorded flows under `qa/runs/` (old text). Specs and features follow the new text; re-record only if release QA needs those videos fresh (reminders rhythm sheet, receipts review Arabic, support RTL small).

## Not in this pass

Terms of use (dated versions), partner terms and the privacy policy: published legal versions change by a new dated version, and `feature/mut-732-publish-legal` is editing them. Unbuilt help drafts in `content/help/ar` (not shown to users). Hebrew and English.
