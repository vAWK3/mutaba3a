# Accountant message starters (MUT-979)

Source of truth: `server/src/accountant-messages/starters.json`. The server seeds the Ready-made tab from it (MUT-980); an accountant can use one as it is or copy it into their own templates. Checked by `scripts/__tests__/starters.test.ts`.

Variables: `{{clientName}}` `{{businessName}}` `{{accountantName}}` `{{officeName}}` `{{vatPeriod}}` `{{vatDueDate}}`. Months come from the variable (Levantine), never typed. No amounts, no links.

Status: **draft, waiting for Basel's sign-off** (release gate for `ACCOUNTANT_MESSAGES`, not for the build).

## Copy deck

| key | ar | en | he |
|---|---|---|---|
| receipts | مرحبا {{clientName}}، أرسل لي فواتير ومصاريف فترة {{vatPeriod}} من التطبيق، حتى {{vatDueDate}}. | Hi {{clientName}}, please send me the receipts for {{vatPeriod}} in the app by {{vatDueDate}}. | שלום {{clientName}}, נא לשלוח לי את הקבלות וההוצאות של {{vatPeriod}} באפליקציה עד {{vatDueDate}}. |
| vatDue | تذكير: موعد تقديم تقرير ضريبة القيمة المضافة لفترة {{vatPeriod}} هو {{vatDueDate}}. | Reminder: the VAT report for {{vatPeriod}} is due on {{vatDueDate}}. | תזכורת: הדיווח למע״מ לתקופה {{vatPeriod}} יוגש עד {{vatDueDate}}. |
| missingDocs | مرحبا {{clientName}}، تنقصني بعض المستندات لـ{{businessName}}. افتح التطبيق وأرسلها لي. | Hi {{clientName}}, I'm missing a few documents for {{businessName}}. Please send them in the app. | שלום {{clientName}}, חסרים לי כמה מסמכים עבור {{businessName}}. נא לשלוח אותם באפליקציה. |
| officeClosed | {{officeName}} مغلق يوم …. نعود في اليوم التالي. | {{officeName}} is closed on …. We're back the next day. | {{officeName}} סגור ב…. נחזור למחרת. |
| newRule | تغيير جديد في قواعد الضريبة قد يخصّك. سأشرحه لك في لقائنا القادم. | A new tax rule may affect you. I'll go over it at our next meeting. | יש שינוי חדש בכללי המס שעשוי לחול עליך. אסביר אותו בפגישה הבאה. |
| holiday | كل عام وأنتم بخير، من {{accountantName}}. | Happy holidays from {{accountantName}}. | חג שמח מ{{accountantName}}. |

Notes for sign-off:

* `officeClosed`: there is no date variable by design. The accountant types the date where the `…` is. In the Meta version the date is a free-text variable (`manualVariables: ["closureDate"]`) the accountant fills at send time, and the body opens with "Notice:" because Meta refuses a body that starts with a variable.
* Hebrew is written gender-neutral (infinitive "נא לשלוח", no gendered address), per ADR-376 D15. It was written natively, not translated word for word; please read it.
* English "Happy holidays" is generic on purpose; the Arabic greeting is the common seasonal phrase, not tied to one holiday.

## Meta utility versions

Each starter has a `meta` block: `category: UTILITY`, bodies with positional `{{1}}…` in the order of `variables`, and one sample value per variable per language (Meta requires samples at submission). Meta limits: body ≤ 1024 characters, no variable at the start or end of the body, no two variables side by side, no newline-only variables. The tests pin these.

| starter | positional variables | why UTILITY |
|---|---|---|
| receipts | 1 clientName, 2 vatPeriod, 3 vatDueDate | A request tied to the client's own VAT filing obligation and its due date. |
| vatDue | 1 vatPeriod, 2 vatDueDate | A reminder of a statutory deadline on the client's own account. |
| missingDocs | 1 clientName, 2 businessName | A request about the client's own pending paperwork. |
| officeClosed | 1 officeName, 2 closureDate (typed) | A service notice about when the client can reach the office, tied to their ongoing account. |
| newRule | none | An update about a rule that changes the client's tax obligations. |
| holiday | 1 accountantName | Seasonal greeting. Meta may classify a greeting as MARKETING. Submit as UTILITY first and accept re-categorisation; do not rely on it. |

Utility is Meta's category for transactional messages tied to an existing relationship and a specific account or obligation. Meta can re-categorise a template on review (or later) and bills it at the new category's rate; the accountant sees that in their own account. Category rules and Arabic/Hebrew support are being confirmed in MUT-986.

Languages are submitted as separate templates per language code (`ar`, `en`, `he`), named `<key>_<lang>`.
