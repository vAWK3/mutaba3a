# MUT-2337 · Marketing emails when adding a client (draft)

**Status:** DRAFT, not approved. Approve with the wireframe pick (Epic Inbox, MUT-2337).

Passes: `arabic-copy-pass` UI row, checker clean on the switch label (2026-12-22). The second-model pass was not run (no second model on this Mac). Arabic and Hebrew need a native review.

| where | ar | en | he |
|---|---|---|---|
| Switch, Add client and the client's drawer (A, C) or under the code (B) | وافق العميل على الرسائل التسويقية بالبريد الإلكتروني | Client agreed to marketing emails | התקבלה הסכמת הלקוח לדוא״ל שיווקי |
| Box on the client's setup page (C only) | أوافق على استلام رسائل تسويقية بالبريد الإلكتروني | I agree to receive marketing emails | הסכמה לקבלת דוא״ל שיווקי |
| Beside that box (C only) | اختياري | optional | אופציונלי |

If the shipped sign-up box (MUT-2317/2319) already has a string with this meaning, C reuses that key.

1. The label states what happened (the client agreed), so nobody turns it on as a setting of their own.
2. عميل / Client / לקוח is the glossary's word for an accountant's client.
3. No helper sentence. Everything else on these screens is an existing string.
