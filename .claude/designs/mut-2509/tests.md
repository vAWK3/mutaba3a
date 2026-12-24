# MUT-2509 test plan

Sprint mode: affected tests while building, one full suite at the end of the epic, recorded QA once before the next release. QA features and specs are written with each ticket and marked not run.

## MUT-2510 (mini-crm)

- `routes-me-phone-nav.test.ts`: off, `phone_nav` is absent and the payload is otherwise the same; on, it is in features; config is false unless `PHONE_NAV=true`; a delegated Me never carries it.
- Contract: `events.json` validates; the new values and events are there; no old value is gone. The existing drift tests pass.
- Glossary check (`npm run i18n:glossary`) passes with the changed rows.

## MUT-2511 (phone)

Unit
- `places_test`: every kind × role × flag gives the bar in the brief's table; + is always centred; Income, Goals and Your year leave out correctly.
- `place_location_test`: a table with **every** path constant in `AppRoutes`: its new location from each place and from a covered page. A path missing from the table fails the test. The mapper applied twice changes nothing. Query and fragment survive.
- `leafLocation`: plain, pushed, inside a place, inside a split view, under a sheet.

Router (widget tests over the real route table)
- Cold start on each old deep link: right page, right place lit, bar shown or not.
- Push with `extra` inside a place; Back returns the result.
- Page, filter and scroll kept after leaving and returning; tap on the lit place goes to the top; a business switch resets every place.
- From a covered page, push a customer, then a business page: no bar, no exception, Back returns to the form with its text.
- Android Back: page, first page of the place, first place, out.
- Lock and unlock on a page inside a place returns to it. The same for the terms step.
- `phone_nav` turning on and off while the app is open lands on the same business.
- Flag off: the whole existing router suite passes unchanged.
- Someone with client books keeps today's table with the flag on.
- Each role: owner, co-owner, staff, bookkeeper, submitter, You, extra Personal profile.

Guards
- Every `showModalBottomSheet`, `showDialog` and `showGeneralDialog` in `lib/` uses the root navigator.
- No `Navigator.of(<page context>).pop()` inside a sheet's builder closure.
- `RouteMatchList.last` and `currentConfiguration` are read only in `leaf_location.dart`.

Widget
- 375 × 667 and iPad in both orientations, ar, en, he, text scale 1, 1.3 and 2: no overflow, label shown.
- Bar hidden with the keyboard open, and no gap under the page.
- Semantics: name, selected, position.

## QA scenarios (phone; both orientations on iPad)

| Id | Steps | Promise |
|---|---|---|
| `shell.places-business` | Open the app. Tap Income, open an entry, tap Expenses, tap Income. | The bar stays. The entry is still open. |
| `shell.places-top` | In Income, open an entry, tap Income. | The list, at its top. |
| `shell.places-personal` | Switch to You. | Money, +, Events, with Goals first once goals are on. |
| `shell.places-submitter` | Sign in as a submitter. | Home, + and Expenses only. |
| `shell.places-back` | In Expenses, open a receipt, go Back twice (Android). | The list, then Home. |
| `shell.places-cover` | Start a document, open its customer, go Back. | The document with what was typed. No bar on either. |
| `shell.places-switch` | Open an entry in Income, switch business. | The other business's first page of the same place. |
| `shell.places-reopen` | Leave in business B, close the app, open it. | B's Home. |
| `shell.places-links` | Tap a widget, a quick action and a push. | Each lands where it did before. |
| `shell.places-ipad` | iPad: open a business page, rotate. | The split view stays, with the bar. |

## The other tickets

Unit and widget tests are in each ticket's plan comment; the QA scenarios are in its description and indexed in `tickets.md`. Every phone ticket also covers: flag off unchanged, ar, en and he, iPad in both orientations, text scale 2, and each role that sees the page.

## Client books (MUT-2527, option B)

- The switcher and the bar for an accountant with an office, with a business of their own, and with neither.
- Which book an entry is written to: each way in, on Client books, in a client's book, in the office, on You. Assert the profile the request names.
- The + is left out in a read-only book, and when access ends while the book is open.
- The accountant role ends while the app is open: the app returns to their own business or You.
- Old addresses and notifications open the client's book inside Clients.
- Holding + on Client books lists only the clients the accountant may write to; in a client's book it skips the list.
