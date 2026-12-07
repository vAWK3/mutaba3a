# MUT-1351 UX: accountants give their clients a free trial

epic-ops ux-architect, 2026-12-07. Inputs: `shape.md`, `plan.md`, `research.md`, `DESIGN.md`, the desk and billing code on mac-main 93a765d9e. Wireframes: `wireframes.html` (one page; switch between alternatives A, B and C, Arabic and English, light and dark, pilot and after phase, desktop and 375 px; every state listed below can be reached).

**Settled (Basel, MUT-1351 comment 15996), drawn as given:**
- Change length lives on the customer drawer. Days count from day 1, up to the cap.
- No Take card when a trial is given.
- The trial is on by default at the cap, with an off switch.
- The trial starts at set-up.

The three alternatives differ only in layout and presentation.

**Surfaces.** This epic covers the desktop portal only (phone out of scope, Basel). The usual desktop and phone rule shrinks to the desktop portal for this epic. The portal must still work at 375 px (DESIGN.md › RTL and 375 px), so the wireframes include a 375 toggle: drawers fill the screen and the desk becomes `DeskList`.

## 1. Information architecture

| Object | Arabic | English | Hebrew | Where it lives |
|---|---|---|---|---|
| Free trial (accountant-given) | تجربة مجانية | Free trial | ניסיון חינם | Add client drawer (a section, or pane 2 in C); customer drawer; desk row; the client's Billing |
| Trial length | عدد الأيام | Days | ימים | Add client; Change length |
| Trial end (last covered day) | تنتهي في ‹date› / تجربة حتى ‹date› | Ends ‹date› / Trial until ‹date› | מסתיים ב-‹date› / ניסיון עד ‹date› | everywhere the trial shows; the date always comes first, days only as a secondary line |
| Plan (after the pilot) | الباقة: مستقل · تجاري · مؤسسة | Plan: Solo · Business · Firm | מסלול | Add client (after phase only); in the pilot it is always Business, shown as a label |
| Trial up to 90 days (operator lift) | تجربة حتى 90 يومًا | Trial up to 90 days | ניסיון עד 90 יום | Operator › account › Features, one `RowSwitch` |

Entry points (principle 1, *starts where they already are*):
- The accountant is in the room with the client, on the desk. **Add client** (the desk's primary button, `?addCustomer`) is the only entry point for giving a trial. No new page, no menu.
- Changing a trial: a desk row → the customer drawer (`?customer=<id>`). In C, the row's trial date in the Action column also opens it.
- The client: Billing (the existing drawer). In C, also one quiet `.hp-trial-line` on Home (no money; DESIGN.md › page notices).
- Basel: Operator › account › Features.

Links: desk row ↔ customer drawer (pane swap for Change length in B, in place in A and C). Add client → code pane → Done, which goes back to the desk with the new row tinted (`row-flash`).

## 2. Journey

- **The accountant, first time (pilot, December):**
  1. They sit with the client and open Add client.
  2. They type five fields, as today.
  3. The trial is already on: 60 days, Business, "Ends 4 Feb 2027".
  4. They press Add, read the code out loud, then press Done.
  5. The desk row shows "Trial until 4 Feb". The whole thing takes as long as today's set-up, with no extra tap (principle 2).
- **The hundredth time:** the same thing. In B one tap picks a shorter length; in A and C they type a number.
- **When a client needs longer (pilot):** the accountant asks Basel, who turns on "Trial up to 90 days" for that client. The accountant opens the customer drawer, Change length, and types 90. The end date follows as they type.
- **Follow-up:** the desk row turns butter in the last 7 days ("Trial ends in 5 days"). B also has an "Ending this week · N" filter chip. That is the accountant's cue to call the client. No push or mail goes to the accountant (principle 5, *calm*).
- **The client (after the pilot):** they open Billing and see "Business free until 11 Mar 2027 · From ‹accountant›", with Subscribe. In the last 3 days the chip turns butter. On the day after the end: "Trial ended · You're on Starter", with Subscribe. Nothing is charged by surprise (research: avoid #6). The reminder mail and push are MUT-1355.
- **The client (pilot):** the existing pilot panel, untouched.

## 3. Flows

### 3.1 Set-up with a trial, pilot phase
1. Add client → the client fields (as today).
2. The trial section, on by default:
   - A: a "Free trial · Business" switch row in the form;
   - B: length chips with 60 selected, and the end date as the headline;
   - C: Next → pane 2, with the same switch row at the top.
3. Days are prefilled at 60, with the hint "Up to 60". The end date updates live as the person types (`aria-live="polite"`).
4. Add (C: "Add with trial") → the code pane:
   - "Added", "Link sent to …", then "Free Business trial until 4 Feb 2027" (A and C a muted line, B a lavender badge);
   - the code;
   - the footer is **Done only**: no Take card (settled).
5. Telemetry: `desk_trial_given {phase:'pilot', days, plan:'business'}`.

### 3.2 Set-up with a trial, after the pilot
Same as 3.1, plus the plan choice before the days:
- A and C: radio rows;
- B: three cards.

Each plan shows its VAT-exclusive monthly price (₪39 / ₪89 / ₪249 from `GET /v1/billing` `plans`). Under the prices goes the one line "These prices do not include VAT" (reuse `hosted.signup.plans.vat`). **No plan is preselected:** the plan sets what the client will pay afterwards, so the accountant chooses it out loud. Add without a plan → field error `TRIAL_PLAN_REQUIRED`. Days are prefilled at 30, max 30.

### 3.3 Set-up without a trial
- A and C: turn the switch off.
- B: pick the "No trial" chip (B's off switch, presented as the first length choice).

The trial fields fold away. Add (C: "Add without trial") → today's code pane with Done and **Take card**, exactly as today.

### 3.4 Change length (pilot, cap 60)
Customer drawer → the "Free trial · Business" summary ("Trial until 10 Jan 2027") → Change length:
- A: the row opens an in-place box with Cancel and Save;
- B: a pane swap with the end date as the headline, and Back and Save in the footer;
- C: the field and the ±7 stepper always show in the trial box; Save appears once the value changes.

The field holds the current total days. The hint reads "Up to 60 · Started 12 Nov" (both facts are data, not an explainer). The new end date follows the input. Save → the drawer closes back to the desk with the row tinted. A new end on or before today → field error "At least N days" (`TRIAL_DAYS_RANGE`). Telemetry: `desk_trial_changed`.

### 3.5 Change length with the lift (cap 90)
The same flow; only the hint changes to "Up to 90". Nothing on the desk says the lift happened. Basel tells the accountant, and the cap shows where it matters.

### 3.6 Closed window (after 1 Feb 2027, a pilot trial)
`changeable:false`: the summary shows "Trial until ‹date›" with **no Change length**. Nothing to explain: the action is simply not there (principle 8). If the window closes while the drawer is open, Save gets `TRIAL_WINDOW_CLOSED` → a banner at the top of the body, and the action goes away on refetch.

### 3.7 Another grant covers the client
For example, an operator pilot: the summary reads "Free until ‹date›" (no "Trial") with no Change length. A race → `TRIAL_OTHER_GRANT` banner.

### 3.8 The client sees the trial end (after the pilot)
Billing status block:
- chip "Trial · 12 days left" (lavender, butter at 3 days or less);
- headline "Business free until 11 Mar 2027";
- "From ‹accountant office›" (the trust signal, research #9);
- the primary Subscribe (the existing Subscribe step).

B adds a days bar and "Then ₪89 a month", plus the VAT line. C adds the Home line. Ended: "Trial ended · You're on Starter" with Subscribe. Telemetry: `billing_accountant_trial_viewed {days_left}`. **Pilot:** the MUT-753 pilot panel, unchanged.

### 3.9 Operator lift
Operator › account › Features gets one more `RowSwitch`, "Trial up to 90 days". Turning it on acts at once through step-up; turning it off confirms in the row (`OperatorConfirm`), as every feature switch does today. It is identical in A, B and C.

## 4. State inventory

| Screen | States |
|---|---|
| Add client form | **default** (trial on at the cap); **off** (fields folded); **loading** (`trialPolicy` or the plan prices not loaded yet: the switch and the prices are skeletons, Add stays enabled and submits without a trial only if the person turned it off); **TRIALS_OFF** (`trialPolicy:null` at load → no trial section at all, today's form; a race at submit → error banner "Free trials are off right now." with the action "Add without trial"); **TRIAL_DAYS_RANGE** (field error "1 to 60 days" / "1 to 30 days", the end line blank); **TRIAL_PLAN_REQUIRED** (after phase, field error "Choose a plan" under the plans); **busy** (Add shows "Adding…", `aria-busy`); existing desk errors (exists, rate limit, unreachable) as today |
| Code pane | with a trial: the trial line, Done only. Without a trial: today's pane (Done and Take card). Link not sent: today's info banner and Resend |
| Desk row | trial running (A badge, B column, C action cell); ends within 7 days (butter, "Trial ends in N days"); no trial (as today); trialing and unclaimed (badge "Awaiting claim" plus the trial; no Take card); **loading** (skeleton rows); 375 px (one sub-line in `DeskList`) |
| Customer drawer | view; changing; lifted (cap 90); **TRIAL_DAYS_RANGE** ("At least N days"); saving (Save busy); window closed (no action); **TRIAL_WINDOW_CLOSED** (banner); another grant ("Free until"); **TRIAL_OTHER_GRANT** (banner) |
| Client Billing | after-pilot trial running; last 3 days (butter chip); ended → Starter; pilot (the pilot panel, unchanged) |
| Operator Features | off; on; turning off (confirm in the row); step-up failure (the existing banner) |

**RTL:** every surface is drawn RTL first. The drawer comes from the inline end (the left in Arabic). Dates are Intl with Levantine months and Western digits (`getLocale`, "4 شباط 2027"). Amounts are `<bdi>`. Codes and emails are `dir="ltr"`, names `dir="auto"`. The ± stepper (C) is not a pointing icon, so it does not mirror. No times are shown (dates only), so the 24-hour rule doesn't come up.

## 5. Copy deck

New keys. Reused keys are noted. Plurals follow the existing `daysLeft` pattern (ar zero/one/two/few/many/other).

| Key | ar | en | he |
|---|---|---|---|
| hosted.desk.trial.title | تجربة مجانية | Free trial | ניסיון חינם |
| hosted.desk.trial.plan | الباقة | Plan | מסלול |
| hosted.desk.trial.days | عدد الأيام | Days | ימים |
| hosted.desk.trial.upTo | حتى {max} يومًا | Up to {max} | עד {max} |
| hosted.desk.trial.started | بدأت في {date} | Started {date} | התחיל ב-{date} |
| hosted.desk.trial.endsOn | تنتهي في {date} | Ends {date} | מסתיים ב-{date} |
| hosted.desk.trial.until | تجربة حتى {date} | Trial until {date} | ניסיון עד {date} |
| hosted.desk.trial.endsIn (plural) | تنتهي التجربة بعد {count} أيام | Trial ends in {count} days | הניסיון מסתיים בעוד {count} ימים |
| hosted.desk.trial.otherFree | مجاني حتى {date} | Free until {date} | חינם עד {date} |
| hosted.desk.trial.perMonth | {price} شهريًا | {price} a month | {price} לחודש |
| hosted.desk.trial.vat | reuse `hosted.signup.plans.vat`: هذه الأسعار لا تشمل ضريبة القيمة المضافة | These prices do not include VAT | המחירים אינם כוללים מע״מ |
| hosted.desk.trial.given | تجربة {plan} مجانية حتى {date} | Free {plan} trial until {date} | ניסיון {plan} חינם עד {date} |
| hosted.desk.trial.change | تغيير المدة | Change length | שינוי משך |
| hosted.desk.trial.save | حفظ | Save | שמירה |
| hosted.desk.trial.saving | جارٍ الحفظ… | Saving… | שומרים… |
| hosted.desk.trial.none (B) | بلا تجربة | No trial | ללא ניסיון |
| hosted.desk.trial.otherLength (B) | مدة أخرى | Other | אחר |
| hosted.desk.trial.column (B) | التجربة | Trial | ניסיון |
| hosted.desk.trial.endingSoon (B chip) | تنتهي هذا الأسبوع | Ending this week | מסתיים השבוע |
| hosted.desk.trial.next (C) | التالي | Next | הבא |
| hosted.desk.trial.addWith (C) | إضافة مع التجربة | Add with trial | הוספה עם ניסיון |
| hosted.desk.trial.addWithout (C, and the TRIALS_OFF banner action) | إضافة بلا تجربة | Add without trial | הוספה ללא ניסיון |
| hosted.desk.trial.errors.off | التجارب المجانية متوقفة الآن. | Free trials are off right now. | תקופות הניסיון כבויות כרגע. |
| hosted.desk.trial.errors.range | من 1 إلى {max} يومًا | 1 to {max} days | 1 עד {max} ימים |
| hosted.desk.trial.errors.min | {min} يومًا على الأقل | At least {min} days | לפחות {min} ימים |
| hosted.desk.trial.errors.plan | اختر باقة | Choose a plan | יש לבחור מסלול |
| hosted.desk.trial.errors.window | لا يمكن تغيير تجارب البرنامج التجريبي بعد {date}. | Pilot trials can't be changed after {date}. | אי אפשר לשנות ניסיונות פיילוט אחרי {date}. |
| hosted.desk.trial.errors.otherGrant | فترة مجانية أخرى تغطي هذا العميل. | Another free period covers this client. | תקופה חינמית אחרת חלה על הלקוח הזה. |
| hosted.billing.accountantTrial.chip | تجربة | Trial | ניסיון |
| hosted.billing.accountantTrial.daysLeft | reuse `hosted.billing.pilot.daysLeft` | | |
| hosted.billing.accountantTrial.headline | {plan} مجانًا حتى {date} | {plan} free until {date} | {plan} בחינם עד {date} |
| hosted.billing.accountantTrial.from | من {name} | From {name} | מאת {name} |
| hosted.billing.accountantTrial.then (B) | بعدها {price} شهريًا | Then {price} a month | אחר כך {price} לחודש |
| hosted.billing.accountantTrial.ended | انتهت التجربة | Trial ended | הניסיון הסתיים |
| hosted.billing.accountantTrial.onPlan | أنت على باقة {plan} | You're on {plan} | את/ה במסלול {plan} |
| hosted.billing.accountantTrial.subscribe | reuse the panel's Subscribe (`hosted.accountantPlan.subscribe`: اشتراك / Subscribe / הרשמה) | | |
| hosted.billing.accountantTrial.homeLine (C) | {plan} مجانًا حتى {date} | {plan} free until {date} | {plan} בחינם עד {date} |
| operator featureNames.trial_cap_90 | تجربة حتى 90 يومًا | Trial up to 90 days | ניסיון עד 90 יום |

Hebrew and Arabic need a native read before ship (research §3), especially מסלול vs תוכנית and the gendered את/ה.

## 6. The three alternatives

| | A · One form | B · Date first | C · The offer is a step |
|---|---|---|---|
| Thesis | The trial is a section of the Add client form: a switch that starts on, days at the cap, and the end date live | The accountant picks when it ends: length chips (first "No trial"), with the end date as the headline | Client details, then a pane given to the trial (switch on, cap, stepper); the Add button says what happens |
| Desk | A second badge under the state in the Client cell | A Trial column (date + days left) and an "Ending this week · N" chip | The trial date in the Action column, where Take card would be; it opens the drawer |
| Change length | In place, in a box in the drawer | Its own pane (headline date, Back and Save) | Always-visible field with a ±7 stepper; Save appears on change |
| Client Billing | Chip, headline, From, Subscribe | Adds a days bar and "Then ₪89 a month" + VAT line | Adds a quiet line on Home |
| Best at | Speed: zero extra taps in the common case; nearest to today's code | Scanning: the follow-up job on a long desk; the date a client hears | Clarity of the moment: the offer gets its own beat, which helps the accountant say it out loud |
| Costs | The desk badge competes with the state badge on a busy row | A new table column (VAT and payslips already crowd it: wider than 1100 px only, folds under it); chips can't express every length, so they need "Other" | One more tap on every set-up; a pane for one switch and one field |
| Learns from | Zoho (four fields, one sitting) | FreshBooks (status per client), research (the date, not days) | Google Workspace reseller (an explicit partner-started trial) |

### /apple-design pass (each finding names its principle)

**A**
- *Feedback*: the end date answers every keystroke, so the person sees the result of the number before committing. Good.
- *Restraint*: no new pane, column or chip; the trial is one row until needed. Good.
- *Spatial consistency*: Change length opens in place under the row it belongs to and closes back into it. Good.
- *Hierarchy*: on a desk row with Awaiting claim and the trial, two badges sit side by side. Keep the trial badge lavender and the state badge in its own tone, so they read as two facts. A risk, acceptable.

**B**
- *Direct manipulation*: tapping a length is a decision of one touch, and the date headline makes the outcome the hero. Good.
- *Hierarchy*: a 28 px date in a drawer is the loudest thing on the pane. It is right for the moment, but heavier than the portal's Operate mode (DESIGN.md › Surface). A risk.
- *Restraint*: the column and the filter chip add permanent chrome for something that matters only in the last week of a trial. A cost.
- *Spatial consistency*: the Change length pane swap follows the drawer rule (swap the body, never a drawer on a drawer). Good.

**C**
- *Clarity / one obvious next step*: pane 2 has one subject, and the primary button names the outcome ("Add with trial"). Good.
- *Fluidity / fewest steps*: it adds a Next to every set-up, including the many with the default. That cost is paid on the most common path. A risk.
- *Feedback*: the ±7 stepper gives a physical feel and a big, safe target (44 px). Good.
- *Placement*: putting the trial date in the Action column turns an action slot into status. That breaks the column's meaning (a slot for verbs). A risk.

**Recommendation: A.** It gives a trial at set-up with no extra step and no new chrome, so the settled default (on, at the cap) costs the accountant nothing (principles 2 and 3). If Basel wants faster scanning later, B's "Ending this week" chip can be added to A on its own.

## 7. Notes for the planner (plan.md)

1. **Return the last covered day, not only `endsAt`.** T2 sets `expiresAt` = 00:00 Jerusalem on start + days, while every screen shows the last covered day (one day earlier). Add `lastDay` (YYYY-MM-DD, Jerusalem) and `startDay` to `ProvisionedCustomerRow.trial` and to `billing.accountantTrial`. Otherwise the portal, the mail (MUT-1355) and the phone later each do the minus-one themselves. `startDay` feeds "Started 12 Nov" and the live preview in Change length.
2. **Live end-date preview** before set-up: the portal computes start = today (Jerusalem) and last = today + days − 1. Put a small shared helper next to `format/dates.ts`, with a test at 23:50 Jerusalem (risk "Clock" in shape.md).
3. **No plan preselected** after the pilot: `TRIAL_PLAN_REQUIRED` becomes a client-side field error too (the server check stays).
4. **Prices follow the form's country** (`planPriceRowsOf(priced, country)`, as `TakeCardPane` does): a JO client sees its own currency, not ₪.
5. **`trialPolicy` comes with the desk list**, so an Add client drawer opened straight from the URL needs a loading state for the trial section until the list arrives. Without that, the drawer would briefly show the no-trial form.
6. **TRIALS_OFF at submit:** the banner action "Add without trial" resubmits the same body without `trial` under a new idempotency key (the body changed).
7. **The desk's 7-day "ends soon"** and the client's 3-day butter chip are portal rules; nothing new is needed from the API.
8. `billing.accountantTrial.givenBy.name`: show the accountant's office name if the account has one (profile name), else the person's display name.
