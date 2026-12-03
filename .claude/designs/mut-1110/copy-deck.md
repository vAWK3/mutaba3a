# MUT-1110 Consent engine: copy deck (ar / en / he)

ux-architect (plan-mut-1110, lane app-2), 2026-12-03. **Pending Basel's sign-off (Q4)**, together with his phone and portal picks.

Register: Arabic MSA (never dialect), formal Hebrew, gender-neutral (action nouns, plural forms; MUT-682 rule), English plain.
List items: at most 4 words each (Basel 2026-12-03). Lists only: no body text, no "learn more" line, no headings that explain.
**PP** marks a string that must stay true to the privacy policy (`landing.privacyPolicy.usageAnalytics`, mini-crm `src/lib/i18n/translations/en/landing.json`). Changing a PP string means re-reading that section, and a change in meaning bumps the catalog `version`.

## 1. Engine strings (shared by every ask)

These are not in the catalog: the engine owns them, so a new ask (MUT-1003 check-in, MUT-606 reminders) adds only its catalog entry.

| Key (ARB / portal) | en | ar | he | Use |
|---|---|---|---|---|
| `consentIncludedLabel` / `hosted.consent.included` | Included | يشمل | כולל | Screen-reader label of the ✓ group (not visible; see Q-C1) |
| `consentNeverIncludedLabel` / `hosted.consent.neverIncluded` | Never included | لا يشمل أبدًا | לעולם לא כולל | Screen-reader label of the ✗ group |
| `consentListCount` / `hosted.consent.listCount` | {count} items | {count} عناصر | {count} פריטים | Appended to each group label by VoiceOver/NVDA ("Included, 4 items") — ICU plural in all three |
| `consentAnswerPending` / `hosted.consent.pending` | Waiting for connection | بانتظار الاتصال | ממתין לחיבור | Caption under the Settings/You toggle while an answer is queued offline (state only; nothing on the ask itself) |

Screen-reader order (MUT-1113 AC): title (header) → "Included, 4 items" → each ✓ item → "Never included, 4 items" → each ✗ item → accept → decline. Illustration and the ✓/✗ marks are hidden from screen readers (the group label carries the meaning). Every item is read as its own element ("Anything you type"), never the mark ("check mark, …").

## 2. Usage ask — catalog `usage_analytics` v2 (scope: person)

Replaces `usagePromptTitle`, `usagePromptBody`, `usageTurnOn` (as a button), `usageDecline` and the portal's `hosted.usage.title/body/turnOn/decline`. The body is dropped: the lists replace it.

### Title (the «مجهول» word is gone)

| Key | en | ar | he |
|---|---|---|---|
| `consentUsageTitle` / `hosted.consent.usage.title` | **Share usage counts?** | **هل تشارك إحصاءات الاستخدام؟** | **לשתף נתוני שימוש?** |

Alternatives for Basel (Q-C2): ar «مشاركة إحصاءات الاستخدام؟» (noun form, matches the button) · en "Count how you use MTB3A?" · he «שיתוף נתוני שימוש?». Recommended: the question above; «إحصاءات» says "counts" in words every user knows, and the ✗ item «هويتك» says what «مجهول» was trying to say.

### ✓ Included (4) — all **PP**

| # | Key | en | ar | he | Policy line it rests on |
|---|---|---|---|---|---|
| 1 | `consentUsageTaken1` | When you save something | متى تحفظ قيدًا | מתי נשמרת רשומה | "each time you add a client or save an income or an expense" (phone); portal also counts opening it and the trial reminder |
| 2 | `consentUsageTaken2` | The entry's currency | عملة القيد | מטבע הרשומה | "its currency" |
| 3 | `consentUsageTaken3` | App version and language | إصدار التطبيق ولغته | גרסת האפליקציה והשפה | "the app's version and its analytics library's version, its language" |
| 4 | `consentUsageTaken4` | Device type and system | نوع الجهاز ونظامه | סוג המכשיר ומערכת ההפעלה | "operating system and its version, and whether it's a phone or a tablet" |

Note for Basel (Q-C3): the policy also sends "for an income, whether it was already paid". It's inside item 1's meaning ("that you saved something"); if he wants it named, item 2 becomes "Currency, paid or not" / «العملة، ومدفوع أم لا» / «מטבע, שולם או לא».

### ✗ Never included (4) — all **PP**

| # | Key | en | ar | he | Policy line |
|---|---|---|---|---|---|
| 1 | `consentUsageNotTaken1` | Anything you type | أي شيء تكتبه | כל מה שמקלידים | "anything you type" |
| 2 | `consentUsageNotTaken2` | Amounts, names, contacts | المبالغ والأسماء وجهات الاتصال | סכומים, שמות ואנשי קשר | "amounts, names, notes, contact details" (notes are covered by #1) |
| 3 | `consentUsageNotTaken3` | Your location | موقعك | המיקום | "your location" |
| 4 | `consentUsageNotTaken4` | Who you are | هويتك | הזהות שלכם | "not linked to your account … a random ID … replaced when you sign out" — **this item replaces «مجهول»**. Flag: true only while the answer itself is not attached to the counted events. The server keeps the *answer* with the account (Q1-A, MUT-1116), but events stay under the random ID: the item remains true. MUT-1116 must say both. |

Hebrew #4 note: «הזהות שלכם» is plural-neutral per MUT-682; «הזהות» alone reads as "the identity" and is too vague.

### Buttons (equal weight, both name the act)

| Key | en | ar | he |
|---|---|---|---|
| `consentUsageAccept` / `hosted.consent.usage.accept` | Share | مشاركة | שיתוף |
| `consentUsageDecline` / `hosted.consent.usage.decline` | Don't share | عدم المشاركة | לא לשתף |

"Not now" is retired: it promises a later ask, and v2 is asked once (a v1 "Not now" or legacy v1 no is re-asked exactly once, as v2; a deliberate off in Settings/You is final). "Don't share" is a final answer the person can change in Settings/You.

### Settings / You toggle (label changes)

`usageTurnOn` is today both the button and the Settings label ("both read the same", MUT-157). The button becomes "Share", so the toggle gets its own key:

| Key | en | ar | he |
|---|---|---|---|
| `usageToggleLabel` (phone Settings › Privacy) / `hosted.usage.toggle` (portal You › App, value changes) | Share usage counts | مشاركة إحصاءات الاستخدام | שיתוף נתוני שימוש |

`usageTurnOn`, `usageDecline`, `usagePromptTitle`, `usagePromptBody` are deleted with `usage_prompt_sheet.dart` (MUT-1113); portal `hosted.usage.title/body/turnOn/decline` with `UsagePrompt.tsx` (MUT-1115). `qa/features/portal/usage-analytics.yaml` expects the old strings: its `prompt-silent-until-chosen` and `opt-in-counts` steps must be reworded in the same ticket.

## 3. Notifications ask — catalog `notifications_desk` v1 (scope: device)

For accountants, right after their first client (MUT-780). Replaces `pushAskTitle`, `pushAskAllow`, `pushAskNotNow`.

| Key | en | ar | he |
|---|---|---|---|
| `consentDeskTitle` | Alerts about unclaimed accounts? | هل نُعلمك بالحسابات غير المستلَمة؟ | התראות על חשבונות שטרם נתקבלו? |

### ✓ Included (3)

| # | Key | en | ar | he | Truth source |
|---|---|---|---|---|---|
| 1 | `consentDeskTaken1` | This phone's alert address | عنوان التنبيهات لهذا الجهاز | כתובת ההתראות של המכשיר | push token kept per device with the account (server `pushDevices`) — **PP-gap**: the policy has no push section today; MUT-1116 should add one line |
| 2 | `consentDeskTaken2` | At most once daily | مرة يوميًا كحدّ أقصى | פעם ביום לכל היותר | `unclaimed-sweep.ts`: "ONE digest per accountant (at most one a UTC day)" |
| 3 | `consentDeskTaken3` | How many clients wait | عدد العملاء المنتظرين | כמה לקוחות ממתינים | `push/messages.ts` digest body: counts only |

### ✗ Never included (3)

| # | Key | en | ar | he | Truth source |
|---|---|---|---|---|---|
| 1 | `consentDeskNotTaken1` | Client names | أسماء العملاء | שמות לקוחות | digest body carries counts, never names (verified in `push.test.ts`) |
| 2 | `consentDeskNotTaken2` | Amounts | المبالغ | סכומים | same |
| 3 | `consentDeskNotTaken3` | Ads or offers | إعلانات أو عروض | פרסומות או מבצעים | **product promise, not in code or policy**: Basel to confirm (Q-C4) |

### Buttons

| Key | en | ar | he |
|---|---|---|---|
| `consentDeskAccept` | Turn on alerts | تفعيل التنبيهات | הפעלת התראות |
| `consentDeskDecline` | No alerts | بدون تنبيهات | בלי התראות |

Accept then opens the iOS/Android system dialog (system text, not ours). Decline registers nothing and is not asked again.

### Settings row (new, needed for "system denial shows Off")

| Key | en | ar | he |
|---|---|---|---|
| `settingsDeskAlerts` | Unclaimed-account alerts | تنبيهات الحسابات غير المستلَمة | התראות על חשבונות שטרם נתקבלו |
| `settingsDeskAlertsOn` | On | مفعّلة | פעיל |
| `settingsDeskAlertsOff` | Off | متوقفة | כבוי |

The row sits in Settings › Privacy for accountants only; tapping it when Off opens the system Settings page for MTB3A (no in-app nag, no banner).

## 4. Words to keep consistent (glossary candidates, MUT-683)

| Concept | en | ar | he |
|---|---|---|---|
| usage counts (replaces "anonymous usage") | usage counts | إحصاءات الاستخدام | נתוני שימוש |
| alert (push, this feature) | alert | تنبيه | התראה |
| unclaimed account | unclaimed account | حساب غير مستلَم | חשבון שטרם נתקבל |
| entry | entry | قيد | רשומה |

## 5. Open copy questions for Basel (one inbox round with the picks)

- **Q-C1** Visible group headings over the lists ("Included" / "Never included")? Recommended **no**: the ✓/✗ marks and the CD-3 motif carry it, screen readers get the labels. Alternatives B and C in the wireframes show the cost of adding them.
- **Q-C2** Usage title: «هل تشارك إحصاءات الاستخدام؟» (recommended) or «مشاركة إحصاءات الاستخدام؟».
- **Q-C3** Name "paid or not" in the ✓ list, or keep it inside "When you save something" (recommended keep).
- **Q-C4** "Ads or offers" as a ✗ item on notifications: a promise for every future alert (MUT-1003, MUT-606). Recommended yes, and write it into the policy with MUT-1116.
- **Q-C5** Notifications buttons «تفعيل التنبيهات» / «بدون تنبيهات» (recommended) vs «السماح» / «عدم السماح».
