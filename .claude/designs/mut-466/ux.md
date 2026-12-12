# MUT-466 UX: the welcome mail and the card-trial mails

ux-architect, epic-ops plan-mut-466, 2026-12-12. Scope: MUT-469 (welcome), MUT-1356 (card-trial mails), MUT-889 (recovery withheld). Inputs: `research.md`, `server/src/email/templates/{copy,look,layout}.ts`, `src/content/download-config.ts`, `src/hosted/router.tsx`, terms 2026-12-07 §4, `docs/i18n/arabic-copy.md`, memory `mail-redesign-epic-mut-466`.

## 0. No wireframe alternatives this time

None were drawn, on purpose:
- **Welcome:** Basel already approved its layout in the Claude Design mail kit (MUT-467, frame 1b full-bleed): the hello band with the onboarding header (`mail-header-hello-onboarding[-rtl]-2x.png`, already in `src/hosted/public/mail/v2`), three numbered steps with icon chips (`chip-client`, `chip-receipt`, `chip-insights[-rtl]`, all hello), the store badges, and a human sign-off. Three alternatives would reopen a decision he has made.
- **Card-trial mails:** they reuse the existing **trial** mood frame unchanged (chip, band, headline, body, the tinted details panel, one button, the raw link under it). These are billing notices, and the frame already carries `offer-renewing-soon`'s plan, day and price rows. Art: existing files only (MUT-533 precedent).

| Mail | Mood | Header | Chip |
|---|---|---|---|
| welcome (both variants) | hello | `onboarding` (rtl file for ar/he) | `success`; steps: `client`, `receipt`, `insights` |
| card-trial-7d, card-trial-3d | trial | `spot-calendar` | `calendar` |
| card-trial-last-day | trial | `plan-change-scheduled` (rtl file for ar/he) | `schedule` |
| card-trial-charged | trial | `spot-calendar` | `calendar` |

The only change to the kit: in the **approved** variant, Sign in is the one button and all three steps are text links (D4). Basel sees that on the desk.

## 1. Journeys

### (a) Verified self-service sign-up → welcome
1. Landing → `/signup` → "Finish signing up" mail (`finish-signup`) → `/setup`, where they set their first password (`account-setup.ts` with `first: person.passwordHash === null`).
2. **Today:** `password-changed` with `first: true` ("Your MTB3A password is set"). **New:** that first-time send becomes `welcome` (variant `signup`). Nothing else is sent for the first password.
3. Later password changes still send `password-changed` with `first: false` ("…was changed"). Not touched.
4. The person usually reads the mail on the phone between jobs. The button and links go to the portal. Signed in already (setup signs them in), so they land straight on the page; on another device they go through `/sign-in?next=…` and come back.

### (b) Review approved → welcome
1. Sign-up while review is on → `account-under-review` (unchanged) → operator approves.
2. **Today:** `account-ready` ("Your account is ready" + Sign in). **New:** `welcome` (variant `approved`) replaces it: the same subject the person waits for, a Sign in button, then the three steps as links.
3. If the same person sets their first password later, **nothing more is sent**: welcome is once per account, keyed `welcome:<userId>` in the send log. (The `first: true` password mail is dropped for them as well; a later change still sends "was changed".)

### (c) Card trial (Solo, 14 days, card on file; `SOLO_TRIAL_OFFER_SINCE` gates it)
| When | Mail | Stage key |
|---|---|---|
| 7 days before the end | card-trial-7d | **pending Basel** (Visa's ≥7-day rule) |
| 3 days before the end | card-trial-3d | promised by the terms |
| the last day, before the charge | card-trial-last-day | promised by the terms |
| after the first successful charge | card-trial-charged | promised by the terms |

- Cancelled during the trial → no further card-trial mails (each send re-reads the subscription; `cancel_at_period_end` or cancelled = skip). The account moves to Starter as the terms say.
- The card fails at the charge → **no** "charged" mail; the existing `card-failed` → `card-failed-reminder` path runs as today.
- Dedupe key per stage: `card-trial:<subscriptionId>:<stage>`. A reminder that can't be sent raises the operator alert (MUT-865), because a missed pre-charge reminder is the Duolingo failure.
- Overlap: a card-trial sign-up also triggers `paid-trial-welcome` ("Welcome to MTB3A", the receipts address) when Stripe creates the trialing subscription. With the new welcome that is two "Welcome" mails. Flagged for Basel (§7 D9).

## 2. Flows and state inventory, per mail

All mails: one language, `<html lang dir>`, RTL for ar and he, Arabic when the person has no language (ADR-077), Hebrew with the Hebrew font stack. Every link is a button or text link **plus** its raw URL in `<bdi dir="ltr">` (ADR-101). Amounts and card digits inside ar/he are isolated with FSI/PDI (U+2068/U+2069), as `offer-renewing-soon` does.

### welcome
| State | What shows |
|---|---|
| Images on | band + onboarding header, success chip, headline, body, steps 1-3 each with its chip, apps row with two badges, sign-off |
| Images off | header and chip alt text; the step numbers are **text** ("1", "2", "3"), never in the image, so the order survives; step 1's button is HTML (not an image); badges fall back to their alt text, which still links |
| Arabic / Hebrew | `-rtl` header and `insights` chip files; steps read right to left; numbers in Western digits |
| No language on the account | Arabic |
| A store has no link (`storeLinkUrl(...)` returns null) | that badge is left out; both null → the whole apps row (line + badges) is left out |
| Accountant or office member | same mail; the step links go to their own first profile (not the desk) because they come from the mail |
| Signed out when clicking a step | `/sign-in?next=<step path>` → after sign-in, the step page with the drawer open |
| Account with no profile | the step route shows the existing S11 "no profile" state (New profile) |
| Mailer down at send time | send log retries; nothing in the portal waits on this mail |

Variants: `signup` (step 1 = button) and `approved` (Sign in = button; steps 1-3 = text links).

### card-trial-7d / -3d / -last-day
| State | What shows |
|---|---|
| Normal | headline, one body line, details panel (plan + interval, charge day, price before VAT + VAT line, card ending), Manage billing button + raw link, cancel note |
| Images off | alt text; every fact is text in the panel |
| Monthly vs yearly | `{interval}`/`{per}` words; price from the subscription's own price |
| Plan name | Solo → «مستقل» (inside « » in Arabic), Solo in en/he |
| Card has no last 4 (e.g. wallet without card details) | the Card row is left out |
| Cancelled before the send | not sent |
| Trial already ended (job late) | 7d/3d not sent; last-day not sent after the charge |

### card-trial-charged
| State | What shows |
|---|---|
| Normal | headline, one body line, panel (amount charged incl. VAT, date, card ending, next payment), Manage billing button, Invoice link |
| No hosted invoice URL from Stripe | the Invoice link is left out |
| Charge failed | not sent; `card-failed` instead |

Dates: `{endDate}`, `{chargeDate}`, `{nextDate}` use a new full-date form of `mailDay` with the weekday (`dateStyle: 'full'`, still UTC so no zone moves the day; Arabic through `ARABIC_LOCALE` for the Levantine months). No times appear in any of these mails; if one is ever added it is 24-hour.

## 3. Welcome step links

Links are the same for every recipient: no profile id, no user id, no token. They need a profile-free entry, like `/capture` (`FirstProfileRedirect`). Recommended (planner's call, technical): three authed routes beside `/capture`, each redirecting to the person's first profile and keeping the drawer key and `from`:

| Step | Mail link | Lands on | Drawer |
|---|---|---|---|
| 1 Add a client (button) | `<PORTAL_ORIGIN>/start/client?from=welcome` | `/p/$profileId/clients?newClient=1` (Clients) | Add client opens (`newClient`, MUT-788) |
| 2 Record income (link) | `<PORTAL_ORIGIN>/start/income?from=welcome` | `/p/$profileId/owed?newIncome=received` (Income, Owed view) | Add income opens (`newIncome`, MUT-133) |
| 3 See what's owed (link) | `<PORTAL_ORIGIN>/start/owed?from=welcome` | `/p/$profileId/owed` (Income › Owed, the default view) | none |

- `from=welcome` is read once on arrival: the portal fires `welcome_mail_step_opened {step}` and drops `from` from the URL with a replace, so a reload or back doesn't fire it again.
- Planner checks: (1) which profile "first" means for a fresh self-service account (personal vs business) and whether Clients/Add income are offered there; if not, prefer the first business profile; (2) whether step 2 should open `received` or `owed` (I chose `received`: "record income" in the person's words is money that came in).

## 4. Recovery withheld (MUT-889)

When the mailer is unhealthy the server closes the recovery door (`GET /v1/self-service`: `recovery: false`, `signInCode: false`; signup closes too because it needs mail). The sign-in page then shows its **existing** state: no "Forgot your password?" link, no "Email me a sign-in code", and the existing help line in their place (`hosted.auth.help`: "Can't sign in? Ask the person who set up your account for a new password." / «لا تستطيع الدخول؟ اطلب كلمة مرور جديدة ممّن أعدّ حسابك.»). No new text. The line was written for accounts an operator set up and reads oddly for a self-service person; noted, not changed (§7 D10).

## 5. Copy deck (Draft until Basel approves)

The deck lives on the Review Desk: `~/Work/tools/epic-ops/state/review/mut-469-welcome-and-card-trial-mails.md` (every subject, preview line, headline, body line, button, row label, note and alt text, ar then en then he, for: welcome signup, welcome approved, card-trial 7-day (pending Basel), 3-day, last-day, charged). That file is the source; copy it from there into `copy.ts`.

Key strings, for reading here:

| Mail | ar | en | he |
|---|---|---|---|
| welcome signup, subject | أهلًا بك في متابعة | Welcome to MTB3A | ברוכים הבאים ל-MTB3A |
| welcome approved, subject | حسابك في متابعة جاهز | Your MTB3A account is ready | החשבון שלכם ב-MTB3A מוכן |
| steps | أضف زبونًا · سجّل دخلًا · شاهد المستحق لك | Add a client · Record income · See what's owed | הוספת לקוח · רישום הכנסה · צפייה בחוב הפתוח |
| sign-off | ردّ على هذه الرسالة وسيجيبك شخص من فريقنا. — فريق متابعة | Reply to this email and a person will answer. — The MTB3A team | השיבו להודעה זו, ואדם מהצוות יענה לכם. — צוות MTB3A |
| trial 7d/3d subject | تنتهي تجربتك المجانية في متابعة يوم {endDate} | Your MTB3A free trial ends on {endDate} | תקופת הניסיון החינמית ב-MTB3A מסתיימת ב-{endDate} |
| trial last day subject | تنتهي تجربتك المجانية في متابعة اليوم | Your MTB3A free trial ends today | תקופת הניסיון החינמית ב-MTB3A מסתיימת היום |
| charged subject | بدأ اشتراكك في برنامج «{plan}» في متابعة | Your MTB3A {plan} plan has started | המנוי במסלול {plan} ב-MTB3A התחיל |

Rules applied: no trial facts, prices or amounts in the welcome; plan word «برنامج» (never «باقة»); common words («ألغِ»، «نخصم»، «الدفعة»); MSA with the masculine-singular imperative the other mails use; glossary terms (المستحق, زبون as the portal says it, MTB3A in Latin script in en/he and «متابعة» in Arabic per `BRAND_NAME`); prices before VAT with the existing "plus VAT where it applies" line (site prices never carry VAT); the charged amount is what Stripe took, VAT included.

Language passes:
- **Arabic:** `arabic-copy-pass` loaded (classified: mail copy + billing → base skill's mail/push rules, `mena-product-localization`, `mena-pricing-packaging`). Checker `arabic_deslop.py --digits western`: 53 strings, 7/8 categories clean; the one hit is the English variables line (straight quotes in an English sentence), a false positive. Second pass from a different model family (GPT via `cleanse.sh`) ran; it changed one line (the charged mail's cancel note, adopted in all three languages). Badge alt texts carry `[verify]`: Apple's and Google's official Arabic and Hebrew badge wording must be copied, not written.
- **English:** `slopmonster` checker 4/5; the one hit is "MTB3A team" read as invented proof (false positive). Second pass (GPT) ran; no string changes.
- **Hebrew:** self-reviewed against the existing he mails (plural "you", the same billing words: מסלול, ניהול חיוב, מע״מ כשהוא חל). Needs a native read like the rest.

## 6. Analytics events

| Event | Properties | Fired where | When |
|---|---|---|---|
| `welcome_mail_sent` | `variant`: `signup` \| `approved`; `locale`: `ar` \| `en` \| `he` | server, after the mailer accepts the welcome (once per account, the `welcome:<userId>` key) | sign-up first password / review approved |
| `welcome_mail_step_opened` | `step`: `client` \| `income` \| `owed` | portal, on arrival at the step page with `from=welcome` (then `from` is dropped) | a step link was opened |
| `card_trial_mail_sent` | `stage`: `d7` \| `d3` \| `last_day` \| `charged`; `locale` | server, after the mailer accepts it | each stage |

No address, name, id, plan price, amount, card digits or dates in any property. Server events follow the `trial_started` pattern (`server/src/billing/trial-events.ts`, ADR-512): a structured log line by default, PostHog behind the server telemetry gate, no person profile. All three go into `docs/analytics/events.json` first (never skip events). Its shared `surface` description still says "the server never sends events (ADR-024, ADR-090)", which `trial_started` already contradicts; the planner should update that line and decide the `surface` value for server events.

## 7. Decisions

| # | Decision | Principle | Research |
|---|---|---|---|
| D1 | One welcome per account, replacing the first "password is set" and `account-ready`; key `welcome:<userId>` | 5 Calm; 3 Fewest decisions | Basel's intake call (one mail, not two); FreshBooks' series of pushes is what to avoid |
| D2 | Step 1 is the only button; steps 2 and 3 are text links | 3 Fewest decisions | Postmark on Basecamp: no single clear next step |
| D3 | Steps open the page with the add drawer already open | 1 Starts where they already are; 2 Nothing to set up | Drawer-first rule; `/capture` precedent for profile-free mail links |
| D4 | Approved variant: Sign in is the button, steps are links | 3 One obvious next step | `account-ready` carried Sign in; the person's first need is to get in |
| D5 | Sign-off invites a reply that reaches a person; Reply-To = the support desk address (MUT-892) | 8 Says only what's needed; human | Basecamp/Harvest replies reach support; Slack's no-reply welcome criticised |
| D6 | Card-trial mails show plan, price with currency, charge day with weekday, card last 4 (pending Basel) | 8 What they need to act, here: what, how much, when, which card | Postmark guide (date with weekday, which card); Stripe and Mastercard receipt rules |
| D7 | One "Manage billing" button for cancel and card change, and a cancel note with the exact last day | 3 Fewest decisions; 4 cancel in one click | Stripe reminder carries cancel and card links; Qoyod's support-only cancel to avoid |
| D8 | An extra reminder 7 days before (pending Basel); Stripe's own trial reminders stay off | 5 Calm: one sender, no double reminders | Visa ≥7-day rule (secondary sources); Stripe's hosted 7-day mail |
| D9 | Two welcomes for card-trial sign-ups (`paid-trial-welcome` + welcome): rename that one's subject or fold its line in; Basel's call | 5 Calm | Basel's "one mail, not two" |
| D10 | Recovery withheld: the existing no-recovery state, no new text | 8 No explainer hints | MUT-889 scope; minimal-copy rule |
| D11 | No new art; the kit's files plus existing trial art. Official store badges are required (the kit's redrawn ones can't ship) | Icons only from our set, brand marks excepted | MUT-467 export 4 note: badges redrawn, not official |
| D12 | Calm billing tone, no urgency or discounts in the trial mails | 5 Calm | FreshBooks "goes *poof*" pushes to avoid |
