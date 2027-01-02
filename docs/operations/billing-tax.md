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
turned on, and every purchase for that business answers 503 until it is settled. Don't edit the database. `npm run billing:held`
in `server/` (MUT-2748) lists them and settles one:

```
DATABASE_URL=… npm run billing:held                                   # our records only
DATABASE_URL=… STRIPE_SECRET_KEY=… npm run billing:held -- --live     # with what Stripe says, and which of the two below it allows
… npm run billing:held -- --live --retry <id>                         # shows both sides, writes nothing
… npm run billing:held -- --live --retry <id> --apply --reason "<why>"
… npm run billing:held -- --live --close <id> --apply --reason "<why>"
```

- It only reads Stripe: use a restricted key with read access to invoices, customers, payment intents, charges and disputes. It never
  charges, refunds or voids. Every `--apply` against production needs Basel's own yes for that payment, after he has seen the
  run without it. The reason goes in the business's audit log: no names in it.
- **Retry**, when Stripe has the money: the server's next billing job turns on what was bought. That job reads the named invoice
  and never asks the card, also while payments are closed. Money given back before that job holds it again. List again
  afterwards: a purchase that no longer fits is held again. When the business has another unpaid bill, have that one paid
  first, then retry. When the price has changed since, refund it in Stripe, then close it.
- **Close**, when Stripe has none of it: no invoice, a void one, or one refunded in full by hand, to the card and not as a credit. A draft is deleted, and an open
  one voided, in Stripe first. The business can buy again. A closed **monthly bill** stays unpaid and the server asks the card
  for it again from the next day, also after a refund. Before the business has paid for one whole calendar month, that is once:
  closed on 5 April and refused on the 6th, its paid apps are read-only from the 7th until it pays (BAR-348).
- An invoice made out to another name or country is refused. Give the business a right one first, then retry with
  `--other-name`; or refund it and close.
- A bill too small to charge: Stripe took nothing and keeps it owed on the customer's balance. Retry it. If it is held again,
  take the bill's total off the balance in Stripe, with the payment's id in the note, then close it. Only while it is still on the
  balance: below zero, the next bill is held.
- A held payment also stops any other bill with the same month of the same business on it, or a later month that a held yearly purchase
  pays for, a firm's shared bill too: nobody is asked twice.
  Settle it before that bill's read-only date.
- Closing a monthly bill also needs `MALAFAT_PAYS`, `STARTER_PLAN`, `PILOT_END` and `PAID_BUSINESS_CAPS`, as the server has them.
- Use `--apply` only once every server runs the version that has this command: an older one doesn't make its checks.
- Retried after the 4th of a later month, what was bought is on, and the months that began while it was held are not charged.
  An upgrade can be retried after the next charge day too (MUT-2886): what waited under the smaller plan for the month it pays for
  is taken back. A later month already charged under the smaller plan stays as it is, and isn't charged again. These are held again,
  so refund them in Stripe and close them: a yearly plan's upgrade, once another year was charged under the smaller plan; one
  whose extra users were already charged under the smaller plan; one taken after the month was paid, when its owner had ended the
  smaller plan and that is over by now; and a second upgrade taken after one that was retried like this, past another charge day.
  Retry a held upgrade only once every server runs the same version.
  A retried upgrade takes back what waited meanwhile for an add-on the new plan includes.

A change of this setting no longer causes one: a payment is finished with the tax it was written with.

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
  the VAT on its own line, and the total. Seen for Israel on 2026-12-30.
- Checks 5 and 9 pass in the sandbox. Seen on 2027-01-02, after their two faults were fixed (MUT-2750, ADR-844).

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

**Run on 2026-12-30: 1 to 4 and 6 to 8 pass, 5 fails in part, 9 and 10 are findings.** 5 and 9 were then
fixed. **Run again on 2027-01-02: 5, 9 and 10 pass.** Both sets of results are under the table.

Tests use a fake Stripe, so only these show what Stripe itself does. Use a local server on the sandbox key with
`BILLING_TAX_JURISDICTIONS` empty unless a line says otherwise. Write down the invoice id and its subtotal, tax and total.

Prepare: `npm --prefix server run billing:plans -- --apply` with the sandbox key, and a test clock for the renewals.

| # | Do | Right when |
|---|---|---|
| 1 | Checkout with an Israeli address, no coupon | ₪ price, no tax line, total = price |
| 2 | The same with the launch coupon, yearly | Discount line, no tax line, total = price less the discount |
| 3 | A subscription with automatic tax on: the yearly switch | It goes through, the charge is the previewed amount, automatic tax is off after it |
| 4 | The same, an upgrade to a bigger plan | As 3 |
| 5 | A subscription with our rate: an upgrade that changes the metadata and removes the discount in one call, with `pending_if_incomplete` and no tax rate sent, on a card that pays, one that is refused and one that needs 3-D Secure. The same for the yearly switch | Stripe accepts the call. Unpaid: the old plan, rate and discount stay. Paid: the plan is changed and the rate kept; an upgrade also changes the metadata and drops the discount |
| 6 | `billing:tax-remove` on a plain subscription with our rate, then renew | The next invoice has no tax; no proration and no invoice at the time of the change |
| 7 | The same on a past-due one | The open invoice keeps its VAT, the next one has none |
| 8 | The same on one with a scheduled downgrade | Both parts lose the rate; dates, prices, discount and metadata are unchanged |
| 9 | A scheduled downgrade with our rate: take the rate off the subscription directly (as an address change does), then pass the change date | See whether the next part brings the rate back. If it does, an address change must update the schedule too: report it |
| 10 | A yearly plan paid with VAT, then upgraded with the setting empty | See what Stripe credits for the unused days: with VAT or without. Basel decides if it differs from the preview |

After 6 to 8, `billing:tax-remove` again says `Nothing to remove.`

### Results, 2026-12-30

Amounts are in shekels: subtotal, tax, total. The test customers are deleted, so an invoice may no longer open.

| # | Result | Invoice | Subtotal | Tax | Total |
|---|---|---|---|---|---|
| 1 | Pass. Stripe's page: ₪39.00, no tax line | `in_1UsGsGC8SzNwSeznj4TVsWZT` | 39.00 | 0 | 39.00 |
| 2 | Pass. Page: ₪429.00, discount -₪214.50, no tax line, ₪214.50 | `in_1UsGsKC8SzNwSeznuaeqpMLx` | 429.00 | 0 | 214.50 |
| 3 | Pass, through the server's own route. Charged as previewed, automatic tax off after it | `in_1UsGnwC8SzNwSeznf2ijGlyX` | 353.59 | 0 | 353.59 |
| 4 | Pass, as 3 | `in_1UsGhtC8SzNwSeznepVJq3VO` | 33.87 | 0 | 33.87 |
| 5 | **Fails: Stripe refuses the call when it names a tax rate.** Nothing is charged or changed | none | | | |
| 5, no rate on it | Pass. Card pays: plan, metadata and discount change | `in_1UsGq0C8SzNwSeznMBBeO9rf` | 47.08 | 0 | 47.08 |
| 5, no rate, 3-D Secure | Pass. Unpaid: old plan and discount stay. Then paid with a good card: all change | `in_1UsGqDC8SzNwSezncCwwONoO` | 47.08 | 0 | 47.08 |
| 6 | Pass. No proration and no invoice at the change. Next invoice: | `in_1UsGkgC8SzNwSeznDfpewD1D` | 39.00 | 0 | 39.00 |
| 7 | Pass. The open invoice kept its VAT | `in_1UsGkvC8SzNwSeznXXuSQP9z` | 39.00 | 7.02 | 46.02 |
| 7, next month | | `in_1UsGlYC8SzNwSeznzyd9BPsq` | 39.00 | 0 | 39.00 |
| 8 | Pass. Both parts lost the rate, nothing else changed. At the change, 50% off: | `in_1UsGm2C8SzNwSeznTNRKXc4q` | 89.00 | 0 | 44.50 |
| 9 | **Finding: the next part brings the rate back** | `in_1UsGmzC8SzNwSeznNfrAVZUr` | 89.00 | 16.02 | 105.02 |
| 10, after `billing:tax-remove` | **Finding: the unused days are credited with their VAT** (-₪343.20 and -₪61.78). Same as the preview | `in_1UsGpCC8SzNwSeznTpJ3QOkV` | 368.80 | -61.78 | 307.02 |
| 10, rate still on it | The server's call was refused, as 5. The same call without the rate charges VAT on both parts, as previewed | `in_1UsGovC8SzNwSeznd1lphPwN` | 368.80 | 66.38 | 435.18 |

How they were run:

- **1 and 2:** Stripe's page was opened through the local server and read. Its Subscribe button asks for a bot check, which was
  not worked around, so nobody paid on the page. The invoice is of a subscription made through the API with the same price
  and coupon.
- **3 and 4:** the test account has no tax registration, as live should have. What a registration would add wasn't seen.
- **4, 5, 9 and 10** called the server's Stripe code directly, because Business and Firm are no longer sold.
- **6 to 8 and 10:** Stripe leaves test-clock customers out of a plain list, so the script's list call was given the clock's
  id. It also ran unchanged on one subscription without a clock (6).

**5, the cause, fixed since (MUT-2750, ADR-844).** Stripe doesn't take `tax_rates` together with `pending_if_incomplete`, and
`switchToYearly` and `changePlan` (`server/src/billing/stripe/plan-gateway.ts`) sent the subscription's own rate again. Now they
send none, and Stripe keeps the item's own: the accepted call of check 10. Nobody without a rate was affected.

**9, the cause, fixed since (MUT-2750, ADR-844).** `retax` changed the subscription, not its schedule. Now it changes the schedule,
in every part left, as `billing:tax-remove` does (check 8). When a part can't be sent back whole, nothing changes and the address
change answers `STRIPE_RETAX_FAILED`: change it in Stripe, then resend the event.

**With Israel on** (local server only), the price, `VAT (18%)` on its own line and the total are on Stripe's page and its
invoice page:

| | Price | Discount | VAT (18%) | Total | Invoice |
|---|---|---|---|---|---|
| Monthly | 39.00 | | 7.02 | 46.02 | `in_1UsGrUC8SzNwSezn6UG6ZQZb` |
| Yearly, launch coupon | 429.00 | -214.50 | 38.61 | 253.11 | `in_1UsGriC8SzNwSeznZI3658i7` |

### Run again, 2027-01-02

Checks 5, 9 and 10 in test mode, on the code with MUT-2750 (ebc29855a), `BILLING_TAX_JURISDICTIONS` empty. All pass. Every
invoice's total was the previewed amount where there was a preview (5 and 10). The test customers are deleted.

| # | Result | Invoice | Subtotal | Tax | Total |
|---|---|---|---|---|---|
| 5, upgrade, card pays | Pass. Plan, metadata and discount change, the rate stays | `in_1UtOOrC8SzNwSezn1j2VitU2` | 58.29 | 10.49 | 68.78 |
| 5, upgrade, card refused | Pass. Old plan, metadata, rate and discount stay; the invoice is open | `in_1UtOP5C8SzNwSeznWn5BqXwO` | 58.29 | 10.49 | 68.78 |
| 5, upgrade, 3-D Secure | Pass. Unpaid: all stays. Then paid: as the card that pays | `in_1UtOPHC8SzNwSeznzO1x8glz` | 58.29 | 10.49 | 68.78 |
| 5, yearly, card pays | Pass. Yearly, the rate stays | `in_1UtOPUC8SzNwSeznClWmMmTT` | 195.20 | 35.14 | 230.34 |
| 5, yearly, card refused | Pass. Stays monthly with its rate; the invoice is open | `in_1UtOPiC8SzNwSeznGEt4AjAM` | 195.20 | 35.14 | 230.34 |
| 5, yearly, 3-D Secure | Pass. Unpaid: stays monthly. Then paid: yearly, the rate stays | `in_1UtOPuC8SzNwSezn2XB4H1V1` | 195.20 | 35.14 | 230.34 |
| 9, address moved from Israel to the UK | Pass. Both parts lost the rate, nothing else changed, no invoice at the change. After the change date: | `in_1UtOQGC8SzNwSeznufKVFRKh` | 89.00 | 0 | 89.00 |
| 10, rate still on it | Pass. VAT on both parts | `in_1UtOQaC8SzNwSeznY2kc0Ga0` | 368.80 | 66.38 | 435.18 |
| 10, rate taken off first | As on 2026-12-30: the unused days are credited with their VAT (-₪343.20 and -₪61.78). Basel decided to leave it so, see below | `in_1UtOQnC8SzNwSeznkW7FjeC4` | 368.80 | -61.78 | 307.02 |

Limits of this run:

- The server's Stripe code was called directly: no web server, no portal page and no webhook delivery. For 9, Stripe's own
  `customer.updated` event was read from Stripe and handed to the server's handler, with the memory store.
- The 3-D Secure invoices were completed by paying with a good test card. Nobody went through the bank's approval page.
- For the last row the rate was taken off with the server's re-tax call, not `billing:tax-remove`.

**VAT on unused days: decided by Basel, 2027-01-02** ("leave it as Stripe does it"). When a plan paid with VAT is changed after
its rate was taken off, the unused days are credited with the VAT paid on them: 307.02 to pay in the last row. This is his own
decision, not the accountant's answer. No new work.
