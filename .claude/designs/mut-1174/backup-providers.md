# MUT-1174: Israeli backup provider options and cost

Research for ADR-433 decision 3 (2026-12-04, epic-ops research). Question from Basel: why AWS, are there other providers in Israel, cheaper? Prices fetched 2026-12-04; ILS at 3.26 per USD (open.er-api.com).

## Why a second provider at all

- §25(ו) needs the quarterly backup at a notified place **different from where the books are**, in Israel. The books are in GCP me-west1.
- GCP has one Israeli region. Its three zones (me-west1-a/b/c) are failure domains inside the same Tel Aviv region, same operator, same project and credentials. Google publishes no distance between them, so a notice cannot name a different place, and one compromised GCP account reaches both. **A second zone does not qualify.** (Zones listed at Tel Aviv: Google region launch post, IUCC mailing list.)
- So the copy goes to another operator in Israel, in a building that is not Google's.

## Sizing assumptions

- Weekly encrypted backup S = 5 to 20 GB (table uses S = 10 and S = 20).
- Kept: 5 weekly copies (ADR says 5 weeks; 4 changes nothing material) + 1 quarterly copy per quarter for 7 years (28 copies). Quarterly copy is a copy inside the target store, not a second upload.
- Stored: year 1 about 9S (90 / 180 GB); year 7 about 33S (330 / 660 GB).
- Upload from GCP: about 4.3 x S per month, which is **GCP internet egress** and the biggest line. Assumed **$0.12/GB (unverified**: Google's page shows $0.12/GiB for the first 1 TiB in the tables found, Tel Aviv's exact row not confirmed; Premium Tier rates were raised in 2024).
- Restore drill: one restore of S per quarter, pulled back to me-west1, so egress from the target provider.
- Requests are cents; ignored.

## Options

| Provider | Region and site | S3 API | WORM for 7 years | Storage price used | UK company can open it | Verified |
|---|---|---|---|---|---|---|
| **AWS S3** | il-central-1 Tel Aviv (opt-in region) | native | Object Lock, compliance mode | Standard $0.025/GB-mo (weekly); Glacier Instant Retrieval $0.005/GB-mo (quarterly; retrieval $0.03/GB; Object Lock works on it) | yes (standard AWS signup, billed by an AWS entity) | prices from AWS's official price-list file for il-central-1, published 2026-11-29 |
| **Azure Blob** | Israel Central (3 AZs per third-party sources) | no (Azure API; `azcopy`, rclone work) | immutable blob policy (time-based, lockable) | Hot LRS $0.020; Cold LRS $0.0045; Cool $0.01104; no Archive meter listed for Israel Central | yes | prices from Azure retail price API; immutability in this region **unverified** |
| **Oracle OCI** | il-jerusalem-1 (Jerusalem, about 60 km from Tel Aviv, the most distinct site) | S3-compatibility API exists, but Object Lock is not part of it; WORM via native retention rules | retention rules, lockable (Cohasset-assessed) | about $0.0255/GB-mo Standard, $0.0026 Archive (**unverified**, from memory of the global list; Oracle states one price in all regions per a third-party site) | yes (probably; home-region and tax-entity handling **unverified**) | region and service availability in Jerusalem **unverified** |
| **SpotNet Cloud** (Israeli, Zadara platform) | "Israeli data centres", sites not named | full S3 | Object Lock and immutable storage (vendor claim) | quote only; claims no egress charges and 50% under hyperscalers | **unverified**: an Israeli company, probably wants an Israeli invoicing entity or a foreign-customer contract | vendor page only |
| **Kamatera** | Israeli data centres (Petah Tikva, Tel Aviv, Rosh HaAyin, Haifa) | none; would be self-run MinIO on a VPS | MinIO object lock, self-operated | block storage about $0.05/GB-mo (**unverified**) plus VPS | yes | no managed object storage found; DIY, more to run, not recommended |
| **Bezeq, other local DCs, Cloudzy, Wasabi, Backblaze, IDrive e2** | searched; **no Israeli object storage with Object Lock found** (IDrive e2 pairs with Kamatera only for London/Frankfurt/Amsterdam/US) | n/a | n/a | n/a | n/a | not found, not ruled out for Israeli resellers |
| **Second GCP zone / same-region bucket** | me-west1 | yes | yes | n/a | n/a | rejected, see top |

Note on AWS: the price list shows Standard, Standard-IA ($0.0138), One Zone-IA, Glacier Instant ($0.005), Glacier Flexible ($0.00405) and Deep Archive staging rows in il-central-1; use Glacier Instant Retrieval for the quarterly copies (no restore wait, so the drill is a plain download).

## Monthly cost, USD (ILS), one provider each

Egress from GCP: S = 10 GB gives 43 GB a month, about $5.2; S = 20 GB gives 86 GB, about $10.3. Same at every provider, because the upload leaves Google either way.

| Provider | S = 10, year 1 | S = 10, year 7 | S = 20, year 1 | S = 20, year 7 | Drill (a month's share) |
|---|---|---|---|---|---|
| AWS S3 (Standard + Glacier IR) | $7.1 (₪23) | $8.3 (₪27) | $14 (₪46) | $17 (₪54) | about $0.4 (retrieval $0.03/GB + AWS egress about $0.09/GB, **unverified**) |
| Azure Blob (Hot + Cold) | $6.4 (₪21) | $7.5 (₪24) | $13 (₪42) | $15 (₪49) | about $0 (first 100 GB egress a month free) |
| Oracle OCI (Standard + Archive, unverified) | about $6.5 (₪21) | about $7.3 (₪24) | about $13 (₪42) | about $15 (₪49) | about $0 (10 TB free egress, unverified) |
| SpotNet | quote | quote | quote | quote | none claimed |

Reading the table: storage is only $1 to $3 a month at every hyperscaler; the **GCP egress is 60 to 80% of the bill**, and no provider choice removes it. Provider choice moves the total by about $1 (S = 10) to $2 (S = 20) a month. Ways to cut the egress: compress before encrypting, or ship weekly diffs (WAL or changed files only) and a full dump per quarter; that can drop the upload by half or more.

## Recommendation

**AWS S3 il-central-1, with Object Lock (the ADR's choice), unless Basel wants the most distinct site, in which case Oracle Jerusalem.**

- Cost: within about $1 to $2 a month of the cheapest; total about ₪23 to ₪54 a month. Price is not a reason to switch.
- Simplicity: AWS is the only one with a native S3 API, Object Lock in compliance mode, and OIDC federation from a GCP service account (no stored key), so the Cloud Run job is a plain upload. Azure needs its own SDK or tooling; Oracle needs native retention rules and a new vendor.
- Compliance strength: compliance-mode Object Lock is the clearest WORM story for an auditor. The weak point is the site: AWS il-central-1 is also Tel Aviv area, and neither company publishes addresses. If the lawyer wants the separate **place** to be demonstrable, Oracle Jerusalem is the only option documented at a different city; ask Oracle for the site and the lock feature in that region first (unverified).
- Lock-in: low; the object is an `age`-encrypted file, readable with Basel's key anywhere.
- Account: Barmajiyat (UK) opens AWS with a normal signup; enable the opt-in il-central-1 region; it sits outside the Narabnd account to keep the books and the copy under separate roots if wanted.

Open items before filing: (1) GCP egress rate for me-west1 from the SKU list; (2) Oracle: lock and price in il-jerusalem-1, eligibility for a UK customer; (3) SpotNet quote and eligibility, if an Israeli provider is wanted; (4) ask the lawyer whether two operators in the Tel Aviv area satisfy "a different place".

## Sources

- AWS price list, S3 il-central-1: https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/il-central-1/index.json (publicationDate 2026-11-29)
- Azure retail prices, israelcentral: https://prices.azure.com/api/retail/prices (filter armRegionName eq 'israelcentral')
- Azure Israel Central: https://www.azurespeed.com/Information/AzureRegions/IsraelCentral ; https://datacenterdynamics.com/en/news/microsoft-quietly-launches-israeli-azure-cloud-region
- OCI retention rules: https://docs.cloud.oracle.com/Content/Object/Tasks/usingretentionrules.htm ; Israel cost estimator https://www.oracle.com/il-en/cloud/storage/object-storage/cost-estimator/
- SpotNet Cloud: https://www.spotnet.co.il/en/spotnet-cloud
- Kamatera: https://www.kamatera.com/?p=8719 ; IDrive e2 pairing https://idrive.com/e2/idrive-e2-with-kamatera-cloud
- GCP region and networking: https://cloud.google.com/blog/products/infrastructure/new-google-cloud-region-in-israel-is-now-open/ ; https://cloud.google.com/vpc/network-pricing
