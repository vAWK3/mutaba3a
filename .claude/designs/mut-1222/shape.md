# MUT-1222 Moments engine: Shape (epic-ops planner, 2026-12-04)

Basel's text on the epic stays as written; this is the Shape added below it.

## Problem

About 15 interrupting moments (consent sheets, soft asks, feature tips, celebrations, plan nudges,
update nudges, push reminders, server pushes) each decide alone. "One ask per session" is a phone
rule only; nothing counts a portal banner, a phone sheet and a push together, so a person can get
three asks and two pushes in one week, and nobody can tell whether a tip changed anything. Every new
feature adds one more ask, and the two ranked epics that talk to people next (MUT-601 reminders,
MUT-977 accountant messages) would add more.

## Who it's for

- The owner of an established business logging on the phone, daily or in a month-end batch, and
  checking the portal at period end.
- Their accountant, whose messages and period asks must arrive and not drown in tips.
- Basel as operator: one place to switch a moment off and see which moments work.

## Jobs

- When I open the app to log something, I want to log it and leave, so I'm never stopped on the way in.
- When I've just saved, I want at most one useful thing, so the app feels helpful, not needy.
- When tips aren't for me, I want fewer of them (or none) with one tap, so I keep the useful ones (period, owed, my accountant).
- When my accountant or my period needs me, I want that to get through even in a busy week.
- As operator, when a moment misbehaves or doesn't work, I want to switch it off without a release and see its goal rate against people who never saw it.

## Success (and the events that show it)

- Interrupting in-app moments per active person per week stay at or under budget (server ledger: `moment_events` kind `shown`, interrupting=true; p95 per person-week ≤ budget).
- Each discovery moment's goal rate beats the 10% holdout (ledger `goal` rows vs holdout, operator view; no PostHog dependency).
- Active weeks per person rise against the 8 weeks before launch (server: days with an entry).
- Tips control: share of people at Off stays under 15% after 30 days (server: `reminderPrefs.tips`).
- PostHog (opted-in, release builds, contract in `docs/analytics/events.json` first): `moment_shown {id, class, surface, slot}`, `moment_answered {id, answer}`, `tips_level_changed {from, to, source: settings|inline}`, `product_news_opt_changed {on}`. Mirrors only; the server ledger is the truth.

Usage today (PostHog project 304889, production, last 60 days): pilot scale. ~10 people opened the
portal, 4 recorded expenses on the phone, 23 opted in to analytics and 5 out. No prompt, tip, consent
or reminder event is tracked yet, so there is no baseline for prompt load or dismissal; the ledger
creates the first one. No numbers invented beyond this.

## v1 (this epic)

1. Catalog (one JSON contract, server-owned, byte-identical copy in the phone) with classes in priority:
   required > consent > service > accountant > celebration > discovery > commercial.
2. Server arbiter + ledger + budget (rolling 7 days), aging, expiry, eligibility/done re-check, operator off switch, offline allowance, old-client compatibility.
3. Phone arbiter (timing rules) with the server-backed asks moved; portal arbiter with its asks moved.
4. Phone-only gates moved (update nudge, App Lock, passkey, plan nudge, milestones, rhythm moment, welcome, streak).
5. Push on the ledger: the phone's local planner (MUT-606) and the server's pushes (accountant messages, daily check-in, MUT-617 later) spend from one push budget.
6. Feature ladder; learning (budget multiplier per person from account activity); Tips control (More/Normal/Fewer/Off + "Fewer like this"); holdout + goal events + operator view.
7. Monthly product-news email outside the budget, Product news mail row, privacy-policy update.

## Later

Engagement/onboarding sequences on the same engine; per-moment experiments beyond the holdout;
email digests personalised per person (Basel chose generic for now); Android-specific slots.

## Out of scope

New tip content (each feature's own ticket); transactional mail; what analytics collects; the
monthly tip push (MUT-1209, dropped).

## Risks

- Moving ~15 gates can re-show something a person already hid: every migration carries state over and has a "nothing re-shows" test (AC on 1224, 1225, 1226, 1227).
- Old phone builds keep calling `/v1/me/prompts/*`: the server writes ledger rows from those routes too, so old clients still count.
- Double counting across surfaces and offline: every client event carries a `clientEventId` (unique), the ledger is idempotent.
- A required or accountant moment starved by the budget: those classes never wait on the budget (they spend from it).
- Budget too tight at pilot scale hides useful asks: start values are server settings, tunable without a release.

## Open product questions (each with the recommendation; *pending Basel* until he answers)

- Q1 Budget table values (AC of MUT-1223). Recommend: in-app interrupting 2 per rolling 7 days, push 3 per rolling 7 days, at most 1 interrupting in-app moment a day, discovery at most 1 every 3 days, commercial at most 1 every 14 days; Tips levels scale discovery+commercial: More 2/wk, Normal 1/wk, Fewer 1 per 2 wk, Off 0. **Decided by Basel 2026-12-04: as recommended.**
- Q2 Accountant messages (MUT-977) and the budget. The MUT-977 plan (ADR draft D) kept them outside the reminder slots; the dispatch says they must spend from this budget. Recommend: they **spend** from the budget (a week with an accountant message gets fewer tips) but are **never refused** by it; their own cadence cap (1/day, 3/week per client book) stays. **Decided by Basel 2026-12-04: as recommended.**
- Q3 Celebrations (milestones, streak, save Done moment). Recommend: a celebration inside the save confirmation is not interrupting and doesn't spend; a celebration that opens its own sheet does. **Decided by Basel 2026-12-04: as recommended.**
- Q4 Which layout for where moments appear and for the Tips control: the three wireframe alternatives (pick).
</content>
</invoke>
