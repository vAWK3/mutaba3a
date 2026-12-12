# MUT-1028 replay results (synthetic)

Run 2026-12-12: `cd server && npx tsx src/scripts/vendor-ranking-replay.ts --synthetic --seed 7 --profiles 20`. 20 seeded profiles of 200 days (weekday-morning café, parking on office days, weekly fuel, monthly internet, a USD SaaS bill, supermarket on Friday, 15% one-off noise, a typo twin of the café used twice); the first 8 expenses of each profile are history only. A vendor that is new to the profile counts as a miss.

Rankings: A recent only (today's list), B recency-weighted frequency, C = B + weekday + hour, D = C + amount closeness. Grid: tau in {30, 45, 90} and each weight in {0, 0.5, 1}; cold start fixed at 8.

profiles 20, evaluated expenses 4433

| ranking | top-1 % | top-3 % |
|---|---|---|
| A | 22.8 | 55.8 |
| B | 50.3 | 76.2 |
| C | 70.2 | 82.1 |
| D | 79.6 | 82.8 |

| history size | n | A top-3 % | B top-3 % | C top-3 % | D top-3 % |
|---|---|---|---|---|---|
| 8-15 | 160 | 65.6 | 73.1 | 79.4 | 80.6 |
| 16-30 | 300 | 49.0 | 69.3 | 73.0 | 74.3 |
| 31+ | 3973 | 55.9 | 76.9 | 82.9 | 83.5 |

| grid row | tau | w weekday | w hour | w amount | top-1 % | top-3 % |
|---|---|---|---|---|---|---|
| defaults | 45 | 1 | 1 | 1 | 79.6 | 82.8 |
| best top-3 | 90 | 1 | 0.5 | 1 | 79.3 | 83.2 |

best minus defaults: 0.4 points top-3 (a default changes only at 2 or more)

## Reading

- D beats A by 27 points top-3 and 57 points top-1; B alone already beats A by 20 points top-3. Weekday and hour (C) add 6 points top-3 over B, amount (D) adds under 1 point top-3 and 9 points top-1.
- The best grid row (tau 90, hour 0.5) is 0.4 points top-3 above the defaults, under the 2-point rule, so ADR-525's constants stay: tau 45, all weights 1, cold start 8.
- Every history-size bucket beats A; the gain is largest from 16 expenses up.
- Synthetic data only: it proves the ranker works on the rhythms we expect, not that real profiles have them. The real-profile run is an optional, aggregate-only operator step (`docs/operations/before-release.md`).
