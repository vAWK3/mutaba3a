# MUT-2048 Shape (epic-ops planner, 2026-12-22)

**Problem.** People sign up, use one or two features, and never find the ones that would save them time. We also can't tell whether any mail we send changes anything: no tagged links, no click log, no recipient link in PostHog, and the send log is gone after 30 days.

**Who.** Owners with a recorded marketing-email yes (ADR-724). Accountants and accounts with no marketing answer (made by an accountant, the operator or Malafat, MUT-2337) get nothing.

**Jobs.**
- When I open my mail on Sunday morning, I want one short thing I can try in a minute, so I get more from MTB3A without hunting for it.
- When a weekly mail stops being useful, I want to stop it with one click without losing the monthly news (or stop all marketing mail at once).
- (Basel) When I send a mail, I want to see who got it, who clicked and who then used the feature, so I know what works.

**Success and its events.** `mail_sent`, `mail_link_clicked`, `mail_converted` (server, ADR-236 gate) per mail/campaign/feature; Operator › Mail counts; `marketing_email_consent_changed` and `mail_prefs_changed` for opt-outs. Success = conversions per guide > 0 and weekly-guide opt-outs lower than clicks.

**v1.** MUT-2049 one-off effect read; MUT-2050 no «פרסומת» in any subject; MUT-2051 one-click on every optional mail + essential list; MUT-2052 tagged links, send/click/conversion log 13 months, Operator › Mail; MUT-2053 weekly job; MUT-2054 portal switch + mail-off; MUT-2385 phone switch; MUT-2055 template + subjects + order.

**Later.** Open pixel (never), holdout group (at hundreds of accounts), accountant guides, web push, per-guide A/B subjects.

**Out of scope.** Changing product news cadence; the monthly summary (ADR-602 d2 is its own work).

## Consent: decided (technical, RULES §3), with the reason

**The weekly guide needs the recorded marketing-email yes AND its own opt-out not turned off.**
- *Legal basis.* Communications Law §30A needs a recorded opt-in for promotional mail; a mail that nudges people toward features (several of them paid) is promotional enough that only the recorded yes is safe. ADR-724 made `marketing_email` that record (append-only `consent_events`). So: no yes on file, no weekly guide. This is the stricter reading; it costs nothing because every existing account was backfilled IN.
- *Own opt-out.* Basel's ADR-602 d3 (2026-12-15) gives the weekly guide its own opt-out (`weeklyGuide`, a `mailPrefs` category). A weekly cadence is the one people tire of first; one click in it must not also kill the monthly news. RFC 8058 one-click is per list, so the guide's header turns off only `weeklyGuide`.
- *Stop all.* The mail-off page after a weekly-guide unsubscribe offers a second action, "Stop all marketing mail", which writes `marketing_email` OUT (source `unsubscribe`, surface `email`). Turning marketing off in settings silences the guide too (it is gated by it).
- *Not a second consent.* A second catalog consent would need its own sign-up question and backfill; the switch is an opt-out under the one consent, not a new yes.
- How it shows in settings (nested under the marketing switch, or folded into it, or two peers) is a screen: Basel picks (wireframes, `pick` item).

## Open product questions (each with the recommendation; pending Basel, non-blocking)
1. Settings and mail-off layout for the weekly guide switch: wireframe pick, A recommended (nested).
2. Weekly guide mail layout: wireframe pick (same page).
3. Never-signed-in accounts: **skip them in v1** (recommended): a weekly marketing mail would have to carry a fresh setup link (a credential) every Sunday; the welcome and MUT-1852 mails already covered setup. Alternative: include with a setup link as their first guide (the intake text).
4. MUT-2049 production read: an agent runs it read-only through the Cloud SQL proxy as barmajiyatltd@ (recommended), or Basel runs it. Must be before 2027-01-11.
