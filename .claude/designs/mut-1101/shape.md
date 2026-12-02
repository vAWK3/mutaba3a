# MUT-1101 Shape (epic-ops planner, 2026-12-03)

Basel's decisions of 2026-12-03 are in the epic description and are not re-asked here.

## Problem

A pilot grant ends silently: on the morning after `endsAt` the tester and their co-owners are on Starter with no
warning, no picture of what MTB3A did for them, and no short road to paying. The first cohort (dec-2026, 5 testers,
Business/Firm grants, some with co-owners) ends 27 Feb to 3 Mar 2027, so its first 30-day notice is due **28 Jan 2027**.
Everything that tester sees at 30 days must be live in production by then (server, mails, portal; phone in the
release before).

## Who

- **The creator** of the pilot grant (pays, sees prices on the portal, chooses the plan).
- **Co-owners** of the creator's Business profiles (ADR-163): every mail, the date, the recap, "Managed by <creator>",
  never a pay button.
- **Basel as operator**: a daily list of who ends soon, with their recap and a WhatsApp draft.

## Jobs

- When my free pilot is about to end, I want to know the date and what changes, so nothing surprises me at month end.
- When I decide whether to pay, I want to see what MTB3A did for me in numbers I can check, so the price feels earned.
- When I decide to pay, I want one step with my plan and the tester price already chosen, so I don't re-enter anything.
- When I miss the date, I want a week where nothing breaks, so a busy week doesn't cost me my workflow.
- (Basel) When a tester is close to the end, I want to know who, how far, and what they got, so I can message them
  personally.

## Success and how we'll see it (PostHog project 304889, MUT-1109)

- Paid conversion of the cohort by grace end (target: 3 of 5 for dec-2026; read, not gated).
- Funnel by `cohort`: `pilot_end_mail_sent` (stage) → `pilot_recap_viewed` → `pilot_checkout_started` →
  `pilot_converted` (tier, interval, offer) vs `pilot_dropped_to_starter`.
- Where they convert: `surface` (mail link, portal banner, portal panel, phone→portal) and which stage.
- Today there is no baseline: 30-day PostHog shows `pilot_billing_opened` 1, `pilot_plans_viewed` 1,
  `billing_checkout_started` 1 (production, test accounts filtered). Numbers will be per-person at this size.

## v1 scope (the eight children)

1102 stages + 7-day grace (server) · 1103 recap API + `manual-minutes.json` · 1104 mail series ·
1105 per-tester offer · 1106 portal banner, recap card, one-step checkout, co-owner view · 1107 phone countdown,
recap, push at 7 and 1 days · 1108 operator "Pilot ending" list with WhatsApp draft · 1109 events + funnel.

## Later

Extension request from the tester (today: "write to us" + operator revoke/re-grant), day-45/55 mid-pilot reminders,
an accountant copy of the recap, a recap after the first paid year.

## Out of scope

Surveys, new tiers, changing pilot length, bulk grant tools (epic text).

## Risks

1. **Date:** 28 Jan 2027 is the hard start; mails/grace must be released and dry-run against production by ~20 Jan.
2. **Coupon window:** the live launch coupon `mtb3a_launch_yearly_2026` has `redeem_by` 22 Feb 2027 and is
   Freelancer/Solo-only. Testers end after it and hold Business/Firm grants, so a separate pilot coupon is needed
   (Basel creates it in live Stripe; the server limits who and until when).
3. **Mail law:** a mail that carries an offer may count as advertising under §30A (research.md §5). Recommended:
   status mails stay service mail; the offer is shown only as the price on the button, and every pilot-end mail
   carries a one-click "stop these mails" link (List-Unsubscribe) that stops only the pilot-end series. Lawyer to
   confirm before 28 Jan.
4. **Mail cap:** production `MAIL_DAILY_CAP` is 90. The series is budgeted inside it (plan §mail budget).
5. **Overclaiming time saved** destroys trust: counts first, hours second, always "about", rounded down (MUT-1103).
6. **Co-owner confusion** over who pays: one "Managed by <name>" line, no price, no button.

## Open product questions (one inbox item, with the wireframes)

- Q1 Which alternative (A/B/C) for the portal + phone surfaces (recommended in ux.md).
- Q2 The mail copy deck (six stages, ar/en/he) and the recap block (counts first, then "about N hours", minutes under 1 hour, as MUT-1103 decides) — approve or edit.
- Q3 Stage d14: mail, or banner only (recommended: mail; the budget fits).
- Q4 Legal default in risk 3 (recommended as written, lawyer check before 28 Jan).
Everything else below is decided technically in the plan, marked where it waits on these.
