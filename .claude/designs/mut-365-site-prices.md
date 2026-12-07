# Design brief: prices on the landing page and /signup (MUT-365)

Ticket: MUT-365 (story under MUT-701, labels `ga-gate`, `pilot-readiness`). Decisions: Basel 2026-12-03 (show prices before pilot end), 2026-12-07 (VAT rule, currency, signup placement, plan click). Builds on ADR-288 (prices only in Stripe), ADR-284 (Starter), ADR-365 (landing refresh), MUT-950 (`GET /v1/plans`). Wireframes: `.claude/designs/wireframes/mut-365-site-prices.html`.

## Problem
The site shows no price (MUT-171/185, enforced by the honesty tests). Billing and the four plans are live. Prices on the site get us feedback and PostHog data during the pilot.

## Decisions taken (Basel, 2026-12-07)
- **Prices are public, and that is preferred.** The old rule that kept prices off the site (MUT-171/185, ADR-160 d8 "prices reach the site only when the MUT-332 §6 gate holds") is reverted. `GET /v1/plans` carries prices whenever the Stripe catalog has them, whether or not plans are on sale (`PLAN_CHECKOUT`). ADR-160 d8 gets an override log in the new ADR.
- **VAT:** no price on the site includes VAT, in any country. Stripe adds VAT at checkout. Every country sees one line: "These prices do not include VAT". There is no Israel VAT line. MUT-355 no longer gates this.
- **Currency:** the browser's time zone picks the first currency: `Asia/Jerusalem` → ₪, anything else → $. A ₪ / $ switch flips it. Nothing is sent anywhere to decide it. (`Asia/Hebron` and `Asia/Gaza` open in $, matching ADR-288 d4, where only an IL address pays in ILS; the switch covers anyone else.)
- **/signup:** a compact list under the email card (plan, monthly price, key limits, the VAT line). No buttons.
- **Plan click (landing):** opens `<portal>/signup?lang=<lang>&plan=<plan>&period=<month|year>`. Everyone still starts on Starter. The plan travels into the signup page's counter. Pre-selecting it in Billing is a follow-up ticket, not this one.

## Acceptance criteria
1. The landing shows a pricing section: Starter (free) first, then Solo, Business and Firm, each with its monthly or yearly price and its limits, all from `GET /v1/plans`.
2. A Monthly / Yearly switch and a ₪ / $ switch. The first currency comes from the time zone (above).
3. One line under the prices: "These prices do not include VAT". No other VAT wording anywhere on the site.
4. /signup shows the compact list under the form, from the same data.
5. Prices show whether or not plans are on sale. Only if `GET /v1/plans` carries no prices (Stripe unreadable, or a price missing in the catalog) are the landing section and the /signup list not shown. Nothing on the page breaks, and no price is invented.
6. `GET /v1/plans` amounts equal the Stripe catalog by construction (it reads the catalog by lookup key). Before release, the existing `npm --prefix server run billing:plans` dry run (exit 1 on drift) confirms Stripe equals `PLAN_SPEC`.
7. The honesty tests flip in this change: they stop banning price words in the pricing section and assert the shown amounts equal the fixture `GET /v1/plans` served. The other sections keep their bans.
8. Arabic and English on the landing (the landing has no Hebrew yet); Arabic, English and Hebrew on /signup. RTL at 375px with no horizontal scroll.
9. PostHog (project 304889): `pricing_viewed {surface}` once per page view when the section scrolls in, and `pricing_plan_clicked {surface, plan, period, currency}`. `surface` is `landing` or `signup`. Landing events stay cookieless (no new consent); /signup uses the pre-consent counter pattern (`countPublicPage`).
10. Release-QA: features in `qa/features/web/landing.yaml` and `qa/features/portal-selfservice/signup.yaml`, each with a passing tagged spec.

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
- No trial field: the 14-day Solo trial is not on sale (`SOLO_TRIAL_CHECKOUT` false, ADR-288 d5), so the site shows no trial line yet. When it goes on sale, a `trialDays` on Solo is a follow-up.
- OpenAPI regenerated (`openapi:check`); `src/hosted/api/schema.d.ts` regenerated.

### Shared (`src/lib/pricing/`)
- `fetchPlans(baseUrl)`: a CORS-simple GET with a 3 s timeout, like `fetchDoors`. It returns `null` on any failure.
- `firstCurrency(timeZone)`: `Asia/Jerusalem` → ILS, else USD.
- `formatPlanPrice(minor, currency, language)`: moved down from `src/hosted/components/billingText.tsx` (`formatMinor`) so the website can use it without portal code. The portal re-imports it from here; no behaviour change there.

### Website
- `PricingSection.tsx` goes after BooksCheck/Invoices and before AccountantSection (the order is in the wireframe; open to change).
- Copy keys in `src/lib/i18n/translations/{ar,en}/landing.json` under `pricing.*`: the section title, Monthly, Yearly, Free, per month, per year, the limit labels, the action ("Start"), and the VAT line. Plan names reuse the portal's (ADR-379: «برنامج الاشتراك» for plan).
- The FAQ `free` answers ("Plans are by offer…") are reworded to match, through the Review Desk.

### /signup
- `SignupPlans.tsx` under the card in `SignupPage.tsx`: four rows, monthly price only, plus the VAT line. It reads `plan` and `period` from the URL only for the counter.

## Reuse analysis
- Prices: `planCatalogsOrNothing` and the plan lookup keys (`server/src/billing/plans.ts`). Limits: `limitsViewOf` (MUT-950).
- Formatting: `formatMinor`/`formatDecimal` move to `src/lib`. Not reused: `monthlyPriceOf` and `priceLinesOf` (they add "+ VAT" and compute VAT, which the site must not do).
- Fetch pattern: `fetchDoors` (`src/pages/landing/signupDoor.ts`). Analytics: `landingAnalytics.ts` and `countPublicPage`.
- No new design-system component: cards use the landing's existing card and segmented-control styles (`DESIGN.md`).

## Impact
- **API:** an additive field and a CORS header on a public route; minor version bump. No migration.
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
- Pre-select the clicked plan in Billing after sign-up.
- A trial line on Solo once `SOLO_TRIAL_CHECKOUT` goes on.
- Hebrew on the landing (with the rest of the landing's Hebrew).

## QA scenarios
1. **Prices on the landing (web.landing.pricing).** Open the landing in Arabic. The pricing section shows Starter as free, then Solo, Business and Firm with their monthly prices and limits, and the VAT line. Switch to Yearly: the yearly prices show. Switch ₪ / $: the other currency shows. Outcome: every amount equals the `GET /v1/plans` the test served, and nothing else on the page says VAT.
2. **Time zone picks the currency (web.landing.pricing-currency).** Open with the time zone `Asia/Jerusalem`: ₪ first. Open with `Europe/London`: $ first.
3. **No prices, no section (web.landing.pricing-hidden).** `GET /v1/plans` fails or has no prices: no pricing section, and the page has no error.
4. **Plan click (web.landing.pricing-click).** Click Solo's action with Yearly on: the portal's `/signup?lang=ar&plan=solo&period=year` opens.
5. **Prices on /signup (portal-selfservice.signup.plans).** Open /signup in Hebrew: the four rows and the VAT line show under the form, RTL, at 375px.

## Open for Basel
- The section's place on the landing (the wireframe puts it after Invoices, before the Accountant section).
- The copy on the Review Desk.
