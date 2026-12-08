# MUT-1222 Moments engine: research

Date 2026-12-04. Tags: [verified] = seen on a live page this session; [search] = from a search snippet or secondary source, not opened; [model] = my own proposal, not sourced. Patterns only; no competitor text copied.

## 1. The person's life

**Who.** Owners and office staff of established small businesses, firms and their accountants (Israel/Palestine, Arab world). They open the app to log or to check, not to browse.

**Rhythm.**
- Israeli authorised dealers (עוסק מורשה) report VAT every two months (Jan-Feb, Mar-Apr...), return and payment due the 15th of the following month; turnover above about NIS 1.725M reports monthly. Exempt dealers (עוסק פטור) file an annual turnover declaration instead. [search: Avalara VAT guide https://www.avalara.com/vatlive/en/country-guides/africa-and-middle-east/israel/israeli-vat-returns.html ; compliance calendar https://lookuptax.com/compliance-calendar/israel ; gov.il https://www.gov.il/en/service/vat-821]. Thresholds change yearly; confirm on gov.il before hard-coding any date logic.
- Logging is daily and in small bursts (right after a purchase or a receipt); review is batched at period end, when the accountant asks for files. Moments of "service" class (period due, owed, waiting) therefore cluster in the last 7-10 days before the 15th and at month end. [model: inferred from the VAT calendar, not measured]. The server catalog should know the period, not just the weekday.
- Devices: phone for capture (one-handed, often mid-task: shop, car, site), desktop portal for review and accountant work. Interruptions from the phone happen in the middle of other work, so a moment right after a save (a natural pause) is the least costly slot [model].

**What they do instead today.** Phone camera roll and WhatsApp threads to the accountant, a shoebox of receipts, calendar reminders for VAT day, and accountant chasing by message. Nothing in these asks them anything; the cost of a moment is the comparison with that silence.

**Cost of over-prompting (numbers, all consumer-app and dated).**
- Localytics 2016 survey (via MediaPost/WAN-IFRA): 46% said 2-5 push messages a week would make them disable push; 32% said 6-10 a week would make them stop using the app. [search: https://www.mediapost.com/publications/article/303809/the-more-pushing-the-merrier.html]
- Statista chart: 31% of smartphone users stop using an app once it reaches 6-10 pushes per week. [search: https://statista.com/statistics/826768/volume-push-notifications-prompt-smartphone-users-stop-using-app]
- Airship 2026 benchmarks: top reason users opt out is messages sent "too frequently" (Airship consumer survey); the article gives no opt-out-by-frequency figures. Median opt-in: Android 53.3%, iOS 48.85%; finance and insurance iOS 10th percentile 44.68%. 90th-percentile apps send about 188 pushes per iOS user per month. [verified: https://www.airship.com/mobile-app-push-notification-benchmarks-for-2026/]
- Counterweight: Airship 2017 (63M users) found weekly pushes correlate with much higher retention than none, and that opted-in users who get nothing churn. [search: https://www.airship.com/newsroom/urban-airships-mobile-app-retention-study-for-key-industry-verticals/] Vendor data, correlational.
- Caveats: the 2016 surveys are stated intent, consumer apps, old; one later survey says tolerance rose. A B2B bookkeeping app with a weekly rhythm sits at the low end of what consumers tolerate, which supports the proposed 3 pushes/week ceiling being a ceiling, not a target.

## 2. Similar apps and tooling

**1. Duolingo (notification bandit).**
- Mechanism: a bandit repeatedly picks among pre-written notification templates and learns which lead to a completed lesson; before, the choice was random. A recency penalty lowers the odds of a template the learner saw lately ("learners don't like seeing the same notification too often"). Templates are personalised by language and streak; scores compared only among similar learners. [verified: https://blog.duolingo.com/hi-its-duo-the-ai-behind-the-meme/]
- Paper: Yancey and Settles, "A Sleeping, Recovering Bandit Algorithm for Optimizing Recurring Notifications", KDD 2020: the Recovering Difference Softmax Algorithm handles novelty effects and conditional eligibility ("sleeping" = arm not eligible now; "recovering" = value dips after use and recovers with time); trained on 200M reminders over about 35 days. [search: https://research.duolingo.com/papers/yancey.kdd20.pdf, https://doi.org/10.1145/3394486.3403351; the PDF would not parse, so details come from the blog and snippet]
- Note: it optimises WHICH message and when, and the goal is the app's own metric (lesson done). It is not a user-facing budget.
- Controls: per-type toggles reported by third-party guides (practice reminders, friend streak alerts, new follower), unconfirmed against the official help page. [search: https://duolingoguides.com/how-to-turn-off-notifications-on-duolingo/]
- Complaint pattern: "subtle manipulation", guilt-style copy. [search: https://webdesignerdepot.com/?p=63683]

**2. Braze (frequency caps, prioritisation).**
- Caps per channel, per category, tag-filtered, or any channel; global "per day" caps follow the user's time zone and count calendar days, not rolling 24h; a cap counts each campaign or Canvas step send as one dispatch; iOS, Android and web push count as one shared push channel. A user over the cap skips that send but still advances in the Canvas. [search: https://braze.com/docs/user_guide/messaging/messaging_fundamentals/frequency_capping/faq]
- Global caps apply to push, email, SMS, webhook, WhatsApp, LINE; NOT to triggered in-app messages or Content Cards. [search: same FAQ] This is exactly the cross-surface hole MUT-1222 closes.
- Message prioritisation sits on top: a message sends only if the cap is not reached and sending would not use up the cap before a higher-priority message can; lower priority is not selected; unranked messages still consume cap; deferred messages retry up to 1 day (free) or 3 days (paid); quiet hours and rate limits still apply. [verified: https://www.braze.com/docs/message_prioritization]
- Praise/complaint: no reviews gathered. Trap visible in the docs: "non-opted-in messages still count toward caps", so any surface outside the engine eats the budget invisibly.

**3. Airship (message limits, quiet time).**
- Project-level limits per channel; for push they apply to push only, for email to commercial email only; at the limit the remaining messages in the window are suppressed; a delivery option can override the project limit but not automation or sequence rule limits. [search: https://www.airship.com/docs/guides/messaging/project/config/message-limits/ (page moved to /docs/guides/messaging/message-limits/)]
- Quiet time is device-side in the SDK: set a window such as 7:30pm-7:30am; messages still arrive but are not shown. [search: https://www.airship.com/docs/developer/sdk-integration/apple/push-notifications/quiet-time/]

**4. Appcues (global experience limit).**
- Account frequency limit caps flows a single user sees across a window, combined across all content; OFF by default; example 2 flows per hour; once reached, no new flows until the window resets; no enforced gap, so two can show back to back; blocked ones may or may not come back. Per-experience "Override frequency limit" still counts toward the cap; permalinks, test mode, launchpads and manual `show()` bypass it. [verified: https://docs.appcues.com/experiences-frequency-limit]
- Lesson: an override that still counts toward the cap lets one important item starve the rest; our class priority handles this explicitly.

**5. Monzo (settings and marketing preferences).**
- Settings > Notifications has toggles including "News and updates" and "Transactions and payments"; the app cannot turn off all notifications (device settings only). [verified: https://monzo.com/help/app-help/changing-notifications] Separate "Personalised marketing" toggle under Privacy and security; lending promotions toggle; email unsubscribe link opts out of "News and updates". [search: https://monzo.com/help/app-help/marketing-preferences, https://monzo.com/help/overdrafts-loans/turn-off-lending-offers]
- Complaints: community says controls exist in two places and are unclear; a Financial Ombudsman decision accepted that survey notifications are not "marketing" after a marketing opt-out. [search: https://community.monzo.com/t/can-you-not-send-advertising-push-notifications-to-my-mobile/109710 ; https://www.financial-ombudsman.org.uk/decision/DRN-5582758.pdf] Lesson: define classes by what they are and say so in the control, or users feel tricked.

**6. QuickBooks Online (Intuit).**
- Marketing email preferences live in the Intuit Account (Preferences; uncheck all marketing, or pick categories); security/activity emails have no unsubscribe. In-product tiles and notices: an Intuit answer says QBO has no option to adjust them; users ask for a way to stop pop-ups and in-app ads. [search: https://quickbooks.intuit.com/learn-support/en-ca/help-article/communications/managing-quickbooks-online-accountant-marketing/L6YnoART9_CA_en_CA ; community thread https://quickbooks.intuit.com/community/employees-and-payroll-2/how-do-i-stop-quickbooks-online-in-app-ads-and-pop-up-messages-from-interrupting-my-work-2587]
- Lesson: marketing email is controllable, in-app promotion is not; that gap is the complaint. Our Tips control must cover in-app, not only email.

**7. Wallet by BudgetBakers and Spendee (expense trackers).**
- Wallet: Notifications Centre toggles by type (Smart reminders, Budgets, Planned payments, Debt due dates, Currency rate updates); alerts per budget; reviewers' developer replies say finer control is still being worked on. [search: https://budgetbakers.com/whats-new-wallet]
- Spendee: budget alerts at 75/90/100% and on exceed, on/off in notification settings (2017 blog). [search: https://medium.com/spendee/introducing-all-wallets-budgets-1f7ccf55b9d3]
- Lesson: per-type toggles only, no intensity level, no discovery class; users get all or nothing per type.

**8. Slack/Slackbot, Xero, Greeninvoice (negative findings).**
- Slackbot: the help page says it is not possible to turn off all Slackbot notifications; ask an admin. [search: https://api.slack.com/slackbot] Xero: no official control for product tips found; users ask for notification choices on expenses (Xero Ideas). [search: https://productideas.xero.com/forums/939198-for-small-businesses/suggestions/50186127-expenses-notifications-option-to-choose-the-ty] Greeninvoice (now "morning" per press): no public page on notification or marketing-mail settings found; support by chat/email. [search: https://www.greeninvoice.co.il/contact/] Not found does not mean absent; check inside the apps (needs a trial account). Notion and Apple Tips cadence: not found.

## 3. Content

Rules from the UI-copy standard: labels only, no explainers. Formal Arabic (MSA) and formal Hebrew; Levantine month names if any dates appear. Tone in the product-news row: neutral.

Patterns seen: Monzo uses category names ("News and updates"); Duolingo/others use per-type toggles. A four-level scale and an inline per-item dismiss are not documented by any app above; treat as our design [model].

Candidate labels [model; Basel to approve, native review needed]:

| Key | ar (MSA) | en | he |
|---|---|---|---|
| Tips | النصائح | Tips | טיפים |
| More | أكثر | More | יותר |
| Normal | عادي | Normal | רגיל |
| Fewer | أقل | Fewer | פחות |
| Off | إيقاف | Off | כבוי |
| Fewer like this | أقل من هذا النوع | Fewer like this | פחות כאלה |
| Product news | أخبار المنتج | Product news | חדשות המוצר |

Notes: Arabic "إيقاف" reads more formal than "مغلق" for a setting. For "Fewer like this", alternatives: "عرض أقل من ذلك" (ar), "פחות מזה" (he, shorter, slightly colloquial). Email opt-out row: one line plus a single "Unsubscribe" link/button (ar: إلغاء الاشتراك, he: ביטול המנוי), no confirmation page; a one-click header (RFC 8058 List-Unsubscribe-Post) is the standard mechanism for bulk senders [model; verify against Gmail/Yahoo sender rules before build].

## 4. Steal / avoid

1. **Global cap plus class priority (Braze prioritisation).** Steal: a cap that decides by class, including look-ahead so a low class does not spend the slot a higher class needs. Avoid: Braze's carve-out of in-app and Content Cards from the global cap; ours must count phone, portal and push together. Cross-surface double counting: one ledger keyed by person, not device; the same moment shown on phone and portal counts once; idempotency key per moment id.
2. **Override that still counts (Appcues).** Required and consent moments may bypass the cap but must be charged to the ledger, and cap how many bypasses per period or they starve service moments.
3. **Quiet hours (Airship, Braze).** Steal: server-side quiet hours in the person's time zone (Braze counts calendar days in user time zone) plus a Friday/Saturday-aware window for the Israel/Arab week [model]. Avoid: device-only suppression (Airship quiet time), which hides the push but the budget is still spent.
4. **Holdout and goal event.** None of the apps documented a holdout; Appcues and Braze docs focus on caps. Steal the idea from experimentation practice: a 10% discovery holdout, each moment with a goal event and an "exposed vs holdout" read at 28 days. Avoid measuring only clicks.
5. **Recency-weighted aging (Duolingo).** Steal: the recency penalty so the same tip is not reshown soon; add decay so an ignored class sinks rather than repeats. Avoid: making the bandit the first release. Duolingo's bandit needed 200M examples; at our volume start with fixed rules plus adaptive budget (fast dismissals shrink, engagement grows), and log the data a bandit would need (candidates, shown, outcome) so it can come later. Also avoid optimising only for opens or lessons-style goals; use goal events per moment.
6. **Controls that cover in-app, not only email (QuickBooks, Monzo).** Steal: Monzo's named categories and email one-click opt-out. Avoid: QBO's no-switch in-app promotion, Monzo's controls in two places, and Wallet's per-type-only toggles. One Tips control, an inline "Fewer like this", and the monthly product-news email outside the budget with its own opt-out.
7. **Guilt copy (Duolingo critique).** Avoid streak-shame style; service moments state a fact and a date.

Open items to check before build: Apple/iOS push provisional authorization and Focus modes; official Israel Tax Authority reporting-period page; Greeninvoice/iCount in-app behaviour with a trial account; Duolingo help-centre labels (their support URL redirects).
