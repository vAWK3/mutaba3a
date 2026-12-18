# MUT-2250 Shape (epic-ops planner, 2026-12-18)

Kept below Basel's epic text in Jira. Basel's own words: the pilot accountant already has an MTB3A account as an accountant, which favours A and F (comment 19323).

## Problem

Questions to the accountant (tax treatment, wording, calculators, papers, cheques, deposits) and tax content waiting for his review are collected by hand and answered in meetings or chats. The answers never reach the place we build from, nobody can tell who reviewed what and when, and a help page or blog post that cites tax law can only say "reviewed" because someone typed a date into `src/content/help/reviews.json` (MUT-698). We need a basic ticket system: we file an item, the accountant answers or approves it in a few taps, and the record (who, when, which version) lives in our database where agents, tickets and the website can read it.

## Who it's for

1. **The reviewer**: the pilot accountant, Hebrew-first, already an MTB3A user with the accountant role, on desktop web all day and a phone browser between meetings.
2. **The askers**: Basel (operator console) and epic-ops agents (API).
3. **Website readers**: a tax post, help page or calculator shows "Reviewed by {name}, {date}" only from a recorded approval.

## Jobs

- When MTB3A has a tax question, I (reviewer) want to see it with its options and answer in a few taps, so I can help without a meeting.
- When a tax page changes, I (reviewer) want to see exactly the version I approve, so my name never sits on text I didn't see.
- When an answer comes in, I (Basel/agent) want the waiting ticket to move and the answer to be on record, so we build from his words.
- When a page is published, I (website) want the byline and date to come from his approval, so it's honest.

## Success, and the events that show it

- Time from `review_item_created` to `review_answered` / `review_approved` / `review_confirmed` (median under 3 days for the pilot).
- Share of items answered without a meeting.
- Every `reviews.json` entry dated after the cutoff carries a `decisionId` (build check, MUT-698 extended).
- Usage today: none. The feature is new; the pilot accountant's desk activity is the only baseline (MUT-1368 shape: pilot office only). No PostHog baseline worth pulling.

## The options compared

Costs are agent-days of build (Sonnet unless marked), not calendar.

| | A. Portal page in the accountant's area | B. Separate review site | C. Signed one-time link per item | D. Epic-Inbox style Artifact page | E. Existing tools (JSM / Confluence) | F. Hybrid C then A |
|---|---|---|---|---|---|---|
| **Where the data lives** | Product DB (Postgres) | Product DB via API, or its own | Product DB | Artifact's own db on Basel's claude.ai account | Atlassian; copied to our DB by an agent | Product DB |
| **Reviewer identity** | His MTB3A sign-in (passkey/password, Barmajiyat Identity), role flag `reviewerAt` | New login or magic link per reviewer | Possession of a link (forwardable) | Whoever has the link (claude.ai sharing) | Atlassian account | Link first, then sign-in |
| **Security** | Strongest: existing sign-in, 404 policy per thread kind (ADR-508), audit, no new surface | New public surface, new auth to harden before the 2027-01-11 pen test | Weak for a public byline; tokens must be single-use, short-lived, email-bound | Outside our controls; Basel's account owns the record | Vendor-controlled; double entry breaks the chain from his words to our record | C's weakness until upgraded |
| **Reuse** | High: support threads + files + reads + notify (ADR-470/508), mailer, desk tab pattern, operator console | Low: new app shell, auth, hosting, deploy | Medium: the employee-upload-link actor and signed-link pattern exist | High for us (Epic Inbox), none for the product | None in code | C + A |
| **Build cost** | ~8 agent-days (6 tickets) | A + ~4 days | ~5 days | ~1 day | ~1 day setup + copy script; licence if >3 agents (verify) | C + A ≈ 13 days |
| **Reviewer effort** | Sign in once (he already does), email link to the list | New login | None | claude.ai link | New portal, English-first, weak Hebrew RTL | None, then sign-in |
| **Public "Reviewed by"** | Yes, from a recorded approval bound to a version hash | Yes | Only if links are email-bound + OTP (becomes B-lite) | No: evidence lives on a page Basel can edit | No without copying | Only after A |
| **Fastest useful first slice** | Server + reviewer tab + MUT-2247 batch, ~5 days | ~9 days | ~4 days | 1 day, but throw-away | 1 day, throw-away | ~4 days, then redo |

**Recommendation: A.** He already signs in as an accountant (Basel's comment), so C/F buy him nothing and cost a second identity path we would then have to retire. A keeps the record in the product DB with real identity, which is the only basis for a public "Reviewed by". F's convenience (straight from the mail to the item) comes free in A: the email links to the item and the portal's normal sign-in takes over.

**No stopgap.** The 21/22 Dec meeting answers MUT-2247 in person. When the desk ships, Basel records each answer "as said in the meeting" on its item and the accountant confirms it with one tap (Confirm / Correct), so the record is his. Nothing is lost by not building D first.

## v1 scope

1. Data (product DB): thread kind `review` on `support_threads` (ADR-508 extended), with `review_items` (kind question|content, title, context link, options, status, ticket key internal only), `review_versions` (body, content hash, files; immutable once sent), `review_decisions` (append-only: answered | approved | changes_asked | confirmed | corrected, option chosen, text, reviewer, at, version), `review_events` (audit: created, sent, opened, decided, version_added, closed, exported). DB triggers refuse UPDATE/DELETE on decisions and events.
2. Roster: `User.reviewerAt` (stored role, ADR-363 style), granted by an operator; `reviewer_profiles` holds the public name per locale and the date he approved showing it.
3. Reviewer surface in the portal (layout: Basel's pick A/B/C), phone-width responsive; no Flutter in v1.
4. Operator console: list, new item (question or content), new version, record a meeting answer, close, grant reviewer.
5. Agents: admin-token API to file items, read decisions, export approved reviews.
6. Website: `scripts/reviews/pull.mjs` appends approved content reviews to `src/content/help/reviews.json` with `decisionId` and the public name; MUT-698's check refuses an entry dated from the cutoff without one. The blog byline (MUT-2022) reads the same file.
7. Email: one notice when items open (max 1 a day, quiet hours 21:00-08:30), one reminder after 3 days.
8. First batch: MUT-2247's nine questions (he, ar, en).
9. Flag `review_desk` (per-user feature in `features.ts`, granted with the role).

## Later

Flutter screens; several reviewers per item; review schedules per page (MUT-698's 6-month interval drives a re-review item automatically); reviewers outside MTB3A (B or C, only if one appears); MCP tools for the reviewer.

## Out of scope

Customer data of any kind in an item (a server guard refuses items with emails, phone numbers, Israeli ID or card-like numbers); legal advice to customers; paying the reviewer.

## Risks

- **A public byline is a claim about a real person.** Bound to his recorded approval of a version hash, and to his recorded consent to show his name.
- **Accidental client data** in an item: server guard + the reviewer sees only the item.
- **Operator console moves** to ops.brmajiyat.com (MUT-2066): the review page moves with the rest; build it in `src/hosted/pages/operator/` like its siblings.
- **Pen test 2027-01-11**: no new public surface in A; new routes follow the operator gate and thread policies.

## Product questions (to Basel's inbox)

1. Which option (A-F)? **Recommended: A**, pilot accountant the only reviewer in v1. *pending Basel*
2. The reviewer screen layout: three wireframes (pick). *pending Basel*
3. The public byline: "Reviewed by {his name}, {date}", shown only after he approves showing his name; no professional title unless he gives it. **Recommended.** *pending Basel*
