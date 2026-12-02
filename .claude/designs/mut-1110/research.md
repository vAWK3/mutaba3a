# MUT-1110 Consent engine: research

Planner: epic-ops planner (plan-mut-1110, lane app-2), 2026-12-03.
Verification: the competitor patterns below come from the planner's knowledge of these apps as
of 2026; **none was re-checked on a live page in this run** (no web fetch on this lane). Treat
each as a pattern to test in the wireframes, not as a verified fact. Our own data and code
below are verified.

## 1. What we have today (verified, code at mac-main 2026-12-03)

| Ask | Surface | Code | Copy today (ar / en) | Answer kept |
|---|---|---|---|---|
| Usage analytics (MUT-157) | phone | `lib/presentation/screens/analytics/usage_prompt_sheet.dart`, gate `usage_prompt_gate.dart`, store `analytics_store.dart` | «مشاركة بيانات استخدام مجهولة؟» + a 3-sentence body; buttons «مشاركة الاستخدام المجهول» / «ليس الآن» | Keychain `analytics_choice_v1`, this device; **cleared at sign-out**, so every new sign-in asks again |
| Usage analytics (MUT-155) | portal | `src/hosted/components/UsagePrompt.tsx` (inline info banner above the h1, B1 "never a dialog"), `portalAnalytics.ts`, toggle `UsageSwitchRow.tsx` under You › App | same as phone (`hosted.usage.*`) | `localStorage` `mutaba3a-portal-usage`; a yes is kept on the browser across sign-out (ADR-301), a first-run decline is not kept |
| Notifications (MUT-780) | phone | `lib/presentation/screens/client_books/push_ask_sheet.dart`, `PushCoordinator` (`push_asked_v1` Keychain flag) | «هل تريد إشعارًا عن العملاء الذين لم يستلموا حساباتهم؟» «السماح» / «ليس الآن» | device flag; the OS keeps the permission |
| AI receipt reading (MUT-1013) | server + phone/portal | `server/src/receipts/ai/consent.ts`: `RECEIPT_AI_CONSENT_VERSION = '2026-12'`, users' `receiptAi*` columns | review offer + switch | **server, per person, versioned**: the only consent already kept on the server with a version |
| Pilot watched sessions (MUT-777) | server | `users.pilotWatchConsentAt` | one yes | server, per person, unversioned |

Both usage asks: two equal-weight buttons (B2), nothing sent before a yes, the SDK isn't even
loaded before a yes (`docs/analytics/README.md` rule 4). The privacy policy's "Anonymous usage
counts" section (landing.json `privacyPolicy.usageAnalytics`) describes exactly that and says the
random ID is "kept only in your browser / on your phone … replaced when you sign out". It says
nothing about keeping the **answer**.

## 2. Usage data (PostHog project 304889, raw SQL, 90 days to 2026-12-02)

`analytics_opted_in` with `prompt = first_run`, `environment = production` (since the env tag,
2026-10-31): **iOS 8, Android 5, portal 10** (23 yeses in a month). Settings opt-ins: 2 in 90
days. `analytics_opted_out`: Android 5 production.

**The old question's yes rate cannot be computed.** A decline sends nothing (by design), so there
is no denominator in PostHog. The best proxy is first-run yeses ÷ new accounts in the same window
(server DB), which the server ticket reports once as the baseline. This is why MUT-1112 counts
both answers server-side, without a person.

Basel's trigger: two new users did not understand «مجهولة» and answered blind. The 3-sentence body
is read by nobody on a phone sheet; the title is the only thing seen.

## 3. The person's moment

- **Usage ask**: right after sign-in, the first time they reach Capture (phone) or Home (portal).
  They came to record something; any screen between them and that is friction. They decide in
  about two seconds, from the picture and the title.
- **Notifications ask**: right after a meaningful act (the accountant's first client added,
  MUT-780; later the daily check-in MUT-1003 and reminders MUT-606). They decide whether the
  app has earned the right to interrupt them.
- Device in hand: phone one-handed (often iPhone SE size), the portal on a work laptop.
  Arabic first, MSA register (Basel 2026-11-22), Hebrew behind MUT-682.

## 4. Similar apps (patterns; unverified this run)

| App | Moment | Pattern | Steal / avoid |
|---|---|---|---|
| **iOS App Tracking Transparency + Apple's own "Analytics" onboarding** | first launch | system sheet; Apple's own "Share iPhone Analytics" screen: icon, one-line title, **two equal buttons** ("Share" / "Don't Share"), link to "About Analytics & Privacy" | steal equal-weight labels that name the act ("Share" / "Don't share"), not "Allow"/"Not now". Avoid the long linked page |
| **Apple Privacy "nutrition labels"** (App Store) | store page | grouped lists: "Data Used to Track You", "Data Linked to You", "**Data Not Linked to You**", each item one or two words with an icon | steal the ✓/✗ list form: short nouns, grouped, scannable. This is the model for "what we take / never take" |
| **Signal** | onboarding, permission pre-prompts | illustration + one title + one line, then the system dialog; "Not now" leads on without nagging | steal illustration-first pre-prompt before the OS dialog; never re-ask |
| **Duolingo** | notifications pre-prompt after the first lesson | mascot illustration, "I'll remind you…", one button then system dialog | steal the timing (after a value moment). Avoid nudging: their "Remind me" is primary and "No thanks" is a ghost link, which breaks our B2 |
| **Monzo / Revolut** (banking) | permission asks (notifications, location) | full-screen step with illustration, 2–3 bullet benefits, primary + secondary | steal bullets instead of a paragraph. Avoid the bullet "benefits" sales tone: ours are facts (what we take) |
| **Telegram / WhatsApp** | contacts and notifications | very short title + system dialog; WhatsApp states "end-to-end encrypted" with a lock motif repeatedly | steal one recurring visual motif for "never taken" (our ✗ motif illustration) |
| **Google Play "Data safety"** | store page | "Data shared" / "Data collected" / "Data isn't encrypted" sections, each item a noun | confirms lists of nouns read fast in Arabic UIs too (Play is localised to MSA) |
| **GOV.UK / GDS cookie banner** | first visit | equal "Accept analytics cookies" / "Reject analytics cookies" buttons, same style, banner not dialog | steal equal style and "accept/reject X" naming on the portal; the banner form is today's portal form (B1) |

## 5. Content: words that read natural

- Arabic MSA, nouns not sentences: «المبالغ»، «الأسماء»، «ما تكتبه»، «موقعك»، «جهات الاتصال».
  «مجهول» is the word that failed: say what it means instead («غير مرتبط بحسابك»، «دون اسمك»).
- Titles as a plain question about the act: «هل نعدّ استخدامك للتطبيق؟» style, not about the data
  category. The ux-architect's copy deck settles the strings.
- Buttons name the act on both sides, equal: «مشاركة» / «عدم المشاركة» rather than «السماح» / «ليس الآن».
  "Not now" implies we'll ask again, which is now only true once (re-ask declined once).
- Hebrew formal: «שיתוף» / «לא לשתף»; nouns: «סכומים», «שמות», «מה שאתה מקליד».

## 6. Steal / avoid

Steal:
1. Apple's nutrition-label lists: ✓ taken / ✗ never taken as nouns of up to 4 words (Apple, Play).
2. Illustration-first pre-prompt before any OS dialog, OS dialog only after the in-app yes (Signal, Duolingo).
3. Equal-weight, act-naming buttons (Apple Analytics, GOV.UK).
4. Ask after a value moment, not at launch, for notifications (Duolingo, MUT-780 already does).
5. One recurring "never taken" motif across every ask (WhatsApp lock), so the second ask is recognised at a glance.

Avoid:
1. Primary/ghost button pairs that nudge yes (Duolingo, Monzo): breaks B2.
2. Paragraph explainers and "Learn more" links as the main content (failed today).
3. Benefit-selling bullets ("Help us improve!") in the ✓ list: the list is what we take, not why.
4. Re-asking a "no" repeatedly (dark pattern; Israel PPL Amendment 13 / GDPR consent must be free).
5. A dialog that blocks a portal page someone deep-linked to (an accountant opening a client link).
