# MUT-2470 Events (formerly Trips): Shape (planner, 2026-12-24)

**Name (Basel, 2026-12-24, MUT-2470 comment 21552): Event**, not Trip. A trip is the example (placeholder, guide). Read Trip below as Event. Wire stays `/v1/expense-groups*`; `/v1/me` feature `expense_events`; analytics `expense_event_*`.

**Problem.** A group is what was spent between two dates: a trip or an event. Projects (MUT-1462) are joined by
hand and don't replace that. Removing groups for projects would take away the one way to see a trip's cost.
Trips keep that, beside Projects.

**For.** Anyone who travels or runs an event for work or the family and logs expenses on the phone while away.

**Jobs.**
- When I'm away for some days, I want everything I pay in those dates in one place, so I can see what the trip cost per currency.
- When I'm back, I want to leave out what wasn't part of the trip and add the flight booked before it, so the figure is right.
- When an expense belongs to a client project and to a trip, I want it in both, so neither figure is wrong.

**Model (technical, decided by the planner, RULES §3).** A Trip **is** today's expense group, renamed (ADR-094 stays:
computed membership by date + left out / kept marks; per currency; 200 per profile; 366 days max).
No data migration: existing groups are trips as they are. An expense can be in a trip and in a project at once
(trip = computed by date, project = stored `projectId`; independent). With `PROJECTS_V2` on, the group/trip routes
stay live (no 410), so store builds already live keep their Groups too.

**Success.** `trip_created {from: phone|portal, has_end}`, `trip_viewed`, `trip_entry_marked {mark: left_out|kept}`
(existing `more_item_opened {item: trips}`). Success = people who create a trip open it again after its end date.

**v1.** Rename on server answers, portal and phone (ar/en/he, glossary row); Trips row beside Projects in ✦ on both
surfaces; trip list, trip page (per-currency totals, per day, per category, left out), new trip from two dates with
the range's expenses offered; leave out / keep; phone restores the groups screens from `v0.14.1+51` reshaped to the pick.

**Later.** Budget per trip; converted total at each day's rate (MUT-273); trip from photos' location; share a trip summary.

**Out.** People-splitting; bookings import; turning trips into projects.

**Risks.** Phone restore against material_ui (MUT-1262) is a port, not a revert. The ✦ sheet gets one more row.
Two "bags" side by side can confuse: the copy and the pick must make "dates" vs "by hand" obvious without explainer text.

**Open product questions (pending Basel).**
1. Name: decided, Event. Open: the ar/he words. Recommended مناسبة / אירוע (alternative ar فعالية).
2. Layout: wireframes A/B/C. Recommended: see the pick item.
