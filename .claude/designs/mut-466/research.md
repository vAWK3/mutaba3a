# MUT-466 research: the welcome mail and the card-trial mails

Planner: epic-ops plan-mut-466, 2026-12-12. Scope: MUT-469 (welcome), MUT-1356 (card-trial mails), MUT-892 (reply and DMARC mailbox), MUT-893 (Arabic sender name), tech debt MUT-861/865/866/889.

## Usage today (no opinions)

- PostHog project 304889, last 60 days, unfiltered SQL (test accounts included, so an upper bound): `income_recorded` 23 events from 13 people; `portal_welcome_choice` 16 events from 11 people. Pilot scale; Basel is the only paying-age user (memory: no payers yet, 2026-11-29). No mail events exist in `docs/analytics/events.json`; Resend open tracking stays off (MUT-466), so mail reach can only be read from the send log and from what people do after a mail.
- Sentry `mutaba3a-api`, 90 days: no issue matching "mail".
- So the value signal (MUT-466: share of new accounts recording their first income within 24 h) has no usable baseline at pilot volume. We add a click-through signal from the welcome's step links (`welcome_mail_step_opened`), which needs no tracking pixel.

## The person's life

A freelancer or small-firm owner who just signed up on the landing page, usually on the phone, often in Arabic, between jobs. Today the first mail they get reads like a password receipt ("Your MTB3A password is set"), or after a review one line ("We approved your account. Sign in to start."). They have to work out the next step alone. Replies go to `info@mtb3a.com` (Microsoft 365, MUT-382); the support desk (MUT-1242) opens a thread from mail to `support@mtb3a.cloud`.

A card-trial customer (Solo, 14 days, not on sale yet: `SOLO_TRIAL_OFFER_SINCE` unset) has a card on file and was told by the terms (2026-12-07) that they get a mail 3 days before the end, on the last day before the charge, and after the charge. If a reminder is missed and they are charged, the result is a dispute and public complaints (Duolingo, below).

## Similar products

Honest limit: the welcome and trial mails of Wave, QuickBooks, Bonsai, Invoice Simple, Zoho Invoice, Morning, iCount, Rivhit and Daftra could not be opened (paywalled teardown sites, JS-rendered pages). What was verified:

| Product | What they do | Source |
|---|---|---|
| Basecamp, Harvest [verified via Postmark write-up] | Welcome replies land with the support team; friendly copy; criticised for no single clear next step (Basecamp) | postmarkapp / plushcap summary |
| Slack [same source] | Welcome from a no-reply address: criticised | same |
| FreshBooks [secondary, 2018] | Trial series of upgrade and discount pushes ("goes *poof* in 2 days"); none is a charge reminder | medium.com teardown |
| Duolingo [verified complaint] | A promised pre-expiry notice was not received; annual fee charged; public complaint | sikayetvar.com |
| Zoho Subscriptions | "Trial about to expire" mail with a convert link | Zoho community |
| Qoyod [verified help centre] | 14-day trial, no card; mails before lapse; auto-renew in terms; confirmations to the registered email | qoyod.com knowledge base |
| Morning / Greeninvoice [verified] | One-month trial, no card, practice mode | greeninvoice.co.il |
| Stripe [verified docs] | `customer.subscription.trial_will_end` fires 3 days before the end (or at once on a shorter trial); Stripe's own reminder goes 7 days before and carries the cancel and card-update links; you own compliance when you send your own | docs.stripe.com/billing/subscriptions/trials, …/manage-trial-compliance |
| Postmark guide [verified] | Two trial mails; the exact date with weekday; for card trials which card is charged; support contact | postmarkapp.com/guides/trial-expiration-email-best-practices |

Card networks (secondary sources, not the network PDFs): Mastercard requires a reminder 3-7 days before a digital-goods trial ends with how to cancel, and a receipt after every charge with cancel instructions; Visa (per Recurly and WooCommerce summaries) wants a reminder at least 7 days before a trial longer than 7 days ends. Israel: the 2017 Consumer Protection amendment requires an online cancel path; nothing found specific to trial conversion (counsel should confirm).

## Content

- Reminder (card trial): end date, charge date, plan and price with currency, the card's last 4 digits, one link to cancel or change the card, support contact.
- After the charge: amount, date, plan and period, card last 4, link to the invoice, how to cancel the next renewal.
- Welcome: one hero line, steps people recognise, one primary button, the store badges, a sign-off a person can reply to.
- Arabic first: plan word «برنامج» (never «باقة»), common words only, Levantine month names, 24-hour times. Hebrew for the portal languages.

## Steal

1. Replies reach a person (Basecamp, Harvest): the welcome's Reply-To is the support desk address, so a reply opens a desk thread.
2. One clear first action (Postmark on Basecamp): the three steps stay, but step 1 is the only button; steps 2 and 3 are links.
3. Exact date with weekday in trial mails (Postmark guide).
4. Cancel and card links in the same mail (Stripe reminder).
5. Name the card and the amount (Stripe, Mastercard receipt rule).

## Avoid

1. No-reply sender on a mail that says "reply" (Slack).
2. A missed reminder before a charge (Duolingo): every reminder goes through the send log; a reminder that could not be sent is an operator alert (MUT-865).
3. Discount and urgency pushes (FreshBooks): calm, factual billing mails.
4. Cancel only through support (Qoyod): a one-click link to the billing page.
5. Two reminder systems firing at once (Stripe's hosted 7-day reminder plus our own): Stripe's customer trial reminders stay off; we send ours.
