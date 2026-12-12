# Arabic pass: empty states (2026-12-12)

Applied on Basel's word. Approved by Basel on 2026-12-12 (the applied changes only). Method: `arabic-copy-pass`, rules below, affected tests.

## Rule

An empty state is a sentence, never a bare «لا + noun» (لا زبائن بعد).

- Feminine noun or non-human plural: «لا توجد …» (لا توجد دفعات بعد، لا توجد مستندات على هذا الملف بعد).
- Masculine or human noun: «لا يوجد …» (لا يوجد زبائن على هذا الملف بعد، لا يوجد بريد بعد).
- A missing attribute on a chip or row: «بلا …» (بلا هاتف، بلا إيصال).
- Where the person is clearly the actor and no one else sees the screen, speak to them (accountant desk: «لم تضف عملاء بعد»; accountant messages: «لم يرسل محاسبك رسائل بعد»).
- Kept as they are: «لا شيء …» (لا شيء للمراجعة، لا شيء مستحق) and verb forms (لا يمكن…، لا يشمل…، ليس الآن).
- Reminder copy stays impersonal: «لم تسجّل» is on the tone ban list (`reminderCopy.test.ts`), so the quiet-period title is «لا توجد مصروفات منذ {since}».

## Applied

| Surface | Changed | Where |
|---|---|---|
| Portal | 100 strings | `src/hosted/i18n/ar.json` (clients, payments, documents, expenses, receipts, bills, invoices, ledger, messages, client books, reports, operator console, zero-count labels) |
| IL uniform-file report | 1 | `server/src/jurisdictions/il/uniform-file/report.ts` |
| Phone app | 53 strings | `app_ar.arb` incl. ICU zero forms; `app_localizations_ar.dart` regenerated |

New Arabic empty states follow the rule from now on.
