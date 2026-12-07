# Test plan: prices on the landing page and /signup (MUT-365)

Brief: `mut-365-site-prices.md`. Each line names the file that holds the test.

## Server (Vitest, memory store, Stripe faked)
`server/src/__tests__/plans-public-prices.test.ts`
- Paid plans carry month and year prices per currency from the catalog; Starter has none.
- Prices show while plans are not on sale; the launch offer does not.
- A changed Stripe price shows (no amount held in code); a currency missing a price is null.
- Catalog failure or no Stripe: 200 with every price and launch null.
- CORS: `Access-Control-Allow-Origin: *`, no credentials. The ETag covers prices.
- Launch offer: percent, end (redeem-by − 1 h), first year per currency on each paid plan; none after redeem-by or without the coupon; a coupon read failure hides the offer and keeps the prices.

`server/src/__tests__/routes-signup-wanted-plan.test.ts`
- A chosen plan and period come back on the link's check; none is null; the newest ask wins; Starter, an unknown plan or period, and extra keys are 422.

Regression: `plan-limits-routes`, `routes-partner-*`, `auth/__tests__/self-service`, `routes-m6` (API version), `route-security`, then the whole server suite and `test:db` in CI (migration).

## Shared (`src/lib/pricing/__tests__/`)
- `yearlySaving`: monthly × 12, the yearly price, the percent rounded down (₪39/₪390 → 16, never 17); a zero or missing price gives no saving.
- `launchSaving`: the first-year price against monthly × 12 (₪195 against ₪468 → 58).
- `firstCurrency`: `Asia/Jerusalem` → ILS; `Asia/Hebron`, `Asia/Gaza`, `Europe/London`, an empty zone → USD.
- `fetchPlans`: a good body is parsed; a non-200, bad JSON, a timeout or a missing price all give null; no credentials are sent.
- `formatPlanPrice`: Latin digits in Arabic, no decimals for whole amounts, ₪ and $.

## Website (`src/pages/landing/__tests__/`)
- `PricingSection.test.tsx`: renders the four plans from a served `GET /v1/plans`; opens on Yearly; struck monthly × 12, "Save 16%" and the yearly price; with the launch offer, the band and date, the first-year price, "Save 58%" and "Then … a year"; Monthly shows no saving; ₪/$ switch; Solo is Recommended; "Choose Solo" links to `<portal>/choose-plan?plan=solo&period=year&lang=ar`; Starter's "Start free" links to sign-up; no section when the fetch fails or prices are null; RTL in Arabic; the VAT line is the only VAT wording.
- `LandingPage.test.tsx` honesty blocks: the price-word bans stay on every other section; the pricing section's amounts equal the served fixture.
- Analytics: `pricing_viewed` once, `pricing_period_switched`, `pricing_plan_chosen {surface, plan, period, currency}`; all pass the guard and the events contract (`docs/analytics/events.json`).

## Portal (`src/hosted/**/__tests__/`)
- `/choose-plan`: signed out → `/signup?plan&period`; signed in → `/?billing=true&step=subscribe&billingPlan&billingInterval` (HomeRedirect forwards the overlay); a bad plan → `/signup` with none.
- Overlay search: `billingInterval` parses only `month`/`year` and round-trips through `pickShellOverlay`.
- Billing drawer: the Subscribe step opens on the wanted interval when given, else as today.
- `/signup` picker: opens on the linked plan, else Starter; the button names the plan; the choice goes out as `wantedPlan` (Starter sends none); ar/en/he.
- Setup: a check with `wantedPlan` ends setup in Billing › Subscribe on it (business path: on the new profile; private path: after the scan tour's step, on the first profile).

## Release-QA (recorded)
Features and specs as in the brief's QA scenarios: `qa/features/web/landing.yaml` + `qa/specs/web/landing.spec.ts`; `qa/features/portal-selfservice/{signup,choose-plan}.yaml` + specs.
