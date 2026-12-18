# MUT-2005 usage today (PostHog project 304889, 90 days to 2026-12-18)

Test-account filter applied by hand; the project is anonymous (no identify), so "persons" are anonymous ids and one real person can count more than once. Basel is the only real user (no payers yet). No numbers here are invented; "no event" means nothing under that name fired.

| Area | What PostHog shows |
|---|---|
| Statement links | `statement_confirmed` 17 (4 persons); `share_link_created` 1 (11-09). No statement-link share event exists. |
| Overdue / reminders | No overdue or Owed-viewed event. `payment_recorded` 2 (2 persons). `reminder_settings_changed` 3, `reminder_opened` 1 (owner reminders, 1 person). |
| Issuing | `document_issued` 2 (1 person: tax invoice 12-14, payment request 12-17); `issue_document_started` 9. Zero quotes. No line-count property. |
| Documents due / retainers | No event. |
| Customers / suppliers | `customer_saved` 3, `client_created` 1. No supplier event. No import or export event. |
| Cheques | No event. |
| Website | `$pageview` 168 (cookieless, not unique visitors), `landing_cta_clicked` 9, `pricing_viewed` 19, `guide_opened` 41, `help_opened` 19. |

**What this means for the plan.** There is no usage to design around: every ticket ships its events first so adoption can be read later (Shape, "Success"). The gate on MUT-2059 (5+ quotes a month for two months) is far from open. Sentry was not queried for these areas: none of them has code in production yet except cheques and issuing, which have no open issues tied to the flows this epic touches (checked by the ticket builders when they start).
