# Barmajiyat infrastructure map and costs

Snapshot 2026-12-20, read with `gcloud`, `bq` and `server/infrastructure/**` (BAR-43 prep, plan BAR-38). Counts and prices only, no secrets. Re-run the commands in "How to refresh" before trusting a number.

## 1. Billing accounts and projects

| Project | Number | Region | Purpose | Billing account |
|---|---|---|---|---|
| `mtb3a-production` | 393610834023 | europe-west1 | MTB3A API, scanner, OCR, Mthool API, Postgres, buckets | Barmajiyat `01E433-999491-75ECBD` (GBP) |
| `malafat-production` | 557606601040 | me-west1 | Malafat (control panel, tenant app, cron), Postgres, KMS, Firestore | `017FB9-BD0756-27576C` (ILS, Basel's older account) |
| `mtb3a-barmajiyat` | 823127926717 | n/a | Firebase: push only (ADR-350). No Cloud Run, no SQL | Barmajiyat |
| `barmajiyat-identity` | 331837787372 | n/a | Identity (Firebase Auth). Identity Platform upgrade not enabled; no Cloud Run yet | Barmajiyat |
| `sader-law-office` | 646050479668 | n/a | Only Storage and BigQuery APIs enabled; no compute | not checked |
| `release-testers` | 629485657811 | n/a | Firebase test distribution | Barmajiyat (budget £10) |
| `barmajiyat-christmas-night`, `economy3three`, `economy33-abc`, `project-06d9107c-…` | | n/a | Other products (Christmas night, economy33), out of scope here | not checked |

## 2. What runs where

### `mtb3a-production` (europe-west1)

| Service | Shape | Notes |
|---|---|---|
| `mutaba3a-api` (Cloud Run) | 1 vCPU, 1 GiB, min 0, max 1 | Hono API, `api-v*` tags |
| `mutaba3a-scanner` (Cloud Run) | 2 vCPU, 4 GiB, min 0, max 3 | ClamAV attachment scan |
| `receipt-ocr` (Cloud Run) | 4 vCPU, 4 GiB, min 0, max 3 | receipt and invoice reading |
| `mthool-api` (Cloud Run) | 1 vCPU, 512 MiB, min 1, max 2 | the only always-on instance here |
| `mutaba3a-pg` (Cloud SQL) | Postgres 16, `db-f1-micro`, ZONAL, 10 GB | one database for MTB3A |
| Cloud Scheduler | 33 jobs (two every minute, several every 5/10/15 minutes, rest daily) | 3 free per billing account, then $0.10 each |
| Buckets (6) | archive, mthool-files, attachments, clamav-mirror, quarantine, terraform-state | all europe-west1 |
| Secret Manager | 31 secrets | |
| Other APIs on | Artifact Registry, KMS, Pub/Sub, Cloud Tasks, Vertex AI (`aiplatform`), Identity Toolkit, Compute | KMS, Pub/Sub, Tasks use not confirmed |

### `malafat-production` (me-west1)

| Service | Shape |
|---|---|
| `malafat-control-panel`, `malafat-control-panel-cron-worker`, `malafat-tenant-app` (Cloud Run) | 1 vCPU, 512 MiB to 1 GiB, max 3 to 5 |
| `malafat-cron-worker` (Cloud Run) | 2 vCPU, 2 GiB, max 12 |
| `malafat-prod-db-small` (Cloud SQL) | Postgres 16, `db-f1-micro`, ZONAL, 10 GB |
| KMS key rings `platform-signing`, `tenant-keys` | per-tenant keys |
| Secret Manager | 80 secrets |
| Firestore, VPC connector, Cloud Scheduler (1 job), Cloud Tasks | enabled |
| Buckets | documents, public assets, two terraform-state, cloudbuild |

### Outside Google Cloud (from `server/infrastructure/**` and `server/src/config.ts`)

| Service | Used for | Defined in |
|---|---|---|
| Netlify | portal (`app.mtb3a.com`) and website (`mtb3a.com`) | `netlify.toml` |
| Cloudflare | front door worker, WAF, inbound mail worker | `server/infrastructure/frontdoor` |
| Sentry (org `barmajiyat-ltd`, `de`) | errors, release builds only | `server/infrastructure/sentry` |
| PostHog (EU) | product analytics, release builds only | |
| Resend | outgoing mail (shared Barmajiyat plan) | |
| Stripe | subscriptions outside Israel | |
| Upstash Redis | rate limits across Cloud Run instances (ADR-550) | `terraform/upstash.tf` |
| Cloudflare Turnstile | bot check on sign-in | |
| SMS provider | one-time codes | `terraform/sms.tf` |
| Anthropic API and Vertex AI | receipt reading fallback, support AI | `terraform/receipt_ai.tf`, `support_ai.tf` |
| AWS S3 `il-central-1` | Israeli backup | `server/infrastructure/israel-backup` |
| GitHub Actions | CI | |
| Apple, Google Play | store accounts, fees | not infrastructure |

Terraform roots: `terraform/` (MTB3A API stack), `frontdoor/`, `sentry/`, `israel-backup/`. **Not in Terraform:** project `barmajiyat-identity` (MUT-1875).

## 3. Cost by service

### Measured: Malafat (billing export `malafat-production.malafat_billing_bq_export`, ILS, net of credits)

| Service | Oct 2026 | Nov 2026 | Dec 2026 (to the 20th) |
|---|---:|---:|---:|
| Cloud SQL | 165.67 | 32.01 | 21.59 |
| Cloud KMS | 67.19 | 38.95 | 27.54 |
| Secret Manager | 29.40 | 30.25 | 19.51 |
| Cloud Run | 23.68 | 1.52 | 0.33 |
| Artifact Registry | 4.37 | 6.22 | 4.19 |
| Cloud Storage | 0.05 | 0.05 | 0.03 |
| **Total** | **290.4** | **109.00** | **73.19** |

October still carried MTB3A's old regional database; the November drop is the move to `mtb3a-production` (MUT-487). At 3.07 ILS = $1, Malafat now runs at roughly ILS 110 a month (about £27). **KMS and Secret Manager are 60% of it** (80 secrets, per-tenant keys), not compute.

### Not measured: everything on the Barmajiyat account

The dataset `mtb3a-production.mtb3a_billing_export` (EU) exists and is **empty**: no export table, so there is no actual spend for `mtb3a-production`, `barmajiyat-identity` or `mtb3a-barmajiyat`. Turning the export on is a Billing console step (Billing, Billing export, Standard usage cost, dataset above); `gcloud` cannot do it. Until then these are estimates.

### Estimated: MTB3A (`.claude/INFRA.md` section 3, 2026-11)

| Item | Per month |
|---|---:|
| Cloud SQL ZONAL `db-f1-micro` | about £7 |
| Cloud Run at min 0 (plus Mthool at min 1, about £5 by Malafat's own measure) | about £0 to £5 |
| Cloud Scheduler, 33 jobs (INFRA.md assumed 4 to 5; 30 paid at $0.10) | about £2.4 |
| Secret Manager, Artifact Registry, uptime checks, alert conditions | about £1 to £2 |
| BigQuery export | about £0 |
| **Estimated total** | **about £10 to £17** (budget alert £25 on `mtb3a-production`) |

Per-use costs that scale with customers and are not in the total: receipt reading (Vertex or Anthropic, about $0.11 to $0.74 per 1,000 reads of compute plus model fees), SMS, Stripe fees, Resend beyond the free 100 a day.

### Not priced here

Netlify, Cloudflare, Sentry, PostHog, Resend, Upstash, Stripe fees, SMS, Apple and Google developer fees, domains, AWS S3. No invoice data in the repo. Basel (or each vendor's billing page) holds those; add the monthly figure to the table below when known.

| Vendor | Plan | Monthly | Source |
|---|---|---:|---|
| Netlify | | | |
| Cloudflare | | | |
| Sentry | | | |
| PostHog | | | |
| Resend | free (100 a day) | 0 | INFRA.md |
| Upstash | | | |
| SMS provider | | | |
| AWS S3 backup | | cents to $1 | INFRA.md |

## 4. Gaps this map found

1. **No billing export for the Barmajiyat account.** Real MTB3A spend is unknown. Enable the export (console).
2. **Malafat KMS and Secret Manager** cost more than its database. Worth checking whether per-tenant keys and 80 secrets are all live (read-only check first).
3. **33 Scheduler jobs on `mtb3a-production`**, INFRA.md assumes 4 to 5. About £2.4 a month, and two jobs fire every minute.
4. **`mthool-api` is the only min-1 service** on MTB3A's project.
5. **`barmajiyat-identity` is not in Terraform** (MUT-1875), and Identity Platform is not enabled, so its pricing is unconfirmed (BAR-39 and the passkey service will add Cloud Run and Firestore there).
6. Several projects (`sader-law-office`, `economy*`, `release-testers`) have no cost visibility and no `environment` tag.

## How to refresh

```bash
gcloud run services list --project mtb3a-production
gcloud sql instances list --project mtb3a-production
gcloud scheduler jobs list --project mtb3a-production --location europe-west1
bq query --location=US --project_id=malafat-production --use_legacy_sql=false \
  'SELECT FORMAT_TIMESTAMP("%Y-%m",usage_start_time) m, service.description s, ROUND(SUM(cost),2) c FROM `malafat-production.malafat_billing_bq_export.gcp_billing_export_v1_017FB9_BD0756_27576C` GROUP BY 1,2 ORDER BY 1 DESC,3 DESC'
```
