# Design brief: prices on the landing page and /signup (MUT-365)

Ticket: MUT-365 (story under MUT-701, labels `ga-gate`, `pilot-readiness`). Decisions: Basel 2026-12-03 (show prices before pilot end), 2026-12-07 (VAT rule, currency, signup placement, plan click). Builds on ADR-288 (prices only in Stripe), ADR-284 (Starter), ADR-365 (landing refresh), MUT-950 (`GET /v1/plans`). Wireframes: `.claude/designs/wireframes/mut-365-site-prices.html`.

## Problem
The site shows no price (MUT-171/185, enforced by the honesty tests). Billing and the four plans are live. Prices on the site get us feedback and PostHog data during the pilot.

## Decisions taken (Basel, 2026-12-07)
- **Prices are public, and that is preferred.** The old rule that kept prices off the site (MUT-171/185, ADR-160 d8 "prices reach the site only when the MUT-332 §6 gate holds") is reverted. `GET /v1/plans` carries prices whenever the Stripe catalog has them, whether or not plans are on sale (`PLAN_CHECKOUT`). ADR-160 d8 gets an override log in the new ADR.
- **VAT:** no price on the site includes VAT, in any country. Stripe adds VAT at checkout. Every country sees one line: "These prices do not include VAT". There is no Israel VAT line. MUT-355 no longer gates this.
- **Currency:** the browser's time zone picks the first currency: `Asia/Jerusalem` → ₪, anything else → $. A ₪ / $ switch flips it. Nothing is sent anywhere to decide it. (`Asia/Hebron` and `Asia/Gaza` open in $, matching ADR-288 d4, where only an IL address pays in ILS; the switch covers anyone else.)
- **Yearly shows the saving (Basel, 2026-12-07, second pass):** with Yearly on, each paid plan shows the full price (monthly × 12) struck through, the saving in percent, and the yearly price. The percent is computed from the catalog amounts and rounded down, so it never overstates (10 months for 12 is 16.67%, shown as 16%). The Yearly switch carries the same −16%.
- **Upsell:** the section opens on Yearly. Solo carries a "Recommended" badge and the solid button: most people start as freelancers (Basel). ("Recommended", not "Most popular": there is no data behind a popularity claim.)
- **The launch offer is on the site (Basel, 2026-12-07; MUT-525, ADR-340 d3/d4):** 50% off the first year of a yearly plan, until the coupon's end. While it runs and plans are on sale, a band above the switches reads "50% off your first year · until 21 February 2027", and each yearly card shows monthly × 12 struck through, the first-year price, "Save N%" against monthly × 12 (rounded down: ₪195 against ₪468 is 58%), and "Then ₪390 a year". The Yearly switch carries the best saving. When the offer ends or plans are off sale, the cards fall back to the plain yearly saving. Eligibility (never paid for a subscription) is enforced at Checkout as today; the site shows the offer to everyone, as a public campaign.
- **Choosing a plan is the point.** Each paid card's action is "Choose <plan>"; Starter's is "Start free". A choice goes to one portal address, `<portal>/choose-plan?plan=<plan>&period=<month|year>&lang=<lang>`:
  - signed in → the current profile with Billing › Subscribe open on that plan and period (`?billing=true&step=subscribe&billingPlan=<plan>&billingInterval=<period>`; `billingPlan` exists, `billingInterval` is new);
  - signed out → `/signup` with the plan and period kept. They ride the sign-up request and come back on the setup link; when setup finishes, the portal opens Billing › Subscribe on them. Stripe Checkout adds VAT.
- **/signup:** a plan picker under the email card: the Monthly / Yearly and ₪ / $ switches, four rows (radio, plan, price with the yearly saving, key limits), the VAT line. It opens on the plan from the link, else Starter. The card's button says "Continue with <plan>" (or "Continue" for Starter).

## Acceptance criteria
1. The landing shows a pricing section: Starter (free) first, then Solo, Business and Firm, each with its monthly or yearly price and its limits, all from `GET /v1/plans`.
2. A Monthly / Yearly switch (opens on Yearly, showing the saving) and a ₪ / $ switch. The first currency comes from the time zone (above).
3. Yearly: each paid plan shows monthly × 12 struck through, "Save N%" (rounded down from the catalog amounts), and the yearly price.
4. Solo is marked Recommended.
4a. While the launch offer runs and plans are on sale: the offer band with its end date, and on each yearly card the first-year price, "Save N%" against monthly × 12, and "Then <yearly price> a year". All amounts and the date come from `GET /v1/plans`; none is in page code.
5. One line under the prices: "These prices do not include VAT". No other VAT wording anywhere on the site.
6. "Choose <plan>" opens `/choose-plan`: a signed-in person lands in Billing › Subscribe on that plan and period; a signed-out person signs up and, after setup, lands in Billing › Subscribe on the same plan and period.
7. /signup shows the plan picker under the form, from the same data, opening on the plan from the link.
8. Prices show whether or not plans are on sale. While plans are not on sale, "Choose" goes to sign-up only (no Subscribe step to land on). Only if `GET /v1/plans` carries no prices (Stripe unreadable, or a price missing in the catalog) are the landing section and the /signup list not shown. Nothing on the page breaks, and no price is invented.
9. `GET /v1/plans` amounts equal the Stripe catalog by construction (it reads the catalog by lookup key). Before release, the existing `npm --prefix server run billing:plans` dry run (exit 1 on drift) confirms Stripe equals `PLAN_SPEC`.
10. The honesty tests flip in this change: they stop banning price words in the pricing section and assert the shown amounts equal the fixture `GET /v1/plans` served. The other sections keep their bans.
11. Arabic and English on the landing (the landing has no Hebrew yet); Arabic, English and Hebrew on /signup. RTL at 375px with no horizontal scroll.
12. PostHog (project 304889): `pricing_viewed {surface}` once per page view when the section scrolls in, `pricing_period_switched {surface, period}`, and `pricing_plan_chosen {surface, plan, period, currency}`. The chosen plan and period also go on the existing sign-up and Subscribe events, so the funnel from choice to payment reads in PostHog. `surface` is `landing` or `signup`. Landing events stay cookieless (no new consent); /signup uses the pre-consent counter pattern (`countPublicPage`).
13. Release-QA: features in `qa/features/web/landing.yaml` and `qa/features/portal-selfservice/signup.yaml`, each with a passing tagged spec.

## Proposed solution

```
Stripe catalog ──(cached, planCatalogsOrNothing)──┐
plan limits store (MUT-950) ──────────────────────┤
                                                  ▼
                          GET /v1/plans  (public, ACAO *, max-age 60, ETag)
                           plans[i].prices: { ILS:{month,year}, USD:{month,year} } | null
                          │                                   │
        website (mtb3a.com)                         portal /signup (app.mtb3a.com)
        src/pages/landing/components/               src/hosted/pages/auth/SignupPlans.tsx
          PricingSection.tsx                                  │
                          └──── src/lib/pricing/ (shared) ────┘
                                fetchPlans(), firstCurrency(), formatPlanPrice()
```

### Server (`server/src/routes/plans.ts`)
- Each plan item gains `prices`: `{ ILS: { month, year }, USD: { month, year } }` in minor units, before VAT. It is `null` for Starter, and for every plan only when the catalog cannot be read (a Stripe failure does not fail the read, as in `/v1/billing`). It does not depend on `PLAN_CHECKOUT`: public prices are wanted even before plans are on sale.
- `plansRoutes(store, { checkout, logger })` reuses `planCatalogsOrNothing` (already cached). No new Stripe call path.
- `Access-Control-Allow-Origin: *` on `GET /v1/plans`, as `/v1/self-service` does (public data, no credentials). The ETag covers prices.
- Each paid plan item also gains `launch`: `{ id, percentOff, endsAt, firstYear: { ILS, USD } } | null`, from `launchOfferFor(..., 'year', catalogs, fresh=false)` (the cached coupon read `/v1/billing` uses). Null when no coupon runs, the coupon cannot be read, or plans are not on sale (`PLAN_CHECKOUT` off: nobody could redeem it). `endsAt` is the existing one-hour-early cut-off.
- No trial field: the 14-day Solo trial is not on sale (`SOLO_TRIAL_CHECKOUT` false, ADR-288 d5), so the site shows no trial line yet. When it goes on sale, a `trialDays` on Solo is a follow-up.
- OpenAPI regenerated (`openapi:check`); `src/hosted/api/schema.d.ts` regenerated.

### Shared (`src/lib/pricing/`)
- `fetchPlans(baseUrl)`: a CORS-simple GET with a 3 s timeout, like `fetchDoors`. It returns `null` on any failure.
- `firstCurrency(timeZone)`: `Asia/Jerusalem` → ILS, else USD.
- `yearlySaving(prices, currency)`: `{ full: month × 12, year, percent }`, percent rounded down. One function for the landing, /signup and the tests.
- `formatPlanPrice(minor, currency, language)`: moved down from `src/hosted/components/billingText.tsx` (`formatMinor`) so the website can use it without portal code. The portal re-imports it from here; no behaviour change there.

### Website
- `PricingSection.tsx` goes after BooksCheck/Invoices and before AccountantSection (the order is in the wireframe; open to change).
- Copy keys in `src/lib/i18n/translations/{ar,en}/landing.json` under `pricing.*`: the section title, Monthly, Yearly, Free, per month, per year, the limit labels, the action ("Start"), and the VAT line. Plan names reuse the portal's (ADR-379: «برنامج الاشتراك» for plan).
- The FAQ `free` answers ("Plans are by offer…") are reworded to match, through the Review Desk.

### Choosing a plan (portal)
- New public route `/choose-plan` (`src/hosted/router.tsx`, `validateSearch` for `plan`, `period`, `lang`). Signed in → redirect to the current profile with `billing=true&step=subscribe&billingPlan&billingInterval`. Signed out → redirect to `/signup` with the same `plan` and `period`. An unknown plan → `/signup` with no plan.
- `billingInterval` joins `billingPlan` in the shell overlay search (`src/hosted/data/filters.ts`); `useSubscribeForm` opens on it before `openingIntervalOf`.
- Signed out: `POST /v1/signup` gains an optional `wantedPlan: { plan, period }` (validated, never trusted for price). The server keeps it on the pending sign-up and appends it to the setup link; the portal's setup finishing step opens Billing › Subscribe on it instead of Home. Exact carrier (pending-signup row vs. link parameter) settled at build, following how `partnerCode` travels (MUT-1019).

### /signup
- `SignupPlans.tsx` under the card in `SignupPage.tsx`: the period and currency switches, four radio rows (price, yearly saving, key limits), the VAT line. It opens on `plan` from the link, else Starter, and the choice goes out as `wantedPlan`. The card's button reads "Continue with <plan>".

## Reuse analysis
- Prices: `planCatalogsOrNothing` and the plan lookup keys (`server/src/billing/plans.ts`). Limits: `limitsViewOf` (MUT-950).
- Formatting: `formatMinor`/`formatDecimal` move to `src/lib`. Not reused: `monthlyPriceOf` and `priceLinesOf` (they add "+ VAT" and compute VAT, which the site must not do).
- Fetch pattern: `fetchDoors` (`src/pages/landing/signupDoor.ts`). Analytics: `landingAnalytics.ts` and `countPublicPage`.
- No new design-system component: cards use the landing's existing card and segmented-control styles (`DESIGN.md`).

## Impact
- **API:** additive only: `prices` and a CORS header on `GET /v1/plans`; optional `wantedPlan` on `POST /v1/signup`, carried to setup. Minor version bump. A migration only if the pending sign-up needs a column for `wantedPlan` (settled at build).
- **Portal:** the `/choose-plan` route, `billingInterval` in the overlay search, setup's finishing step, the /signup picker.
- **Website build:** gains `src/lib/pricing` (small); still no portal code (the ESLint guard holds).
- **Tests:** `LandingPage.test.tsx` honesty blocks at :531, :605 and :794, and `qa/specs/web/landing.spec.ts` :673 and :752, change as in AC 7.
- **Analytics contract:** two events added to `docs/analytics/events.json`.
- **ADR:** one new ADR, with an override log for ADR-160 d8 (prices public, not gated): site prices are VAT-exclusive with one disclaimer, the currency comes from the time zone, and `GET /v1/plans` carries prices and is CORS-open. ADR-288's "IL → ILS + 18% VAT" stays true at checkout only.

## Error states
- `GET /v1/plans` fails or times out → the section is hidden; the rest of the landing is unchanged.
- Prices `null` (catalog unreadable) → hidden, with limits alone not shown either.
- A currency missing for one plan → that whole section is hidden (no half-priced grid); logged by the server already.

## i18n
- Landing: ar and en (Hebrew visitors see English, as today). /signup: ar, en and he.
- Numbers through `Intl` via `formatDecimal`, with Latin digits as on the rest of the site.
- Every new string goes on the Review Desk before it ships.

## Cost and infra
None new. One cached Stripe catalog read a minute at most, already done for Billing. No infra step.

## Follow-ups (not in this ticket)
- A trial line on Solo once `SOLO_TRIAL_CHECKOUT` goes on.
- Hebrew on the landing (with the rest of the landing's Hebrew).

## QA scenarios
1. **Prices on the landing (web.landing.pricing).** Open the landing in Arabic. The pricing section opens on Yearly: Starter is free; Solo, Business and Firm show monthly × 12 struck through, "Save 16%" and the yearly price; Solo is Recommended; the VAT line shows. With the launch offer served: the band says 50% off your first year until its date, and each yearly card shows the first-year price, "Save 58%" and "Then <yearly> a year". Switch to Monthly: the monthly prices show with no saving. Switch ₪ / $: the other currency shows. Outcome: every amount equals the `GET /v1/plans` the test served, and nothing else on the page says VAT.
2. **Time zone picks the currency (web.landing.pricing-currency).** Open with the time zone `Asia/Jerusalem`: ₪ first. Open with `Europe/London`: $ first.
3a. **Offer ended (web.landing.pricing-offer-ended).** `GET /v1/plans` with `launch: null`: no band; yearly cards show "Save 16%" and the yearly price.
3. **No prices, no section (web.landing.pricing-hidden).** `GET /v1/plans` fails or has no prices: no pricing section, and the page has no error.
4. **Choose a plan (web.landing.pricing-choose).** Click "Choose Business" with Yearly on: the portal's `/choose-plan?plan=business&period=year` opens.
5. **Choose, signed out (portal-selfservice.choose-plan.signup).** Open `/choose-plan?plan=business&period=year` signed out: /signup opens with Business and Yearly picked; sign up, follow the email link, finish setup. Outcome: Billing › Subscribe is open on Business, yearly.
6. **Choose, signed in (portal-selfservice.choose-plan.signed-in).** Open the same link signed in: Billing › Subscribe opens on Business, yearly.
7. **Picker on /signup (portal-selfservice.signup.plans).** Open /signup in Hebrew at 375px: the switches, four rows and the VAT line show under the form, RTL; picking Solo makes the button say "Continue with Solo".

## Open for Basel
- The section's place on the landing (the wireframe puts it after Invoices, before the Accountant section).
- The copy on the Review Desk.
