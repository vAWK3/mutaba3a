# MUT-1101 UX: pilot end, recap, grace, paid plan

ux-architect (epic-ops), 2026-12-03. Inputs: `research.md`, `shape.md`, the epic and MUT-1102..1109, the approved pilot board
(`docs/designs/pilot-testers-business-plan.md`), and the code on `origin/mac-main` (portal `PilotBilling.tsx`,
`BillingDrawer.tsx` incl. the `pilotEnded` panel, `TrialBanner.tsx`, `operator/pilot.ts`; phone `pilot_billing_section.dart`,
`pilot_moments.dart`, MColors and MText). Wireframes: `wireframes.html` in this folder (A/B/C, en/ar/he, light/dark,
every state below). No new art: the `pilot-ended` scene already exists on web and phone and is reused, so there is no
`claude-design-brief.md`.

Corrections from the planner's code survey are applied: hours are never hidden (round down, "about N hours", minutes
under one hour, Basel in MUT-1103); the Home line follows the `TrialBanner` rule (hide for 3 days, not hideable in the
last 3 days); push is never the only channel (a tester may have no push device); `User.phone` gives the wa.me link; the
launch coupon covers Solo, Business and Firm yearly.

---

## 0. The three alternatives

| | A · Inline (recommended) | B · "Your pilot" page | C · Moments |
|---|---|---|---|
| Thesis | The end of the pilot lives where the pilot already lives: one quiet Home line, and the Pilot panel in Billing grows a recap card and a one-step "Choose a plan". | The recap deserves its own place: one "Your pilot" page that every mail, the Home line and the phone open, with the recap on one side and the plan on the other. | Speak only at the moments that matter: at 30, 7 and 1 days, on the end day and when Starter starts, a sheet appears once on the next visit with the date, the recap and one button. |
| Best at | Least new surface; reuses MUT-753/754 and the `pilotEnded` state; calm; one link target for mails. | The recap reads as the product's "thank you"; the desktop width is used; easy to share with the accountant; one clear URL for the operator to send on WhatsApp. | Nobody misses the date even if they never open Billing; each stage is a single, unmistakable moment. |
| Costs | The recap sits inside a drawer, so it is smaller and less memorable; the panel gets longer (status, recap, offer, limits, plans). | A new route and page on the portal and a new screen on the phone; two places show plan state (page and drawer) and must agree. | Interrupts work at month end (VAT week); five sheets per person; needs "shown once" state per stage across devices; most likely to feel like a sales push. |
| Learns from | Xero (plan change in place, data stays, a few clicks); Wave (free tier as the landing place); Morning's quiet in-app line. | Spotify Wrapped / Grammarly insights (3 to 4 big personal numbers, one button); Loom's "now on Starter" notice. | YNAB (7 days), Grain and Squarespace (1 day), Loom (downgraded notice), the existing pilot Welcome sheet (MUT-755/756). |
| Portal | Home line → Billing drawer, Pilot panel: status, recap card, offer line, Choose a plan → checkout step (preselected) → Stripe. | Home line → `/pilot` page (recap left, plan right, Choose a plan → Stripe). Billing's Pilot panel shows one "Your pilot" row. | Stage sheet over Home (recap + Choose a plan / Later); otherwise the A Home line and A panel. |
| Phone | Billing › Pilot section: status, recap card, no price, no button. | Billing › Pilot row → "Your pilot" screen with the recap. | Stage sheet on Capture (like the Welcome) with the recap and "Done"; no price, no button. |

**Recommendation: A.** It respects attention (principle 5) at the busiest time of the month, adds no new place to learn
(principle 3, Apple *Familiarity*), and each mail opens exactly one thing: the Billing drawer at the Pilot panel
(principle 1). The recap's weight comes from its numbers, not from a page; with five testers, Basel's own WhatsApp message
is the memorable moment, and the operator list (same in all three) supports it. Take one idea from B: the recap card has
a stable deep link (`/?billing=pilot#recap`) so the operator and the mails can open it directly.

---

## 1. Information architecture

### Objects and names

| Object | en | ar | he | Notes |
|---|---|---|---|---|
| Pilot (the free period) | Pilot | التجربة (chip: تجريبي) | פיילוט | existing strings |
| End date | Ends {date} | تنتهي في {date} | מסתיים ב-{date} | existing |
| Grace (7 days after the end) | — (never named) | — | — | shown only as "Pilot ended · Starter on {date}"; the word "grace" never appears (principle 8) |
| Starter | Starter | البداية (برنامج البداية) | התחלה (מסלול התחלה) | existing |
| Plans | Solo · Business · Firm | مستقل · تجاري · مؤسسة | עצמאי · עסקי · {Firm, see D11} | |
| Recap | Your pilot | تجربتك | הפיילוט שלך | card title (A), page title (B), sheet title (C) |
| Transactions recorded | transactions recorded | حركة مسجّلة | תנועות שנרשמו | same count as Recent / the ledger |
| Allocation numbers | allocation numbers | رقم تخصيص | מספרי הקצאה | existing term `allocationNumberLabel` |
| Time saved | about {n} hours saved | نحو {n} ساعة وُفّرت | כ-{n} שעות נחסכו | minutes under one hour |
| What Starter drops | On Starter | على برنامج البداية | במסלול התחלה | list header; only lines they used |
| Launch offer | 50% off the first year | خصم 50% على السنة الأولى | 50% הנחה על השנה הראשונה | yearly only, until the end date |
| Plan manager | Managed by {name} | يديره {name} | מנוהל על ידי {name} | co-owner view |
| Operator list | Pilot ending | تجارب تنتهي | פיילוטים שמסתיימים | operator console tab; operator UI is ar/en |

### Where it lives

- **Portal (creator):** Home (Owed) quiet line → Billing drawer › Pilot panel (A). Checkout is a step inside the drawer
  that hands off to Stripe Checkout. After Starter: the existing `pilotEnded` panel gains the recap card.
- **Portal (co-owner):** same Home line without an action word; same Pilot panel without plans, offer or button; a
  "Managed by" line instead.
- **Phone:** Settings › Billing › Pilot section (MUT-756). Push at 7 and 1 days opens Billing. No price, no plan action.
- **Mail:** six stages, creator and co-owner variants; every link opens the portal Billing drawer at the Pilot panel
  (creator: with the checkout step preselected from d7; co-owner: the panel with "Managed by").
- **Operator:** Operator console › "Pilot ending" (a filter-tab beside Accounts' Pilot filter from MUT-757), rows ordered
  by days left; each row links to the account page.

### Entry points (principle 1)

| Moment | Entry | Opens |
|---|---|---|
| Mail at 30/14/7/1/end/Starter | button | portal, Billing › Pilot (creator d7 to end: the checkout step with plan, yearly and offer set) |
| Push at 7 and 1 days (when a device has push) | notification | phone Billing › Pilot |
| Opening the portal | Home line | Billing › Pilot |
| Opening the phone's Billing | Pilot section | in place |
| Basel's WhatsApp | link in the copied message | portal, Billing › Pilot (`/?billing=pilot`) |

---

## 2. Journey

### Creator (Sima, مغسلة سيما, Business pilot, ends Sunday 28 February 2027)

| When | Surface | Sees | Feels / does |
|---|---|---|---|
| Fri 29 Jan (30 d) | Mail, Home line | "Your pilot ends Sunday 28 February" + recap | Notes the date; most ignore. |
| Sun 14 Feb (14 d) | Mail | 14 days left + recap so far | — |
| Sun 21 Feb (7 d) | Mail, push, Home line (stronger) | recap, "Business · yearly · ₪395 first year" button | Decides; may ask the accountant. |
| Sat 27 Feb (1 d) | Mail, push | "Ends tomorrow" | Last day for the offer. |
| Sun 28 Feb (end) | Mail, Home line | "Your pilot ends today" | Last offer day. |
| 1 to 7 Mar (grace) | Home line, panel | "Pilot ended · Starter on 8 March"; normal yearly price | Nothing breaks; can still pay. |
| Mon 8 Mar | Mail ("now on Starter"), panel | recap, "On Starter" list, "Nothing is deleted." | Continues free or pays. |
| Paid at any point | — | Every pilot message stops; panel shows the plan | Quiet success (principle 5). |

Hundredth visit: the Home line shows once a session; hidden for 3 days on tap; in the last 3 days and in grace it cannot
be hidden but stays one line.

### Co-owner (Rami, co-owner of مغسلة سيما)

Gets the same six mails, worded for him ("Sima Khoury manages the plan"), with "View the plan" (D9). In the portal and
the phone he sees the date, the same recap (of the shared business), and "Managed by Sima Khoury"; never a price or pay
button. If Sima pays, his mails stop too.

### Operator (Basel)

Opens "Pilot ending" each morning: five rows ordered by days left; per row, stage reached, paid or not, the recap
headline, last sign-in, co-owners. Taps "Copy message" (the tester's language) or the WhatsApp icon (opens wa.me with the
message filled) and sends it from his own phone. Extension = revoke + new grant on the account page; the row then shows
the new date and stage "—" (the series restarts from the new end date).

---

## 3. Flows and edges

### F1 Creator pays from a mail (happy path, A)
1. Mail d7 → "Choose a plan · Business yearly ₪395 first year".
2. Portal opens (signed in; if not, sign-in then the same destination) → Billing drawer, checkout step: plan Business
   (the granted tier), Yearly selected, "₪790 → ₪395 first year + VAT", "Change plan" link under it, primary
   "Continue to payment".
3. Stripe Checkout (coupon applied server-side) → back to the drawer: plan shown, toast "Business is active" (existing
   success). Home line gone; series stops.

### F2 Paid mid-series
Any stage after payment: no mail, no push, no Home line. The Pilot panel is replaced by the paid plan (existing rule: the
pilot is hidden once Stripe covers the person), so the recap card goes with it. The operator row shows
"Paid · Business yearly · offer".

### F3 Revoked
Operator revokes without a new grant: the person falls through to Starter at once (no grace: grace belongs to a natural
end). No mail is sent by the series; the operator writes personally. Row disappears from "Pilot ending" (shows in
Accounts with "Ended").

### F4 Extended (revoke + new grant)
New end date; stages recompute from it; stages already sent for the old date are not repeated unless the new date
reaches them again (e.g. new 30-day point). Panel shows the new date at once. Offer window moves with the new end date
(it is "until their own end date").

### F5 Two devices
The Home line's "hide for 3 days" is stored on the server (TrialBanner precedent), so it holds on every device. Push is
sent to every registered device once per stage. The recap is server-computed, so phone and portal show the same numbers.

### F6 Offline / error
- Phone offline: the Pilot section shows the cached date and the last cached recap with "As of {time}"; no recap cached
  → the recap card shows "Can't load the recap · Try again". The date always shows (it is in the billing response).
- Portal recap call fails: the card shows the same one-line error with Try again; the rest of the panel works.
- Checkout start fails: inline error in the step, the button stays; no partial state.

### F7 Offer expired while in grace
On 1 March the checkout step shows the normal yearly price "₪790 a year + VAT" with no strike-through and no mention of
the ended offer (no fake urgency, avoid #1). Mails in grace carry no offer.

### F8 Co-owner taps "View the plan"
Portal, Billing › Pilot panel (co-owner variant). No checkout route exists for him; a crafted checkout URL returns the
same panel.

### F9 Recap under one hour
Counts show as always; time line reads "about 40 minutes saved". A count of 0 hides its line (no "0 allocation
numbers"). If every count is 0, the card shows only the date block (no recap card).

### F10 Creator with low usage
Same series; the operator list flags it (recap headline in muted ink) so Basel can offer an extension personally
(research steal #5). No in-product extension request in v1.

### F11 Starter after grace
The existing `pilotEnded` panel (illustration `pilot-ended`) + recap card + "On Starter" list of only what they used +
"Nothing is deleted." + Choose a plan (normal prices). Phone: the same without price/button.

---

## 4. State inventory

### Portal Home line (A and B; C uses it between sheets)
| State | Line | Action | Hide |
|---|---|---|---|
| > 30 days | none | | |
| 30 to 8 days | "Pilot · ends Sun 28 Feb" | Choose a plan (co-owner: none, line opens panel) | 3 days |
| 7 to 4 days | butter tone, "7 days left · ends Sun 28 Feb" | Choose a plan | 3 days |
| 3 to 0 days | butter, "Ends tomorrow" / "Ends today" | Choose a plan | no |
| Grace | butter, "Pilot ended · Starter on Mon 8 Mar" | Choose a plan | no |
| Starter | none (the mail and panel carry it) | | |
| Paid, revoked | none | | |

### Portal Billing › Pilot panel (A)
| State | Header | Recap card | Offer / price | Action |
|---|---|---|---|---|
| d30, d14 | Pilot · Free until Sun 28 Feb | counts + time | "50% off the first year · until 28 Feb" | Choose a plan |
| d7..d1, end | N days left · Ends … | same | same | Choose a plan (primary) |
| Grace | Pilot ended · Starter on Mon 8 Mar | same | normal yearly price | Choose a plan |
| Starter | Starter (existing `pilotEnded` + scene) | same + "On Starter" list + "Nothing is deleted." | normal prices | Choose a plan |
| Co-owner (any) | same header | same | none | "Managed by Sima Khoury" |
| Recap < 1 h | | "about 40 minutes" | | |
| Recap error | | "Can't load the recap · Try again" | | |
| Paid | panel replaced by the paid plan | | | |
| Checkout step | Business · Yearly (Monthly) · price | | | Continue to payment; Change plan |

### Phone Billing › Pilot section
| State | Status | Recap | Other |
|---|---|---|---|
| d30..end | chip + "Ends Sun 28 Feb" | card | limits, plans (limits only), Write to us |
| Grace | "Pilot ended · Starter on Mon 8 Mar" | card | |
| Starter | Starter + `pilot-ended` scene | card + "On Starter" list + "Nothing is deleted." | |
| Co-owner | + "Managed by Sima Khoury" | card | |
| Offline | same, recap "As of 09:14" | cached | |
| Error | | "Can't load the recap · Try again" | |
| Paid | the paid plan's section | none | |

### Mail (per stage, creator / co-owner)
d30, d14, d7, d1, end, Starter. Suppressed: paid, revoked, unsubscribed from the series ("Stop these mails" stops only
this series), bounced. Co-owner who is also a creator of another pilot gets each mail once per pilot.

### Operator "Pilot ending"
Row states: in pilot (N days left), grace (N grace days left, butter), Starter (ended, muted), paid (mint chip). Empty:
"No pilots end in the next 30 days". Error: existing QueryView. Phone unknown: no WhatsApp icon, "Copy message" only.

---

## 5. Copy deck

Dates: ar Levantine months, Latin digits (الأحد 28 شباط 2027); he Gregorian (יום ראשון, 28 בפברואר 2027); en
(Sunday 28 February 2027; short "Sun 28 Feb"). Prices "+ VAT" / "+ ض.ق.م" / "+ מע״מ". Placeholders in braces.
Native review of ar and he before release (research §3).

### 5.1 Portal and phone

| Key | en | ar | he |
|---|---|---|---|
| homeLine.ends | Pilot · ends {date} | التجربة · تنتهي {date} | פיילוט · מסתיים {date} |
| homeLine.daysLeft | {n} days left · ends {date} | بقي {n} أيام · تنتهي {date} | נותרו {n} ימים · מסתיים {date} |
| homeLine.tomorrow | Pilot ends tomorrow | تنتهي التجربة غدًا | הפיילוט מסתיים מחר |
| homeLine.today | Pilot ends today | تنتهي التجربة اليوم | הפיילוט מסתיים היום |
| grace.line | Pilot ended · Starter on {date} | انتهت التجربة · البداية من {date} | הפיילוט הסתיים · התחלה מ-{date} |
| action.choose | Choose a plan | اختيار البرنامج (D10) | בחירת מסלול |
| action.hide | Hide for 3 days | إخفاء لمدة 3 أيام | הסתרה ל-3 ימים |
| recap.title | Your pilot | تجربتك | הפיילוט שלך |
| recap.transactions | {n} transactions recorded | {n} حركة مسجّلة | {n} תנועות נרשמו |
| recap.allocations | {n} allocation numbers | {n} رقم تخصيص | {n} מספרי הקצאה |
| recap.hours | about {n} hours saved | نحو {n} ساعة وُفّرت (plural: ساعة/ساعتين/3–10 ساعات/11+ ساعة) | כ-{n} שעות נחסכו |
| recap.minutes | about {n} minutes saved | نحو {n} دقيقة وُفّرت | כ-{n} דקות נחסכו |
| recap.basis (one tap) | 4 min per transaction · 8 min per allocation number | 4 دقائق لكل حركة · 8 دقائق لكل رقم تخصيص | 4 דק׳ לתנועה · 8 דק׳ למספר הקצאה |
| recap.since | Since {date} | منذ {date} | מאז {date} |
| recap.error | Can't load the recap | تعذّر تحميل الملخّص | לא ניתן לטעון את הסיכום |
| recap.retry | Try again | إعادة المحاولة | ניסיון חוזר |
| recap.asOf | As of {time} | حتى {time} | נכון ל-{time} |
| starter.dropsTitle | On Starter | على برنامج البداية | במסלול התחלה |
| starter.dropTax | Allocation numbers by hand | أرقام التخصيص يدويًا | מספרי הקצאה ידנית |
| starter.dropBusinesses | {used} businesses → 1 | {used} ملفات تجارية ← 1 | {used} עסקים ← 1 |
| starter.dropDocs | {used} documents in {month} → 3 a month | {used} مستندًا في {month} ← 3 في الشهر | {used} מסמכים ב{month} ← 3 בחודש |
| starter.dropScans | {used} scans in {month} → 12 a month | {used} مسحًا في {month} ← 12 في الشهر | {used} סריקות ב{month} ← 12 בחודש |
| starter.kept | Nothing is deleted. | لن يُحذف أي شيء. | שום דבר לא נמחק. |
| offer.line | 50% off the first year · until {date} | خصم 50% على السنة الأولى · حتى {date} | 50% הנחה על השנה הראשונה · עד {date} |
| checkout.yearly | Yearly | سنوي | שנתי |
| checkout.monthly | Monthly | شهري | חודשי |
| checkout.firstYear | {price} first year + VAT | {price} للسنة الأولى + ض.ق.م | {price} לשנה הראשונה + מע״מ |
| checkout.perYear | {price} a year + VAT | {price} في السنة + ض.ق.م | {price} לשנה + מע״מ |
| checkout.continue | Continue to payment | المتابعة إلى الدفع | המשך לתשלום |
| checkout.change | Change plan | تغيير الباقة | שינוי מסלול |
| coOwner.managedBy | Managed by {name} | يديره {name} | מנוהל על ידי {name} |
| push.d7 | Pilot ends {date} | تنتهي التجربة {date} | הפיילוט מסתיים {date} |
| push.d1 | Pilot ends tomorrow | تنتهي التجربة غدًا | הפיילוט מסתיים מחר |
| op.title | Pilot ending | تجارب تنتهي | — (operator is ar/en) |
| op.cols | Tester · Left · Stage · Plan · Recap · Last sign-in · Co-owners | المختبِر · المتبقّي · المرحلة · الباقة · الملخّص · آخر دخول · الشركاء | |
| op.copy | Copy message | نسخ الرسالة | |
| op.copied | Copied | نُسخت | |
| op.empty | No pilots end in the next 30 days | لا تجارب تنتهي خلال 30 يومًا | |

Note on "Choose a plan": the existing portal says برامج الاشتراك / برنامج for plans; the research proposes الباقة. Keep
the shipped word (برنامج) everywhere for one vocabulary: **اختيار البرنامج** unless the glossary (MUT-1047..1051) says
otherwise; the wireframe shows اختيار البرنامج. (D10)

### 5.2 Mails (subject · body lines · button). Creator first, co-owner after "/".

Body pattern: date line, recap block (counts, time), one stage line, button, footer ("Stop these mails" · reply reaches
Basel). The recap block is the same in every stage (counts as of the send).

| Stage | en | ar | he |
|---|---|---|---|
| d30 subject | Your pilot ends Sunday 28 February | تنتهي تجربتك يوم الأحد 28 شباط | הפיילוט שלך מסתיים ביום ראשון, 28 בפברואר |
| d30 line | Then Starter, free. | ثم برنامج البداية مجانًا. | לאחר מכן מסלול התחלה, בחינם. |
| d14 subject | 14 days left · {n} transactions so far | بقي 14 يومًا · {n} حركة حتى الآن | נותרו 14 ימים · {n} תנועות עד עכשיו |
| d7 subject | 7 days left in your pilot | بقيت 7 أيام على نهاية تجربتك | נותרו 7 ימים לפיילוט |
| d7 line | 50% off the first year of a yearly plan, until 28 February. | خصم 50% على السنة الأولى من الاشتراك السنوي، حتى 28 شباط. | 50% הנחה על השנה הראשונה במסלול שנתי, עד 28 בפברואר. |
| d1 subject | Your pilot ends tomorrow | تنتهي تجربتك غدًا | הפיילוט שלך מסתיים מחר |
| end subject | Your pilot ends today | تنتهي تجربتك اليوم | הפיילוט שלך מסתיים היום |
| end line | Business stays on until Sunday 7 March. Starter from Monday 8 March. | يبقى برنامج تجاري حتى الأحد 7 آذار. البداية من الإثنين 8 آذار. | מסלול עסקי נשאר עד יום ראשון, 7 במרץ. התחלה מיום שני, 8 במרץ. |
| starter subject | You're now on Starter | أنت الآن على برنامج البداية | עברת למסלול התחלה |
| starter line | Nothing is deleted. | لن يُحذف أي شيء. | שום דבר לא נמחק. |
| button (creator d30, d14, grace) | Choose a plan | اختيار البرنامج | בחירת מסלול |
| button (creator d7..end) | Business yearly · ₪395 first year | تجاري سنوي · 395 ₪ للسنة الأولى | עסקי שנתי · ₪395 לשנה הראשונה |
| co-owner line | Sima Khoury manages the plan. | تدير سيما خوري الاشتراك. | סימה ח'ורי מנהלת את המסלול. |
| co-owner button | View the plan | عرض الاشتراك | צפייה במסלול |
| footer | Stop these mails · Reply to reach Basel | إيقاف هذه الرسائل · للرد على باسل، أجب على هذه الرسالة | הפסקת המיילים האלה · אפשר להשיב למייל כדי להגיע לבסל |

Risk 3 (shape): the offer is a price on the button and one d7 line only; every mail has List-Unsubscribe for this series.

### 5.3 Operator WhatsApp message (copied, tester's language, Basel edits before sending)
- ar: «مرحبًا سيما، تنتهي تجربة متابعة يوم الأحد 28 شباط. سجّلتِ 137 حركة و41 رقم تخصيص. خصم 50% على السنة الأولى حتى 28 شباط: {link}»
- he: «שלום סימה, הפיילוט של MTB3A מסתיים ביום ראשון, 28 בפברואר. רשמת 137 תנועות ו-41 מספרי הקצאה. 50% הנחה על השנה הראשונה עד 28 בפברואר: {link}»
- en: "Hi Sima, your MTB3A pilot ends Sunday 28 February. You recorded 137 transactions and 41 allocation numbers. 50% off the first year until 28 February: {link}"
In grace: the offer clause becomes "Starter from Monday 8 March". (Arabic gender: the message uses the tester's
stored form of address if known; otherwise masculine, D12.)

---

## 6. Decisions

| # | Decision | Principle | Research / precedent |
|---|---|---|---|
| D1 | Recommend A (inline in the Pilot panel) | 5 Calm, 3 Fewest decisions | Xero plan change in place; Wave free tier |
| D2 | Every link (mail, push, Home line, WhatsApp) opens one destination: Billing › Pilot | 1 Starts where they are | Basecamp one-button mail |
| D3 | Creator's mail button from d7 is the price itself ("Business yearly · ₪395 first year") and opens the checkout step preselected; one confirm then Stripe | 3 Fewest decisions, 2 Nothing to set up | Xero "few clicks, prefilled" |
| D4 | Counts first, time second, "about", rounded down, minutes under an hour; basis one tap away | 8 Says only what's needed; honesty | research §4; Grammarly |
| D5 | "On Starter" lists only what they used, as used → limit | 8 | research steal #6; avoid inflated loss |
| D6 | Grace is never named; one line "Pilot ended · Starter on {date}" | 8, 5 | Loom status notice |
| D7 | Home line follows TrialBanner: hide 3 days, not hideable in the last 3 days and in grace; silent once paid | 5 Calm | MUT-418/426; research avoid #4 |
| D8 | Offer expired in grace shows the normal price, no strike-through, no "expired" | 5 | research avoid #1 (NordPass) |
| D9 | Co-owner button reads "View the plan", not "Choose a plan"; page shows "Managed by" and no price | 8, 3 | shape risk 6 |
| D10 | Use the shipped Arabic word برنامج (اختيار البرنامج), not باقة | 7 Arabic first, consistency | shipped `plansTitle` برامج الاشتراك |
| D11 | Hebrew Firm name: the phone ships `billingPlanFirm` = "עסק", which clashes with Business "עסקי"; flag to the MUT-1047 glossary owner, wireframe shows "משרד" as placeholder | 7 | MUT-682 |
| D12 | WhatsApp text is copied, never sent automatically; Basel edits | 5; legal | research §5 (personal channel) |
| D13 | Push never carries the decision; mail and portal do (a tester may have no push device) | 4 Survives interruptions | planner correction 3 |
| D14 | Revoke has no grace and no series mail; extension recomputes stages | 3 | MUT-752 P3 |
| D15 | Phone shows no price, no plan action, no website link (store rule) | store rule | MUT-364 D1, Basel 2026-11-26 |
| D16 | No new art: reuse `pilot-ended` scene; recap uses type, not illustration | Apple *Purpose* | existing assets |

---

## 7. Phone store-rule conflict (decision for Basel)

MUT-1107's text says the phone's "Choose a plan opens the portal checkout". Basel's rule of 2026-11-26 says the phone
shows the limit only: no upgrade button, no website link, no in-app purchases (and the shipped pilot section already shows
no price, MUT-364 D1).

| Option | Phone shows | Risk |
|---|---|---|
| **1 (recommended)** | Date, recap, "On Starter" list, "Managed by" for co-owners. No price, no button, no link, no "on the website" line. Push at 7 and 1 days opens Billing. Paying happens from the mail or the portal. | The phone alone cannot convert; mails carry it (they reach every tester). |
| 2 | Option 1 plus a plain non-link line "Plans are chosen on mtb3a.com" | Steering text; reviewers may read it as a link-out. |
| 3 | The ticket as written: "Choose a plan" opens the portal checkout | Breaks the store rule (App Store 3.1.1 / Play payments); rejection risk for the whole release. |

Recommendation: **1**. MUT-1107's acceptance criterion should be reworded to "the phone shows the date and the recap; no
price, button or link".

---

## 8. Apple-design checklist (run on A; B and C noted where they differ)

| Principle (apple-design) | Check | Result |
|---|---|---|
| Purpose | Each surface earns its place? | A adds one card and one step, no new page. B adds a page (cost). C adds five sheets (cost). |
| Agency | Choice and forgiveness | Monthly/Yearly and "Change plan" inside the step; Stripe is the commit; nothing irreversible happens in-app; Starter deletes nothing. |
| Responsibility | Honest numbers, consent | Hours from a published basis, rounded down; offer only as a price; unsubscribe per series; WhatsApp is manual. |
| Familiarity | Same patterns as today | Home line = TrialBanner; panel = Pilot panel; checkout = existing Subscribe step; operator = Accounts rows. |
| Flexibility | Phone, desktop, RTL, Dynamic Type | Desktop uses width (panel + checkout side by side in B; drawer in A); phone 390 pt single column; recap numbers wrap at the largest text size, numbers above labels. |
| Simplicity | One obvious next step | One primary per surface: "Choose a plan" (creator) or none (co-owner, phone). |
| Craft | Tokens, type | MColors / --m-* only; numbers in IBM Plex Mono (MText.figure 40 / label 13), labels in Thmanyah Sans; butter tone only for the last 7 days and grace, always with words. |
| Delight | The intended feeling | "Calm and recognised": their own numbers, no confetti. |
| Response / feedback | Press feedback | Buttons scale 0.96 on press (`MMotion.pressScale`, 120 ms); checkout step slides from the panel's button and back (spatial consistency); reduced motion = 200 ms cross-fade. |
| Wayfinding | Where am I, how do I leave | Checkout step has Back to the panel; drawer close returns to Home; mail links land in the same place every time. |
| Accessibility | Contrast, order, targets | Recap reads as "137 transactions recorded" in one label; Home line is a single link + button, 44 pt; butter tone AAA ink; VoiceOver order: status, recap, offer, action. |
| Multimodal | Haptic | Phone: none (no action on the phone). Portal: none. |

---

## 9. Open decisions for Basel (one inbox item with the wireframes)

1. Pick A, B or C (recommended A).
2. Phone store rule vs MUT-1107 text (recommended option 1, reword the AC).
3. Mail deck: approve the six stages and the co-owner wording ("View the plan", "Sima Khoury manages the plan").
4. Arabic verb: اختيار البرنامج (shipped vocabulary) vs اختيار الباقة (research).
5. Hebrew Firm name (shipped "עסק" clashes with "עסקי").
