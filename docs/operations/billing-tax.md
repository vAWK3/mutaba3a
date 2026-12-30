# Tax on our own subscription prices: switching a country on or off

MUT-2740, ADR-809. This is the tax Barmajiyat Ltd adds to MTB3A's own prices. It has nothing to do with the VAT our
customers put on their own invoices (`server/src/jurisdictions/`).

`BILLING_TAX_JURISDICTIONS` (Terraform `billing_tax_jurisdictions`) lists the countries whose tax we add. Empty is the
default and the intended state while Barmajiyat Ltd is not registered for Israeli VAT: an Israeli address is sold in
shekels at the price alone. So is every other country: Stripe's automatic tax is off on every Checkout, change of plan and
yearly switch, so nothing in Stripe's settings can add a tax to a new sale. Addresses and business tax numbers are still asked for.

**UK VAT is due and not added yet.** Barmajiyat Ltd is registered for UK VAT. Basel decided on 2026-12-30 to postpone it to
MUT-2742, because no UK customer is expected in the coming month. Until then a new sale to a UK address is without VAT that is
due, and nothing stops the sale: **tell Basel about any UK buyer at once.** Don't put `GB` in the setting: this server has no
layer for it, and a new revision doesn't start.

**Check once, before the first release with this change.** The first two were read in live Stripe on 2026-12-30. Reading it
again needs Basel's own yes:

- Stripe › Tax › Registrations (live): one, GB, standard, active since 2026-10-25. Any other one: ask Basel before releasing.
- Who was charged VAT (Stripe › Invoices, paid, with tax above 0): nobody. The only paid invoice is for 0.00, without tax,
  billing country IL. Its automatic tax was on, so a subscription may still have it on.
- The sandbox checks at the end of this file.

## Take the rate off subscriptions already sold with it

A subscription bought through Checkout while Israel's 18% was added keeps the rate, and is charged it on every renewal.
`billing:tax-remove` takes it off the next charges. It doesn't prorate, refund or invoice, and is safe to run again.
**Each step needs Basel's own go.** After the server with the setting empty is deployed, on the same day, and at least an
hour later, so no Checkout opened before the deploy can still finish. `<api>` is
production's API address, the same as the portal's (`config/hosts.json`):

1. Dry run, from `mini-crm/`. It changes nothing. It lists subscription ids, each rate with its country, the day a later
   part of a schedule starts with it, and the next renewal:
   `BILLING_TAX_JURISDICTIONS="" STRIPE_SECRET_KEY=<restricted live key> npm --prefix server run billing:tax-remove -- --live --api=<api>`
2. Basel sees the count and the list. The last line printed ends with `--yes --list=<12 characters>`: they stand for that
   exact list.
3. The same command with those two words added. If the list is no longer the one Basel saw, it changes nothing: start again
   at 1.
4. The dry run again says `Nothing to remove.`

`BILLING_TAX_JURISDICTIONS` must be production's own value: a country in it is left alone. The script asks the server's public
`GET /v1/plans` which countries it adds tax for (`vatRates`), and stops when that differs, or when the server is older than
this change. The key needs read on Tax Rates, Subscriptions and Subscription Schedules, and for `--yes` write on the last
two. `LEFT` lines name what was not changed and why: a change of plan waiting for its payment (run again the next day), or a
schedule the script can't send back whole (change it in Stripe).

What keeps its VAT or its tax setting:

- A renewal invoice Stripe has already drafted when the script runs, and an open invoice of a past-due subscription.
- A charge the billing engine wrote with VAT and the card refused: it is tried again with its VAT.
- Subscriptions on the `automatic tax on` line. The script doesn't change them: see the next part.

## Subscriptions with automatic tax on

Some subscriptions were sold with Stripe's automatic tax on before this change. Neither the deploy nor `billing:tax-remove` turns it off. The dry
run counts them and lists their ids. Look up each one's billing country in Stripe, and give Basel the list. This follows from the
code and the one registration; no renewal was tried in the sandbox.

| Subscription | At a renewal | After an upgrade, a downgrade or the yearly switch |
|---|---|---|
| Automatic tax on, address in the UK | Stripe adds UK VAT, because of the GB registration | Automatic tax is off and nothing replaces it: **UK VAT is due and not charged. Tell Basel** |
| Automatic tax on, address anywhere else | No tax: there is no registration there | No tax |
| Our 18% rate (Israel) | 18%, until `billing:tax-remove` takes it off | The same |
| No tax at all, address in the UK | No tax: **UK VAT is due and not charged. Tell Basel** | The same |

Two more ways a UK payer with automatic tax on is charged without it:

- "Resume now" on a paused plan: the month charged at once has no tax. Automatic tax stays on for the renewals after it.
- A move from an Israeli address to a UK one: the sync turns automatic tax off. A move to the UK from another country leaves
  it on, and Stripe adds UK VAT from the next renewal.

Don't turn automatic tax off by hand for a UK payer before MUT-2742: it is the only thing that adds the VAT.

## A held payment

`billing_engine_payment_held` in Sentry names a payment the billing engine can't finish: Stripe may have the money, nothing was
turned on, and every purchase for that business answers 503 until it is settled. **There is no command to settle one yet
(MUT-2748).** Don't edit the database. Look the payment up in Stripe by its metadata `barmajiyat_payment`, tell Basel what was paid, and ask for the
fix. A change of this setting no longer causes one: a payment is finished with the tax it was written with.

**Rolling the server back to `api-v0.44.7`:** new Israeli sales get 18% again, on Checkout and in the engine. That server also
holds an Israeli engine payment the new server wrote without VAT and left unfinished. The same can happen during the rollout,
while an old instance is still running. Look for held payments after a rollout and after a rollback.

## Switch a country on (Israel: `IL`)

Each step needs Basel's command.

**No country goes on until all of these are done:**

- MUT-2742 is released: the portal shows VAT on its own line for an upgrade, the yearly switch, a launch offer, and adding
  a pack or a seat to a business. Today these show one total, or no VAT amount. MUT-2742 also has to fix these:
  - A paused plan that resumes: the month charged at once must carry the country's rate. Today its invoice has none
    (`chargeMonth` in `server/src/billing/stripe/plan-gateway.ts`).
  - The legacy Freelancer and Accountant Checkouts: they never add the rate (`paramsOf` in `server/src/billing/checkout.ts`).
  - A move to another country whose re-tax failed: the nightly sync can save the new country, and then nothing sees the
    move again, so the subscription keeps the wrong tax (`server/src/billing/stripe/sync.ts`).
  - A subscription with automatic tax on: it must end with our rate or Stripe's tax, never both and never neither.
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
| An engine charge already written, or a purchase not finished | Keeps its tax. An unpaid charge is taxed again when its payer changes |

This covers every line the engine sells: Makhzan, Mthool, Malafat and MTB3A. `server/src/billing/engine/__tests__/tax-off.test.ts`
runs each way to start or change one, with the tax off and on.

**The first release with this change is itself a switch**: the engine in `api-v0.44.7` adds 18% for
Israel, always, and stops with it off. Two cases to know:

- A yearly plan paid with VAT before, then upgraded after: the credit for its unused days is worked out before VAT, so the
  VAT already paid for those days is not given back.
- A purchase whose card was asked just before the switch and not finished: it is finished with the tax it was written with,
  so the customer pays the total they were shown, once.

## Add a country

1. `server/src/billing/jurisdictions/<cc>/index.ts`: country, percent, name, and how its Stripe rate is found.
2. One line in `BILLING_TAX_LAYERS` (`server/src/billing/jurisdictions/index.ts`).
3. Release, then the steps above with its code.

A changed percent is a new Stripe rate: change the layer, run `billing:plans`, release. Old subscriptions keep the old one.

## Checks in the Stripe sandbox

Not run yet. Tests use a fake Stripe, so only these show what Stripe itself does. Use a local server on the sandbox key with
`BILLING_TAX_JURISDICTIONS` empty unless a line says otherwise. Write down the invoice id and its subtotal, tax and total.

Prepare: `npm --prefix server run billing:plans -- --apply` with the sandbox key, and a test clock for the renewals.

| # | Do | Right when |
|---|---|---|
| 1 | Checkout with an Israeli address, no coupon | ₪ price, no tax line, total = price |
| 2 | The same with the launch coupon, yearly | Discount line, no tax line, total = price less the discount |
| 3 | A subscription with automatic tax on: the yearly switch | It goes through, the charge is the previewed amount, automatic tax is off after it |
| 4 | The same, an upgrade to a bigger plan | As 3 |
| 5 | An upgrade that changes the rate, the metadata and removes the discount in one call, with `pending_if_incomplete`, on a card that pays and on one that needs 3-D Secure | Stripe accepts the call. Unpaid: the old plan, rate and discount stay. Paid: all three are changed |
| 6 | `billing:tax-remove` on a plain subscription with our rate, then renew | The next invoice has no tax; no proration and no invoice at the time of the change |
| 7 | The same on a past-due one | The open invoice keeps its VAT, the next one has none |
| 8 | The same on one with a scheduled downgrade | Both parts lose the rate; dates, prices, discount and metadata are unchanged |
| 9 | A scheduled downgrade with our rate: take the rate off the subscription directly (as an address change does), then pass the change date | See whether the next part brings the rate back. If it does, an address change must update the schedule too: report it |
| 10 | A yearly plan paid with VAT, then upgraded with the setting empty | See what Stripe credits for the unused days: with VAT or without. Basel decides if it differs from the preview |

After 6 to 8, `billing:tax-remove` again says `Nothing to remove.`
