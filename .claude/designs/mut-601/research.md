# MUT-601 Research: reminders that carry value

Date: 2026-12-03. Evidence tags: **[V]** read on a live page this session; **[S]** from search summaries or secondary sources, verify before relying; **[A]** assumption.

## 1. The person's life

**Who.** Three people, all assumed [A]:
1. Freelancer or sole trader (designer, tutor, tradesperson, driver) who keeps receipts and invoices for an external accountant, often a relative or neighbour's accountant paid per period.
2. Micro-business owner (shop, clinic, small office) with a bookkeeper who files VAT/income-tax returns.
3. The accountant, serving 20 to 100 such clients, who needs records by a fixed day each period.

**When.** Receipts pile up across the month. The need peaks in the days before the accountant's cut-off (default 15th of the following month) and after, when the accountant chases. The person is thinking about it at the end of a work day or on a weekend, not at 09:00 on a site visit [A].

**Device.** Phone is where receipts are born (camera scan, shared bank SMS or app notification, WhatsApp). Desktop portal is where the person reviews, tidies and sends the period [A]. Reminders therefore land on the phone, the action often completes on whichever device is next.

**Today instead.**
- Photos of receipts sent to the accountant on WhatsApp, one by one or as a camera-roll dump at the deadline [A].
- A paper envelope or shoebox handed over per period [A].
- A spreadsheet or notes app, filled from memory.
- Bank SMS left in the inbox, mined later.

**Cost.** Lost or faded thermal receipts, missed deductions, a rushed evening at the deadline, the accountant's chasing messages (and sometimes a surcharge for late or messy records), awkwardness with a relative-accountant. The cost is mostly retrieval and shame, which is why the "no guilt, no urgency" rule matters. Quantities are unverified [A]; validate with 5 interviews before leaning on them.

## 2. Similar apps

### QuickBooks Self-Employed / Solopreneur (Intuit)
- Flow: user invites accountant from Settings > Accountant; owner gets an email when accountant accepts; resend is available. **[S]** ([help](https://quickbooks.intuit.com/learn-support/en-us/accountant-login/how-to-invite-or-remove-an-accountant-in-quickbooks-self/00/370075))
- Receipt-forwarding emails have an opt-out checkbox, reachable only in the web app, not the phone **[S]** ([community](https://quickbooks.intuit.com/community/sales-customers-70/how-to-turn-off-forwarding-receipts-to-email-155103)). Card "receipt reminders" by text with an amount threshold exist in QuickBooks Online **[S]** ([help](https://quickbooks.intuit.com/learn-support/en-us/help-article/track-receipts/get-instant-receipt-reminders-credit-card/L4cSC9MiJ_US_en_US)).
- Permission/quiet hours/timing personalisation: not found.
- Praise/complaint: not researched; complaint pattern in community is controls hidden on web.

### Xero (Xero Me, Hubdoc)
- Hubdoc: per-supplier choice of which email alerts fire, duplicate-document notices can be switched off, all alerts go to the organisation's owner address by default **[S]** ([Hubdoc help](https://support.hubdoc.com/hc/en-us/articles/16568850613261)).
- Accountants have asked on Xero's idea board for "a file is waiting" notifications from Xero Files, meaning the client-to-accountant "ready" notice is a known gap **[S]** ([idea](https://productideas.xero.com/forums/940636-for-accountants-bookkeepers/suggestions/45792544-xero-files-file-upload-notifications-for-administ)).
- Expense notifications: users asked to choose app vs email; Xero later added email controls in Expense Settings **[S]** ([idea](https://productideas.xero.com/forums/939198-for-small-businesses/suggestions/50186127-expenses-notifications-option-to-choose-the-ty)).

### Dext (Receipt Bank)
- "Request paperwork": accountant or bookkeeper flags a bank transaction lacking a receipt; client gets a request, uploads in app or dismisses with "I don't have it". History shows per transaction; request may reopen if matching is uncertain **[S]** ([help](https://help.dext.com/en/articles/416736-requesting-paperwork-for-bank-transactions)).
- A "missing paperwork" report counts transactions without an image; gated to a higher practice plan **[S]** ([help](https://help.dext.com/en/s/article/missing-paperwork)). No automatic chase schedule documented.
- Closest model to Mutaba3a's accountant-asks-client flow. The dismiss option is the important detail.

### Expensify
- Concierge sends automated messages; mobile notifications for violations/approvals respect phone settings; notification toggles under Preferences; Scheduled Submit (daily/weekly/biweekly/monthly) replaces manual "remember to submit" nagging **[S]** ([help](https://help.expensify.com/articles/new-expensify/settings/Update-Notification-Preferences)).
- No documented cadence for unsubmitted-receipt reminders was found. Lesson: automation of the period action removes the need for a reminder.

### Morning / Green Invoice (Israel)
- Marketing pages state automatic sending of documents, expenses and reports to the accountant, and accountant access with permissions. Payment reminders target the owner's customers, not the owner's reporting rhythm **[S]** ([site](https://greeninvoice.co.il/)). I found no documented monthly "send to accountant" reminder. Treat as a gap, and verify inside a trial account.

### Wafeq and Qoyod (Gulf)
- Wafeq: granular permissions, claims and built-in chat **[S]** ([comparison](https://www.wafeq.com/en/wafeq-vs-qoyod)). Qoyod: reminders and notifications come mainly via marketplace integrations (Gmail, WhatsApp via Wati) rather than native **[S]** ([Qoyod marketplace](https://www.qoyod.com/en/marketplace/notifications/wati/)). Signal: in this region WhatsApp is the reminder channel users already trust; app reminders compete with it.
- Accountant-invite notification details: not found.

### Todoist
- Reminders by push/desktop/email, default push; Daily Digest email at a fixed morning hour (opt-in); morning overview and evening review as schedulable notifications showing a count of what remains; separate snooze defaults **[S]** ([help](https://todoist.com/help/articles/360000269065)). No in-app quiet-hours found. Relevant for the opt-in daily check-in: user picks the hour.

### Duolingo (reminder timing and selection)
- Selection and timing by a "sleeping, recovering bandit": messages recently sent are demoted (recency penalty), some are only eligible given state (for example a streak of 3 days). Paper by Yancey and Settles, KDD 2020 **[S]** ([paper](https://research.duolingo.com/papers/yancey.kdd20.pdf), [write-up](https://vicki.substack.com/p/duo-the-push-and-the-bandits)). Exact timing mechanism not confirmed.
- Relevance: eligibility rules and recency demotion map directly to our budget (1/day, 2/week) and "one tip at a time". Tone (guilt-trip humour) is the thing to avoid.

Not covered with sources: FreshBooks, Wave, Zoho, iCount/Rivhit, Headspace, Apple Fitness, Monzo/Revolut (searches returned nothing usable). Do not cite them from this document.

## 3. Content patterns

Patterns only; write original copy per locale.

**Structure that works across the apps above:** count + object + state, then one action. "4 receipts ready to check" beats a motivational sentence. A period label ("Sept to Oct") anchors it without a date warning. The accountant's date appears as a fact, not a countdown.

**Patterns by moment**
- Period reminder: period name, count still to file, accountant's date. No "only X days left".
- Things waiting: count and noun ("receipts ready", "texts unsorted"). Quiet stretch: neutral observation, offer, no judgement ("nothing logged since Sunday").
- Money owed: count of clients, never names or amounts on lock screen; detail inside the app.
- Feature tip: one sentence benefit plus one verb; tied to something the person just did.
- Daily check-in: a plain question; skipped if already logged.
- Accountant mail: subject carries who and what ("Period ready from [client]"); body has one button.

**Arabic (MSA, light Levantine).** Use MSA grammar and a calm register; pick everyday words over formal-bureaucratic ones. Prefer nouns and numbers over imperatives; where a verb is needed, a polite-neutral invitation form reads better than a command. Avoid direct second-person commands in lock-screen copy. Use Arabic grammatical number carefully: the 3 to 10 rule (plural noun) vs 11+ (singular noun) and dual forms for two; build counts from a template that handles number agreement, not string concatenation. Use Western or Arabic-Indic numerals consistently with the app setting. Light Levantine shows in choice of familiar words (for "receipt", "bill", "owed") and softer connectors, not in dialect spelling. Avoid financial-pressure words (late, overdue, delinquent) in favour of "waiting" or "due". Test on RTL with mixed numerals and Latin client names.

**English.** Short noun phrases, sentence case, no exclamation, no emoji, active neutral verbs ("review", "send"). Use "to file" or "to check" rather than "outstanding" or "missing" (which sounds accusing).

**Hebrew.** Gendered verbs and second person are a trap: Hebrew forces a gender on "you" in imperatives. Use infinitives or noun phrases ("3 receipts to check") to stay gender-neutral. Same count-agreement care as Arabic. Hebrew users see Morning/iCount style business-formal tone; keep ours plainer. Confirm terms for VAT-reporting periods with an Israeli accountant, since Israeli reporting periods are mandated differently.

## 4. Steal and avoid

**Steal**
1. **Accountant says "I don't have it" path** (Dext request paperwork): the client can dismiss a request. Prevents nagging loops and keeps the accountant informed.
2. **Owner told when accountant accepts** (QuickBooks Self-Employed): a single, confirming mail; keep it factual.
3. **Per-category switches on the sender's own channel** (Hubdoc per-supplier alerts, Xero expense controls): every reminder type gets its own toggle, with push and email separate.
4. **Eligibility rules and recency demotion** (Duolingo): a central scheduler picks at most one eligible reminder per day, drops anything sent recently, and never lets unrelated types stack.
5. **User picks the hour for the check-in** (Todoist morning overview/daily digest): opt-in, fixed hour inside 08:30 to 21:00, shows a count.
6. **Automate the action so the reminder is optional** (Expensify Scheduled Submit): "send to my accountant" on the chosen rhythm, with the reminder as a fallback when something is still unfiled.

**Avoid**
1. **Controls only on web** (QuickBooks receipt-forwarding opt-out): preferences must exist on the phone and be reachable from every email footer.
2. **Notifications that do not tell the accountant a period is ready** (Xero Files request on the idea board): ship the ready-notice from day one.
3. **Reminder-by-integration** (Qoyod relies on third-party WhatsApp connectors): fragile and outside our privacy stance; keep native, minimal.
4. **Guilt streak and mascot pressure** (Duolingo tone): borrow the scheduler, not the voice.
5. **Gating basic "what is missing" visibility behind a top plan** (Dext missing-paperwork report on the higher practice plan): keep the count free.

## 5. Platform notes

- **iOS provisional authorization.** Requesting `.provisional` shows no prompt and delivers quietly to Notification Center, with Keep/Turn Off on the first notification. Good for value-first onboarding of low-urgency reminders; the person may never see them. **[S]**, Apple page did not load; confirm in [Apple docs](https://developer.apple.com/documentation/usernotifications/asking-permission-to-use-notifications).
- **iOS single system prompt.** The system prompt appears once; after denial the app can only send people to Settings. Use an in-app pre-permission screen (explain the two or three reminder types, let the person choose) and trigger the system prompt only after "yes". If they say no, store it and never re-ask more than rarely. **[S]**
- **Android 13 POST_NOTIFICATIONS.** Notifications off by default on new installs; apps targeting 13+ choose when to ask; swiping away leaves state unchanged; best practice is to ask in context after a user action, with a rationale screen only if `shouldShowRequestPermissionRationale()` is true; check `areNotificationsEnabled()` before sending. **[V]** ([Android docs](https://developer.android.com/develop/ui/views/notifications/notification-permission)). Android not in scope now (iOS first), keep for later.
- **iOS 64 pending local notifications.** iOS keeps at most 64 pending local requests; extras are dropped. Under our budget (1/day) we need few, but schedule a rolling window (for example next 14 days) and reschedule on every app open. **[S]**, standard knowledge, Apple page did not load.
- **Background refresh is unreliable.** BGAppRefresh runs at the system's discretion, not on a schedule. Do not depend on it to cancel or schedule "skip if already logged today". Safer: server-side decision plus push, or schedule local notifications and cancel on log events when the app is open. **[S]/[A]**
- **Gmail/Yahoo bulk sender rules (Feb 2024).** For senders above 5,000 messages/day to Gmail: one-click unsubscribe (headers `List-Unsubscribe` with HTTPS URL and `List-Unsubscribe-Post: List-Unsubscribe=One-Click`, RFC 8058, plus a visible body link), SPF, DKIM and DMARC, spam rate under 0.30% (target under 0.10%). **[V]** ([Google](https://support.google.com/a/answer/81126)). Mutaba3a will be far below 5,000/day early, but implementing it now is cheap and fits "mail preferences and one-click unsubscribe". Transactional accountant notices (acceptance, period ready, request) should be classed apart from reminder mail so unsubscribing from reminders does not break them, while still offering a way to opt out of non-essential ones. Yahoo requirements were not fetched, treat as equivalent **[A]**.

## Open items before design
- Interview 5 people (2 freelancers, 1 shop, 2 accountants) on timing and channel (push vs email vs WhatsApp).
- Verify Morning/iCount reporting-rhythm features inside a trial.
- Confirm Apple 64-limit and provisional behaviour on the live Apple page in a browser.
