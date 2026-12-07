# MUT-1351 Shape: accountants give their clients a free trial

epic-ops planner, 2026-12-07. Basel's decisions are in the epic and are not asked again. Technical decisions: `plan.md`. Research: `research.md`. UX: `ux.md`, `wireframes.html`.

## Problem

Today an approved accountant can set a client up on the desk (ADR-292), but the client starts with no plan. Only the operator can give the Business pilot (ADR-296 d5, the MUT-752 rule). So every pilot client needs Basel by hand, and once the pilot is over nothing lets an accountant hand a client a free start on a plan. The accountant is the channel. They should be able to start the trial in the same sitting as the set-up.

## Who it is for

- **The accountant** (design partner and the next approved ones): sitting with a client, setting up their books on the desk, saying the claim code out loud.
- **The client** (freelancer or small business): gets a working account with every feature of a plan for a fixed number of days, and no card up front.
- **Basel as operator**: lifts one client to 90 days when he decides to. He no longer issues grants for desk clients.

## Jobs

- When I set up a client in the room, I want to start their free trial right then, so they leave with a working app and I don't have to wait for anyone.
- When a client needs longer (pilot), I want Basel to lift their cap, so I can extend their trial myself.
- When the trial is running, I want to see on my desk when it ends, so I know when to follow up.
- (Client) When my trial is running, I want to see when it ends, so I can pay in time or know I'll drop to Starter.

## Success and how we'll see it

- Most desk set-ups during the pilot carry a trial: portal event `desk_trial_given` {phase, days, plan}, set against desk set-ups. The server sends no events (ADR-090).
- Pilot clients from accountants show in Operator › Accounts › Pilot with the accountant as referrer (ADR-297): no grants by Basel by hand.
- Conversion at the end: the existing pilot-end funnel (MUT-1109 contract) for pilot trials, and a subscription within 7 days of the end for after-pilot trials (read from the operator lists).
- Usage today (PostHog prod project 304889, last 90 days): no `desk_*` events, 1 `pilot_billing_opened`, 1 `accountant_invited`, 5 `accountant_plan_offer_shown`. The channel has not been used yet, so there is no baseline. Basel is the only real user (memory 2026-11-29).

## v1 scope

1. Server: the trial at set-up, both phases, the 2027-02-01 window (config), caps of 60, 90 (operator-lifted) and 30, audit, the kill switch, change of length by the accountant who gave it, the trial on the desk list and on the client's billing.
2. Portal: the trial in Add customer (days, plus the plan after the pilot), the end date on the desk row and the customer drawer, Change length, the trial line on the client's Billing.
3. Operator: one per-person switch "Trial up to 90 days" (the existing Features section).
4. After-pilot trial end: a reminder mail and push to subscribe, before and on the end day (new ticket MUT-1355; due before the first after-pilot trial can end, about 1 Mar 2027).

## Later

- Bulk set-up, trial templates per accountant.
- An accountant-paid plan (ACCOUNTANT_PLAN stays off, MUT-747).
- A pilot-end series of its own for desk clients (the MUT-1101 series is reused as it is).

## Out of scope (Basel)

Phone, card up front, new plans, new pilot-end mails.

## Research in one line

No app found lets the accountant choose the trial length or tier per client. Intuit, Xero, FreshBooks, Morning and Google all use a fixed 30 days, and Dext a fixed 14. The client pays after the trial everywhere. The pattern to avoid is a surprise charge at the end. Details in `research.md`.

## Risks

- **Card step after the claim.** ADR-320 shows the card step to a claimed customer with no covering subscription. A trial is a grant, not a subscription, so a trialing client would be asked for a card at once. MUT-1353 makes "due" false while a grant covers them (technical, decided).
- **Take card on a trialing client.** ADR-295's Checkout sells no trial. Taking a card during a trial starts paying at once and wastes the trial days. Decided in Q2: no Take card with a trial.
- **Pilot-end mails for desk clients.** Every pilot grant enters the MUT-1101 series (cohort set). That is what Basel asked for ("on the existing pilot panel, pilot-end mails and 7-day grace"). The series is behind `PILOT_END`.
- **Clock.** Days are counted in Asia/Jerusalem calendar days (guardrail). A trial given at 23:50 still counts that day.
- **ADR numbering.** ADR-469 is the next free number today. Renumber at merge if another branch takes it.

## Product questions

Q1–Q4 decided by Basel on 2026-12-07 (MUT-1351 comment 15996, his own answers): the recommended answer on each. Q5 stays open.

- **Q1 (decided). How does the 90-day lift reach a client who already exists?** The account is created by the set-up, so the operator can only lift it afterwards. *Answer:* the accountant gets **Change length** on the customer drawer for a trial they gave. Days are counted from the trial's first day, up to the client's cap (60, or 90 once lifted; 30 after the pilot). Extending stops on 2027-02-01 for pilot trials.
- **Q2 (decided). Trial and Take card.** *Answer:* when a trial is given, the code pane ends at the code with no Take card. Without a trial, everything stays as today. The client pays from their own Billing before the end.
- **Q3 (decided). Is the trial optional at set-up?** *Answer:* on by default, prefilled at the cap (60 in the pilot, 30 after), with a switch to turn it off (then today's flow with Take card).
- **Q4 (decided). When does the trial start?** *Answer:* at set-up, not at the claim. Accountants set clients up in the room and the claim usually follows the same day, and the window rule stays simple.
- **Q5 (open). Copy of the after-pilot end mail and push** (MUT-1355): goes on the Review Desk with the ticket, not needed before Feb 2027.
