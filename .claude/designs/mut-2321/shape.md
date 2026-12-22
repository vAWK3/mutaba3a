# MUT-2321 Collections: Shape

Planner (epic-ops), 2026-12-22. Basel's text on the epic stays; this is the Shape added below it.

## Problem

A business with a late customer has one tool today: Remind (MUT-2006/2212/2213), a single hand-off message with the statement and How to pay link (MUT-2274). Nothing paces the follow-up, nothing raises the tone when the friendly note is ignored, and nothing tells the owner when the file is strong enough for a lawyer or the small-claims court, or gathers that file. People chase by memory in WhatsApp, give up, or pay a lawyer to start from zero.

## For

Business profiles that sell on credit: freelancers, offices, the livestock-farm pilot. Owners and co-owners act; bookkeepers send drafted steps; accountants read. Personal profiles: not offered.

## Jobs

- When a customer is late, I want the next step drafted for me on the right day, so I chase without remembering and without writing the hard message myself.
- When a customer ignores the friendly notes, I want the tone to rise step by step, so it is clear I am serious without me sounding rude.
- When chasing has failed, I want to see whether I have what a case needs and get it in one file, so I can hand it to a lawyer or the court.
- When the customer pays, I want the chasing to stop by itself.

## Success (PostHog, events carry no names, phones or amounts)

- `collection_step_sent` per `collection_step_due` (share of due steps the owner sends; target: most steps sent within 2 days).
- Days from first step to payment (`collection_sequence_ended {reason: paid}` vs `paused|dismissed`), against reminders sent before the epic.
- `collection_case_exported` count and `collection_case_ready` → exported conversion.
- Pause rate (`collection_sequence_paused`) as the "too pushy" signal.
- Usage today: no reminder events in PostHog project 304889 in the last 60 days (Remind and How to pay merged, flag not yet on for real users). No baseline; the pilot is the first source.

## v1

- A sequence per customer and currency: friendly, firm, final notice, pre-legal. Stages, offsets, tone key and channel are data (business defaults, editable), not code.
- Each due step appears in To-do as a draft; the owner taps a channel (WhatsApp hand-off, mail, copy). Never sent by the server.
- The step reuses the Remind sheet/drawer and its message, statement and How to pay link.
- Contact log: every step and every manual Remind, with channel, date, stage, who. No message text.
- Stop on full payment, owner pause, or case dismissal; resume only by the owner.
- "Can open a case" per customer and currency: readiness rule from data (days overdue, amount over a threshold, attempts), checklist (signed agreement with fees, proof of service, contact attempts), evidence attached, Act or Dismiss, export one case file (PDF summary + evidence ZIP).
- Portal and phone (iPad layout from the phone build).
- Flag `COLLECTIONS`, off until the lawyer review (MUT-2326) is signed.

## Later

- Gateway paid-marking stops the sequence (MUT-2327); Masav (MUT-2328).
- Sequences for not-yet-due amounts (a pre-due nudge).
- Sending from MTB3A's own WhatsApp/mail sender (needs a business sender).
- Interest and collection-cost lines on the pre-legal notice.
- Hand-off to a lawyer inside the app (share the case with a lawyer account).

## Out

Auto-send; filing a case; contacting the customer's employer or anyone else; storing message text; any legal figure hard-coded.

## Risks

- Legal: tone, frequency, hours and pre-legal wording are regulated (harassment, Execution Office rules); mitigated by MUT-2326 lawyer sign-off and data-held values.
- Relationship: a pushy default sequence costs customers; mitigated by drafts only, owner pause, calm caps, at most one step per customer and currency at a time.
- Evidence holds personal data of the customer; stored under the business papers vault rules (MUT-2012), never logged, purge catalog.
- Duplication with Home's late group and Remind; mitigated by one draft object surfaced in To-do and the same sheet.

## Open product questions (recommended answer, pending Basel)

1. Where the step lives: the wireframe pick (A/B/C), recommended in the pick item.
2. Does a sequence start by itself for every late customer, or only when the owner turns it on? *Recommended: the owner turns it on per customer (one tap from the late row or customer page); a business setting "Start for every late customer" off by default.* Calm, and the lawyer review is per business anyway.
3. Default offsets: *recommended friendly +3, firm +10, final +21, pre-legal +35 days past due* (from research; lawyer confirms).
4. Evidence store: *recommended the business papers vault (MUT-2012) with a new `CASE_EVIDENCE` kind scoped to a customer*, one home for papers, same storage, purge and share rules. Technical; planner decides (T-decision below), not asked.
5. Does a manual Remind count as a step? *Recommended: it counts as a contact attempt in the log and moves the sequence past the friendly stage if it was the next due.*
