# MUT-667: issue in a foreign currency with the shekel equivalent, and export at 0% VAT — technical plan

Epic MUT-566 · planner: epic-ops, 2026-12-12 · research: `mut-667-research.md` · UX: `mut-667-ux.md` + `mut-667-wireframes.html`.
Builds on ADR-004 (money keeps its currency), ADR-260 (issuing core, d7 ILS only → overridden here for the IL pack), ADR-264
(allocation inside the issue), ADR-287 (jurisdiction packs: currencies and zero-rated export are pack rules), ADR-262 (customer
tax number), MUT-1093 (fx history), MUT-642 (customer snapshot), MUT-924 (customer country, folded in here).

Decided by Basel: in v1 of issuing, export included (2026-11-22); the shekel equivalent uses the **Bank of Israel representative
rate published on or before the document date, frozen on the document** (2026-12-10). Behind a gate; next release after the
current one (2026-12-11).

## 1. Where the code is today (code map, 2026-12-12, `origin/mac-main` bed4ce8ac)

ILS-only is enforced in five places: `IssueDocumentRequestSchema.currency = z.literal('ILS')` (`server/src/schemas.ts:7803`);
`assertWhoMayIssue` → `CURRENCY_NOT_SUPPORTED` against `pack.currency.issuing` (`server/src/issuing/compose.ts:136`, IL pack
`issuing: ['ILS']` at `server/src/jurisdictions/il/index.ts:34`); documents-due reason `CURRENCY_NOT_ILS`
(`server/src/issuing/documents-due.ts:272`); the portal drawer hard-codes `currency: 'ILS'`
(`src/hosted/components/IssueDocumentDrawer.tsx:201`) and so does the phone (`mutaba3a/lib/domain/models/issued_document.dart:489`).

`issued_documents` keeps all amounts in minor units of `currency` and has no rate or base-currency columns; it is INSERT-only
(trigger `issued_documents_immutable`), so every new value is written at insert. `customers` has `vatTreatment`
(`STANDARD_RATED | ZERO_RATED | EXEMPT | OUT_OF_SCOPE`, unused by issuing) and `taxId`, **no country**; the customer snapshot
(`customerSnapshot()`, `server/src/routes/issuing.ts:113`) has no country.

`composeDocument` already makes a VAT-free document when the rate is 0 (exempt dealer, receipt); there is no export reason.
`aboveAllocationThreshold` returns false unless currency is ILS (`il/allocation-number.ts:28`); the approval payload sends
`shekels(minor)` with no currency (`il/tax-authority/service.ts:176`, `client.ts:350`). The uniform file's C100 layout already
declares fields 1217 (A15) and 1218 (X3), never written (`il/uniform-file/layout.ts`); `LEADING_CURRENCY = 'ILS'`. The PDF's
`formatMoney` hard-codes ₪ (`server/src/issuing/pdf/model.ts:101`).

Rates: `server/src/fx-rates.ts` (ECB display, live) and `server/src/fx-history.ts` + `fx_daily_rates` (ECB per day, PK
date/base/quote, no source in the key). No Bank of Israel source anywhere. `SUPPORTED_CURRENCIES` = ILS, USD, EUR, JOD (`server/src/money.ts:17`). The Gulf five (AED, SAR, QAR, BHD, OMR) were
removed by ADR-166 (MUT-388) and are not recordable today; `USD_PEGS` holds JOD only.

## 2. Decisions (technical, taken by the planner, RULES §3)

**T1. Pack rule.** `JurisdictionPack.currency` grows `foreign: { currencies, rateSource, rateOn(date, currency) }`. IL: the
currencies the Bank of Israel publishes a representative rate for (14: USD, GBP, JPY/100, EUR, AUD, CAD, DKK, NOK, ZAR,
SEK, CHF, JOD, LBP/10, EGP; verified live 2026-12-12), intersected with `SUPPORTED_CURRENCIES`: **USD, EUR, JOD**. The Gulf
five (AED, SAR, QAR, BHD, OMR) have no representative rate: they take a rate **derived from the USD peg** (T3a), once
MUT-1871 makes them recordable again (Basel, 2026-12-12, D-2). `currency.issuing` becomes `['ILS', ...foreign]` when the gate is on.

**T2. Rate source = Bank of Israel, stored.** New `server/src/jurisdictions/il/representative-rate.ts` (pack-owned) + table
`representative_rates (currency VARCHAR(3), published_on DATE, rate DECIMAL(18,8) /* ILS per 1 unit */, unit INT, source
VARCHAR(8) 'BOI', fetched_at)` PK (currency, published_on). Not `fx_daily_rates`: its key has no source and would collide with
ECB rows. A published rate never changes, so rows are kept for ever (they let any document be reproduced); retained like the
issuing tables (`RETAINED_ISSUING_DOCUMENT_TABLES` is not needed: no tenant data; add to the purge allow-list as global).
Fetch: the Bank of Israel SDMX API, CSV, one call per currency for a window of the last 10 days:
`https://edge.boi.gov.il/FusionEdgeServer/sdmx/v2/data/dataflow/BOI.STATISTICS/EXR/1.0/?c%5BDATA_TYPE%5D=OF00&c%5BCOUNTER_CURRENCY%5D=ILS&c%5BBASE_CURRENCY%5D=<CUR>&startPeriod=<YYYY-MM-DD>&format=csv`
(row: `RER_USD_ILS,D,USD,ILS,ILS,OF00,,2026-12-11,3.326,YP`). Normalise per-unit (JPY 100, LBP 10; the legacy
`boi.org.il/PublicApi/GetExchangeRates` gives `unit`) to per 1 unit. Config `BOI_RATES_URL` (no hard-coded host in code paths
other than the default). Publication: about 15:15 Asia/Jerusalem (12:15 on Fridays and holiday eves), none on weekends and
holidays. One retry, 5 s timeout, reply cap 256 KB, same shape as `fx-history.ts`.

**T3. Which rate.** `rateOn(documentDate, currency)` = the row with the greatest `published_on ≤ documentDate`, taken **at
issue time** (so a document dated today, issued before the day's ~15:30 publication, takes yesterday's rate — the rate
"known" on that date). The rate is read for `d = min(documentDate, today in Asia/Jerusalem)`. If no stored row lies in `[d − 7 days, d]`, fetch the
window `[d − 10 days, d]` first (a back-dated document fetches around its own date, not today's); still nothing →
422 `FX_RATE_UNAVAILABLE`, nothing issued, nothing numbered (checked before the counter lock, like setup checks). A credit note
takes **its original document's frozen rate**, so the shekel reversal equals what was reported (accountant to confirm, Q-A2).

**T3a. Derived rate for pegged currencies (Basel D-2, 2026-12-12).** A currency the Bank of Israel doesn't publish but that is
pegged to the US dollar takes `rate = BoI USD/ILS rate (by T3's rule, same day) ÷ peg` where `peg` = units of the currency per
1 USD from `USD_PEGS` (AED 3.6725, SAR 3.75, QAR 3.64, BHD 0.376, OMR 0.3845; the pegs return with MUT-1871). Rounded to **4 decimals** before use (the figure printed is the figure used; UX §F/E7). `fxRateSource = 'BOI_USD_PEG'`, `fxRateDate` = the USD rate's publication date; the PDF and the clients
name the source ("Bank of Israel dollar rate via the fixed AED peg", copy deck) and the date (ADR-004). The pack lists which
currencies are BoI-direct and which are peg-derived (`currency.foreign[].rateKind`).

**T3b. The person's own rate (Basel, 2026-12-12).** On any document in a foreign currency (BoI-direct or peg-derived), the
request may carry `fxRateOverride: { rate: string }` (decimal string, > 0, ≤ 4 decimals, ≤ 6 integer digits). It replaces the
proposed rate for that document only: `fxRateSource = 'ISSUER'`, `fxRateDate` = the document date, and the proposed rate is
kept beside it in `fxRateProposed` + `fxRateProposedSource` + `fxRateProposedDate` (audit trail: research "avoid an editable
rate with no trail"). Frozen at issue like any other. Allowed also when no proposed rate exists (BoI unreachable: the drawer's "Set a rate",
UX E3); then `fxRateProposed*` stay null. A credit note takes its original's rate and source and refuses an
override (422 `FX_RATE_FIXED_BY_ORIGINAL`). Every shekel figure (T5), the allocation threshold and payload (T8), the uniform
file (T9), the journal and PCN874 read the overridden figures through `legalAmountsOf` — **the document's own figures are the
legal ones**; nothing recomputes from the BoI rate later. Guard: an override more than 10% from the proposed rate is accepted
and logged `fx_rate_override_far` (no refusal); the clients show the reference rate in the warning colour past 10% (UX AD6). Tax note: the Tax Authority expects the
representative rate for the shekel equivalent; overriding is Basel's product decision, the accountant question is Q-A5.

**T4. Snapshot on the document (INSERT-only).** New nullable columns on `issued_documents`, all null for an ILS document:
`baseCurrency VARCHAR(3)` ('ILS'), `fxRate DECIMAL(18,8)` (base per 1 unit of `currency`), `fxRateDate DATE`,
`fxRateSource VARCHAR(16)` ('BOI' | 'BOI_USD_PEG' | 'ISSUER'),
`fxRateProposed DECIMAL(18,8)`, `fxRateProposedSource VARCHAR(16)`, `fxRateProposedDate DATE` (set only when overridden), `netBaseMinor`, `vatBaseMinor`, `grossBaseMinor` BIGINT, and `vatTreatment VARCHAR(24)`
(`STANDARD | ZERO_RATED_EXPORT`, pack vocabulary; null = standard for old rows). On `issued_document_lines`: `netBaseMinor`
BIGINT (needed by the uniform file's D110 and the journal; sums exactly to the document's `netBaseMinor` by largest remainder).
Migration is additive (nullable columns), so it is roll-back safe; a `ROLLBACK_HAZARDS` row only notes that rolled-back code
would ignore the new columns. Bump the IL pack version.

**T5. Arithmetic (ADR-004).** Amounts on the document stay in its currency, computed exactly as today. The shekel figures:
`netBaseMinor = round_half_up(netMinor × fxRate × 10^(baseExp − docExp))`; `vatBaseMinor = round_half_up(netBaseMinor ×
vatRate)` — VAT is computed **in shekels from the shekel net**, the figure the VAT report and the Tax Authority take (research
§1); `grossBaseMinor = netBaseMinor + vatBaseMinor`. The document-currency `vatMinor` is still computed from `netMinor` for
the document's own totals; the PDF prints both, and the shekel VAT is the one labelled as the VAT due. Decimal maths with
`Prisma.Decimal`/bigint, never float. Unit tests pin JOD (3 decimals), USD, EUR, and an inclusive-price document.

Tests for T3a/T3b: AED/SAR/QAR/BHD(3 decimals)/OMR(3 decimals) derived from a fixed USD row; derived rate on a Saturday
takes Friday's USD; override replaces every shekel figure and keeps the proposed one; override on a credit note → 422;
override validation (0, negative, 5 decimals, 7 integer digits); override accepted with no proposed rate (BoI down) → 422 `FX_RATE_INVALID`; ILS document with an
override → 422 `FX_RATE_NOT_APPLICABLE`; allocation threshold crossed only by the overridden figure; uniform file C100 and
D110 carry the overridden shekel figures.

**T6. Export at 0% VAT.** `vatTreatment = ZERO_RATED_EXPORT` sets the document VAT rate to 0 for every line, prints the
pack's legend (IL: the section 30(a)(5) wording, research §1) and the customer's country. Allowed only when the customer's
country is not the issuer's (IL); refused otherwise with 422 `ZERO_RATED_NEEDS_FOREIGN_CUSTOMER`. Default: the drawer
proposes it when the customer's `country` ≠ IL or the customer's `vatTreatment` is `ZERO_RATED` (inferred, nothing to set up);
the person can switch to standard VAT. Whether that switch is shown or hidden is part of the wireframe pick. Not available to
an exempt dealer (no VAT anyway) or for a RECEIPT (not VAT-bearing). Zero-rated export works in ILS too (an ILS invoice to a
foreign customer).

**T7. Customer country.** `customers.country VARCHAR(2)` nullable (null = the issuer's country, so every existing customer is
unchanged), ISO 3166-1 alpha-2, validated against a server list. Snapshot key `country` added to `customerSnapshot()` (and
`countryName` in the document's language for the PDF, resolved at print from a static table). The Israeli tax-number checksum
(ADR-262) and the registry lookup apply only when the country is IL/null; a foreign customer's tax number is free text up to
32 chars with scheme `FOREIGN` (MUT-924's scheme half). Coordinate with MUT-1853 (tax details required, in progress): its
"required" rule must skip foreign customers.

**T8. Allocation number.** A document whose every line is zero-rated needs no number and the Tax Authority issues none
(VAT Law s.47(a2)(1), research §1, secondary source: accountant Q-A3). `aboveAllocationThreshold` compares `netBaseMinor ?? netMinor` (shekels) and `vatBaseMinor ??
vatMinor` > 0, so a USD invoice to an Israeli licensed dealer above the threshold asks for a number, and a zero-rated export
(VAT 0) never does. `approvalRequest` sends the shekel figures (the API has no currency field) and the customer's country
code when the customer is foreign (`customer_country_code`, research §2). Fixture test against the simulator.

**T9. Uniform file (1.31).** C100: all shekel fields (1219-1223) take the base figures; 1217 = the document total in the
foreign currency, 1218 = ISO currency code (the layout already declares both; **the builder confirms their meaning against
the official 1.31 spec PDF before writing them**, research §3 could not verify field numbers; the simulator fixture is the
proof); 1212/1213 = customer country name/code
for a foreign customer. D110: 1265-1267 in shekels (line base figures), 1268 = 0 for zero-rated lines. D120 (receipts): amounts
in shekels at the document's rate. Journal (B100, `journal.ts`): income posts base figures; zero-rated income goes to its own
VAT bucket (already grouped by rate). PCN874 (MUT-1323, building now): must read the base figures and report zero-rated
export as its own line type; one shared helper `legalAmountsOf(doc)` (base figures, else own) is added in this ticket and the
MUT-1323 builder is told to use it.

**T10. PDF (three scripts).** `formatMoney(minor, currency, lang)` by currency (symbol/code per `src/lib` currency table,
3-decimal JOD). A shekel block under the totals for a foreign-currency document: net, VAT and total in ₪, the rate (4
decimals), "Bank of Israel representative rate" and its date. The zero-rated legend and the customer's country in the
customer block. New labels in `labels.ts` for he/ar/en (copy deck in `mut-667-ux.md`, Arabic marked draft).

**T11. Documents due.** `CURRENCY_NOT_ILS` is no longer produced when the gate is on and the currency is in the pack's
foreign list. The enum value stays in the API (installed phones parse it; removing it is a breaking change) and is documented
as deprecated; every recordable foreign currency is issuable when the gate is on (Gulf included once MUT-1871 lands); no new reason.

**T12. Gate.** Operator feature `issuing_foreign_currency` (FEATURES in `server/src/features.ts`), off by default; `/v1/issuing/rules`
exposes `currency.issuing`, `currency.foreign` and `vatTreatments` (ADR-287 d7: clients read the rules), so turning it on
needs no client release. The phone and portal show the currency and export controls only when the rules list them.

**T13. API (OpenAPI diff).** `IssueDocumentRequest.currency`: enum of supported currencies (was literal ILS);
`IssueDocumentRequest.vatTreatment?: 'STANDARD' | 'ZERO_RATED_EXPORT'`; `IssueDocumentRequest.fxRateOverride?: { rate }` (absent = the server's default from the customer,
T6). `IssuedDocument` and the preview response gain `fx: { baseCurrency, rate, rateDate, source: 'BOI' | 'BOI_USD_PEG' | 'ISSUER', proposed?: { rate, rateDate, source }, peg?: { currency: 'USD', units }, netBase, vatBase, grossBase }
| null` and `vatTreatment`. `Customer` + create/update gain `country`. New errors `FX_RATE_UNAVAILABLE`, `FX_RATE_INVALID`, `FX_RATE_NOT_APPLICABLE`, `FX_RATE_FIXED_BY_ORIGINAL`,
`ZERO_RATED_NEEDS_FOREIGN_CUSTOMER`. `IssuingRules` gains `currency.foreign[]` and `vatTreatments[]`. Contract version minor
bump; phone and portal regenerate types. Additive only: installed phones keep working (they send ILS and ignore new fields).

**T14. Analytics (never skipped).** `document_issued` and `document_issue_refused` gain `currency_kind: 'base' | 'foreign'`
`vat_treatment: 'standard' | 'zero_rated_export'` and `rate_source: 'official' | 'usd_peg' | 'issuer'` (never the rate, an
amount or the client); new `fx_rate_overridden` (portal/ios/android, when the person saves their own rate in the drawer:
`currency_kind`, `direction: 'up' | 'down'`, `far: boolean` for >10%; once per save); the refusal reasons
gain `FX_RATE_UNAVAILABLE` and `ZERO_RATED_NEEDS_FOREIGN_CUSTOMER`. `customer_saved` (if it exists, else no new event) gains
`foreign: boolean`. Contract bump in `docs/analytics/events.json` lands with the server ticket; the phone copies it.

## 3. Tickets (each lands on its own)

| Key | Repo | What | Depends on | Build | Size |
|---|---|---|---|---|---|
| MUT-667 | mini-crm (server) | T1-T5, T8, T11-T14: rate source + table, snapshot columns, compose, allocation in shekels, rules, gate, API, analytics | — | opus | M |
| MUT-1866 | mini-crm (server) | T6, T7: customer country, zero-rated export treatment, snapshot country | MUT-667 | opus | M |
| MUT-1867 | mini-crm (server) | T9, T10: uniform file + journal in shekels, PDF shekel block + legend in he/ar/en, simulator fixture | MUT-667, MUT-1866 | sonnet | M |
| MUT-1868 | mini-crm (portal) | issue drawer currency + export + shekel preview, customer country, due list | MUT-1866, MUT-1867, Basel's pick | sonnet | M |
| MUT-1871 | mini-crm | bring AED, SAR, QAR, BHD, OMR back as recordable currencies on their USD pegs (overrides ADR-166; phone needs no release) | — | sonnet | S |
| MUT-1869 | mutaba3a-flutter | the same on the phone | MUT-1866, MUT-1867, Basel's pick | sonnet | M |

## 4. Open questions

- **For the accountant** (MUT-667's "confirm with the accountant"; recorded, not blocking the build: each is one function):
  Q-A1 the rate rule (Basel's 2026-12-10 rule matches the VAT regulations' "rate known on the tax point", research §1);
  Q-A2 a credit note at the original document's rate; Q-A3 that a zero-rated export to a foreign customer needs no
  allocation number.
- **Basel answered** (2026-12-12 21:53): D-1 = **B**. D-2 = **Gulf currencies in v1** with a rate derived from the USD peg,
  and **the person may set their own rate on any foreign-currency document** (all currencies). Applied in T3a, T3b.
  Found while applying it: the Gulf five are not recordable today (ADR-166), so v1 needs MUT-1871 to bring them back.
- Q-A5 (accountant, not blocking): is a document whose shekel equivalent uses the issuer's own rate instead of the
  representative rate acceptable for VAT and the allocation number, and must the PDF say so? (Basel decided to allow it; the
  PDF names the rate's source either way.)

## 5. Adversarial review (planner, `/plan-eng-review` checklist, 2026-12-12)

Found and fixed in this plan:
1. Back-dated documents would have fetched only the last 10 days: the fetch window now follows the document date (T3).
2. A future-dated document has no published rate: the rule reads `min(documentDate, today)` (T3).
3. An INSERT-only column missed at insert can never be filled: MUT-667 AC 3 + a test asserting every new column on a
   foreign document.
4. Removing `CURRENCY_NOT_ILS` from the API would break installed phones: kept as a deprecated enum value (T11).
5. PCN874 (MUT-1323) is being built without shekel figures: one helper `legalAmountsOf`, and the dispatcher tells its builder.
6. MUT-1853 (tax details required) would demand an Israeli tax number from foreign clients: MUT-1866 coordinates.
7. Zero-rated export with mixed lines is not supported: a ZERO_RATED_EXPORT document is 0% on every line (T6); a mixed
   invoice is two documents.
8. A receipt (400) for a USD invoice takes its own date's rate, not the invoice's (cash basis; the iCount complaint was about
   the person not seeing why the figures differ): the receipt prints its own rate and date. Accountant Q-A4 added.
9. The preview's rate can differ from the issue's around 15:15: the issue answer is the truth; clients redraw from it.

Accountant questions (not blocking; recorded on MUT-667): Q-A1 rate known on the document date; Q-A2 credit note at the
original's rate; Q-A3 zero-rated export needs no allocation number; Q-A4 a receipt in a foreign currency at its own date's rate.
