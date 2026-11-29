# MUT-277 · Claude Design prompt

Design the MTB3A portal's **Edit expense** drawer with an editable currency, Arabic first (RTL), with an English (LTR) variant. Show it at desktop width (drawer 380px over the Expenses list) and at phone width (360px, drawer full screen).

Use the MTB3A portal design system (DESIGN.md: drawer header, form-label, Select, Button primary/secondary/danger, form-error, toast). Amounts in the mono family, left-to-right inside RTL.

Fields, top to bottom: Amount + Currency on one row (Currency a compact select: USD, ILS, EUR, JOD), Date, Title, Vendor, Category, Client, Matter, Notes, Receipts. Footer: Delete (start), Cancel + Save (end).

Five frames:
1. Edit opens: 86.40, ILS.
2. Currency changed to USD; the amount stays 86.40.
3. JOD amount 12.345 switched to USD, Save pressed: the Amount field shows its error «أدخل مبلغاً صالحاً» / "Enter a valid amount". No rounding.
4. Save refused because the expense changed elsewhere: toast «تغيّر هذا المصروف في مكان آخر — يُعرض الآن أحدث إصدار», drawer stays open with the latest values.
5. Saved: the drawer closes and the row shows 86.40 USD with the Saved flash.

Copy rule: no new text, no hints or explanations. Only the labels, values and the two existing messages above.

No new illustrations or icons are needed.
