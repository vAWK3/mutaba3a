# MUT-1055 Books check: UX, IA and flows

ux-architect (epic-ops, lane app-2, for the MUT-1055 planner), 2026-12-02.
**Status: three alternatives waiting for Basel's pick (Q1) and the name (Q2).** Everything below is written for the recommended **A · The report** and the recommended name **فحص الدفاتر / Books check / בדיקת הספרים**; where B or C differ, it says so.
Wireframes: `wireframes.html` (A/B/C; عربي/English/עברית, Arabic first; light/dark; portal 1280×800 + phone 390×844 side by side; main flow and 9 states clickable).
Art: `claude-design-brief.md` (D1–D5).
Inputs: `shape.md`, `research.md`, the MUT-1067 precedent (`plan/mut-1067` ux.md + wireframes: tokens, chrome, receipts strings), the Hebrew glossary (`docs/i18n/he-glossary.md`), memory in both repos.

Settled and not reopened here: rules R1–R7, EXACT vs SUGGESTED, Fix all = one action with one Undo, dismiss sticks until the data's fingerprint changes, batch ≥3 triggers a run, Starter/trial see counts only, views never compute matches, no money totals on home.

---

## 1. Information architecture

### Objects and names

| Object | ar | en | he | Notes |
|---|---|---|---|---|
| The feature (recommended name) | فحص الدفاتر | Books check | בדיקת הספרים | Nav item, page title, phone screen title. See §7 for the alternatives. |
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
2. **Receipt review** (MUT-1053/1054): when the receipt under review has a finding, the drawer/sheet shows the pair block (same component as the report detail) above the fields, with the fix as the primary button instead of «وافق وأدرِج». Approve stays reachable as the second button. This is how B's idea survives inside A.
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

## 3. Flows and edges (A; B and C noted where they differ)

### 3.1 Batch → report → apply one → Fix all → Undo → dismiss (main flow)
1. Batch of ≥3 finishes reading → server run → banner on Receipts (portal + phone) with exact/need counts.
2. Tap banner → report. Portal: groups list (left) + detail pane (right) showing the first needs-you row; phone: groups list, Fix all pinned at the bottom.
3. Click a row → the detail pane (portal) / a sheet (phone) shows the two sides, the chip, the cause, the fix, and Dismiss / Not a match.
4. Apply one → row leaves the list, counts update, toast «أُرفق بالمصروف · تراجع». Nothing asks "are you sure".
5. «صحّح التامة · 17» → all exact rows leave at once; toast «صُحّحت 17 · تراجع». One Undo restores all 17.
6. Dismiss / Not a match → row moves to «المتجاهَلة» at the bottom, toast with Undo; Restore there at any time.
- B: banner opens Receipts › «للتصحيح» lane; a row opens the existing review drawer/sheet with the pair block. C: banner opens the session; card 1 is the exact bundle with Fix all; then one card per needs-you finding with Skip.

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
Nothing anywhere (see §1). Review shows no match block.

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

### Portal · Books check page (A)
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
banner (after a batch, counts) · normal. Review drawer gains the pair block when the receipt has a finding (MUT-1053/1054).

### Portal · Home
Needs you gains «N للتصحيح» (hidden at 0; Starter shows it too).

### Phone · Receipts screen
banner (after a batch) · strip «N للتصحيح ›» (hidden at 0) · normal.

### Phone · Books check screen
Same set as the portal page minus the detail pane: rows open a sheet (pair stacked vertically, primary + Dismiss full width). Fix all pinned in the foot. Back returns to Receipts.

### Phone · Receipt review sheet
Pair block + fix as primary when a finding exists; Approve second.

### B and C extra states
B: Receipts tabs «للمراجعة · n | للتصحيح · n», filter chips per kind (portal), review drawer. C: session progress «3 من 11», rail per kind (portal), exact bundle card, Skip, finished = empty state.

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

## 6. Copy deck (A; B/C reuse the same keys)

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
| skip (C) | تخطَّ | Skip | דילוג |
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
| progress (C) | {i} من {n} | {i} of {n} | {i} מתוך {n} |
| VoiceOver: row | {vendor}، {amount}، {date}، {exact/possible}، {cause} | same order | same order |

Banner `{m}` = the batch's exact count; `{n}` = needs-you count of the whole profile after that run.

---

## 7. Name candidates (MUT-1056, Q2)

Positioning: established businesses; "log it before you forget it" → this is the other half: "and the books stay right". No legal "audit" (avoid تدقيق, مراجعة الحسابات, ביקורת), no «مصالحة».

| # | ar | en | he | One-line promise (ar / en / he) |
|---|---|---|---|---|
| 1 **(recommended)** | فحص الدفاتر | Books check | בדיקת הספרים | كل إيصال على مصروفه، ولا شيء مرتين. / Every receipt on its expense, nothing twice. / כל קבלה על ההוצאה שלה, שום דבר פעמיים. |
| 2 | ترتيب الدفاتر | Tidy books | סדר בספרים | نُسخ ونواقص وفروق، تُصحَّح من قائمة واحدة. / Copies, gaps and differences, fixed from one list. / כפילויות, חוסרים והפרשים, מתוקנים מרשימה אחת. |
| 3 | جاهز للمحاسب | Accountant-ready | מוכן לרואה החשבון | أرسل الشهر كاملًا من المرة الأولى. / Send the month complete the first time. / שליחת החודש מלא כבר בפעם הראשונה. |
| 4 | الأطراف المفتوحة | Loose ends | קצוות פתוחים | ما تركته الإيصالات مفتوحًا، يُغلق بنقرات. / What the receipts left open, closed in a few taps. / מה שהקבלות השאירו פתוח, נסגר בכמה הקשות. |

**Why 1:** plain noun in all three languages, short enough for a nav item and a phone title, says what it does without claiming compliance, and pairs with the capture promise. 3 is the strongest marketing line but ties the feature to the accountant (personal profiles have none) — use it as the landing/store headline under name 1. 4 reads as idiom in English only.

---

## 8. Alternatives (for the pick)

| | Thesis | Best at | Costs | Learns from |
|---|---|---|---|---|
| **A · The report** (recommended) | One named place, grouped by kind, worst first, Fix all on top, pair side by side. | Before the accountant, the 100th time, accountants, month close deep-links. | A nav item and a phone screen; a long list until Fix all. | Password Checkup, Dext Data Health, Expensify causes. |
| B · In the receipts | A «للتصحيح» lane beside «للمراجعة»; findings open in the existing review drawer. | Right after a batch; least new IA. | Expense-side findings live in a receipts screen; no "before the accountant" place. | QuickBooks For review, Dext amber flag. |
| C · One at a time | Guided session: exact bundle first, then one card per finding. | Phone, first time. | Slow at scale, no overview, needs resume. | Apple Photos Duplicates, Password Checkup walk. |

**Recommendation: A**, carrying B's best part (the pair block inside receipt review, MUT-1053/1054) and C's best part (one decision per phone sheet, buttons in thumb reach). It is the only one that serves both moments in research ("right after a batch" and "before the accountant") and gives MUT-971/601 a place to link to.

---

## 9. Rule check (memory)

- No totals on home: Home gets a count only. Rows on the report show single-record amounts (allowed: detail, not home). ✔
- Minimal copy / no explainers: no sentence in the UI; causes are labels. ✔
- No self-declaration: nothing asks the person anything; R6 survivor is inferred. ✔
- Arabic first, MSA, formal Hebrew, Levantine months: ✔ (Hebrew strings avoid gendered verbs for the glossary lint.)
- Plan limits as data: Starter teaser shows counts, no hard-coded limits. ✔
- **Possible conflict:** the portal nav gains an item (A). Memory has no rule against it, but nav changes are Basel's; it's part of the pick.
- **Possible conflict:** the banner on Receipts replaces the batch's "to review" toast; MUT-657's home lanes are unchanged.

## 10. QA scenarios (A; catalog-ready after the pick)

Portal `qa/features/portal/books-check.yaml`, phone `qa/features/ios/receipts.yaml` (feature: books check):
1. Upload 22 seeded PDFs → banner «17 مطابقة · 11 تحتاج إليك» → open → counts match.
2. Fix all exact → 17 rows gone, toast → Undo → 17 back.
3. File one possible AWS match → row gone → Undo → back.
4. Not a match on one → in Dismissed → Restore → back.
5. Edit the matched expense in another tab → apply → «تغيّر منذ الفحص».
6. Starter profile → counts + See plans, no rows (API returns no details).
7. Firm SUBMITTER → no nav item, route redirects.
8. Phone offline → actions disabled, last report visible.
9. Nothing left → empty state with run time.
