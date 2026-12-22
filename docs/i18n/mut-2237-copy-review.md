# MUT-2237: consent page copy for review

Draft, 2026-12-19. Nothing here is approved: Arabic, English and Hebrew wait for Basel or a native reviewer (Review Desk). The wording is exactly the decisions sheet's D8 (`docs/designs/mut-2236-2237-decisions.md`), built on `feature/mut-2237-consent-b` (wireframe B, picked by Basel in the orchestrator chat on 2026-12-19, relayed by the orchestrator).

Shown on `/connect/approve` (`src/hosted/pages/connect/ConsentPage.tsx`). `npm run i18n:glossary` reports nothing for these keys.

## New keys (`hosted.consent.*`)

| Key | ar | en | he | Status |
|---|---|---|---|---|
| access | الصلاحية | Access | הרשאה | DRAFT |
| choice.read | يقرأ فقط | Can read | קריאה בלבד | same text as approved `connect.scopeRead` |
| choice.readLine | يرى ملفاتك وزبائنك وفئاتك ومورّديك ومصاريفك | Sees your profiles, customers, categories, suppliers and expenses | רואה את הפרופילים, הלקוחות, הקטגוריות, הספקים וההוצאות | DRAFT |
| choice.write | يقرأ ويضيف | Can read and add | קריאה והוספה | same text as approved `connect.scopeWrite` |
| choice.writeLine | يضيف مصاريف للمراجعة | Adds expenses to review | מוסיף הוצאות לבדיקה | DRAFT |
| unverified.title | تطبيق غير موثّق | Unverified app | אפליקציה שלא אומתה | same text as approved `connect.trust.UNVERIFIED` |
| unverified.line | لم نتحقق من هذا التطبيق. | We couldn’t verify this app. | לא הצלחנו לאמת את האפליקציה. | DRAFT |
| unverified.returnsTo | يعيدك إلى {host} | Sends you back to {host} | מחזירה אל {host} | DRAFT |
| unverified.ask | هل بدأت هذا الربط بنفسك؟ | Did you start this connection? | האם החיבור הזה התחיל ביוזמתך? | DRAFT |
| unverified.no | لا، إلغاء | No, cancel | לא, ביטול | DRAFT |
| unverified.yes | نعم، التالي | Yes, next | כן, הבא | DRAFT |

`{host}` is the address the app returns to, kept in Latin and isolated inside the sentence.

## Removed keys

| Key | Why |
|---|---|
| `hosted.consent.trust.UNVERIFIED` | The long explainer gives way to `unverified.line` + `unverified.returnsTo` and the step's question. |
| `hosted.consent.scope.read` | Replaced by `choice.readLine`; «عملائك» becomes «زبائنك» (glossary: زبون is the business's customer). |
| `hosted.consent.scope.write` | Replaced by `choice.writeLine`; the old line said writes wait for approval in the chat, which the server does not enforce. |

## Not built from D8

`unverified.tick` (A, C), `write.switch` (C) and `write.unverifiedReadOnly` (C) belong to the wireframes not picked.
