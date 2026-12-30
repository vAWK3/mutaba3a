# Tax on our own subscription prices: switching a country on or off

MUT-2740, ADR-809. This is the tax Barmajiyat Ltd adds to MTB3A's own prices. It has nothing to do with the VAT our
customers put on their own invoices (`server/src/jurisdictions/`).

`BILLING_TAX_JURISDICTIONS` (Terraform `billing_tax_jurisdictions`) lists the countries whose tax we add. Empty is the
default and the intended state while Barmajiyat Ltd is not registered for Israeli VAT: an Israeli address is sold in
shekels at the price alone. So is every other country: Stripe's automatic tax is off on every Checkout, change of plan and
yearly switch, so nothing in Stripe's settings can add a tax. Addresses and business tax numbers are still asked for.

**Check once, before the first release with this change.** The first two only read live Stripe, and still need Basel's own yes:

- Stripe › Tax › Registrations (live) is empty. A registration there would have charged its country until now, and stops
  charging it with this release. If there is one, ask Basel before releasing.
- Who was charged VAT: Stripe › Invoices (live), paid, with tax above 0. Give Basel the count, the total and the invoice
  ids, no names or emails. What to do about them is his decision.
- In the Stripe sandbox, setting empty: a Checkout with an Israeli address shows no tax, and a yearly switch and an upgrade
  of a subscription that has automatic tax on go through and charge the previewed amount.

## Take the rate off subscriptions already sold with it

A subscription bought through Checkout while Israel's 18% was added keeps the rate, and is charged it on every renewal.
`billing:tax-remove` takes it off the next charges. It doesn't prorate, refund or invoice, and is safe to run again.
**Each step needs Basel's own go.** After the server with the setting empty is deployed, and at least an hour later, so no
Checkout opened before the deploy can still finish:

1. Dry run, from `mini-crm/`. It lists subscription ids, the rate, its country and the next renewal, and changes nothing:
   `BILLING_TAX_JURISDICTIONS="" STRIPE_SECRET_KEY=<restricted live key> npm --prefix server run billing:tax-remove -- --live`
2. The same with `--yes`:
   `BILLING_TAX_JURISDICTIONS="" STRIPE_SECRET_KEY=<restricted live key> npm --prefix server run billing:tax-remove -- --live --yes`
3. The dry run again says `Nothing to remove.`

`BILLING_TAX_JURISDICTIONS` must be production's own value: a country in it is left alone. The key needs read on Tax Rates,
and write on Subscriptions and Subscription Schedules. `LEFT` lines name what was not changed and why: a change of plan
waiting for its payment (run again the next day), or a schedule the script can't send back whole (change it in Stripe).
A renewal invoice Stripe has already drafted when it runs keeps its VAT. The `automatic tax on` line lists subscriptions
where Stripe's settings still decide at renewal; the script doesn't change them.

## Switch a country on (Israel: `IL`)

Each step needs Basel's command.

**No country goes on until both of these are done:**

- MUT-2742 is released: the portal shows VAT on its own line for an upgrade, the yearly switch, a launch offer, and adding
  a pack or a seat to a business. Today these show one total, or no VAT amount.
- In the Stripe sandbox, with the country on, Stripe's own checkout page and its invoice were both seen to show the price,
  the VAT on its own line, and the total.

1. Barmajiyat Ltd is registered for the tax, and its number is on the invoices Stripe issues. No setting of ours holds
   that number; check it in Stripe.
2. The published terms say VAT is added on top where it applies. Version 2026-12-30 does, for any country and rate, so
   switching on needs no new terms.
3. The rate exists in Stripe: from `mini-crm/`, `npm --prefix server run billing:plans` (dry run, `--live` for a live
   key), then with `--apply`. A server that finds no rate refuses to sell in that country (`PRICES_NOT_SET`).
4. See what is missing. It only reads:
   `STRIPE_SECRET_KEY=<restricted live key> npm --prefix server run billing:tax-check -- IL --live`.
   The key needs read on Tax Rates, Subscriptions and Customers. Exit 0 = nothing it can check is missing. `ASK` lines
   are for a person.
5. Businesses whose country nobody confirmed: `npm run db:run -- npm run billing-details` from `server/` (read only).
   A person whose billing address says Israel starts paying the tax on their next purchase, right or wrong. Correct the
   addresses first.
6. Accounts the billing engine charges: tell them the new total. See "Who is affected".
7. In `production.tfvars`: `billing_tax_jurisdictions = "IL"`, then plan and apply. Two countries: `"IL,XX"`. A code
   with no layer stops the new revision from starting, and the old one keeps serving.
8. Check: signed in, `GET /v1/billing` lists `{"country":"IL","percent":18}` in `vatRates`. Subscribe with an Israeli
   address shows Price, VAT 18% and Total. Stripe's page shows the same total.
9. Subscriptions sold while it was off keep no tax. Step 4 lists their ids. Adding the tax to them is a separate,
   reviewed update in Stripe, after telling each person. No script does it.

## Switch it off

1. Set `billing_tax_jurisdictions = ""`, then plan and apply.
2. Check: `vatRates` is `[]`, and an Israeli address shows the price alone.
3. Subscriptions sold with the tax keep it until "Take the rate off subscriptions already sold with it" is done.

## Who is affected

| Who | When the setting changes |
|---|---|
| New Checkout | Follows the setting at once |
| A subscription sold through Checkout | Keeps the tax it has, through renewals and plan changes |
| The same person moves to another country | Loses the old country's tax; gets the new one's if it is on |
| An account the billing engine charges | **Every charge written after the change follows the setting.** The engine keeps no tax per subscription |
| An engine charge already written, still unpaid | Keeps its tax, unless its payer changes |

This covers every line the engine sells: Makhzan, Mthool, Malafat and MTB3A. `server/src/billing/engine/__tests__/tax-off.test.ts`
runs each way to start or change one, with the tax off and on.

**The first release with this change is itself a switch**: the engine in `api-v0.44.7` adds 18% for
Israel, always, and stops with it off. Two cases to know:

- A yearly plan paid with VAT before, then upgraded after: the credit for its unused days is worked out before VAT, so the
  VAT already paid for those days is not given back.
- A card asked during the deploy whose answer was lost: if it had paid, the engine sees another total, turns nothing on,
  holds the payment and reports `billing_engine_payment_held`. Look for that report after the deploy, and after any switch.

## Add a country

1. `server/src/billing/jurisdictions/<cc>/index.ts`: country, percent, name, and how its Stripe rate is found.
2. One line in `BILLING_TAX_LAYERS` (`server/src/billing/jurisdictions/index.ts`).
3. Release, then the steps above with its code.

A changed percent is a new Stripe rate: change the layer, run `billing:plans`, release. Old subscriptions keep the old one.
