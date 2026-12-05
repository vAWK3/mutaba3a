# MUT-1174 research: Israeli books and backups in Israel (2026-12-04)

Planner: epic-ops planner (Opus). Desk research plus the repo. Not legal advice; the accountant and the lawyer confirm the legal reading (MUT-1118, MUT-567, MUT-732).

## 1. The rule

- **הוראות מס הכנסה (ניהול פנקסי חשבונות) §25(א)**: a business with Israeli income keeps its books at its address, or at another place **in Israel or the Area** that it notified its assessing officer of in writing (MUT-1118 comment 2026-12-03, read on Nevo).
- **§25(ו)**: a backup in the first week of every quarter, kept at a notified place **different from where the books are held**, also only in Israel or the Area. The books must be printable and shown on demand (§25(ו)(3)).
- **The business notifies, not us.** Every Israeli customer needs a ready-to-sign letter naming the system location and the backup location (entity-region-split ADR draft, decision 8; SONDOK-12).
- **For the software house**: the registration (Instruction 36, Appendix E; MUT-567, form 511 draft) describes the system. Basel's Claude legal review (2026-12-03) found production in Belgium makes the whole database of Israeli businesses non-compliant, so the location must be right before filing.
- A **copy** in Israel while the books stay in Belgium is weak: §25(א) is about where the books are kept (MUT-1118 Q2).
- Foreign customers (no Israeli income) are outside §25; their data may stay in the EU.

## 2. Where production is today (repo, 2026-12-04, `mac-main` de6c1e135)

- `config/gcp.json`: production = `mtb3a-production`, **europe-west1**, `cutover: done` (MUT-487 moved it out of `malafat-production`, me-west1, on 2026-10-30 21:27Z, about 50 minutes of downtime). `legacyProject` = `malafat-production` (me-west1) still runs the old run.app forwarder until MUT-521.
- Every Terraform resource takes `var.region` (no default, MUT-523). Cloud SQL backups are pinned to `var.region` (`backup_configuration.location`, MUT-382 B4); 14 retained backups, PITR with 7 days of logs. Secrets use user-managed replication in `var.region`. Buckets, Scheduler, Cloud Tasks, Artifact Registry, the auth-log bucket (MUT-710, 365 days), the scanner and the self-hosted OCR service (`receipt_ocr.tf`, ADR-199) all follow `var.region`.
- **The exceptions that leave the region by design**:
  - `receipt_ai.tf`: Claude Haiku / Sonnet on **Vertex AI, `eu` multi-region** (`ai_location = "eu"`, "not a variable on purpose"), only when `receipt_ai_enabled` and `server_ocr_enabled`. Request and response only; nothing stored by us there.
  - `signing.tf`: the issued-document signing key is an **HSM key in Cloud KMS in `var.region`**. KMS keys cannot move between regions or be exported: a move means a new key in me-west1 and a new certificate for it.
  - Front door: a Cloudflare Worker proxies `app.mtb3a.com` to the Cloud Run run.app origin (`config/hosts.json` `legacy.portalUpstream`, `frontdoor/hosts.tf`). Transit only. No Cloud Run domain mapping is used, which matters because domain mappings don't exist in me-west1.
  - Sentry (EU, `de`), PostHog (EU), Resend (mail), Stripe: no books stored; Resend carries document mails by design.
- Usage data: PostHog project 304889 has no GeoIP country on events (it is off), so the Israeli/foreign split of accounts cannot be read there. 76 distinct production persons sent events in the last 60 days. The cutover ticket counts accounts by profile country read-only before the move. **No number of foreign accounts is assumed in this plan.**

## 3. me-west1 (Tel Aviv) availability

Checked 2026-12-04 on Google's pages (subagent report) plus the repo's history:

| Service | me-west1 | Evidence |
|---|---|---|
| Cloud Run | yes | MTB3A ran there until 2026-10-30 (`malafat-production`, `-zf.a.run.app`); Tier 1 pricing |
| Cloud SQL for PostgreSQL | yes | ran there until 2026-10-30 (MUT-511 measured db-f1-micro ≈ ₪26/month there); locations page |
| Cloud SQL backup location me-west1 | yes in practice | `backup_configuration.location = var.region` was applied in me-west1 before the move (MUT-382) |
| Cross-region restore | yes | MUT-523 rehearsed me-west1 → europe-west1; the reverse uses the same call |
| Cloud Storage regional | yes | locations page; **no Israeli dual-region** |
| Secret Manager, Artifact Registry, Cloud Scheduler, Cloud Tasks, Cloud KMS (HSM) | yes | all ran in me-west1 for MTB3A before 2026-10-30; KMS HSM confirmed on Google's page (MUT-1118) |
| Cloud Run domain mappings | **no** | supported only in 10 regions, not me-west1. Not used: the Cloudflare front door proxies to run.app |
| Document AI | no (us/eu + a few EU regions) | not used: OCR is self-hosted on Cloud Run (ADR-199) |
| Vertex AI, Claude models | **not offered in me-west1** as far as the live table shows (row marks didn't render; Claude on Vertex is offered in us/eu multi-regions and a few named regions) | the receipt AI uses `eu` |
| Vertex AI, Gemini 2.5 Flash / Pro / Flash-Lite | listed for the Middle East table (Tel Aviv, Doha, Dammam); per-model marks for me-west1 **unverified** | locations page |
| Vertex in-region ML processing guarantee in me-west1 | **none published**: the data-residency page covers US/EU and says other regions need Single Zone Provisioned Throughput; data at rest is in-region | data-residency page |
| Second GCP region in Israel | **none** (only me-west1, 3 zones a/b/c) | regions page |

Zones are "separate failure domains in a region". Google does not publish whether me-west1's zones are separate premises, so "another zone" as §25(ו)'s "different place" is untested.

## 4. A separate location in Israel: candidates

| Option | What | Fit for §25(ו) | Cost | Notes |
|---|---|---|---|---|
| Another me-west1 zone | Cloud SQL backups and a GCS bucket are already multi-zone | weak: same provider, same region, premises unknown | 0 | not "a different place" we can name in a notice |
| **AWS S3, il-central-1 (Tel Aviv)** | GA, 3 AZs | strong: another company, another notified place | under $2/month at pilot size | needs an AWS account (owner: Narabnd or Barmajiyat) and cross-cloud identity (GCP service account → AWS role by web identity) |
| Oracle il-jerusalem-1 | GA since 2021, one AD, in Jerusalem | strongest geographically (another city) | similar | a new vendor nobody here runs |
| Azure Israel Central | live, 3 AZs (GA date not confirmed on an official page) | strong | similar | a new vendor |
| The business keeps its own copy | download per quarter | depends on each customer | 0 | burden on the customer; keep as an extra, not the answer |

## 5. Earlier decisions this builds on

- ADR-024 (residency follows the project's region), ADR-232 (one project, one named region; the move tooling), ADR-233 (db-f1-micro ZONAL, MUT-512 triggers for HA), ADR-230 (CMEK dropped), ADR-265 (signing key in KMS HSM), ADR-199 (self-hosted OCR), MUT-1014 (receipt AI on Vertex eu).
- MUT-1117 (Basel, 2026-12-03): Israeli businesses can keep their data in me-west1; others stay outside Israel. Draft "ADR-yyy (data region)" in `.claude/designs/entity-region-split-adr.md` (two stacks, global directory, account in one region).
- MUT-487 / MUT-523: `server/scripts/project-move.sh` (secrets, secret-values, images, rehearse, freeze, copy, verify, open, forward; rollback = swap `--from`/`--to`), DEPLOYMENT.md §6d (C0–C5).
