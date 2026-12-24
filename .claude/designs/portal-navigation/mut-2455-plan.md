# MUT-2455: the personal portal, "You". Plan

Read at mini-crm `ad4577cba`, 2026-12-24. Nothing was run, built or changed. Paths are relative to `/Users/basel/Work/Barmajiyat/Mutaba3a/mini-crm`.
Marks: **[code]** read in the repo, **[inferred]** concluded from it, **[Basel]** needs a decision.

Design: `.claude/designs/portal-navigation/you.html`, home A (picked). The ticket's text is an older stub; the 2026-12-24 decisions win.

## 1. Shape

| Order | Piece | Ticket | Server | Depends on |
|---|---|---|---|---|
| 1 | You in the frame: sidebar, bar, switcher, +, landing, Hide Personal | MUT-2455 | none | merged sidebar |
| 2 | Goals: page, drawers, pictures, API client, events | MUT-2461 (exists) | none | 1 for the shell; its page can be built beside it |
| 3 | Home A | MUT-2455 | optional: three read-only figures, no migration | 1, 2 |
| 4 | Your year: three tabs and the card on home | MUT-2466 (exists) | MUT-2462, then MUT-2463 (both Backlog) | 3 and those two |

- One builder each. Only piece 1 edits `src/hosted/shell/**`, so it also adds the entries that 2 and 3 need (goals place, + entries, their switches).
- Pieces 1 to 3 can ship without piece 4. Your year stays out of the sidebar until it exists; Budget stays in its place until then.
- "Skip this month" waits for MUT-2458's server part (a `SKIP` entry and a "still set aside" answer; additive migration). Until then Change offers another amount only.

### Switches
- `portal_nav` (off by default) covers all of it. Off: nothing changes, including personal Home and the Hide Personal row.
- Goals also needs `savings_goals`; home A needs both. With `savings_goals` off, You gets the new sidebar and keeps today's personal Home.
- `personal_you` is what puts `you.profileId` in `/v1/me` (`server/src/routes/me.ts:655`). The portal must not depend on it: use `me.you?.profileId`, else the profile with `isPersonalDefault`, which is the caller's own built-in Personal (`server/src/serializers.ts:163`).
- Your year needs its own switch, defined with MUT-2463.

## 2. Acceptance criteria

**Frame (piece 1)**
1. With `portal_nav` off, every personal page, the switcher, + and the Hide Personal row are as today.
2. On You the sidebar reads: Home, Waiting for you; Plan: Goals, Events (Your year when built; Budget until then); Money: Expenses, Income, Statements, Currency exchange. No Business, Unassigned, Quotes, Cheques or Suppliers. Customers, Projects and Reports follow Q1.
3. A place whose feature is off, or whose page isn't built, is absent, not disabled.
4. Another profile typed Personal that is not You keeps today's personal sidebar.
5. The narrow bar on You is Home, Goals, +, Expenses, All. With Goals off, Income takes its slot.
6. The switcher lists You first, then Businesses, then Add a business. Switching keeps the place if the other side has it, else opens Home.
7. + on You only creates: Expense, Upload a receipt, Income, Bank statement, Currency exchange, Goal, Set aside, Event. Set aside is offered only when a goal is active. No Customer or Project entry unless Q1 says so. No Pay yourself (MUT-2454).
8. Hide Personal is gone with the switch on. A person who had hidden it sees You in the switcher; You still stays out of business lists and totals.
9. `/` keeps today's order (default, last opened, first owned business, You). A person with no business lands on You, hidden or not.
10. Every address in section 5 opens on You, in or out of the sidebar.
11. You is usable when a business's plan has lapsed.
12. Sign out goes to the landing page; an address opened signed out asks to sign in, then opens.

**Goals (piece 2)**
13. `/p/{you}/goals` shows the main goal large with its picture coloured to its percent, and every other goal; `?goal={id}` opens one and survives reload and Back.
14. A goal shows saved, left, the goal, a month, by, each in the goal's currency, with every figure from the server.
15. New goal asks what for (six kinds), how much, by when or how much a month, and already saved. It saves once, even on a double press.
16. Set aside records the month's amount and offers Undo. A second try in the same month says it is already done and changes nothing.
17. Change sets another amount for this month only.
18. What if shows the finish month for another monthly amount, and saves nothing by moving.
19. Add money, Take out, Pause and Resume, Edit, make main, Bought it (links a real expense) and Delete all work. Take out can't go below zero. Delete can be undone until its message closes.
20. "Set aside so far" lists the entries, newest first; each can be undone.
21. Two tabs editing one goal: the later one is told it changed and sees the current goal.
22. Another profile's `/goals` goes to its Home; another person's goal id says it isn't there.
23. No goals: the six kinds, each opening New goal with that kind.

**Home A (piece 3)**
24. You's Home shows the main goal, this month's set-aside action, other goals, Waiting for you and the month's figures.
25. After setting aside it says the month is set aside, with Undo.
26. The month's figures are hidden on every visit until Show, and aren't read before it. Currencies are never added together.
27. With no goals, the goal area is the six kinds; the rest still shows.
28. `/p/{you}?view=in-out` (the monthly mail's link) still opens In and out.
29. If goals can't be read, the rest of Home still shows, with Retry in the goal area.

**Your year (piece 4, after MUT-2462 and MUT-2463)**
30. Tabs: 12 months, This month, Regular, each with its own address. This month is today's personal budget month; `/budget` still opens it.
31. 12 months shows In, usual spending, yearly costs, goals and left for each month, and names each tight month with its ways out.
32. Regular lists items, monthly or yearly, and adds, edits and removes them.
33. Home gains the Your year card.

**All pieces**
34. ar, en and he; right to left correct; 375 px with nothing scrolling sideways; keyboard and screen reader names; reduced motion.
35. Icons only from the set. No goal name, amount or id in analytics.

## 3. What exists and what is new

### Exists [code]
| Part | Where |
|---|---|
| Sidebar, bar, All places, + menu | `src/hosted/shell/places.ts`, `shell/nav/PortalNav.tsx`, `shell/create/createEntries.ts` |
| Goals and Your year reserved as places, marked not built | `places.ts:26-27`, `:67-68`, `:93-95`, `:191-192` |
| All goal rules and endpoints: list, create, read, change, delete, entries, bought and its undo | `server/src/routes/savings-goals.ts:374-575`, `server/src/savings-goals/plan.ts` |
| Goals stay open when a plan lapses | `server/src/billing/gate.ts:47-56` |
| Waiting list, on personal profiles too | `data/waitingQueries.ts`, `pages/home/business/NeedsYou.tsx` |
| Hidden-until-Show figures | `pages/home/business/FiguresReveal.tsx` |
| Received and spent by month and currency | `pages/home/HomeInOut.tsx` |
| Personal budget month | `pages/budget/BudgetMonthView.tsx`; questions in `server/src/budgets/question-sets.ts` |
| Expenses, Income, Statements, Conversions, Events pages | routes in `src/hosted/router.tsx` |
| Pay yourself, server side | `server/src/routes/own-withdrawals.ts` |
| The generated API types for goals | `src/hosted/api/schema.d.ts:38200` on |

### New
- Portal: a `you` navigation kind; `/goals` and later `/year` routes; goals client, queries and page; goal picture; home A; switcher grouping; + entries.
- Six goal pictures. The repo holds three (`.claude/designs/mut-2445/pictures/`: trip, car, home). All six, coloured and line, are in `~/Downloads/goal-pictures/pictures/`, with `icons/goal.svg` and `icons/road.svg`. The web icon set has neither icon; `places.ts:67` uses a pin for Goals.
- For Your year: everything on the server. No table, route or rule for regular items or a 12-month outlook was found.

### What the wireframe shows and the code or data can't support
| Wireframe | Why | Plan |
|---|---|---|
| Your year card, 12 months, tight months, ways out | No server code; MUT-2463 Backlog | Piece 4 |
| Regular tab; "Regular" filter on Expenses | No regular items; MUT-2462 Backlog | Piece 4 |
| Skip this month | No skip entry; faking it with a zero amount would mark the month as confirmed | After MUT-2458's server part |
| "Left" beside came in and spent | The goals list's `month` uses the budget or usual months, while came in and spent are this month's actuals, so the four wouldn't add up | Q3 |
| "Set aside for Istanbul" in Waiting | No goal source in `server/src/waiting/types.ts` | Leave out: Home shows the action already |
| Goals and Events in search | `server/src/search/global-search.ts:12` has neither kind | Leave out; own ticket if wanted |
| "of ₪x planned" on Expenses | Only with a personal budget | Later, with Your year |
| Move an expense to a business | Not checked in full; receipts have a move rule (`roleAccess.ts`) | Not in this plan; keep whatever Expenses does today |
| Pay yourself in + and in Income | MUT-2454 | Out of scope |

### Disagreements with the ticket and the docs
- "Suggested amounts wait for MUT-2460": cleared. It is Done; Basel said suggesting amounts is fine. `docs/operations/before-release.md:1297` still ties goals to it; the builder of piece 2 corrects that line.
- ADR-750 says the portal keeps the Hide Personal switch until this ticket. Piece 1 ends that, so it logs the override of ADR-638 d4 (and ADR-750's note) in `.claude/DECISIONS.md`.

## 4. Steps

### Piece 1. You in the frame (MUT-2455)
1. `shell/places.ts`: `NavKind` gains `you`. `navKindOf` (`:104`) returns `personal` for both You and any Personal-typed profile, so split it: `isPersonalDefault` is `you`; type alone stays `personal`. Add `GROUPS.you`. `allowed()` (`:122`) gains `goals` (needs `savings_goals`) and `year`. Leave `PAGE_BUILT.goals` false until piece 2 lands.
2. Check every caller of `navKindOf(...) === 'personal'`, notably `shell/search/searchRules.ts:42`, so You is still not counted as a business.
3. `places.ts:158` gives a locked profile only Business, which personal kinds don't have, so a locked You would have no places. Skip that rule for `you`. Test it with a locked Personal; whether the server can ever return one was not established.
4. `shell/nav/useNavSections.ts:41`: `BAR.you`, falling back to Income when Goals is off.
5. `shell/ProfileSheet.tsx:98,149`: You, Businesses, Add a business. With the switch on, You is always listed and "Show personal expenses" goes. Clients of an accountant keep their present place.
6. `shell/create/createEntries.ts`: ids `goal` and `set_aside` in the plan group, for `you` only. They open `/goals?new=1` and `/goals?set-aside=1`, so the shell needs no goals code. `useCreateFacts.ts` learns whether a goal is active only when the menu opens.
7. `pages/profile/ProfilePage.tsx:191`: no Hide row with the switch on. Leave `personalHidden`, its endpoint and `data/visibleProfiles.ts` as they are: business lists and totals still use them.
8. `session/landingProfile.ts`: order unchanged; its last fallback already returns a hidden Personal. Check `AuthGate.tsx:142,320` for the same.
9. `shell/destinations.ts:50`: add `goals` and `year` to `NO_DESTINATION`, or the route-walking test fails.
10. ADR entry; `docs/surface-parity.md` rows for You, goals and hiding profiles.

### Piece 2. Goals (MUT-2461)
1. Bring in the six pictures from Downloads and the `goal` icon through the repo's generators (`scripts/generate-illustrations.ts`, `generate-icons.ts`). The three already in the repo are byte-identical to the Downloads ones. The coloured and line drawings are layered and clipped by percent; decide with the generator whether they fit `SCENE_ART` or need a sibling set. `noInlineIcons.test.ts` allows no new inline SVG.
2. `data/goalQueries.ts` and client calls. If-Match on changes, Idempotency-Key on creates. Send no other profile's id: the server answers 404.
3. Route `/goals` under the profile route. Not You, or `savings_goals` off: go Home. Set `PAGE_BUILT.goals` true.
4. Page and drawers, using the existing `Drawer` only. Bought it picks from existing expenses.
5. What if: a pure function that mirrors `schedule()` in `server/src/savings-goals/plan.ts:77` (fixed monthly amount: remaining ÷ amount, rounded up). Test it with the server's own cases. If the rule grows, add a preview endpoint instead of a second copy.
6. Delete is permanent on the server, so hold the request until the Undo message closes, and send it if the page is left.
7. Errors by reason: `MONTH_DONE`, `GOAL_CLOSED`, `SAVED_BELOW_ZERO`, version conflict.
8. Analytics (section 7). Reaching a goal uses the still picture; motion is MUT-2529.

### Piece 3. Home A (MUT-2455)
1. `pages/views/HomePage.tsx`: for You, with both switches and no `?view=in-out`, render a new `pages/home/you/YouHome.tsx`. `HomeNotices` stays above. Everything else falls through as today.
2. Goal area and set-aside from piece 2's components. Waiting from `useWaitingList`. The figures follow `FiguresReveal`, read only on Show.
3. Figures: came in, spent, set aside, and left as Q3 decides.
4. Leave no gap for the Your year card.

### Piece 4. Your year (MUT-2466)
MUT-2462 (regular items: table, routes, records export and purge) → MUT-2463 (outlook) → this page and the home card. "This month" reuses `BudgetMonthView`. "To pay yourself each month" is for sole traders only. Plan it in detail once MUT-2463's answer has a shape.

### Where the out-of-scope work attaches
- **MUT-2454**: a + entry on You and the business, rows in You's Income, and the business's side of the same record.
- **MUT-2531**: the ledger only. No change to these pages.

## 5. Addresses that must keep opening on Personal

Under `/p/{id}`: the bare address, `?view=in-out`, `?currency=`, `/owed`, `/owed/invoices`, `/receivables`, `/payments`, `/documents`, `/clients`, `/clients/{id}`, `/reports`, `/budget`, `/projects`, `/projects/{id}`, `/events`, `/events/{id}`, `/expenses`, `/expenses/receipts/{id}`, `/expenses/groups`, `/expenses/groups/{id}`, `/expenses/statements`, `/expenses/statements/{id}`, `/statements`, `/statements/{id}`, `/conversions`, `/review`, `/waiting`, `/unassigned`, `/check`, `/you/*`, `/settings/*`; drawer keys `?billing` and `?profiles=1`.
Elsewhere: `/profiles/{id}/*`, `/`, `/capture`, `/start/*`, `/plans`, `/expenses/receipts`, `/reports`.
Each keeps today's result, including today's redirects. An unknown address still goes Home.
Careful: `/you/*` is today's account pages, so You must not take `/you` as an address.

## 6. Server and migrations

- Pieces 1 and 2: none.
- Piece 3: none needed. If Q3 is approved, add this month's actual `received`, `spent` and `left` to the goals list's `month`. Additive, computed on read, no migration; bump the API version and regenerate `schema.d.ts`.
- Skip: MUT-2458's additive migration.
- Piece 4: MUT-2462 adds tables, so also records export, purge, store guard and tenant-isolation checks.

## 7. Analytics

`docs/analytics/events.json` already has `goals` and `year` in the place lists of `nav_place_opened` and `create_menu_opened`. There are no goal events yet.
- Use the names planned for the phone, with `portal` as an emitter: `goal_started`, `goal_saved`, `goal_abandoned` (kind only), `goal_month_confirmed`, `goal_month_changed`, `goal_money_taken_out`, `goal_reached`. `goal_month_skipped` comes with Skip. Whichever side is built first defines them.
- `more_item_opened.item` lacks `goal` and `set_aside`; add both.
- `home_figures_revealed` and `home_figures_hidden`: both are described as the business Home's. Reuse them on You with a `place` of `business` or `you`, and update the descriptions; without it the two can't be told apart.
- Bump the contract version. The phone keeps a byte-identical fixture, so its copy changes too.

## 8. Words

Approved and used as they are: `words.tsv` (Goals, Goal, New goal, No goals yet, Your year, You, came in) and `docs/i18n/glossary.md` "You and goals".

**Two approved sources and the wireframe disagree [Basel, Q4].** The wireframe's Arabic says ادخار for Set aside and its Hebrew הפרשה. The glossary approved on 2026-12-24 says توفير and לחסוך. Use the glossary. The other clashes:

| en | Wireframe or list A | List B | Proposed |
|---|---|---|---|
| Your year (he) | `words.tsv`: השנה שלי | glossary: השנה שלך | השנה שלי (the glossary marks it open) |
| Businesses (ar) | wireframe: المصالح | `strings.json`: الأعمال | المصالح (glossary: "never الأعمال") |
| Add a business (ar) | glossary draft: إضافة مصلحة | `strings.json`: إضافة عمل | إضافة مصلحة |

`.claude/designs/mut-2445/strings.json` has approved en and ar for the goal form and actions. **Their Hebrew needs approval**, except the glossary's six.

**Need approval in all three languages.** ar and he are the wireframe's, changed to the glossary's verb where needed:

| en | ar | he | Piece |
|---|---|---|---|
| Set aside {amount} for {month} | توفير {amount} لـ{month} | לחסוך {amount} ל{month} | 2, 3 |
| {n} months left | بقيت {n} أشهر | נותרו {n} חודשים | 2, 3 |
| All goals | كل الأهداف | כל היעדים | 2 |
| What if | ماذا لو | מה אם | 2 |
| Paused | متوقف مؤقتًا | מושהה | 2 |
| Resume | استئناف | המשך | 2 |
| Finished | مكتمل | הושלם | 2 |
| Already set aside for {month} | تم التوفير لـ{month} من قبل | כבר נחסך ל{month} | 2 |
| spent (caption) | صُرف | הוצא | 3 |
| set aside (caption) | تم توفيره | נחסך | 3 |
| left (caption) | المتبقي | נשאר | 3 |
| 12 months | 12 شهرًا | 12 חודשים | 4 |
| This month | هذا الشهر | החודש | 4 |
| Regular | ثابت | קבוע | 4 |
| Add a regular item | إضافة بند ثابت | הוספת פריט קבוע | 4 |
| In | الداخل | נכנס | 4 |
| Usual spending | المصاريف المعتادة | הוצאות רגילות | 4 |
| Yearly costs | تكاليف سنوية | הוצאות שנתיות | 4 |
| tight month | شهر ضيّق | חודש צפוף | 4 |
| {month} is tight: {reason} | {month} ضيّق: {reason} | {month} צפוף: {reason} | 4 |
| a month covers the year | شهريًا يغطي السنة | בחודש מכסים את השנה | 4 |
| to pay yourself each month | لتدفعه لنفسك كل شهر | לשלם לעצמך בכל חודש | 4 |
| Spread it over 3 months | توزيعها على 3 أشهر | פריסה על 3 חודשים | 4 |
| Set aside less in {month} | توفير أقل في {month} | לחסוך פחות ב{month} | 4 |

Paused, Resume, Finished and "Already set aside" are my drafts, not the wireframe's. Months are the Levantine names. Plurals need each language's full forms. Run the Arabic and Hebrew language passes before asking for approval.

## 9. Tests

Affected files only, `--maxWorkers=3`, through `heavy --light`; typecheck separately.

**The two missed last sprint, in every piece**
- All of `src/styles/__tests__`. In `direction.test.ts` each new `dir=` goes in `DIR_SITES` (`:34`) with its count, and none may be computed. `brand.test.ts` allows no literal colour, size or spacing, no text in `--accent`, no undefined token, and tabular figures only in Plex Mono. Also `drawerFit`, `layering` and `pressFeedback`.
- `src/hosted/components/__tests__/Drawer.test.tsx`: no dialog outside `Drawer` (`:33`).

**Run, piece 1**: `shell/__tests__/places.test.ts` (the "keeps today's pages for Personal" case, `:51`, and `:78` change on purpose), `destinations.routes.test.ts`, `destinations.test.ts`, `profileSwitch.test.ts`, `youRoutes.test.ts`, `HostedShell.test.tsx`, `PortalNav.test.tsx`, `ProfileSheet.test.tsx`, `nav.test.ts`, `create/__tests__/PlusMenu.test.tsx`, `session/__tests__/landingProfile.test.ts`, `data/__tests__/visibleProfiles.test.ts`, `HidePersonal.test.tsx`, `WhereLoggingStarts.test.tsx`, `LoggingStartsIn.test.tsx`, `officeSubmitterLanding.test.tsx`, search tests.
**Run, pieces 2 and 3**: `noInlineIcons.test.ts`, icon and illustration validators, `Home.test.tsx`, `HomeFigures.test.tsx`, `BusinessHome.test.tsx`, `PersonalUnchanged.test.tsx`, `mailLinks.test.ts`, waiting and budget tests, `HomeGetStarted.test.tsx`.
**Run, all**: `src/hosted/i18n/__tests__` (parity, key collisions, vocabulary, text keys), `terms.test.ts`, the analytics contract and taxonomy tests.
**Server, only if Q3 adds the figures**: `savings-goals/__tests__/plan.test.ts`, `routes-savings-goals.test.ts`, the OpenAPI checks.

**Add**
- You's places with each feature on and off; an extra Personal-typed profile unchanged; a locked You; the narrow bar with and without Goals.
- Switch off: snapshot of personal places, switcher, + and Home as today.
- Switcher groups, with You hidden and not; landing with a hidden Personal and no business.
- Every address in section 5 on You with the switch on, as one table-driven test.
- Goals: each action, a double press, `MONTH_DONE`, version conflict, below zero, delete undone and delete on leaving, another profile's address, no goals.
- What if against the server's cases, including a last partial month.
- Home A: nothing read before Show; two currencies; goals failing; `?view=in-out`; `savings_goals` off.
- Analytics carry no name, amount or id.

## 10. QA to record later, at re-release

Write the entries with the code and run `release-qa lint`; record at re-release. Extend `qa/features/portal/`: `you.yaml`, `navigation.yaml`, `home.yaml`, `hide-personal.yaml`; add `goals.yaml`, later `year.yaml`.
1. Switch from a business to You and back, from Expenses and from Cheques.
2. You's sidebar at desktop width, and the bar and All places at 375 px.
3. A first goal from the empty Home; it appears on Home and Goals.
4. Set aside, Undo, then set aside another amount.
5. What if moved, page reloaded, nothing changed.
6. Take out, pause and resume, bought it with an expense, delete and undo.
7. Show and hide the month's figures; reload hides them.
8. A person who had hidden Personal, before and after the switch.
9. The monthly mail's link, `/budget`, `/clients` and `/reports` on You.
10. 3, 4 and 7 in Arabic and Hebrew.
11. Later: a tight month and its ways out; a regular item added.

## 11. Questions for Basel

1. **Customers, Projects and Reports on You.** The wireframe drops them, but Personal has them today and may hold records. *Recommend:* drop Customers and Projects from the sidebar unless the profile has some; keep Reports; old addresses always open.
2. **Ship You before Your year?** *Recommend:* yes. Home without the year card, and Budget kept in the sidebar until Your year replaces it.
3. **The month's "left".** *Recommend:* came in − spent − set aside, all actual, from a small server addition, per currency. Otherwise show three figures.
4. **Words.** *Recommend:* the glossary's words over the wireframe's, and approve section 8's table with the Hebrew.
5. **When goals turn on.** *Recommend:* together with the phone's goals. Until then You gets the new sidebar and today's Home.

Taken as settled unless Basel objects: the landing order stays as it is, and Goals gets our own goal icon in place of the pin.

## 12. Not verified
- Whether any real Personal profile has customers or projects: no database was read.
- Whether the server can return a locked Personal.
- Whether the pictures and the goal icon pass the generators.
