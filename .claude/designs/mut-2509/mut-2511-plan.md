# MUT-2511: two bars that stay (build plan)

Repo: mutaba3a-flutter. Size L. Build: opus, because it replaces the frame under all routes and no code in the app has done this before. Flag `phone_nav`.

The mechanism was proved in a throwaway package on go_router 18.2.1, the app's version (20 cases, all as described below). It has not been tried in the app itself.

## Shape

```
AppGoRouter (extends GoRouter, routingConfig: Listenable)
 ├─ flag off, or a person with client books → today's table, mapper = identity
 └─ flag on
     ├─ state routes (splash, sign-in, lock, …)            unchanged
     ├─ covers, on the root navigator: /record /keypad /convert /fx /document /check-invoice /settings/…
     ├─ /over/…      the inner pages again, on the root navigator, for a page opened from a cover
     └─ StatefulShellRoute.indexedStack → NavShell (page + bar)
          /home /income /expenses /business /goals /money /events /year
             each with innerPages(place)
```

1. **Call sites don't change.** `AppRoutes` keeps its `/capture/…` constants. `AppGoRouter` overrides `go`, `push`, `pushReplacement` and `replace`, and runs one pure function, `placeLocation(location, current)`, before `super`. Reason: go_router drops `extra` in a redirect, and about 59 places pass it. A redirect does the same mapping for links from outside, which carry none.
2. **One function builds the inner pages:** `innerPages(prefix, …)`, moved out of today's `/capture` children. Called for each place and for `/over`. Each call makes its own `ProfileSplitShell` and `AccountSplitShell` route.
3. **Covers.** Pushing a page of a place while a cover is on top mounts the shell twice and crashes (`!keyReservation.contains(key)`). So from a cover, or from `/over`, the mapper gives `/over/…`.
4. **Prompt gates** (`AppLockPromptGate` down to `MomentHost`) move from around `CaptureRoot` to around `NavShell`, once.

## Where each old location goes

| Old | New |
|---|---|
| `/capture` | first place of the current profile |
| `recent?segment=income`, `segment=clients` | `/income` (Customers tab: `?tab=customers`, opens today's page until MUT-2517) |
| `receipts` | `/expenses`; on You `/money` |
| `groups` on You | `/events` |
| `profiles/:id` (the page itself) | on the current business `/business/profile/:id`, else the same page in the current place |
| `keypad`, `record`, `convert`, `fx`, `documents/:id/new`, `invoice-review` | their cover |
| `account…`, `settings` | `/settings/…`, a cover |
| anything else | the same page inside the current place |

`go` to a main page changes place. `push` stays in the place, so Back returns.

## Interim pages, until their tickets

| Place | Until | Shows |
|---|---|---|
| Business | MUT-2518 | the rows of today's More as a page (`SpecialRows`, taken out of `SpecialSheet`), without Add |
| Money | MUT-2450 | today's Expenses page, with Income beside it |
| Events | MUT-2524 | today's groups list |
| Goals, Your year | MUT-2457, MUT-2465 | left out |
| Submitter's Home | MUT-2526 | their own entries (today's feed) |
| + | MUT-2512 | Record by hand; on You and for a submitter the keypad |

## Files

New
- `lib/presentation/routes/place_location.dart`: the mapper, pure.
- `lib/presentation/routes/leaf_location.dart`: the page on top, inside a place or not.
- `lib/presentation/routes/app_go_router.dart`, `inner_pages.dart`, `place_routes.dart`.
- `lib/domain/services/places.dart`: `Place`, `placesFor(kind, role, features)`, `firstPlace`. Takes over from `barItemsFor`; the slot weights are reused.
- `lib/presentation/screens/shell/nav_shell.dart`, `nav_bar.dart` (split out of `capture_nav_bar.dart`: slot, badge and + widgets are shared, not copied), `special_rows.dart`.
- `assets/icons/source/goal.svg`, `road.svg`, then the icon generator.

Changed
- `app_router.dart`: the table becomes a function of the flag. `_pushedLocation` and `_lockRedirect` use `leafLocation`; `startsWith(matchedLocation)` becomes "same leaf".
- Readers of the current page: `app.dart:335, 815, 819, 932`, `home_screen.dart:211`, `capture_visits.dart:32`, `ask_sheet.dart:31`, `period_download_screen.dart:89`.
- `home_screen.dart`, `capture_screen.dart`, `feed_sheet.dart`: no bar of their own inside the shell, and no reserved space (`NavShell.insetOf(context)`). Toasts sit above the shell's bar.
- 81 of the 102 `showModalBottomSheet` calls gain `useRootNavigator: true` (dialogs already use the root). Check each for a `pop` on the page's context: with a root sheet it closes the page and leaves the sheet. `context.pop()` and Android Back close the sheet correctly.
- `account_ways_screen.dart`: "Opens on" is hidden with the flag.
- `current_profile_providers.dart`: a switch resets every place.
- `auth.dart`: `hasPhoneNav` (needs `one_profile` and `business_home` too). `analytics_contract.dart`: contract 2.268.0.
- `app_{ar,en,he}.arb`: from `words.md`. Use the drafts; an approved change is a string change only.

## Build order (a commit each, tests green)

1. `leafLocation` and its readers, flag-free: no change in behaviour.
2. Sheets on the root navigator, with the guard test: no change in behaviour.
3. `innerPages` extracted; today's table built from it: no change in behaviour.
4. `Place`, the mapper and its full table test.
5. `AppGoRouter`, the shell and the bar behind the flag; router tests.
6. Interim pages, "Opens on", switching, Back.
7. Analytics, words, icons, iPad, small screen, large text.
8. QA features, specs, and the flows below.

Steps 1 to 3 can merge on their own. They touch files other tickets need, so merge them early.

## Not in this ticket

The accountant's bar. Basel hasn't picked it, so its four criteria move to MUT-2527, which waits for the same pick. Until then a person with client books keeps today's app, with a test for it.

## QA flows this outdates (the ticket updates them)

- Features: shell `bar`, `bar-personal`, `bar-submitter`, `more-open-queues`, `customers-personal`, `grabber`, `page-profile`, `current-profile*`, `no-overflow`, `messages-in-more`, `notifications-row-keypad`; home `business-default`, `personal-keeps-keypad`, `opens-on-keypad`, `ipad`, `bell`; capture `bar-swipe-feed`, `saved-chip`, `top-bar-and-target`, `firm-submitter`, `home-ipad`.
- `personal-keeps-keypad`, `opens-on-keypad`, `grabber` and `bar-swipe-feed` describe behaviour that ends: replaced by the `shell.places-*` scenarios with the flag on, deleted in MUT-2516.
- `bar-accountant` stays as it is.
- Shared steps in `integration_test/qa/support.dart`, `home_support.dart`, `groups_support.dart`, `reports_support.dart` and `clients_support.dart` find the bar by `capture-nav-*` keys. Keep those keys on the new bar for Income, Expenses and Home, so flows that only pass through keep working.
- Left to their own tickets: `special-sheet`, `quick-entries`, `issue-document-entry` (MUT-2512, 2518).

## Risks

| Risk | Guard |
|---|---|
| An old path without a new place | the table test fails on any `AppRoutes` path it doesn't list |
| A sheet under the bar, or the wrong thing closed | guard tests; one pass over each changed call |
| Eight live places use memory | places build on first visit (indexedStack is lazy); pages not on screen don't refresh |
| `home_viewed` counted while Home is hidden | `leafLocation` decides "on top", not mounting |
| MUT-2508 changes `app_router.dart` and `app.dart` too | merge MUT-2508 first, or rebase step 5 on it |
| The flag turns off mid-session | the redirect sends any place path back to `/capture` |

## Adversarial review

- *Why not change the call sites?* About 230 of them, with the flag needing both forms alive. One mapper is testable in one table. MUT-2516 may rename the constants once the old table is gone.
- *Is overriding GoRouter fragile?* Four public methods, pinned version. `goNamed` and `pushNamed` route through `go` and `push`; the app uses paths only. The tests would show a change on upgrade.
- *Can both tables disagree?* Both come from `innerPages`.
- *Same split page opened twice in one place (business page, customer, business page)?* Tried: no crash. Only the bar's own shell can't be mounted twice.
- *Does Goals off break the approved design?* The bar shows no dead tab. It means the phone release needs MUT-2457, MUT-2458 and `savings_goals` on for Goals to appear.
