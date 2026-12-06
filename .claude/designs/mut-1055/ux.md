# MUT-1055 Books check: UX, IA and flows

ux-architect (epic-ops, lane app-2, for the MUT-1055 planner). First pass 2026-12-02; refined after Basel's pick 2026-12-04.
**Status:** Basel picked **A · The report** and the name **فحص الدفاتر / Books check / בדיקת הספרים** (inbox, 2026-12-02). This document describes A only, refined by the `/apple-design` pass (§9). **One new pick:** the receipt-review flags (MUT-1053/1054/1095), three alternatives in §13 and `wireframes-review.html`.
Wireframes: `wireframes.html` (A only; عربي/English/עברית, Arabic first; light/dark; portal 1280×800 + phone 390×844 side by side; main flow and 9 states clickable) and `wireframes-review.html` (receipt review + library flags, A/B/C).
Art: Claude Design MUT-1058 delivered (`~/Work/tools/epic-ops/state/claude-design/MUT-1055-books-check/results/`): D2 empty, D3 first run, D4 icon and the D5 settled still are copied inline into both wireframe pages (colours resolve to the page tokens); D5's run motion is the runtime of ANIMATION-SPEC §9 and shows as its still; D1 is landing/store only.
Inputs: `shape.md`, `research.md`, `plan.md`, the brain as merged (`server/src/routes/books-check.ts`, `checks` in `server/src/routes/receipts.ts`), the MUT-1067 precedent, the Hebrew glossary (`docs/i18n/he-glossary.md`), memory in both repos, MUT-1053/1054/1095 ticket text.

Settled and not reopened here: rules R1–R7, EXACT vs SUGGESTED, Fix all = one action with one Undo, dismiss sticks until the data's fingerprint changes, batch ≥3 triggers a run, Starter/trial see counts only, views never compute matches, no money totals on home.

---

## 1. Information architecture

### Objects and names

| Object | ar | en | he | Notes |
|---|---|---|---|---|
| The feature (picked 2026-12-02) | فحص الدفاتر | Books check | בדיקת הספרים | Nav item, page title, phone screen title. |
| A run | فحص | check | בדיקה | Shown only as its time: «آخر فحص 2 كانون الأول · 14:32». |
| A finding | (no noun in UI) | (no noun) | (no noun) | Rows say what is wrong and the fix; the word "finding" never appears. Counts use «للتصحيح / to fix / לתיקון». |
| Exact | تامة | Exact | מדויקת | Chip, mint. Only these go into Fix all. |
| Suggested | محتملة | Possible | אפשרית | Chip, butter. One at a time. "Suggested" is the engineering word; people see "Possible" (Xero/Dext word, research §8). |
| Kind (group) R1+R6 | نسخ مكررة | Copies and doubles | כפילויות | First group: doubles overstate costs and VAT. |
| Kind R5+R2 | إيصالات لمصاريف مسجّلة | Receipts for recorded expenses | קבלות להוצאות קיימות | |
| Kind R3 | إيصال بلا مصروف | Receipt with no expense | קבלה ללא הוצאה | Research: «إيصال ناقص» reads "defective"; avoided. |
| Kind R4 | مصروف بلا إيصال | Expense with no receipt | הוצאה ללא קבלה | |
| Kind R7 | بيانات للتصحيح | Details to fix | פרטים לתיקון | |
| Cause (per row, a label, not a sentence) | الملف نفسه · الرقم نفسه · بالتحويل المسجّل · بسعر صرف تقديري · المبلغ والتاريخ نفسهما · المبلغ 153.00 ← 153.03 · بلا فئة | Same file · Same number · By recorded conversion · By estimated rate · Same amount and date · Amount 153.00 → 153.03 · No category | אותו קובץ · אותו מספר · לפי ההמרה שנרשמה · לפי שער משוער · אותו סכום ואותו תאריך · סכום … ← … · ללא קטגוריה | Expensify lesson: name the cause. It is data, so it is not an explainer. |
| Dismissed list | المتجاهَلة | Dismissed | הוסתרו | At the bottom, with Restore (Password Checkup). |
| Plan words | برنامج الاشتراك | plan | מסלול | Glossary ADR-379; never «خطة/باقة/תוכנית». |
| Profile | الملف | profile | פרופיל | «الملف» = profile; matter label rule untouched. |

### Where it lives (A)

- **Portal nav:** a new item **«فحص الدفاتر»** right after «الإيصالات» (Home, Owed, Clients, Expenses, Receipts, **Books check**, Client books, You). It shows the "need you" count when >0 and nothing at 0. Route: `/p/:id/check`. Starter sees the item; it opens the teaser.
- **Portal home:** the existing **Needs you** line (MUT-657, counts only, each part hides at zero) gains one part: «11 للتصحيح» → `/p/:id/check`. A count, never an amount.
- **Phone:** `/capture/receipts/check`, pushed from the Receipts screen (`/capture/receipts`, reached by the hub). No new hub direction: the hub's left edge stays "nothing for now" (MUT-230 D7). On Receipts, a single strip under the title, «11 للتصحيح ›», hidden at 0.
- **iPad:** the phone route in the iPad split (MUT-966): groups list on the leading pane, the pair + actions in the detail pane, which is the portal's two-column layout. No separate design.
- **Client books (accountant):** `/accountant/clients/:id/check` → same page under the breadcrumb «دفاتر العملاء › نال للبرمجيات ›».

### Entry points (ranked by how often they fire)

1. **Batch banner** (Starts where they already are): after a batch of ≥3 uploads finishes reading, on the portal Receipts page and the phone Receipts screen, «17 مطابقة · 11 تحتاج إليك  [اعرض]». It replaces the old "N to review" toast for that batch. It goes away when opened or when the report is at zero. Phone scan batch and share sheet (MUT-257) land on Receipts, so they get the same banner.
2. **Receipt review and the receipts library** (MUT-1053/1054/1095): the receipt's `checks` show on its card/row and in its review. Three alternatives for how, with a recommendation, in §13 and `wireframes-review.html` (a new pick for Basel).
3. **Nav item / Receipts strip** (before the accountant).
4. **Home Needs-you count.**
5. Later, not v1: MUT-601 "things waiting" reminder, MUT-971 month close (reads `/v1/books-check/counts?month=`), MUT-1067 emailed batches use entry 1.

### Who sees what

| Person | Sees |
|---|---|
| Owner / bookkeeper on Solo, Business, Firm | Everything. |
| Starter (free) or trial | Nav item + Receipts strip + banner with counts; the page shows counts per kind and «اطّلع على برامج الاشتراك». The server never sends details. |
| Firm SUBMITTER | Nothing: no nav item, no banner, no strip, no flags in review. The run is profile-wide and a submitter sees only own expenses. Route returns 403 → redirect to Receipts. |
| Accountant with a grant on a paid client profile | The client's report in Client books; can apply and dismiss (Q3, recommended; *pending Basel*). Each fix is logged with the accountant's name in the audit trail, as other grant writes are. On a Starter client: the counts teaser without See plans (the client pays, not the accountant). |
| Read-only profile (cancelled plan) | The last report, read-only, actions hidden. |

---

## 2. Journey

**First time (Basel, 2 Dec, at the desk).** He drops 22 AWS/Netlify PDFs onto Receipts on the portal. Reading takes a minute; the To review cards fill in. When reading ends the banner arrives: «17 مطابقة · 11 تحتاج إليك». He clicks it. The report opens on Books check with the run time, the counts, and «صحّح التامة · 17». He opens "+11 more" once, sees the AWS pairs side by side with "By recorded conversion", and clicks Fix all. Toast «صُحّحت 17 · تراجع». Then 11 rows, worst first: one possible double (AWS 5 تشرين الثاني typed twice) → «احذف الزائد», keeping the one with the receipt; 3 possible AWS matches by estimated rate → file each; the new AWS receipt with no expense → Approve; 4 expenses with no receipt (2 AWS, Bezeq, Paz) → he leaves them for later; 153.00 vs 153.03 → «اعتمد 153.03»; Partner with no category → choose «اتصالات». The nav count drops as he goes.

**After a phone scan batch.** Five till slips scanned in a row on the phone. On Receipts the banner shows «3 مطابقة · 2 تحتاج إليك». Tap → the report screen with «صحّح التامة · 3» pinned at the bottom (thumb reach). Two taps and done. If he was mid-capture he can ignore it; the strip stays on Receipts.

**Before the accountant (the 4th of the month).** From Home's Needs you «6 للتصحيح» or the nav. The page opens on the last run (no wait); «افحص مجددًا» reruns in under 3 s. Expenses with no receipt are now the main group; «أضف إيصالًا» opens the file picker and files straight onto that expense.

**The 100th time.** Mostly the banner after a month-end download, Fix all, and one or two possible matches. Dismissals stay dismissed so the list stays short. A run with nothing new shows the "Nothing to fix" state with the run time.

**Phone / portal / iPad.** Same report on all three, same counts from the server. A fix on one device appears on the others on their next fetch; an action taken on stale data is refused (flow 3.12).

---

## 3. Flows and edges

### 3.1 Batch → report → apply one → Fix all → Undo → dismiss (main flow)
1. Batch of ≥3 finishes reading → server run → banner on Receipts (portal + phone) with exact/need counts.
2. Tap banner → report. Portal: groups list (left) + detail pane (right) showing the first needs-you row; phone: groups list, Fix all pinned at the bottom.
3. Click a row → the detail pane (portal) / a sheet (phone) shows the two sides, the chip, the cause, the fix, and Dismiss / Not a match.
4. Apply one → row leaves the list, counts update, toast «أُرفق بالمصروف · تراجع». Nothing asks "are you sure".
5. «صحّح التامة · 17» → all exact rows leave at once; toast «صُحّحت 17 · تراجع». One Undo restores all 17.
6. Dismiss / Not a match → row moves to «المتجاهَلة» at the bottom, toast with Undo; Restore there at any time.

### 3.2 First run (paid, never run)
A profile that never had a batch: the page shows D3 + «افحص الدفاتر» title + «افحص الآن». After the run: report or empty. No onboarding tour.

### 3.3 Nothing to fix
D2 + «لا شيء للتصحيح» + «آخر فحص 2 كانون الأول · 14:32» + «افحص مجددًا». Dismissed list stays below if not empty. Nav count hides; banner never appears for a batch whose run found nothing new (Calm: quiet success).

### 3.4 Running
D5 motion slot + «جارٍ الفحص…» + skeleton groups. If the last report exists, the page shows it with a small spinner beside the run time instead (no wipe). Runs are debounced per profile; a second click is ignored while running.

### 3.5 Error
«تعذّر الفحص.» + «حاول مجددًا». The last good report, if any, stays visible underneath with its run time.

### 3.6 Offline
Phone: last report from cache, readable; every action and Fix all disabled; strip «أنت غير متصل.». Nothing queues: a fix offline would act on stale data (unlike capture, where queuing is right). Portal: the same strip.

### 3.7 Starter / trial (teaser)
«28 للتصحيح» + chip «في برامج الاشتراك المدفوعة» + «اطّلع على برامج الاشتراك», and the count per kind. No rows, no fix. Banner on Starter: counts only, opens the teaser. Counts are honest (the upgrade is evidence, research §10.7). Events: `books_check_teaser_seen`, `books_check_upgrade_clicked`.

### 3.8 Firm SUBMITTER
Nothing anywhere (see §1). Receipt review and the library show no flag (`checks` is absent for a submitter).

### 3.9 Accountant on a client profile
Client books › نال للبرمجيات › فحص الدفاتر. Same page. If the client is on Starter: counts, no See plans.

### 3.10 Second device
Phone and portal open the same server run. If the phone applies a fix, the portal's row stays until its next fetch (on focus); applying it there returns "already done" → the row leaves silently with no error (idempotent).

### 3.11 Undo
- One fix: Undo in the toast (6 s, same as MUT-627) and nowhere else.
- Fix all: one Undo for the whole set. If some items changed since, the server undoes what it can and the toast says «تم التراجع عن 16 من 17 · 1 تغيّر منذ الفحص». The one left stays applied and visible in its record.
- Dismiss: Undo in the toast, or Restore in the dismissed list at any time.
- A deleted copy (R1/R6) uses the server's stored inverse, not the bin.

### 3.12 Data changed since the run (apply refuses)
Apply returns 409 → the row shows «تغيّر منذ الفحص» and its button becomes «افحص مجددًا». No modal. In the wireframe: the "Changed since check" state (AWS m14).

### 3.13 Dismiss memory
A dismissed finding comes back only if its data fingerprint changes (amount, date, vendor, file). Nothing tells the person why it came back; it is a new row.

### 3.14 Bill-posted expenses (MUT-298)
Never offered a PATCH fix; R7 on them shows no button, only Dismiss.

---

## 4. State inventory

### Portal · Books check page
| State | Shows |
|---|---|
| first | D3, title, «افحص الآن» |
| running | D5, «جارٍ الفحص…», skeleton; or last report + spinner beside the run time |
| report | header (title, run time, «افحص مجددًا»), summary strip (exact chip, need chip, Fix all), groups (needs-you rows first, exact rows collapsed after 3 with "+N"), detail pane, dismissed list |
| report, row selected | row highlighted (lavender); pane shows the pair, chip, cause, actions |
| after apply / Fix all / dismiss / undo | toast with Undo; counts and nav count update |
| changed | row chip «تغيّر منذ الفحص», button «افحص مجددًا» |
| empty | D2, «لا شيء للتصحيح», run time, «افحص مجددًا», dismissed list |
| error | «تعذّر الفحص.», «حاول مجددًا» |
| offline | strip, all actions disabled |
| starter | counts per kind, paid-only chip, See plans |
| accountant | breadcrumb, same states |
| partial undo | toast «تم التراجع عن 16 من 17 · 1 تغيّر منذ الفحص» |

### Portal · Receipts page
banner (after a batch, counts) · normal. Card flags and the review page: §13.

### Portal · Home
Needs you gains «N للتصحيح» (hidden at 0; Starter shows it too).

### Phone · Receipts screen
banner (after a batch) · strip «N للتصحيح ›» (hidden at 0) · normal.

### Phone · Books check screen
Same set as the portal page minus the detail pane: rows open a sheet (pair stacked vertically, primary + Dismiss full width). Fix all pinned in the foot. Back returns to Receipts.

### Phone · Receipt review sheet, receipts tab
§13.

---

## 5. Decisions (principle → research example)

1. **Fix all takes only exact findings, in one action with one Undo** — Fewest decisions + Undo instead of "are you sure?" (§3); Xero complaints about invisible confidence, Apple Photos Merge trust loss (research §10.5–6).
2. **Show both sides before the tap, with the cause as a label** — Says only what's needed, but enough to trust; Apple Photos "show which copy survives", Expensify "name the cause".
3. **Severity order: doubles → matches → unfiled → missing receipt → details** — Calm (loud only for real problems); Password Checkup's compromised → reused → weak.
4. **Dismissed list with Restore** — Agency/forgiveness; Password Checkup "Dismissed warnings".
5. **Batch banner on Receipts, not a push** — Starts where they already are; Calm (no badge for its own sake). Ramp's Friday nudge is MUT-601's job later.
6. **Nav count = need-you only, never money** — No totals on home (memory); counts are fine.
7. **Exact rows collapsed after 3 ("+N")** — Progressive disclosure; a 22-PDF batch shouldn't bury the 11 that need a person.
8. **Offline: read-only, no queued fixes** — Survives interruptions, but honestly; a queued fix would hit changed data (Risk 2).
9. **Changed since → inline, offer Check again** — Fewest decisions; QBO "silent wrong match" complaint.
10. **R6 keeps the expense with the receipt** — Nothing to set up (infer the survivor); Expensify "Delete one" of two card charges.
11. **R4 "Add receipt" files straight onto that expense** — Starts where they already are; iCount follow-up area.
12. **Starter sees honest counts** — No self-declaration; research §10.7 (avoid Expensify's full gate).
13. **Accountant acts on a paid client's report** — follows existing grant scopes (Q3, *pending Basel*).
14. **No new hub gesture on the phone** — MUT-230 D7 is closed; Receipts is already a hub destination.
15. **Arabic first: RTL arrows («153.00 ← 153.03»), Levantine months, Latin digits, amounts LTR-isolated** — Arabic first (memory: Levantine months, ar default).
16. **No explainer lines anywhere** — the page has a title, a time, counts, labels and buttons only (memory: minimal copy, no explainer hints).

---

## 6. Copy deck

Keys match the wireframe's `T` object. Arabic MSA, Hebrew formal and gender-neutral (glossary lint), English plain. `{n}` counts, `{d}` Levantine date + time.

| Key | ar | en | he |
|---|---|---|---|
| title | فحص الدفاتر | Books check | בדיקת הספרים |
| checked | آخر فحص {d} | Checked {d} | נבדק {d} |
| again | افحص مجددًا | Check again | בדיקה חוזרת |
| now | افحص الآن | Check now | בדיקה עכשיו |
| exactN | {n} تامة | {n} exact | {n} התאמות מדויקות |
| needN | {n} تحتاج إليك | {n} need you | {n} לטיפול |
| fixAll | صحّح التامة · {n} | Fix {n} exact | תיקון המדויקות · {n} |
| exact / possible | تامة / محتملة | Exact / Possible | מדויקת / אפשרית |
| g.copy | نسخ مكررة | Copies and doubles | כפילויות |
| g.match | إيصالات لمصاريف مسجّلة | Receipts for recorded expenses | קבלות להוצאות קיימות |
| g.unfiled | إيصال بلا مصروف | Receipt with no expense | קבלה ללא הוצאה |
| g.noreceipt | مصروف بلا إيصال | Expense with no receipt | הוצאה ללא קבלה |
| g.detail | بيانات للتصحيح | Details to fix | פרטים לתיקון |
| cause.R1 | الملف نفسه | Same file | אותו קובץ |
| cause.R2 | الرقم نفسه · {no} | Same number · {no} | אותו מספר · {no} |
| cause.R5x | بالتحويل المسجّل | By recorded conversion | לפי ההמרה שנרשמה |
| cause.R5s | بسعر صرف تقديري | By estimated rate | לפי שער משוער |
| cause.R6 | المبلغ والتاريخ نفسهما | Same amount and date | אותו סכום ואותו תאריך |
| cause.R7a | المبلغ {a} ← {b} | Amount {a} → {b} | סכום {a} ← {b} |
| cause.R7c | بلا فئة | No category | ללא קטגוריה |
| cause.R7v (vendor) | بلا مورّد | No vendor | ללא ספק |
| cause.R7vat | ض.ق.م في الإيصال فقط | VAT on receipt only | מע״מ בקבלה בלבד |
| cause.R3 / R4 | لا مصروف مطابق / لا إيصال | No matching expense / No receipt | אין הוצאה תואמת / אין קבלה |
| act.R1 | احذف النسخة | Delete copy | מחיקת העותק |
| act.R2 | سجّلهما مصروفًا واحدًا | Record as one expense | רישום כהוצאה אחת |
| act.R3 | وافق وأدرِج | Approve | אישור |
| act.R4 | أضف إيصالًا | Add receipt | הוספת קבלה |
| act.R5 | أرفِقه بالمصروف | File onto expense | צירוף להוצאה |
| act.R6 | احذف الزائد | Delete the extra one | מחיקת הכפולה |
| act.R7a | اعتمد {b} | Use {b} | עדכון ל־{b} |
| act.R7c / R7v | اختر فئة / اختر المورّد | Choose category / Choose vendor | בחירת קטגוריה / בחירת ספק |
| act.R7vat | أضف ض.ق.م | Add VAT | הוספת מע״מ |
| dismiss | تجاهل | Dismiss | התעלמות |
| notMatch | ليست مطابقة | Not a match | אין התאמה |
| undo | تراجع | Undo | ביטול פעולה |
| toast.R1…R7 | حُذفت النسخة · سُجّلا مصروفًا واحدًا · أُدرج · أُرفق الإيصال · أُرفق بالمصروف · حُذف الزائد · صُحّح | Copy deleted · Recorded as one expense · Approved · Receipt added · Filed · Extra one deleted · Updated | העותק נמחק · נרשם כהוצאה אחת · אושר · הקבלה צורפה · צורפה להוצאה · הכפולה נמחקה · עודכן |
| toast.all | صُحّحت {n} | {n} fixed | {n} תוקנו |
| toast.undone / dismissed | تم التراجع / تم التجاهل | Undone / Dismissed | הפעולה בוטלה / הוסתר |
| toast.undoPart | تم التراجع عن {a} من {b} · {c} تغيّر منذ الفحص | Undid {a} of {b} · {c} changed since the check | בוטלו {a} מתוך {b} · {c} השתנו מאז הבדיקה |
| changed | تغيّر منذ الفحص | Changed since the check | השתנה מאז הבדיקה |
| running | جارٍ الفحص… | Checking… | הבדיקה מתבצעת… |
| failed / retry | تعذّر الفحص. / حاول مجددًا | Couldn’t check. / Try again | הבדיקה נכשלה. / ניסיון חוזר |
| offline | أنت غير متصل. | You’re offline. | אין חיבור לאינטרנט. |
| nothing | لا شيء للتصحيح | Nothing to fix | אין מה לתקן |
| dismissedH / restore | المتجاهَلة · {n} / استعِد | Dismissed · {n} / Restore | הוסתרו · {n} / שחזור |
| more | {n} أخرى | {n} more | עוד {n} |
| toFix | {n} للتصحيح | {n} to fix | {n} לתיקון |
| paidOnly / seePlans | في برامج الاشتراك المدفوعة / اطّلع على برامج الاشتراك | On paid plans / See plans | במסלולים בתשלום / צפייה במסלולים |
| banner | {m} مطابقة · {n} تحتاج إليك | {m} matched · {n} need you | {m} הותאמו · {n} לטיפול |
| view | اعرض | View | צפייה |
| sides | الإيصال · المصروف · النسخة · الأصل · الفاتورة | Receipt · Expense · Copy · Original · Invoice | קבלה · הוצאה · עותק · מקור · חשבונית |
| progress | {i} من {n} | {i} of {n} | {i} מתוך {n} |
| VoiceOver: row | {vendor}، {amount}، {date}، {exact/possible}، {cause} | same order | same order |

Banner `{m}` = the batch's exact count; `{n}` = needs-you count of the whole profile after that run.

### New keys (review flags)

For §13 (MUT-1053/1054/1095). Keys used only by alternatives that weren't recommended are marked. Reused from the table above: exact/possible, cause.R1/R2/R5x/R5s, act.R1/R2/R5, dismiss, notMatch, undo, toast.R1/R2/R5/R3, changed, again, offline, paidOnly, seePlans, progress (C's pager «1 من 3»), sides. Portal review strings that already exist (`hosted.receipts.review.*`: approve «وافق وأدرِج», onExpense «مُدرج في هذا المصروف») and phone ones (`receiptReviewAdd`, `receiptReviewAttachLink`) stay as they are.

| Key | ar | en | he | Used by |
|---|---|---|---|---|
| q.R5 | هل هو هذا المصروف؟ | Is it this expense? | האם זו ההוצאה? | C |
| q.R1 | رُفع هذا الملف من قبل | This file was uploaded before | הקובץ הזה כבר הועלה | C |
| q.R2 | مستندان للدفعة نفسها | Two documents, one payment | שני מסמכים, תשלום אחד | C (A: phone sheet title) |
| yes | نعم، أرفِقه | Yes, file onto it | כן, צירוף להוצאה | C |
| no | لا، مصروف جديد | No, new expense | לא, הוצאה חדשה | C |
| matchLine | {vendor} · {amount} · {date}؟ | {vendor} · {amount} · {date}? | {vendor} · {amount} · {date}? | C (after No), B |
| showMatch / hide | اعرض المطابقة / إخفاء | Show match / Hide | הצגת ההתאמה / הסתרה | C (after No), B |
| openOriginal | افتح الأصل | Open original | פתיחת המקור | A, B, C |
| filedOn | مُدرج في | Filed on | נרשמה בהוצאה | A, C (label over the original's expense) |
| cause.same | المبلغ نفسه | Same amount | אותו סכום | all (candidate `amountMatch: exact`) |
| cause.close | المبلغ قريب | Close amount | סכום קרוב | all (`amountMatch: slip`) |
| lib.R5x / lib.R5s | مطابقة تامة / مطابقة محتملة | Exact match / Possible match | התאמה מדויקת / התאמה אפשרית | all (card/row chip) |
| lib.R1 | نسخة | Copy | עותק | all |
| lib.R2 | الدفعة نفسها | Same payment | אותו תשלום | all |
| starter.R5 | وُجد مصروف مطابق | Matching expense found | נמצאה הוצאה תואמת | all (counts-only `checks`) |
| starter.R1 | ملف مكرر | Duplicate file | קובץ כפול | all |
| starter.R2 | مستند آخر للدفعة نفسها | Another document for this payment | מסמך נוסף לאותו תשלום | all |
| flag.R1 | رُفع من قبل | Already uploaded | הועלה כבר | A, B (ticket wording) |
| flag.R2 | الدفعة نفسها مع {file} | Same payment as {file} | אותו תשלום כמו {file} | A, B (ticket wording) |
| otherMatches | مطابقات أخرى · {n} | Other matches · {n} | התאמות נוספות · {n} | A, B |
| newExpense | مصروف جديد | New expense | הוצאה חדשה | A |
| warnExact | يطابق مصروفًا مسجّلًا | Matches a recorded expense | תואמת להוצאה קיימת | A, B |
| addAnyway | أضفه مصروفًا جديدًا | Add as new expense | הוספה כהוצאה חדשה | A, B |
| VoiceOver: card | {file}، {status}، {lib flag} | same order | same order | all |
| VoiceOver: pager | المطابقة {i} من {n} | Match {i} of {n} | התאמה {i} מתוך {n} | C |

`{amount}` LTR-isolated, Latin digits; `{date}` Levantine month in Arabic. A label like «مطابقة تامة» is data (the kind), not an explainer.

---

## 7. Name (picked)

**فحص الدفاتر / Books check / בדיקת הספרים** (Basel, 2026-12-02). Promise line for landing/store (MUT-1064): «كل إيصال على مصروفه، ولا شيء مرتين.» / "Every receipt on its expense, nothing twice." / «כל קבלה על ההוצאה שלה, שום דבר פעמיים.» "Accountant-ready" stays available as a landing headline under the name. No «تدقيق», «مصالحة», ביקורת.

## 8. Alternatives

A · The report was picked. B (in the receipts) and C (one at a time) were not picked; their wireframes are gone from `wireframes.html` (git history has them). Two of their ideas live on inside A: one decision per phone sheet with buttons in thumb reach (C, see §10.1) and flags on receipts themselves (B, see §13).

## 9. `/apple-design` pass on A

Each finding names the principle (apple-design skill section) and what changes. "Build note" = the plan/tickets get it, the look Basel picked doesn't change.

| # | Principle | Finding | Change |
|---|---|---|---|
| 1 | Response (§1), feedback on press | Buttons scale on press; report rows and banner don't react until release. | Build note: rows, banner and cards show their pressed state on pointer-down / touch-down. |
| 2 | Feedback: completion (§16) | An applied row vanishes and the list jumps under the finger. | Build note: the row collapses in place on the MMotion toggle spring (critically damped, ~350 ms), counts update in the same frame, then the toast. |
| 3 | Spatial consistency (§7) | Undo must put things back where they were. | Build note: Undo re-expands the row at its old group and index; Fix all's Undo restores all 17 in place and keeps the "+N more" fold as it was. |
| 4 | Spatial consistency (§7) | Phone sheet rises from the bottom; it must leave the same way. Portal detail pane doesn't move, so it shouldn't slide. | Build note: sheet drag-to-dismiss tracks 1:1 and dismisses down; portal pane swaps content with a 200 ms cross-fade. |
| 5 | Interruptibility (§3) | Toast and sheet must never block the next tap. | Build note: a tap on another row while the sheet closes re-targets it; the toast never covers Fix all (phone: it sits above the pinned foot). |
| 6 | Springs: no overshoot without momentum (§4) | Banner and toast enter on their own, no gesture behind them. | Build note: critically damped only; the `--overshoot` token is never used for banner/toast/rows. |
| 7 | Multimodal: causality, harmony, utility (§13) | Haptics everywhere would train people to ignore them. | Build note: success haptic on a single apply and on Fix all only, on the frame the row starts collapsing; none on dismiss, open, rerun; no sound. The moments-designer has the final say. |
| 8 | Reduced motion (§14) | Slides, collapse, D5 run motion. | Already in the page CSS (200 ms fades). Rows disappear with a fade, D5 shows the delivered `books-check-run-still(-rtl).svg`, the spinner stops and «جارٍ الفحص…» stays. |
| 9 | Flexibility: thumb reach (§16) | Phone Fix all is pinned at the bottom; the sheet's primary is at its bottom; «افحص مجددًا» is top-right. | Keep: rerun is rare. Sheet also closes by swipe down, not only ✕. |
| 10 | Feedback: status (§16) | A rerun must not wipe what the person is reading. | Keep (last report + spinner beside the run time). Fix all and apply are disabled while a run is going (they would act on a report about to go stale). |
| 11 | Flexibility: Dynamic Type (§15, §16) | The portal row's two-sides grid breaks at large text; the phone sheet can overflow. | Build note: pair sides stack at ≥ 200% text or < 900 px; phone sheet goes full height at the largest sizes (like the review sheet's 6A). |
| 12 | Agency: forgiveness (§16) | A 6 s Undo toast is short for VoiceOver or a reader who looked away. | Build note: the toast timer pauses while it is hovered, focused or read by VoiceOver. |
| 13 | Wayfinding (§16) | Phone: after a fix in the sheet the person lands back on a list that just changed under them. | **Alters the pick**: §10.1. |
| 14 | Simplicity / Restraint (§16) | Nav count animating on every change is noise. | Build note: the count changes without motion; it hides at 0. |
| 15 | Craft (§16) | Placeholders vs delivered art. | Done: D2/D3/D4/D5-still are the delivered SVGs in both pages; colours come from tokens, so dark mode works without -dark files. |

## 10. Refinement changes that alter the pick

These change something Basel saw. They go back to him once; meanwhile the plan builds on the recommendation (RULES §3/§10), except where noted.

1. **Phone sheet moves on after a fix.** In the picked A, applying a fix closes the sheet and returns to the list. Refined: the sheet shows the next needs-you finding in place («2 من 11» under the title) and closes after the last one; ✕ or swipe down returns to the list at that row. Why: one decision per sheet, no list jumping under the finger (C's best part, which A was meant to carry). Recommended: yes. The wireframe still shows the picked behaviour.
2. **Receipt review is now a pick of its own.** The first pass sketched one direction for receipt review (pair block above the fields, fix primary, Approve second). That is now alternative A of three in §13, and the recommendation is C · One question. MUT-1053/1054/1095 wait on this pick for their view work.

Nothing else Basel saw changes: nav item, banner, report layout, Fix all, Dismissed list, teaser and every state stay as picked.

## 11. Rule check (memory)

- No totals on home: Home gets a count only. Rows and review show single-record amounts (detail, not home). ✔
- Minimal copy / no explainers: no sentence in the UI; causes and kinds are labels; C's question is the action's label. ✔
- No self-declaration: nothing asks the person about themselves; R6 survivor is inferred. ✔
- Arabic first, MSA, formal Hebrew, Levantine months, Latin digits: ✔ (Hebrew avoids gendered verbs: «צירוף», «הוספה», «האם זו ההוצאה?»).
- Plan limits as data: Starter shows counts and the kind, no hard-coded limits. ✔
- Firm = any business: nothing law-specific. ✔
- Nav change (new item) was part of Basel's pick. ✔

## 12. QA scenarios (A, the report)

Portal `qa/features/portal/books-check.yaml`, phone `qa/features/ios/receipts.yaml` (feature: books check):
1. Upload 22 seeded PDFs → banner «17 مطابقة · 11 تحتاج إليك» → open → counts match.
2. Fix all exact → 17 rows gone, toast → Undo → 17 back in place.
3. File one possible AWS match → row gone → Undo → back at the same place.
4. Not a match on one → in Dismissed → Restore → back.
5. Edit the matched expense in another tab → apply → «تغيّر منذ الفحص» → Check again.
6. Starter profile → counts + See plans, no rows (API returns no details).
7. Firm SUBMITTER → no nav item, route redirects.
8. Phone offline → actions disabled, last report visible.
9. Nothing left → empty state (D2) with run time.
10. Phone sheet: apply → the sheet shows the next finding (if §10.1 is accepted) → ✕ → list at that row.
11. Reduce Motion on → rows fade, D5 still shows, no spinner rotation.

---

## 13. Receipt review flags (MUT-1053/1054/1095): alternatives

**Where:** portal review page `/p/:id/expenses/receipts/:rid` (`ReceiptReview.tsx`: preview | form, Approve «وافق وأدرِج» then the next receipt, DR4) and the library grid (`ReceiptsGallery.tsx`, `ReceiptCard.tsx`); phone receipt viewer + review sheet (`receipt_review_sheet.dart`, MUT-537 checklist, «أضف مصروف ₪…» with «أو أرفقه بمصروف موجود»), the review desk (`review_desk.dart`, «4 / 22») and shared-receipt review (`shared_receipt_review_screen.dart`, «1 of N»), and the receipts tab rows. All read `checks` on the receipt (GET `/v1/receipts/{id}` and the library list); they never match.

**What a receipt can carry:** R5 EXACT (one candidate), R5 SUGGESTED (1–3 candidates, ranked), R1 copy, R2 pair. R3/R4/R6/R7 add nothing to review (R3 is "to review" already; R4/R6/R7 are expense-side and live in the report).

Wireframes: `wireframes-review.html` (A/B/C; ar default RTL/en/he; light/dark; portal 1280 + phone 390 side by side; 13 states: exact, possible, 3 possible, copy, pair, no flag, library, Starter, submitter, offline, changed since, Approve on exact, after filing + Undo). Seed: نال للبرمجيات, AWS $29.99 ↔ ₪111.52 by recorded conversion, AWS $71.40 ↔ ₪265.20 by estimated rate, Bezeq ₪119.90 with three candidates, AWS «(1).pdf» copy of a filed invoice, Netlify invoice + receipt UESWCH-00020.

| | Thesis | Best at | Costs | Learns from |
|---|---|---|---|---|
| **A · Pair first** | A pair block (the report's detail component) sits above the fields; its fix is the primary button; Approve drops to «مصروف جديد». | Trust: both sides and the cause before the tap; one component across report and review. | Taller review; the fields stay on screen though filing onto an expense needs none; the phone sheet grows over the image. Approve on exact needs a separate inline warning. | Apple Photos Duplicates; QBO Match column. |
| **B · Flag line** | One slim line names the likely expense with a one-tap fix and «اعرض المطابقة»; Approve stays primary and warns inline on exact. | Calm, least change: review looks as today; nothing in the way when the receipt really is new. | The risky tap stays the big one; protection rests on a warning that fires only on exact, so a possible match is easy to miss. | Dext amber circle; Gmail one-line hint; Expensify violation line. |
| **C · One question** (recommended) | A flagged receipt opens on one question, «هل هو هذا المصروف؟», with the expense card. Yes files it; No opens today's form. 2–3 candidates page side to side; copies and pairs ask theirs the same way. | Fewest decisions: a matched receipt needs no fields; asking first is the warning, so Approve never has to interrupt; Yes/No in thumb reach. | A second mode for review; a wrong possible match costs one tap (No); candidates 2–3 sit behind the pager. | Xero/QBO "Found match"; Apple Photos one-set-at-a-time; the report's chips. |

Library flags per alternative: A and C: a chip with words on the card/row (mint «مطابقة تامة», butter «مطابقة محتملة», rose «نسخة», lavender «الدفعة نفسها»); B: a quiet dot + word. C as wireframed also puts a one-tap fix on exact cards.

### Recommendation: C · One question, without the one-tap fix on library cards

- **Fewest decisions (#3).** The job at review is one question: is this receipt for something already in the books? C asks exactly that, first. A shows the answer and a form at once; B hides the answer behind a line.
- **Undo instead of "are you sure?" (#3).** The tickets ask Approve to warn on an exact match (MUT-1053 AC3, MUT-1095 AC2). In C the question comes before Approve, so no warning is needed: No is a deliberate answer, and Approve after it is plain. A and B both need a warning step that appears only on exact.
- **Says only what's needed (#8).** A filed-onto receipt never shows the five fields it doesn't need.
- **Feels physical, thumb reach (#6, #9).** On the phone the question card fills the sheet, Yes is the full-width bottom button, No under it, candidates swipe side to side with the pager.
- **Familiarity.** The expense card, chips and cause labels are the report's (A), so the two surfaces read the same.
- **Why not the card fix in the library:** a one-tap file on a grid of look-alike AWS cards is easy to mis-tap, and bulk work already has Fix all in the report (Restraint, Calm). Cards carry the chip only; tapping opens the question.
- **Ticket wording to update if Basel picks C** (planner): MUT-1053 AC3 / MUT-1095 AC2 "Approve warns on an exact match" → "review asks first on any match; Approve follows No". "File onto it" = Yes, "New expense" = No, "Other matches" = the pager.

### Flows (C)

1. **Match (R5).** Open a flagged receipt → question + expense card + chip + cause (+ pager when 2–3). Yes → `POST /v1/books-check/findings/{id}/apply` → next receipt to review (DR4; phone desk: next in the desk) + toast «أُرفق بالمصروف · تراجع» (6 s; phone `UndoCountdownButton`). Undo → `POST …/undo` → the receipt is back to review with its question.
2. **No.** → today's form, one recall line on top (chip + «AWS · ₪111.52 · 13 تشرين الأول؟» + «اعرض المطابقة» to go back). Approve / «أضف مصروف …» as today, no warning. The finding stays open; the report still lists it until the next run (then it is gone, since the receipt is filed).
3. **Copy (R1).** «رُفع هذا الملف من قبل» + the original's card + its expense when filed + «افتح الأصل». «احذف النسخة» → soft delete through apply → toast with Undo. «تجاهل» → dismissed.
4. **Pair (R2).** «مستندان للدفعة نفسها» + both documents. «سجّلهما مصروفًا واحدًا» → today's form prefilled from this receipt; its Approve files both (one expense). If one is already filed: the button reads «أرفِقه بالمصروف» and files this one onto that expense. «تجاهل» → dismissed.
5. **Changed since (409 BOOKS_CHECK_STALE).** Chip «تغيّر منذ الفحص»; Yes becomes «افحص مجددًا» → `POST /v1/books-check/runs` (< 3 s) → refetch the receipt → new question or none. No modal.
6. **Offline.** The last-fetched receipt keeps its question; Yes/No/Delete disabled; «أنت غير متصل.» line. Nothing queues (a queued file would act on stale data).
7. **Starter/trial** (`checks` = `[{rule}]`). No question: a line with the kind («وُجد مصروف مطابق» / «ملف مكرر» / «مستند آخر للدفعة نفسها»), «في برامج الاشتراك المدفوعة», «اطّلع على برامج الاشتراك»; today's form and Approve below. Library cards show the same kind words. Events `books_check_teaser_seen`, `books_check_upgrade_clicked` with `surface: review`.
8. **Firm SUBMITTER.** `checks` absent → review and library exactly as today.
9. **Second device.** Filed elsewhere meanwhile → apply answers already done → the review moves on silently (as the report, §3.10).

### State inventory (C)

**Portal review page**
| State | Shows |
|---|---|
| no check / R3 only | today's review |
| R5 exact | question, expense card (vendor · ₪ amount, original $ amount when recorded, date · category), chip «تامة», cause, «لا، مصروف جديد» + «نعم، أرفِقه» |
| R5 possible, 1 | same, chip «محتملة» |
| R5 possible, 2–3 | + pager «1 من 3», ‹ ›, dots; ←/→ keys page; Yes files the shown one |
| R1 copy | «رُفع هذا الملف من قبل», original card, its expense when filed, «افتح الأصل», «تجاهل» + «احذف النسخة» |
| R2 pair | «مستندان للدفعة نفسها», both documents, cause «الرقم نفسه · UESWCH-00020», «تجاهل» + «سجّلهما مصروفًا واحدًا» |
| after No | recall line + today's form + Approve |
| applying | pressed button with spinner inside, other buttons disabled |
| applied | next receipt + toast with Undo |
| undone | the receipt back with its question, toast «تم التراجع» |
| changed since | chip «تغيّر منذ الفحص», «افحص مجددًا» with spinner while running |
| offline | line «أنت غير متصل.», buttons disabled, card readable |
| apply error (not 409) | the review's existing error line + retry |
| Starter / trial | kind line + paid-only chip + See plans, today's form |
| submitter | today's review |
| read-only profile | card readable, buttons hidden |

**Portal library card:** + chip with words (never colour alone): «مطابقة تامة» · «مطابقة محتملة» · «نسخة» · «الدفعة نفسها»; Starter: the kind words; submitter: nothing. VoiceOver: «{file}، للمراجعة، مطابقة تامة».

**Phone review sheet:** the same states; the question is the sheet title; Yes full-width at the bottom, No under it; candidates swipe horizontally (1:1 tracking, velocity decides the page) with the dots; Reduce Motion: pages cross-fade. Desk progress «4 / 22» stays; shared-receipt review «1 of N» behaves the same. Offline uses the sheet's existing offline line position with «أنت غير متصل.».

**Phone receipts tab row:** chip after the status, same words as the portal.

### QA scenarios (C)

Portal: the receipts review feature in `qa/features/portal/receipts.yaml` (new scenarios, tickets MUT-1053/1054). Phone: `ios.receipts.review` and the receipts tab feature (MUT-1095).
1. Exact: open AWS $29.99 → «هل هو هذا المصروف؟» with «تامة» → Yes → next receipt + toast → Undo → back with its question.
2. Three candidates: Bezeq ₪119.90 → «1 من 3» → page to 2 → Yes → filed onto the 12 Oct expense.
3. No: exact match → No → form → Approve → a new expense, no warning shown.
4. Copy: upload the same PDF twice → card «نسخة» → open → «احذف النسخة» → toast → Undo → copy back.
5. Pair: upload Invoice + Receipt UESWCH-00020 → both cards «الدفعة نفسها» → «سجّلهما مصروفًا واحدًا» → Approve → one expense with both receipts.
6. Changed since: edit the matched expense in another tab → Yes → «تغيّر منذ الفحص» → «افحص مجددًا» → question refreshed.
7. Starter: «وُجد مصروف مطابق» + See plans; no expense details anywhere in the response or the screen.
8. Firm submitter: no chip, no question.
9. Phone offline: question visible, buttons disabled.
10. Largest Dynamic Type + RTL + dark: question, card and Yes/No fit without clipping; pager reachable.

### Notes for the planner (technical, found while designing)

1. **R1/R2 need the other receipt.** `ReceiptCheck` has `rule, findingId, confidence, action, candidates` only. To say which file is the copy (and not flag the original), link «افتح الأصل», and name the pair's other document, full-access checks should also carry `receiptIds` and the copy/kept role (e.g. `keepReceiptId` from `actionArgs`). Recommended: the original shows no flag; only the copy does. With counts access both files show «ملف مكرر» (acceptable).
2. **Candidates need a summary.** Candidates are `{expenseId, score, amountMatch}`; the card needs vendor, amount, currency, original amount, date, category. Recommended: embed a small expense summary per candidate in `checks` (one call, works from the phone's cache offline) rather than up to 3 expense fetches.
3. **Yes on candidate 2 or 3.** Apply files onto `actionArgs.expenseId` (the top one). Recommended: `apply` accepts `{expenseId}` limited to the finding's candidates, so Undo and telemetry stay in books-check; otherwise picking 2/3 goes through the plain file route and loses the Undo inverse.
4. **R2 with nothing filed.** `FILE_TOGETHER` with `expenseId: null` means "file both when one is approved": the view approves this receipt with the form, then needs a way to file the other onto the new expense in the same step (apply with the new `expenseId`, or an approve option). Pick one in MUT-1094's follow-up.
