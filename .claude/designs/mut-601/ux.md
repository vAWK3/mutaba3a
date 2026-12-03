# MUT-601 Reminders that carry value: UX, IA and flows

ux-architect (Opus), 2026-12-03, for planner plan-mut-601-mac2. Wireframes: `wireframes.html` (this folder; A/B/C, portal and phone, ar/en, light/dark). Art, icons and motion: `claude-design-brief.md`. Research: `research.md`.

Status: **three alternatives for Basel to pick.** Recommendation: **A, "Where the work is"**, with C's notification actions (D-14) borrowed. After his pick only the chosen alternative is refined and gets the `/apple-design` pass.

Built on what shipped, not beside it:
- MUT-782/783/784 VAT periods: `VatPeriodSetting` (kind), `VatPeriodRecord` (OPEN → CLIENT_DONE → CONFIRMED / MORE_NEEDED), portal `VatPeriodGroup` in Home's Waiting lane, phone `VatClientCard` on Recent, accountant desk Confirm / Ask for more.
- Planner's technical decision: the owner's rhythm writes the **same** `VatPeriodSetting` (+ `recordsDueDay`, `setBy`); **Send to my accountant = the existing Done**; the accountant's **Ask for missing receipts = Ask for more + a count**.
- MUT-611 page-notice banner (lavender, one line, Show me how / Not now) for every in-app offer line.
- Phone permission ask = mac-1's consent engine (MUT-1110/1113/1114, catalog `notifications_reminders`, `notifications_checkin`). Shown as the placeholder step **"consent engine sheet (MUT-1113)"**; not designed here.

---

## 1. Information architecture

### Objects and names

| Object | ar | en | What it is |
|---|---|---|---|
| Period | الفترة · «أيلول–تشرين الأول» | Period · "Sept–Oct" | one reporting window of a profile (`VatPeriodRecord`). Named by its months, never by a code |
| Accountant's schedule | موعد المحاسب | Accountant's schedule | the rhythm + due day (`VatPeriodSetting.kind` + `recordsDueDay`). Value reads «كل شهرين · بحلول 15» / "Every two months · by the 15th" |
| Due date | الموعد | Due | the accountant's day for this period («15 تشرين الثاني») |
| To file | للترتيب | to file | expenses of the period without a receipt, receipts read but not checked, bank texts not sorted. One count, broken down on tap |
| Send to my accountant | أرسلها إلى محاسبك | Send to my accountant | the existing Done (OPEN/MORE_NEEDED → CLIENT_DONE). The label changes; the action does not |
| Ask for receipts | طلب إيصالات | Asks for receipts | the accountant's Ask for more, with a count and a note |
| Reminder | تذكير | Reminder | an app-initiated push or mail, from one scheduler, inside the cap |
| Daily check-in | سؤال آخر اليوم | Daily check-in | the opt-in "anything to log from today?"; outside the cap |
| Notifications (portal page) | الإشعارات | Notifications | You › Notifications: every reminder kind, mail, check-in |
| Reminders (phone screen) | التذكيرات | Reminders | Settings › Reminders |
| Best time | أفضل وقت | Best time | Let MTB3A learn / Mornings / Afternoons / Evenings (phone, per person) |
| Days off | أيام بلا تذكير | Days off | weekdays the scheduler skips |

The word **الملف** stays the matter/profile label (it is the portal's word for Profile: You › الملفات). "2 profiles close this week" is therefore written as periods, «فترتان تنتهيان هذا الأسبوع», so the word never doubles.

### Where it lives (per alternative)

| | A · Where the work is (recommended) | B · One place per profile | C · The moment carries it |
|---|---|---|---|
| Portal period | Home › Waiting lane: the `VatPeriodGroup` grows into the period card | Home: one line «أيلول–تشرين الأول · 4 للترتيب ›» → profile page **Periods & reminders** `/p/:id/periods` (timeline, schedule, accountant, reminders) | Home period card with a `⋯` menu (Remind me less · Change the day · Turn off) |
| Portal rhythm | a card in the Waiting lane; edit in You › Profiles › profile › Accountant's schedule (drawer `?schedule=`) | the top block of Periods & reminders | asked inside the period card's first appearance; edited from its `⋯` |
| Portal settings | **You › Notifications** (new You part, 5th tab) with every group | You › Notifications holds mail + check-in only; reminder kinds per profile on Periods & reminders | You › Notifications: one RowGroup of switches; time and days are changed on the moment itself |
| Phone period | Recent › the `VatClientCard` grows into the period card | Recent card → push **Periods & reminders** screen | Recent card + notification actions |
| Phone settings | **Settings › Reminders** (new section of rows in Settings, push for the check-in) | Settings › Reminders → list of profiles → each profile's Periods & reminders | Settings › Reminders: switches only |

Entry points (all alternatives): the local notification (→ the period card scrolled into view on Recent, or the check-in → Capture); the period mail (→ portal Home with `?period=<key>` focusing the card); one-click unsubscribe in every reminder mail (→ `/mail-off` pattern, MUT-535); the accountant's ask mail (→ Home card in MORE_NEEDED); the rhythm card/sheet (Home, after the 3rd entry); You › Profiles › profile (schedule); Settings gear (phone).

What links to what: period card → File what's left (portal: Spent filtered `?period=2026-B5&toFile=1`; phone: Receipts filtered to the period) → back to the card, whose count drops live. Period card → Send → invite offer when no accountant is connected (see tension T-1). Rhythm → period card (first card appears at the next period end). Settings ↔ every card (each card's offer lands in the same setting).

---

## 2. Journey

**First time (Nour, Ramallah design studio, Business profile «استوديو نور», bimonthly, accountant Sami).**
1. Day 1: installs, saves the first expense on Capture. Nothing is asked (no first-launch asks).
2. Day 4: third entry on the Business profile. On the phone the rhythm sheet rises after the save toast; on the portal the rhythm card sits in the Waiting lane. She taps «كل شهرين», keeps «15», Save. The card leaves; quiet success line «سنذكّرك قبل الموعد» is **not** shown (explainer); the toast says «حُفظ» only.
3. Day 9: third expense on a different day. Phone: the check-in offer sheet (time 19:30, Sun–Thu). She taps Turn on → the consent engine sheet (MUT-1113) → system dialog → allowed. Portal (if she never used the phone): a one-time Home card offering the check-in by email.
4. Evenings Sun–Thu at 19:30, on days she logged nothing: «شيء للتسجيل من اليوم؟» with actions Log / Nothing today.
5. 31 Oct, Sept–Oct ends. 1 Nov morning-or-learned slot: «انتهت أيلول–تشرين الأول · 4 إيصالات للترتيب». Tap → Recent, card in view → File what's left → Receipts filtered → 4 done → the card turns «جاهزة» → Send to my accountant (no accountant on MTB3A yet) → the invite offer → Invite → Sami's mail.
6. Sami accepts: one mail «قبل سامي الدعوة» (owner, accountant notice). He confirms or asks «3 إيصالات» with a note; she gets one push and one mail.

**Hundredth time (a year in).** No asks. Each period: one push when it ends (if work is left), one three days before the date (only if still work left), nothing if she already sent it. Most evenings no check-in because she already logged. The card on Recent is the whole interaction: count → File → Send → Sami confirms. Twice-unopened bank-text reminders have halved themselves; she never saw the back-off line because she opens them.

**Across surfaces.** Reminders land on the phone; the action finishes wherever she is next. Counts and state come from the server, so a phone push opened later on the portal shows the same card. Done on one device clears the other's card and cancels the pending local notification on next open.

---

## 3. Flows with edges

### F1 Rhythm ask (MUT-604 portal, MUT-605 phone)
Trigger: 3rd entry on a **Business** profile (never Personal, never firm: the firm's accountant already sets the kind), only if `VatPeriodSetting` is unset or `setBy = DEFAULT`. Never on first launch, never in the same session as another ask (one ask per session, D-6).
1. Question: Monthly · Every two months · Once a year · Not sure.
2. If Monthly / Every two months: "By which day of the next month?" stepper, default 15 (1–28). Once a year: no day (yearly due date open in MUT-782).
3. Save → writes `VatPeriodSetting {kind, recordsDueDay, setBy: OWNER}`; card/sheet leaves; toast «حُفظ».
4. Later → hidden 30 days, asked at most 3 times, then only in profile settings. Not sure → saves `NONE` with `setBy: OWNER_UNSURE`; no period reminders; the accountant may set it later (accountant wins, the owner sees it read as «حدّده سامي» in settings).
Edges: offline on phone → saved locally, sent on reconnect, card does not return. Accountant already set the kind → never asked. Two owners on one profile → the first answer wins, the second owner is not asked. Edited in You › Profiles › profile › Accountant's schedule (portal drawer `?schedule=<id>`) and phone Settings › Profiles › profile.

### F2 Period moment (MUT-604 portal card, MUT-607 phone + Send)
Shown when the period **ended** (until CONFIRMED + 30 days) or **closes within 5 days**. States in §4.
1. Notification (local, scheduled on app open for the next 14 days; server sweep mail for the portal) → tap → Recent with the card scrolled to and pulsed once (reduced motion: none).
2. File what's left → filtered list → back: count updates.
3. Complete → Send to my accountant (Done). Not complete → link «أرسلها كما هي» / "Send as it is" (Done is allowed at any state today; hiding it would block someone whose missing receipts are lost).
4. Sent → quiet line «أُرسلت إلى سامي · بانتظار المحاسب». Confirmed → «أكّد سامي أيلول–تشرين الأول», card goes after 30 days. Asks for receipts → «يطلب سامي 3 إيصالات» + note + File what's left + Send again + «ليست عندي» (Dext's "I don't have it": sends with a note, proposed, see D-11).
Edges: **no accountant connected** → Send opens the invite offer (F4) first, see T-1. **Offline** → card shows the last known state with «غير متصل» chip; Send queues and the button shows «سيُرسل عند الاتصال» (phone; portal shows the existing Unreachable + Retry). **Stale counts** (last sync > 48h, phone) → count-free variant «موعد أيلول–تشرين الأول 15 تشرين الثاني · ألقِ نظرة على ما بقي». **Several profiles** → one push «فترتان تنتهيان هذا الأسبوع» → Recent with the profile switcher showing both cards stacked (phone) / portal Home of each profile has its own card; the push opens the first. **Firm profile** → restrained card: period, state, due; no "File what's left" count phrasing in second person (§6 firm column); no check-in or quiet-stretch ever. **Second device** → Send on the portal; the phone's pending «3 days before» local notification is cancelled on next open; if it fires first (phone not opened), the tap lands on «أُرسلت» state, no harm. **YEARLY** → no due date shown. **Personal profile** → never.

### F3 Daily check-in (MUT-1003 phone, MUT-1004 portal)
Offer trigger: phone, after the 3rd expense saved on a **different day** (3 distinct days), never first launch, not in a session that already asked. Portal: one-time Home card for **email**, shown once to a person with 3 days of entries and no check-in on.
1. Phone sheet: title, Time (17:00–20:30, 30-min steps, default 19:30), Days (default Sun–Thu), Also by email (off). Turn on / Not now.
2. Turn on → **consent engine sheet (MUT-1113)** (`notifications_checkin`) → system dialog. Allowed → saved; toast «حُفظ». Not now (ours) → 14 days, max 3 times total. System **denied** → the sheet changes in place to «الإشعارات مطفأة» + Open Settings + «أو بالبريد» switch (email alternative).
3. Fires at the chosen time on chosen days, **skipped on days with an entry** (server-side decision + push; on-device: cancel today's local request when an entry is saved). Actions: Log (→ Capture) / Nothing today (records the day, counts as opened).
4. Email version: one mail at the time, same skip rule, own switch, off by default, one-click unsubscribe.
Edges: outside the cap (the person turned it on). Still never 21:00–08:30 (the range ends 20:30). App Lock on → generic text. Two phones → each phone's permission is its own; the setting is per person, so both ring unless one denied; the server sends one push per device token → **send to the most recently used phone only** (D-9). Firm profiles → not offered.

### F4 Invite your accountant (MUT-609)
Trigger: (a) Send to my accountant with no ACTIVE grant; (b) the period card when the period is complete and no accountant (as a row in the card); (c) rhythm saved with Monthly/Bimonthly and no accountant → asked once in the same card, after Save (not in the same sheet on phone: next session).
Copy: «دع محاسبك يرى أيلول–تشرين الأول» · «اطّلاع فقط» · [ادعُ محاسبك] [ليس الآن] [ليس لدي محاسب].
Invite → the existing Invite drawer (`?invite=`, Sharing page MUT-561) / phone invite sheet. Not now → 30 days. I don't have an accountant → never again on this profile; Send becomes **Download the period** (MUT-314) so the card still ends in an action.
Edge: invite pending → card line «بانتظار قبول سامي» and Send stays Download. Accepted → owner mail «قبل سامي الدعوة».

### F5 Back-off (MUT-612 scheduler, line here)
Two unopened of a kind → that kind halves (silent). Three → it stops and **one** in-app line appears once (page-notice banner on portal Home, line atop Recent on phone): «هل هذه التذكيرات مفيدة؟» [أبقِها] [أقل] [أوقفها]. Keep → back to normal; Fewer → half; Turn off → that kind off (reflected in settings). Dismiss (✕) = Fewer. Never shown for the period reminder's slot or the check-in (the period always gets a slot; the check-in has its own opt-in; Nothing today counts as opened).

### F6 Notification → tap → screen (MUT-607, MUT-608)
| Kind | Lands on |
|---|---|
| Period ended / closes / 3 days before | Recent, period card in view (phone); portal Home `?period=` from mail |
| Accountant asks for receipts | Recent, card in MORE_NEEDED with the note |
| Accountant accepted | Settings › Profiles › profile › Sharing (phone); portal Sharing page |
| Receipts read | Receipts › To check |
| Bank texts | Unsorted |
| Quiet stretch | Capture |
| Money owed | Recent › Clients, Owed filter |
| Daily check-in | Capture (Log) / nothing (Nothing today) |
| App Lock on | the unlock, then the same target |

### F7 Settings (NEW-portal-notifications, NEW-phone-reminders-settings)
Portal You › Notifications groups: **Phone reminders** (one switch per kind, mirroring the phone; status row «مفعّلة على هاتف واحد» read-only; zero phones → the group says «لا هاتف» and links to the app), **Email** (Accountant notices, Period notices, Monthly summary moved here from You › Account; each with one-click unsubscribe from its mail; unsubscribed state reads «أُلغي من البريد» with Turn back on), **Daily check-in** (Phone switch read-only mirror, Email switch, Time, Days).
Phone Settings › Reminders: permission state row on top (denied → «الإشعارات مطفأة» + Open Settings + «أو بالبريد»), kinds (switches), Best time, Days off, Daily check-in (push, email, time, days).
Edges: offline (switches disabled with «غير متصل»), save failed (row note, switch keeps the server value: MonthlySummarySwitchRow's recipe), App Lock (unchanged), several profiles (kinds are per person; the period kind applies to every profile with a schedule; per-profile schedule lives in the profile), firm profile (no check-in row unless a non-firm profile exists).

### Cross-cutting edges
- **First run / empty**: nothing from this epic shows until the triggers (3rd entry; a period ending). Settings show defaults; Phone reminders group shows «لا هاتف» on the portal.
- **No permission (phone, never asked)**: the reminders are scheduled only after the consent engine says yes. Settings › Reminders top row: «الإشعارات غير مفعّلة» + Turn on (→ MUT-1113 sheet).
- **App Lock**: every notification title «متابعة», body «تذكير بخصوص دفاترك»; no counts either (counts leak activity). Actions stay.
- **Quiet hours**: never 21:00–08:30 local; a reminder that would land there moves to 08:30 next eligible day or is dropped if stale.
- **Cap**: app-initiated max 1/day, 2/week per person, across devices and profiles; the period reminder always gets a slot (it pre-empts); the check-in is outside.

---

## 4. State inventory

| Screen | States |
|---|---|
| Portal period card (A: Home group; B: Home line + hub row; C: card + ⋯) | hidden (no period, Personal, local mode, flag off) · closing (≤5 days, n to file) · ended, n to file · complete · sent (CLIENT_DONE) · confirmed · asks for receipts (count + note) · stale (count-free) · no accountant (Send → invite) · invite pending · offline/unreachable (Retry) · loading (Skeleton row) · send failed (field error, `role=alert`) · 2 profiles (each profile's Home shows its own; B hub lists both) · firm (restrained) · yearly (no due) |
| Phone period card (Recent) | same as portal + stale>48h count-free · offline queued Send («سيُرسل عند الاتصال») · App Lock n/a in-app |
| Rhythm card/sheet | question · day step (Monthly/Bimonthly) · saving · saved (gone + toast) · Later (gone 30d) · failed (banner above Save) · offline (phone saves locally) |
| Check-in offer (phone sheet) | offer · consent engine step · allowed (toast) · denied (Notifications are off + Open Settings + email) · Not now · failed |
| Check-in offer (portal card) | offer · on (gone + toast) · Not now |
| Invite offer | offer · invite drawer open · pending · accepted · Not now · I don't have one (Send → Download) |
| Back-off line | shown · Keep · Fewer · Turn off (each gone + toast) |
| Portal You › Notifications | loading · loaded · 0 / 1 / 2 phones · unsubscribed from a mail · save failed · offline · firm-only person (no check-in group) |
| Phone Settings › Reminders | never asked · allowed · denied · provisional (n/a: we don't use provisional, D-8) · offline · save failed · email needs a verified address |
| Lock-screen notification | per kind, App Lock generic, grouped (2 profiles) |

---

## 5. Copy deck (ar first, then en; titles ≤ 40, bodies ≤ 100)

Rules kept: no "Don't forget", "We miss you", hurry, last chance, "You haven't logged…", no emoji, no "!"; no explainer clauses (v1's "MTB3A uses this only to time reminders", "Twice a week at most, never at night" are dropped); counts built from a plural template (ar 1, 2 dual, 3–10 plural, 11+ singular); Levantine months; lock screen never names a person or an amount.

### Rhythm (MUT-604/605)
| Key | ar | en |
|---|---|---|
| rhythm.title | كل كم يحتاج محاسبك سجلاتك؟ | How often does your accountant need it? |
| rhythm.monthly | كل شهر | Every month |
| rhythm.bimonthly | كل شهرين | Every two months |
| rhythm.yearly | مرة في السنة | Once a year |
| rhythm.unsure | لست متأكدًا | Not sure |
| rhythm.day | بحلول أي يوم من الشهر التالي؟ | By which day of the next month? |
| rhythm.save / later | احفظ · لاحقًا | Save · Later |
| rhythm.row (settings) | موعد المحاسب | Accountant's schedule |
| rhythm.value | كل شهرين · بحلول 15 | Every two months · by the 15th |
| rhythm.setBy | حدّده سامي | Set by Sami |

### Period (MUT-604/607), {p}=«أيلول–تشرين الأول» / "Sept–Oct"
| State | ar title · body | en title · body |
|---|---|---|
| closing | {p} تنتهي السبت · 4 إيصالات للترتيب | {p} ends Saturday · 4 receipts to file |
| ended, left | انتهت {p} · 4 إيصالات للترتيب · الموعد 15 تشرين الثاني | {p} is over · 4 receipts to file · due 15 Nov |
| complete | {p} مكتملة · 41 مصروفًا، 38 منها بإيصال | {p} is complete · 41 expenses, 38 with receipts |
| sent | أُرسلت إلى سامي · بانتظار المحاسب | Sent to Sami · Waiting for your accountant |
| confirmed | أكّد سامي {p} | Sami confirmed {p} |
| asks | يطلب سامي 3 إيصالات · «{note}» | Sami asks for 3 receipts · "{note}" |
| stale | موعد {p} في 15 تشرين الثاني · ألقِ نظرة على ما بقي | {p} is due 15 Nov · Take a look at what's left |
| firm | فترة {p} · 4 قيود دون إيصال · الموعد 15 تشرين الثاني | {p} · 4 entries without a receipt · due 15 Nov |
| actions | رتّب ما بقي · أرسلها إلى محاسبك · أرسلها كما هي · أرسلها مجددًا · ليست عندي | File what's left · Send to my accountant · Send as it is · Send again · I don't have them |
| offline | غير متصل · سيُرسل عند الاتصال | Offline · Sends when you're back online |
| failed | تعذّر الإرسال. حاول مرة أخرى. | Couldn't send. Try again. |

### Notifications (lock screen; title · body)
| Kind | ar | en |
|---|---|---|
| period ended | انتهت أيلول–تشرين الأول · 4 إيصالات للترتيب | Sept–Oct is over · 4 receipts to file |
| 3 days before | موعد محاسبك الأحد · أيلول–تشرين الأول: إيصالان للترتيب | Due to your accountant Sunday · Sept–Oct: 2 receipts to file |
| complete | أيلول–تشرين الأول مكتملة · جاهزة للإرسال إلى محاسبك | Sept–Oct is complete · Ready to send to your accountant |
| 2 profiles | فترتان تنتهيان هذا الأسبوع · 6 إيصالات للترتيب | 2 periods close this week · 6 receipts to file |
| stale | موعد أيلول–تشرين الأول في 15 الشهر · ألقِ نظرة على ما بقي | Sept–Oct is due on the 15th · Take a look at what's left |
| receipts read | 3 إيصالات جاهزة للمراجعة · المبلغ والتاريخ معبّآن | 3 receipts ready to check · Amount and date are filled in |
| bank texts | 5 دفعات بالبطاقة لم تُرتَّب | 5 card payments not sorted |
| quiet stretch | لا مصروفات منذ 3 تشرين الأول · صورة الإيصال تكفي | Nothing logged since 3 Oct · A receipt photo is enough |
| money owed | عميلان تجاوزا موعد الدفع · أقدمهما متأخر 18 يومًا | 2 clients are past due · The oldest is 18 days late |
| accountant accepted | قبل محاسبك الدعوة · يرى الآن استوديو نور | Your accountant accepted · Now sees استوديو نور |
| accountant asks | محاسبك يطلب 3 إيصالات · أيلول–تشرين الأول | Your accountant asks for 3 receipts · Sept–Oct |
| daily check-in | شيء للتسجيل من اليوم؟ | Anything to log from today? |
| check-in actions | سجّل · لا شيء اليوم | Log · Nothing today |
| C actions (all) | لاحقًا اليوم · أقل من هذا · أوقفه | Later today · Fewer like this · Turn off |
| App Lock (all) | متابعة · تذكير بخصوص دفاترك | MTB3A · A reminder about your books |

Note: "accountant accepted" names the profile, not a person; profile names are the owner's own business name. If Basel reads a profile name as sensitive, use «قبل محاسبك الدعوة» alone (open question Q-3).

### Daily check-in (MUT-1003/1004, Basel 2026-12-02)
| Key | ar | en |
|---|---|---|
| checkin.offer.title | سؤال آخر اليوم: شيء للتسجيل؟ | End of day: anything to log? |
| checkin.time | الوقت | Time |
| checkin.days | الأيام | Days |
| checkin.daysDefault | الأحد – الخميس | Sun – Thu |
| checkin.email | بالبريد أيضًا | Also by email |
| checkin.on / notNow | شغّله · ليس الآن | Turn on · Not now |
| checkin.portal.title | سؤال آخر اليوم بالبريد؟ | A daily check-in by email? |
| checkin.mail.subject | شيء للتسجيل من اليوم؟ | Anything to log from today? |
| checkin.mail.button | سجّل مصروفًا | Log an expense |
| denied.title | الإشعارات مطفأة | Notifications are off |
| denied.open | افتح الإعدادات | Open Settings |
| denied.email | أو بالبريد | Or by email |
| consent placeholder | ورقة محرّك الموافقة (MUT-1113) | consent engine sheet (MUT-1113) |

### Invite (MUT-609)
| Key | ar | en |
|---|---|---|
| invite.title | دع محاسبك يرى أيلول–تشرين الأول | Let your accountant see Sept–Oct |
| invite.body | اطّلاع فقط | Read-only |
| invite.actions | ادعُ محاسبك · ليس الآن · ليس لدي محاسب | Invite · Not now · I don't have an accountant |
| invite.pending | بانتظار قبول سامي | Waiting for Sami to accept |
| noAccountant.action | نزّل الفترة | Download the period |

### Back-off (MUT-612)
| ar | en |
|---|---|
| هل هذه التذكيرات مفيدة؟ · [أبقِها] [أقل] [أوقفها] | Are these reminders useful? · [Keep] [Fewer] [Turn off] |
| (toast) سنرسل أقل · أُوقفت | Fewer from now on · Turned off |

### Settings (NEW)
| Key | ar | en |
|---|---|---|
| page | الإشعارات | Notifications |
| phoneGroup | تذكيرات الهاتف | Phone reminders |
| phones | مفعّلة على هاتف واحد · على هاتفين · لا هاتف | On for 1 phone · On for 2 phones · No phone |
| kinds | موعد المحاسب · إيصالات للمراجعة · رسائل البنك · أيام بلا تسجيل · عملاء متأخرون | Accountant's date · Receipts to check · Bank texts · Quiet days · Clients past due |
| bestTime | أفضل وقت: يتعلّم متابعة · صباحًا · بعد الظهر · مساءً | Best time: Let MTB3A learn · Mornings · Afternoons · Evenings |
| daysOff | أيام بلا تذكير | Days off |
| emailGroup | البريد | Email |
| mail kinds | إشعارات المحاسب · الفترات · الملخّص الشهري | Accountant notices · Periods · Monthly summary |
| unsubscribed | أُلغي من البريد · أعِد تشغيله | Unsubscribed · Turn back on |
| checkinGroup | سؤال آخر اليوم | Daily check-in |
| neverAsked | الإشعارات غير مفعّلة · شغّلها | Notifications aren't on · Turn on |
| saveFailed | تعذّر الحفظ. حاول مرة أخرى. | Couldn't save. Try again. |

### Mail (owner and accountant)
| Mail | ar subject | en subject |
|---|---|---|
| owner: accountant accepted | قبل سامي الدعوة | Sami accepted your invite |
| owner: accountant asks | سامي يطلب 3 إيصالات لأيلول–تشرين الأول | Sami asks for 3 receipts for Sept–Oct |
| accountant: period ready | استوديو نور أرسل أيلول–تشرين الأول | استوديو نور sent Sept–Oct |
| owner: period ended | انتهت أيلول–تشرين الأول · 4 إيصالات للترتيب | Sept–Oct is over · 4 receipts to file |
Every reminder mail: one button, a footer «لا أريد هذه الرسائل» (one-click, RFC 8058 headers). Accountant notices are transactional (separate class; unsubscribing from reminders never stops them, research §5).

---

## 6. Decisions (principle · research)

| # | Decision | Principle | Research |
|---|---|---|---|
| D-1 | The period card is the existing VatPeriodGroup/VatClientCard grown, not a new card | Starts where they already are; fewest decisions | Expensify: the period action replaces the reminder |
| D-2 | Send to my accountant = Done; label changes, state machine doesn't | Fewest decisions | planner decision; Xero Files gap (accountant must hear "ready") |
| D-3 | Counts, not sentences: "4 receipts to file", the date as a fact, no countdown | Says only what's needed; calm | research §3 count + object + state |
| D-4 | "Send as it is" stays available before complete | Survives real life (lost receipts) | Dext "I don't have it" |
| D-5 | Rhythm ask after the 3rd entry on a Business profile, never first launch, Later = 30 d, max 3 | Nothing to set up; ask at the moment it matters | Basel's no-self-declaration rule; Duolingo eligibility |
| D-6 | One ask per session across rhythm, check-in, invite, back-off | Calm | Duolingo recency demotion |
| D-7 | In-app ask before the system dialog, through the consent engine; Not now → 14 d, max 3 | Calm; re-askable | research §5 iOS single prompt; MUT-1113 |
| D-8 | No iOS provisional authorisation | the person should know a reminder exists; provisional hides them in Notification Center | research §5 provisional |
| D-9 | Check-in push to the most recently used phone only | Calm | Todoist one digest |
| D-10 | Lock screen: counts and period names only, never people or amounts; App Lock: generic, no counts | Privacy (Basel rule) | — |
| D-11 | Accountant's ask shows the count and lets the client answer "I don't have them" (proposed) | Fewest decisions; no nagging loop | Dext request paperwork |
| D-12 | Stale counts (>48 h) switch to the count-free line | Honest | — |
| D-13 | Back-off line is the MUT-611 banner, once per kind | Reuse; calm | Duolingo recency penalty; Basel back-off rule |
| D-14 | Notification actions Later today / Fewer like this / Turn off on every reminder (borrowed from C into A) | Control where the moment is | iOS provisional's Keep/Turn off; Hubdoc per-alert switches |
| D-15 | Phone and portal both carry every switch | No web-only controls | QuickBooks complaint (opt-out only on web) |
| D-16 | Accountant notices are transactional, separate from reminder mail | Reliability | Gmail bulk-sender rules |
| D-17 | Firm profiles: restrained card, no check-in, no quiet stretch, no "you" phrasing in the period line | Register fits the reader | Basel's firm register rule |
| D-18 | Monthly summary switch moves from You › Account to You › Notifications (A, C) | One place for mail | Xero expense email controls |

---

## 7. The three alternatives

### A · Where the work is (recommended)
**Thesis:** every reminder ends on a card where the work already is (Home's Waiting lane, Recent), and settings are one more page of rows in places people already look (You › Notifications, Settings › Reminders).
**Best at:** zero new navigation; reuses VatPeriodGroup, VatClientCard, MUT-611 banner, RowGroup/RowSwitch; shortest build.
**Costs:** the period history (last periods) isn't visible anywhere as a list; schedule edit is a drawer two levels into You.
**Learns from:** Expensify (Scheduled Submit: the action is where the reminder lands), Hubdoc (per-kind switches).

### B · One place per profile
**Thesis:** each Business profile gets a **Periods & reminders** page that holds the schedule, a timeline of periods with their states, the accountant, and that profile's reminders; Home only points to it.
**Best at:** someone with several profiles or an accountant who asks often: everything about "my books with Sami" is one page; history is visible.
**Costs:** a new page per profile (route, IA, tests), one more tap from the push to the action, settings split between the hub and You › Notifications.
**Learns from:** QuickBooks Settings › Accountant; Wafeq's accountant space.

### C · The moment carries it
**Thesis:** almost no settings UI; every notification and card carries its own controls (Later today · Fewer like this · Turn off · Change the day), and the settings page is a list of switches.
**Best at:** control at the moment of annoyance; smallest settings surface.
**Costs:** discoverability (time/days only changeable from a moment), harder to audit "what will MTB3A send me", notification actions are invisible to many people, more per-card menus to build and test.
**Learns from:** iOS provisional's Keep/Turn off, Duolingo's eligibility scheduler, Todoist's per-reminder snooze.

**Recommendation: A**, with C's three notification actions (D-14). A keeps Basel's drawer-first, no-new-destinations portal and puts the action one tap from the push; B's history is real value but belongs to the accountant desk (MUT-562) more than to the owner; C hides settings people need to trust the cap.

---

## 8. Per ticket

| Ticket | Builds (screens · states) | Reuses |
|---|---|---|
| **MUT-604** portal rhythm + period card | Rhythm card in Waiting lane (question, day, saving, Later, failed); period card states (closing, ended, complete, sent, confirmed, asks, stale, unreachable, firm, yearly); schedule drawer `?schedule=` in You › Profiles | VatPeriodGroup, HomeGroup recipe, Drawer, Button |
| **MUT-605** phone rhythm sheet | Picker sheet after the 3rd Business entry (question, day stepper, offline-saved, failed banner); Settings › Profiles › profile schedule row | form sheet (MUT-342), AdaptiveChoice at ≥1.6× text |
| **MUT-607** phone period reminders + Send | VatClientCard grown (all states incl. stale>48h, offline queued); local notifications (14-day rolling window, cancel on Done/entry); notification → Recent scroll + pulse | VatClientCard, existing Done call |
| **MUT-609** invite offer, portal + phone | Offer row in the period card; Send without accountant → offer; pending; I don't have one → Download | Sharing Invite drawer (MUT-561), MUT-314 period download |
| **MUT-1003** phone daily check-in | Offer sheet, consent engine step (placeholder), denied in-place state, notification with Log / Nothing today, skip-if-logged | PushAskSheet layout, MUT-1113 consent sheet |
| **MUT-1004** portal check-in offer | One-time Home card (email), on/Not now | HomeGroup card recipe |
| **NEW-portal-notifications** | You › Notifications part: Phone reminders (0/1/2 phones), Email (incl. unsubscribed state), Daily check-in; save failed; offline | RowGroup/RowSwitch, MonthlySummarySwitchRow (moved), youRoutes part |
| **NEW-phone-reminders-settings** | Settings › Reminders: permission row (never asked/allowed/denied), kinds, Best time, Days off, check-in | settings ListTile rows, `_SectionHeader` |
| MUT-608 (notification routing) | no new layout | deep links to existing screens (F6) |
| MUT-610 (accountant ask with count) | no new layout | desk's Ask for more pane + a count stepper; owner side shown by MUT-604/607 "asks" state |
| MUT-611 (feature prompts) | no new layout | page-notice banner (picked 2026-11-27) |
| MUT-612 (scheduler, caps, back-off) | the back-off line only | MUT-611 banner (portal), line atop Recent (phone) |
| MUT-613 (mail prefs + one-click unsubscribe) | no new layout | `/mail-off` page (MUT-535), mail frame (MUT-468) |
| MUT-614 (lock-screen / App Lock text) | no new layout | system notification; strings §5 |

---

## 9. Tensions to settle (planner)

- **T-1 Send without an accountant.** VAT period records exist only for profiles with an ACTIVE grant (MUT-782 sweep). An owner who sets a rhythm but has no accountant on MTB3A has no record to mark Done. Proposed: the owner's rhythm creates records too (sweep condition becomes "has a setting set by owner OR an ACTIVE grant"), Send routes to the invite offer, and "I don't have an accountant" turns Send into Download the period.
- **T-2 Owner vs accountant on the same setting.** Same `VatPeriodSetting`: the accountant's change silently overrides the owner's. Proposed: the accountant wins, settings show «حدّده سامي», the owner is not re-asked.
- **T-3 "Not sure".** Maps to `NONE`, which also means "no reminders". If the accountant later sets a kind, reminders start without the owner having said yes to that rhythm. Acceptable (accountant knows), flagged.
- **T-4 Cap vs "period always gets a slot".** In a week with the period-ended and the 3-days-before pings both due, the 2/week cap is fully used by the period: receipts-read and bank texts wait. Intended, flagged.
- **T-5 Daily check-in vs "never 21:00–08:30".** The 17:00–20:30 window keeps it inside; email has no quiet hours issue but follows the same time.
- **T-6 Stale counts on lock screen.** Counts on the lock screen come from the last sync; the >48 h rule switches to the count-free text for local notifications scheduled from old data.
- **T-7 Profile name in "accountant accepted".** Business name on the lock screen is not a client name, but Q-3 asks Basel.
- **T-8 Minimal copy vs the 3-days-before "about two minutes".** Dropped from the deck; the v1 line had it. Basel may want it back as value.
