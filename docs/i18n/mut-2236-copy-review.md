# MUT-2236 copy for review (DRAFT)

Copy exactly as drafted in the decision sheet D8 (`docs/designs/mut-2236-2237-decisions.md`, plan branch `plan/mut-2236-2237-wireframes`). **DRAFT until Basel or a native reviewer approves on the Review Desk.** Glossary: «للمراجعة» / To review / לבדיקה and «تأكيد» / Confirm / אישור are existing rows; `npm run i18n:glossary` reports nothing for these strings. `{app}` is "Claude", kept Latin inside `<bdi>` (portal) or an LTR isolate (phone).

## Portal (`src/hosted/i18n/{ar,en,he}.json`)

| Key | ar | en | he |
|---|---|---|---|
| `hosted.review.agent.group` | مصاريف من {app} | Expenses from {app} | הוצאות מ-{app} |
| `hosted.review.agent.confirm` | تأكيد | Confirm | אישור |
| `hosted.review.agent.confirmAll` | تأكيد الكل | Confirm all | אישור הכול |
| `hosted.review.agent.deleteAsk` | حذف هذا المصروف؟ | Delete this expense? | למחוק את ההוצאה? |
| `hosted.review.agent.confirmed` (plural) | zero/other {count} مصروف مؤكد · one مصروف واحد مؤكد · two مصروفان مؤكدان · few {count} مصاريف مؤكدة · many {count} مصروفًا مؤكدًا | one 1 expense confirmed · other {count} expenses confirmed | one הוצאה אחת אושרה · two שתי הוצאות אושרו · other {count} הוצאות אושרו |

Kept (approved, reused): `common.delete` (حذف / Delete / מחיקה), `common.cancel`, `hosted.review.refused`, `hosted.review.failed`, `hosted.home.showAll`.

Not used (Basel's amendment, 2026-12-19): no row mark: neither «مسجّلة» nor a per-row «أضافها Claude» chip in the group (the drawer's existing «أضافها Claude» chip stays after Confirm). The zero form of the Arabic plural is the "other" form (the toast never shows zero).

## Phone (mutaba3a-flutter `lib/presentation/l10n/app_{ar,en,he}.arb`, branch `feature/mut-2236-review-a`)

`reviewAgentGroup(app)`, `reviewAgentConfirm`, `reviewAgentConfirmAll`, `reviewAgentDeleteAsk`, `reviewAgentConfirmed(count)`: the same strings as above. Delete and Cancel reuse the phone's `delete` and `cancel`.
