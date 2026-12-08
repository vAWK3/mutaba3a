# MUT-1174 plan: Israeli books and backups in Israel before registration (2026-12-04)

epic-ops planner (Opus). Branch `plan/mut-1174` (mini-crm), from `origin/mac-main` de6c1e135. Nothing applied, nothing pushed.

- ADR: `adr-433-israeli-books-in-israel.md` (recommends **A: move all of production to me-west1 now, split later**; Basel picks A/B/C).
- Research: `research.md`.
- No UI except one email and the privacy page text: no wireframes (RULES §3); copy goes to Basel with the policy ticket.

## 1. Tickets

All stories under epic MUT-566, linked "relates to" MUT-1174. MUT-1119 stays in MUT-1117 (it is phase 1 of that epic) and is rewritten to this plan.

| # | Ticket | What | Size | Build | Depends on |
|---|---|---|---|---|---|
| 1 | **MUT-1119** | The me-west1 stack `mtb3a-production-il` from Terraform; `config/gcp.json` `legacy` becomes a list; me-west1 plan test; new signing key ring | S | opus (release guards) | Basel's A/B/C |
| 2 | **MUT-1211** | Second Israeli place: weekly `age`-encrypted export to AWS S3 il-central-1, Object Lock, quarter copies 7 years, restore drill | S | opus (cross-cloud identity, backup encryption) | 1; Basel: AWS account owner |
| 3 | **MUT-1213** | Privacy policy (en/ar, live + MUT-732 drafts), form 511 / תוספת 1, notice-letter template name me-west1 + il-central-1 + EU receipt AI | S | sonnet | Basel approves wording |
| 4 | **MUT-1212** | The move: §6i runbook, `project-move.sh` europe-west1 → me-west1, rehearsal, user email, signing cert, cutover evidence | S | opus (live data, signing chain) | 1, 2, 3 released; Basel's yes + date |
| 5 | **MUT-1214** | Empty europe-west1 after 14 days; keep the project for phase 2 | S | sonnet | 4 + 14 days; Basel's yes |

Build order: 1 → (2 ∥ 3) → 4 → 5. 1–3 are code that merges through QA; 4 and 5 are mostly operator steps Basel runs. **Blocks:** MUT-1212, MUT-1213 and MUT-1174 block MUT-567 (registration).

If Basel picks **B (split now)**: tickets 2 and 3 stand; ticket 1 stays as written but production does not move; MUT-1212 shrinks to "move Israeli accounts" and waits for MUT-1120 (directory and routing), MUT-1121 (sign-up choice, wireframes), MUT-1122 (across regions), MUT-1123 (per-account move); MUT-1214 is dropped. MUT-1117's own tickets carry that work; this plan doesn't re-plan them.
If Basel picks **C**: as A, and MUT-1117 with MUT-1120…1123 close as won't do.

## 2. Shared technical decisions (taken by the planner, RULES §3)

- **New project, not a region change in place** (ADR-433 decision 2). Keeps europe-west1 as the rollback target and as phase 2's international stack.
- **Same Terraform stack, a second tfvars.** No module split. The stack is already region-neutral (`var.region`, no default; `infra-region` checks).
- **`config/gcp.json` `legacy` as a list** of `{project, region, role}` with role `forwarder` (malafat-production, until MUT-521) or `previous` (mtb3a-production, rollback source until MUT-1214). `cutover` stays a single field for the move in progress. One reader in `server/scripts/lib/` (`gcp_legacy_of <role>`), used by `deploy.sh`, the Makefile, preflight, `project-move.sh` and the guards; the Makefile reads it through the same helper the tests already cover (`makefile-gcp.test.ts`).
- **Backup encryption with `age`** (X25519 recipients): one static binary in the job image; streaming (`pg_dump | age -r … | aws s3 cp -`), no plaintext on disk. Two recipients: Basel's offline key and a second offline recovery key, so losing one key doesn't lose the backups.
- **Cross-cloud identity:** AWS IAM OIDC provider `accounts.google.com`, role trust condition on the GCP service account's unique id (`accounts.google.com:sub`); the job fetches an ID token from the metadata server with audience = the role ARN and calls `sts:AssumeRoleWithWebIdentity`. Terraform owns both sides; the AWS provider needs credentials only for apply (Basel's), never at runtime.
- **CMEK: no** (ADR-230 stands).
- **Receipt AI stays on Vertex `eu`** with nothing stored; declared; lawyer asked (ADR-433 decision 4). Kill switch already exists: `receipt_ai_enabled = false`.
- **HA: no change** (ADR-233; MUT-512 decides).
- **Cutover window:** a Saturday after 23:00 Israel time (lowest use for Israeli businesses), API closed to writes, reads closed too (the API is closed as in MUT-487). Estimated 45–75 minutes, measured at the rehearsal.

## 3. MUT-1119: the me-west1 stack (technical plan)

**Files**
- `server/infrastructure/terraform/production-il.tfvars.example` (new): `project_id = "mtb3a-production-il"`, `region = "me-west1"`, `db_tier = "db-f1-micro"`, `db_availability = "ZONAL"`, `budget_amount`/`budget_currency` (GBP, as MUT-523), `issuing_signing_key = true`, no `issuing_signing_cert_chain`, `scheduler_paused = true`, `api_public = false` (MUT-487 vars: the new stack stays closed and paused until C3).
- `server/infrastructure/terraform/tests/region_me_west1.tftest.hcl` (new): `command = plan` with the example vars; asserts on `google_sql_database_instance.*.region` and `settings[0].backup_configuration[0].location`, every `google_storage_bucket.*.location` (upper-case `ME-WEST1`), secrets' `replication.user_managed.replicas[*].location`, `google_cloud_scheduler_job.*.region`, `google_cloud_tasks_queue.*.location`, Artifact Registry, `google_logging_project_bucket_config.auth_events.location`, `google_kms_key_ring.issuing[0].location`, Cloud Run services' `location`. Asserts `local.ai_location == "eu"` is the only other location, and that no `google_vertex_ai_*` logging / request-response config resource exists.
- `config/gcp.json`: `legacy` list (migration of the current `legacyProject`/`legacyRegion` into one `forwarder` entry); `production` unchanged until C3.
- `server/scripts/lib/legacy-stack.sh`, `release-guard.sh`, `deploy.sh`, `scripts/preflight.sh`, `Makefile`, `server/scripts/project-move.sh`: read the list via one helper. `LEGACY_STACK=1` keeps meaning "the forwarder project"; a new `PREVIOUS_STACK=1` means the rollback source (only `project-move.sh` and the MUT-1214 clean-up use it).
- Tests: `scripts/__tests__/makefile-gcp.test.ts`, `hosts.test.ts`, the server script tests for `legacy-stack`/`release-guard`/`project-move` (list with two entries; a release to either legacy project is refused without its flag; a region mismatch is refused for each).
- `receipt_ai.tf`: comment cites ADR-433 decision 4. No code change.
- Docs: DEPLOYMENT.md §6i C0–C1 (project, billing export, `terraform apply -var-file=production-il.tfvars` in a separate TF data dir, as MUT-487 did per project), `INFRA.md` cost line, `.claude/DECISIONS.md` ADR-433 status.

**Risks:** two legacy projects double the guard paths; every guard test runs with both entries. The `-zf` run.app host of the forwarder and the new stack's host are both me-west1 (`-zf.a.run.app`) but differ by hash; `hosts.test.ts` must not assume one me-west1 host.

**Proof:** terraform tests (`terraform test` in the stack dir), script tests, `npm run typecheck`, lint. Heavy queue `--light`.

## 4. MUT-1212: the move (technical plan + runbook outline)

Code is small: `project-move.sh` is already region-aware (MUT-523). Changes: read the `legacy` list; a `pre-check` step (read-only SQL through the proxy: counts of accounts and profiles by profile country / dealer type, for evidence and the email); a `signing` step that runs `npm run signing:interim-cert` against the new key version and prints the PEM for the tfvars; tests for europe-west1 → me-west1 and back.

**Runbook (DEPLOYMENT.md §6i)**
- **C0** project `mtb3a-production-il` on Barmajiyat's billing account `01E433-…` (or Narabnd's, Basel's call), state bucket in me-west1, billing export, owner identity as MUT-523 (per-terminal `CLOUDSDK_CORE_ACCOUNT`, no machine-wide ADC).
- **C1** apply the stack (MUT-1119) with the scheduler paused and the API login-only; `secrets` (state mv of generated secrets, as D2 of MUT-487) and `secret-values` (carry the session pepper, OAuth derive key, `TWO_FACTOR_SEAL_KEY`, Tax Authority token seal key, signing nothing; rotate the machine secrets as D8: DB password, admin and job tokens; Stripe/Resend/Turnstile keys and webhook secrets rolled at C3); `images`.
- **C2** `rehearse`: restore the latest europe-west1 backup into the me-west1 instance, `verify`, smoke through `gcloud run services proxy`; time it. Apply MUT-1211 and run one export and one restore drill.
- **Before C3:** MUT-1213's web release is live; the user email went out at least 72 hours before (Basel's wording); Basel's yes on the summary (counts, measured rehearsal time, rollback).
- **C3** `freeze` (europe-west1 closed to writes) → `copy` (on-demand backup in europe-west1, cross-region restore to me-west1; buckets copied with paths unchanged; auth-log bucket's last 365 days exported to the new bucket so MUT-710's 12-month promise holds) → `verify` → `signing` (interim certificate, apply) → `open` (scheduler resumed, API public) → `forward` (europe-west1 service becomes the forwarder) → front-door upstream to the new host (frontdoor stack apply) → `config/gcp.json` `production` = `mtb3a-production-il`, `mtb3a-production` added as `previous`.
- **C4** Malafat's `malafat-web-mutaba3a-api-url` repointed; Stripe and Resend webhooks' URLs (they hit `app.mtb3a.com` already; confirm).
- **C5** evidence on the ticket: counts and checksums, objects and a signed URL, freeze→open minutes, a document issued after the cutover verifying, an old one verifying, the phone (current + oldest supported) and portal signed in without re-login, billing export before/after.
- **C6** 14 days of overlap → MUT-1214.
- **Rollback:** until MUT-1214, `project-move.sh --from mtb3a-production-il --to mtb3a-production` (another freeze + copy); front door back; signing back to the old key's certificate (still valid). After MUT-1214: restore the latest me-west1 backup or the AWS export into europe-west1.

**Risks:** the signing-cert change in the middle of the cutover (rehearse it at C2 on the login-only stack); the cross-region restore time grows with data (measure at C2); Cloudflare upstream and Malafat repoint must happen in the same window as `forward` (the forwarder covers the gap).

## 5. MUT-1213: policy, forms, notice letter (technical plan)

- `src/lib/i18n/translations/{en,ar}/landing.json` "Where your records live" body (key at line ~195): me-west1 (Tel Aviv, Israel) for records and daily backups; a weekly encrypted copy at a second place in Israel (AWS, Tel Aviv); receipt reading on Google's EU AI service, nothing kept. Policy date and version per the repo's legal check (`terms-manifest`). Shipped in the web release right before C3; until then on the branch behind no flag (the release order does it, as MUT-524).
- `docs/legal/drafts/privacy-policy-2026-11-25.{en,ar}.json` lines ~58 and ~102: same facts; MUT-732 note 11 answered; the lawyer sheet gets "receipt images processed in the EU, not kept".
- `docs/operations/tax-authority/registration/form-511-draft.md`: database row adds "Google Cloud SQL, me-west1 (Tel Aviv)"; new rows for the backup location and frequency; `legal-prompt.md` line 22 and question 5 updated.
- `docs/operations/tax-authority/registration/notice-letter-he.md` (+ `-ar`, `-en` reference copies): to the assessing officer, the business's details as placeholders, the two places, the backup frequency. SONDOK-12 generates from it later.
- Tests: landing/legal tests; QA flow `web.legal` gains `privacy-data-location` (en and ar).

## 6. MUT-1211: second Israeli place (technical plan)

- `server/infrastructure/terraform/israel_backup.tf` (new, all `count = var.israel_backup_enabled ? 1 : 0`): GCP service account `israel-backup`, Cloud Run **job** in `var.region` (image from the API's registry, entrypoint `scripts/israel-backup.sh`), Scheduler weekly (Sunday 03:00 Asia/Jerusalem), Cloud SQL client role, read-only on the three buckets, an alert on job failure; **AWS** (provider `aws` alias `il`, region `il-central-1`, added to `versions.tf`): S3 bucket (versioning, Object Lock default retention 35 days governance; quarter objects tagged and locked 7 years compliance via `x-amz-object-lock-*` headers set by the job), public-access block, lifecycle, OIDC provider, IAM role + policy (`s3:PutObject`, `s3:PutObjectRetention` on the bucket only).
- `variables.tf`: `israel_backup_enabled` (false), `israel_backup_age_recipients` (list, public keys), `israel_backup_bucket`.
- `server/scripts/israel-backup.sh` (bash, set -euo pipefail, reuses `lib/script-helpers.sh` and `lib/db-checks.sh`): ID token → STS → stream `pg_dump -Fc` through `age` to S3; `gcloud storage cat` each object through `age` to S3 with the same path under `files/<date>/` (or a tar per bucket, streamed); manifest with counts and per-table checksums (the `verify` query from `project-move.sh`) uploaded last; quarter tag when the day is in the first week of Jan/Apr/Jul/Oct.
- `server/scripts/israel-backup-restore-drill.sh` + `npm run backup:restore-drill`: needs the `age` identity file from Basel at run time; creates a throwaway instance in me-west1, restores, compares with the manifest, deletes the instance.
- Docs: DEPLOYMENT.md §6j, `INFRA.md` (cost, drill log), ADR-433 decision 3 reference, `docs/operations/pilot-runbook.md` quarterly drill line.
- Tests: Terraform plan test `tests/israel_backup.tftest.hcl` (off creates nothing; on: bucket region, Object Lock, the policy's actions, the job's region); script tests with stubbed `aws`, `age`, `pg_dump`.

## 7. MUT-1214: clean-up (technical plan)

Operator steps in DEPLOYMENT.md §6i C6 (no Terraform destroy of the project: `terraform state rm` and targeted deletes as MUT-520 did), the key version disabled not destroyed, `config/gcp.json` entry removed when the forwarder retires, the policy's overlap sentence removed.

## 8. Adversarial review (planner, `/plan-eng-review` checklist)

- *Is the "different place" really solved?* Another company's data centre in Israel, named in the notice, is the strongest reading available without a ruling; the accountant confirms (MUT-1118). Fallback: Oracle Jerusalem (another city) is a Terraform swap of the S3 side.
- *Does anything still store books outside Israel?* Sentry events may carry request fragments (scrubbed, EU); Resend keeps mail logs with document links/PDF attachments for its retention window. Both are transit or provider logs, not books; listed in the policy. Checked: the auth log, the scanner and the OCR service all follow `var.region`.
- *Phone builds pinned to a host?* The phone uses `app.mtb3a.com` since MUT-112 (`hosts.json` stage `live`); old builds on the `-zf` host go through MUT-521's forwarder, whose target is updated at `forward`. No phone release needed.
- *Signed-out by the move?* No: pepper and OAuth key carried (MUT-487 AM16).
- *12-month auth-log promise (MUT-710 §19)?* The old bucket's entries are exported to the new one at C3; the old bucket is deleted only after.
- *Cost of the overlap?* Two stacks for 14 days, about ₪30–50 once.
- *What if Basel picks B?* Tickets 1–3 are still needed and nothing built is thrown away.
- *Single point of failure on the `age` key?* Two recipients, both offline; the drill proves one of them each quarter.

## 9. Open questions for Basel (one inbox item; recommended answers taken meanwhile)

1. **A, B or C** (ADR-433). Recommended A.
2. Which company opens the AWS account for the Israeli backup (Narabnd, the Israeli software house; or Barmajiyat). Recommended Narabnd: it signs the registration and the notice letters name its backup place. Not blocking code (Terraform takes the account from the provider config).
3. The cutover date (a Saturday night) and the user email's wording. Asked when MUT-1212 reaches C3.
4. Receipt AI on Vertex EU for Israeli books: keep it (declared, lawyer asked with MUT-732) or switch it off before registering. Recommended keep and ask.
