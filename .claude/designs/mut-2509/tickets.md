# MUT-2509: tickets, order and shared files

The plan of each ticket is its comment "Plan (epic-ops planner)" in Jira. Read from phone main 2d1cb4cf and mini-crm mac-main 32b5c3468, 2026-12-24. Nothing was run on a device.

## Tickets

| Ticket | What | Size | Build | Depends on |
|---|---|---|---|---|
| 2510 | Flag, contract, words (server) | S | sonnet | none |
| 2511 | Two bars and the router | L | opus | 2510 |
| 2512 | + menu | M | sonnet | 2511, 2508 |
| 2513 | The name switches business; Settings | M | sonnet | 2511 |
| 2514 | Notifications open on top (server, phone) | M | opus | 2511 |
| 2450 | You's home | M | opus | 2511, 2513 |
| 2451 | An entry goes to You or a business | M | opus | 2450 |
| 2453 | Pay yourself | M | sonnet | 2450; 2531 before its flag goes on |
| 2515 | Waiting for you | L | opus | 2511, 2542 |
| 2517 | Customers inside Income | M | sonnet | 2511 |
| 2518 | Business page | M | sonnet | 2511 |
| 2519 | Books by month (server, phone) | L | opus | 2518, 2515 |
| 2520 | People | M | sonnet | 2518 |
| 2521 | A customer paid | L | opus | 2517 |
| 2522 | Issue and send | M | opus | 2511 |
| 2523 | Invoices from another program (server, phone) | M | sonnet | 2515, 2512 |
| 2524 | Expenses from an event | M | sonnet | 2517, 2508 |
| 2525 | Approval notices (server, portal) | M | sonnet | none |
| 2526 | Approval loop | M | sonnet | 2515, 2525, 2514, 2508 |
| 2528 | Welcome after joining (server, phone) | M | sonnet | 2511, 2525 |
| 2491 | To pay replaces Bills | M | sonnet | none |
| 2492 | Bell for accountants | S | sonnet | 2515 |
| 2516 | Remove the old pages | M | sonnet | all, 2527 |
| 2527 | Client books: its own bar and Home | L | opus | 2511, 2512, 2513, 2515, 2542, 2519 server |

## Two lanes

| Phone | Server (mini-crm), one at a time |
|---|---|
| 2511 | 2510 |
| 2512, 2513, 2514 | 2514's part |
| 2450, 2451, 2453 | 2525 |
| 2515 with 2492 | 2519's part |
| 2517, then 2518 | 2523's part |
| 2491, 2519, 2520 | 2528's part |
| 2521, then 2522 | |
| 2527, 2523, 2524, 2526, 2528 | |
| after the release: 2516 | |

The server parts share `push/event-push.ts`, `push/messages.ts` and `moments/catalog.json`: never two together. A phone builder can run beside any of them. A second phone builder is safe only where the plans say "Runs beside", with one of the two in the `.arb` files at a time.

## Files shared with MUT-2511

| File | Also touched by |
|---|---|
| `app_router.dart` | every phone ticket except 2492, 2521, 2523 |
| the three `.arb` files | every phone ticket |
| `home_screen.dart` and its sections | 2513, 2515, 2521, 2526 |
| `app.dart` | 2514, 2526, 2528 |
| `nav_bar.dart` | 2512, 2527 |
| `current_profile_providers.dart` | 2450, 2513, 2527 |
| `analytics_contract.dart` | 2512, 2514, 2515 and every ticket with a new event |
| `special_rows.dart` | 2518 |

Shared between later tickets: `record_sheet.dart` (2451, 2512, 2517, 2524), `income_pane.dart` (2515, 2517, 2521), `customer_screen.dart` (2517, 2521), `invoicing_providers.dart` (2521, 2522), `waiting/` (2515, 2523, 2526).

## Decided while planning

- MUT-2516 goes in the release after. Until then turning the flag off brings the old app back.
- Handing a month over is today's period record, not closing the books (2519).
- An event holds expenses by date; only a mark is stored (2524, ADR-749).
- To pay replaces the Bills page (2491).
- Client books is a space in the switcher, not a business (2527). Basel picked option B.
- Holding + on Client books opens the client list, then the record sheet (Basel, 2026-12-24). Read-only clients are left out of the list.
- A notification never switches the current business (2514).

## Waiting for Basel

1. The words, now with the flows' labels (`words.md`).
2. Goals in the next release, or You opens on Money.
3. Approval notices outside the one-a-day limit (2525, ADR-531). Recommended: yes.
4. One wireframe: add, filters and failed payments in To pay (2491).
5. The bell on today's Clients page (2492), only if 2527 misses the release.
6. Where Pay yourself sits on Money, Income, and its list of earlier ones (2453).

## QA

Scenarios are in each description. The approval loop needs a seeded firm with an owner and a submitter; MUT-2526 builds it.
