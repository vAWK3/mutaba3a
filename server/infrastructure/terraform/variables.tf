variable "project_id" {
  description = "GCP project that hosts the MTB3A API. Production: mtb3a-production from the MUT-487 move (config/gcp.json, ADR-232); malafat-production only in legacy.tfvars (the forwarder, a rollback of the move, the teardown)."
  type        = string
}

variable "region" {
  description = "Region for every resource (the database and its backups, Cloud Run, the registry, the bucket, the secrets' replicas, Scheduler and Cloud Tasks). No default (MUT-523): each project's tfvars names its own, the one config/gcp.json gives it, and deploy.sh refuses a mismatch. ADR-024 as amended by ADR-232: data residency follows the project's region."
  type        = string
}

variable "environment" {
  description = "production (the only environment for now) issues and accepts `live` API keys; a future staging would issue `test` keys (config.API_KEY_ENVIRONMENT). Keys can never cross environments."
  type        = string
  default     = "production"
  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "environment must be staging or production."
  }
}

variable "image_tag" {
  description = "Tag of the mutaba3a-api image to run (the short git SHA that scripts/deploy.sh built and pushed from your Docker daemon). Also reported as SERVICE_VERSION."
  type        = string
}

# MUT-542 (WR-1, WD-1): set only by scripts/deploy.sh's two-step roll; see the traffic blocks in main.tf.
variable "serving_revision" {
  description = "The revision that keeps 100% of the traffic while the new one starts at 0% under the tag rc (deploy.sh's first apply). null: the latest revision takes 100%."
  type        = string
  default     = null
  validation {
    condition     = var.serving_revision == null || can(regex("^[a-z][a-z0-9-]{0,62}$", var.serving_revision))
    error_message = "serving_revision must be a Cloud Run revision name (lowercase letters, digits, dashes)."
  }
}

variable "release_gate_run" {
  description = "The release gate's record id for this release, set as the revision label release-gate (WD-1). null: no label."
  type        = string
  default     = null
  validation {
    condition     = var.release_gate_run == null || can(regex("^[a-z0-9][a-z0-9-]{3,39}$", var.release_gate_run))
    error_message = "release_gate_run must be 4-40 lowercase letters, digits or dashes (a release-gate run id)."
  }
}

variable "artifact_repository" {
  description = "Artifact Registry repository name that holds the image."
  type        = string
  default     = "mutaba3a"
}

variable "db_tier" {
  description = "Cloud SQL machine tier. MUT-511 (ADR-233): mtb3a-production runs db-f1-micro (shared CPU, about 0.6 GB, no SLA) until MUT-512's triggers (the CPU and memory alerts in monitoring.tf); moving up a tier is a restart of a few minutes. The default, db-g1-small, is what malafat-production ran."
  type        = string
  default     = "db-g1-small"
}

variable "db_availability" {
  description = "REGIONAL (HA, two zones) or ZONAL. MUT-511 (ADR-233): mtb3a-production runs ZONAL; a zone outage is survived by restoring the latest backup or PITR into another zone (pilot runbook §4.5). malafat-production ran REGIONAL."
  type        = string
  default     = "REGIONAL"
  validation {
    condition     = contains(["REGIONAL", "ZONAL"], var.db_availability)
    error_message = "db_availability must be REGIONAL or ZONAL."
  }
}

variable "db_backup_enabled" {
  description = "Automated backups with point-in-time recovery. Required for production (ADR-024: firm data must be backed up)."
  type        = bool
  default     = true
}

variable "oauth_enabled" {
  description = "MUT-434 (ADR-197): mounts OAUTH_DERIVE_KEY (generated here) into Cloud Run, turning on OAuth for MCP agents (/oauth/*, the OAuth discovery documents, /mcp), and creates the nightly OAuth cleanup job. false (default) = those routes answer 503. Agents still need the per-user agent_access flag (MUT-433)."
  type        = bool
  default     = false
}

variable "stripe_enabled" {
  description = "MUT-360: mounts the Stripe secrets (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET) into Cloud Run and creates the nightly reconcile Cloud Scheduler job. false (default) = the secrets exist empty and the Stripe routes answer 503. Turn it on only after both secrets hold a version (DEPLOYMENT.md §6e), or the new revision fails to start."
  type        = bool
  default     = false
}

variable "mailer" {
  description = "MUT-359 (ADR-159 §5): noop (default) sends no mail; resend mounts the Resend secrets (RESEND_API_KEY, RESEND_WEBHOOK_SECRET) and sends from no-reply@<domain> in config/hosts.json. Turn it on only after both secrets hold a version, the domain is verified in Resend and `npm --prefix server run email:check -- --api` passes (DEPLOYMENT.md §6f). log and memory are development-only and refused in production, so they aren't offered here."
  type        = string
  default     = "noop"
  validation {
    condition     = contains(["noop", "resend"], var.mailer)
    error_message = "mailer must be noop or resend (log and memory are for local development only)."
  }
}

variable "self_signup_enabled" {
  description = "MUT-366 (ADR-159): opens POST /v1/signups (SELF_SIGNUP_ENABLED). Needs mailer = \"resend\" and the Turnstile secret's version. Basel turns it on at GA, after billing and account closing are live (docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "mail_reply_to" {
  description = "MUT-359 (D6): where replies to MTB3A mail go (MAIL_REPLY_TO). Required with mailer = \"resend\". MUT-382 (B2): info@mtb3a.com, the address the policy, the terms and the apps name."
  type        = string
  default     = null
}

variable "mail_daily_cap" {
  description = "MUT-359 (D18): mails the API sends in any 24 h (MAIL_DAILY_CAP); 10 % is kept for recovery mail. Required with mailer = \"resend\", and below the Barmajiyat Resend plan's daily limit, which Malafat shares (the free plan allows 100 a day across both)."
  type        = number
  default     = null
  validation {
    condition     = var.mail_daily_cap == null || try(var.mail_daily_cap >= 1 && floor(var.mail_daily_cap) == var.mail_daily_cap, false)
    error_message = "mail_daily_cap must be a whole number of at least 1."
  }
}

variable "operator_alert_email" {
  description = "MUT-359: where the API mails the operator (MUT-367's signup review digest), as OPERATOR_ALERT_EMAIL. null (default) = unset."
  type        = string
  default     = null
}

variable "sentry_enabled" {
  description = "MUT-148 (ADR-091): reads the api DSN from the Sentry stack's state, stores it in Secret Manager and mounts SENTRY_DSN into Cloud Run. false (default) = no error reports. Turn it on only after DEPLOYMENT.md §1.5 has applied server/infrastructure/sentry, or the plan fails reading its state. Once on, deploy.sh refuses a release whose tfvars turns it off (SKIP_SENTRY_GUARD=1 skips that)."
  type        = bool
  default     = false
}

variable "posthog_project_key" {
  description = "MUT-1018 (ADR-236): the Mutaba3a PostHog project key (phc_..., public) for the API's receipt_ai_read event; sets POSTHOG_PROJECT_KEY. Empty (default) = nothing is sent. The API sends only from production."
  type        = string
  default     = ""
}

variable "receipts_library_enabled" {
  description = "MUT-255/389: sets RECEIPTS_LIBRARY=true on Cloud Run, which mounts the receipts library (/v1/receipts*) and makes deleting an expense keep its receipts To review. MUT-659: true by default, for everyone. Don't turn it off: To-review receipts would stay stored but unseen (DEPLOYMENT.md)."
  type        = bool
  default     = true
}

variable "accountant_access_enabled" {
  description = "MUT-559/MUT-558 (ADR-245; Basel, MUT-577/579): sets ACCOUNTANT_ACCESS=true, the global switch for accountant access (invites, /accountant-invite, /v1/me `clients`, the client books). true (default): on in production from 0.1.20, but an owner can invite an accountant only once the operator grants that person the `accountant_access` feature in the operator console. false = the kill switch: every accountant route answers 404 and existing grants open nothing (nothing is deleted)."
  type        = bool
  default     = true
}

variable "owner_invites_enabled" {
  description = "MUT-1098 (ADR-387, epic MUT-1097): sets OWNER_INVITES=true, the switch for co-owner invites (a Business profile's main owner invites partners by email; /owner-invite links; `ownerInvites` on the profile responses). false (default) until the release that ships the portal and phone screens (MUT-1099/1100): every owner-invite route answers 404 and clients hide Invite. Deploy the API at least a day before the phone release that opens /owner-invite links (Apple's AASA cache)."
  type        = bool
  default     = false
}

variable "share_links_enabled" {
  description = "MUT-560/MUT-558 (ADR-247; MUT-577/579): sets SHARE_LINKS=true, the global switch for one-time PIN share links. true (default): on, gated per owner by the same `accountant_access` grant. false = the kill switch: every share-link route answers 404 and live links stop opening."
  type        = bool
  default     = true
}

variable "documents_zip_job" {
  description = "MUT-1640 (ADR-742): sets DOCUMENTS_ZIP_JOB=true: a period's documents zip too large to stream in one request is built by the background queue (POST/GET /v1/period-downloads/documents-job) and downloaded by a signed link. Also schedules the background run. false (default) = the routes answer 404."
  type        = bool
  default     = false
}

variable "period_downloads_enabled" {
  description = "MUT-314/MUT-558 (ADR-248; MUT-577/579): sets PERIOD_DOWNLOADS=true, the global switch for period downloads (the Excel report and the receipts zip) for owners, accountants and share links (a link's download also needs share_links_enabled). true (default): on. false = the kill switch: every download route answers 404. The Cloud Run request timeout (900 s, MUT-314) is sized for these."
  type        = bool
  default     = true
}

variable "accountant_plan_enabled" {
  description = "MUT-565/MUT-558 (ADR-251; MUT-577/579): sets ACCOUNTANT_PLAN=true, the Accountant plan's client-books cap (ACCOUNTANT_FREE_CLIENTS free, the plan for more). false (default): dormant, accountants are free with no cap. Turn on only once the live Accountant product and prices exist (pilot runbook §1.12) and stripe_enabled, or accountants are stranded at the 4th client with no way to pay."
  type        = bool
  default     = false
}

variable "mcp_inbox_writes_enabled" {
  description = "MUT-436 (review D3/D5): sets MCP_INBOX_WRITES=true, so a person's own Claude may add expenses to their inbox (captureSource 'mcp'). false (default) = add_expense offers profiles only. Turn on only after the phone release that decodes an unknown capture source is live AND the iOS/Android minimum build is raised to it (docs/operations/before-release.md); an older phone build fails to load an inbox holding an 'mcp' entry."
  type        = bool
  default     = false
}

variable "billing_gate_enabled" {
  description = "MUT-361 (ADR-181): the lapse gate. true (default) leaves BILLING_GATE unset, and the API enforces it: a READ_ONLY profile refuses session writes and a LOCKED one everything but the records export. false sets BILLING_GATE=false, the operator's kill switch (a pilot person `npm run billing:uncovered` lists still waits for a grant). Nothing is ever deleted either way."
  type        = bool
  default     = true
}

variable "comeback_mail_enabled" {
  description = "MUT-534 (ADR-243): creates the daily come-back mail job. Off (default) until the operator has read `npm run billing:comeback-mail -- --dry-run` after the release: the first run would mail everyone whose plan ended in a window."
  type        = bool
  default     = false
}

variable "monthly_summary_mail_enabled" {
  description = "MUT-535 (ADR-259): creates the monthly summary mail job (days 1-7 of each month, 14:00 Jerusalem). Off (default) until the operator has read `npm run billing:monthly-summary-mail -- --dry-run` after the release, the privacy policy that names the mail is live, and the paying + trialling count fits the mail budget (docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "tax_authority_reminders_enabled" {
  description = "MUT-571 AC3: creates the daily Tax Authority re-consent reminder job (09:00 Jerusalem): the owner of each connected profile is mailed 10 days before the 90-day consent ends and when it has ended. Off (default) until the Tax Authority connection (TAX_AUTHORITY_ENV) is configured on this service and the operator has read a dry run (docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "monthly_summary_daily_sends" {
  description = "MUT-535 (D12): monthly summary mails per run (MONTHLY_SUMMARY_DAILY_SENDS). Every other mail shares mail_daily_cap with it, so keep it well under the cap: 40 of 90 leaves room for signups, trial and card mails. Seven runs a month carry 7x this many people. 40 (the API's default) leaves the variable unset."
  type        = number
  default     = 40
  validation {
    condition     = var.monthly_summary_daily_sends >= 1 && floor(var.monthly_summary_daily_sends) == var.monthly_summary_daily_sends
    error_message = "monthly_summary_daily_sends must be a whole number of at least 1."
  }
}

variable "billing_retry_window_days" {
  description = "MUT-533 (D3): the length of Stripe's Smart Retries window in days, as set in the Stripe dashboard (Settings › Billing › Revenue recovery): 7, 14, 21 or 28. The failed-card reminder goes at its midpoint. 14 (Stripe's default, 8 tries within 2 weeks) leaves BILLING_RETRY_WINDOW_DAYS unset."
  type        = number
  default     = 14
  validation {
    condition     = contains([7, 14, 21, 28], var.billing_retry_window_days)
    error_message = "billing_retry_window_days must be 7, 14, 21 or 28 (28 keeps every failed-card mail inside the 30-day send log)."
  }
}

variable "ios_min_build" {
  description = "MUT-293 / MUT-457: the lowest iPhone build (CFBundleVersion, the X-App-Build header) still served; older builds are told to update. null (default) = iPhones are never gated. Builds before MUT-457 restart at 1 per version (1–7 repeat), so the first useful floor is 8, the first build after MUT-457, and it makes every older iPhone update: raise it only to a build already live in the App Store (DEPLOYMENT.md \"Raise the minimum app build\")."
  type        = number
  default     = null
  validation {
    condition     = var.ios_min_build == null || try(var.ios_min_build >= 1 && floor(var.ios_min_build) == var.ios_min_build, false)
    error_message = "ios_min_build must be a whole number of at least 1."
  }
}

variable "android_min_build" {
  description = "MUT-293 / MUT-457: the lowest Android versionCode still served. null (default) = Android is never gated. Raise it only to a versionCode already live on Play."
  type        = number
  default     = null
  validation {
    condition     = var.android_min_build == null || try(var.android_min_build >= 1 && floor(var.android_min_build) == var.android_min_build, false)
    error_message = "android_min_build must be a whole number of at least 1."
  }
}

variable "ios_recommended_build" {
  description = "MUT-293 / MUT-457: iPhone builds below this (but at or above ios_min_build) get a soft \"update available\" nudge. Needs ios_min_build, and must be at least it (the precondition on google_cloud_run_v2_service.api). null (default) = no nudge."
  type        = number
  default     = null
  validation {
    condition     = var.ios_recommended_build == null || try(var.ios_recommended_build >= 1 && floor(var.ios_recommended_build) == var.ios_recommended_build, false)
    error_message = "ios_recommended_build must be a whole number of at least 1."
  }
}

variable "android_recommended_build" {
  description = "MUT-293 / MUT-457: the Android nudge, as ios_recommended_build. Needs android_min_build, and must be at least it."
  type        = number
  default     = null
  validation {
    condition     = var.android_recommended_build == null || try(var.android_recommended_build >= 1 && floor(var.android_recommended_build) == var.android_recommended_build, false)
    error_message = "android_recommended_build must be a whole number of at least 1."
  }
}

variable "min_build_check_disabled" {
  description = "MUT-293 / MUT-457: the kill switch. true sets MIN_BUILD_CHECK_DISABLED=true and the API serves every build, whatever the floors say. false (default) sends nothing: undo a bad floor by setting true, then delete the line once the floor is fixed."
  type        = bool
  default     = false
}

variable "maintenance_mode" {
  description = "MUT-551 (release gate RF-2): the phone app's maintenance switch. true sets MAINTENANCE_MODE=true and every phone request answers 503 MAINTENANCE (the app shows its maintenance screen) until it's off. false (default) sends nothing. A change ships only when the release names it: ALLOW_MIN_BUILD_CHANGE=MAINTENANCE_MODE."
  type        = bool
  default     = false
}

variable "sentry_state_bucket" {
  description = "MUT-148: the GCS bucket holding the Sentry stack's state. null (default) = <project_id>-terraform-state, the bucket both stacks use (DEPLOYMENT.md §1.3)."
  type        = string
  default     = null
}

variable "api_ingress" {
  description = "Cloud Run ingress. INGRESS_TRAFFIC_ALL (default) serves everyone; INGRESS_TRAFFIC_INTERNAL_ONLY closes the service to outside traffic, for a whole-database restore (pilot runbook §4.3) and the source side of the MUT-487 project move (project-move.sh freeze, DEPLOYMENT.md §6d)."
  type        = string
  default     = "INGRESS_TRAFFIC_ALL"
  validation {
    condition     = contains(["INGRESS_TRAFFIC_ALL", "INGRESS_TRAFFIC_INTERNAL_ONLY"], var.api_ingress)
    error_message = "api_ingress must be INGRESS_TRAFFIC_ALL or INGRESS_TRAFFIC_INTERNAL_ONLY."
  }
}

variable "deletion_protection" {
  description = "Refuse to delete the Cloud SQL instance, from `terraform destroy` and from Google Cloud itself. Keep true in production."
  type        = bool
  default     = true
}

variable "min_instances" {
  description = "Cloud Run minimum instances. mtb3a-production runs 0 (Basel, 2026-10-30, ADR-233): the uptime checks every 300 s keep an instance warm, and with cpu_idle a non-minimum idle instance isn't billed, so it saves about ₪17 a month; the worst case is a cold start of a few seconds after about 15 minutes with no traffic, checks included. In-process timers don't run while it is scaled to zero (TD-215). max_instances stays 1 (TD-017). The default, 1, is what malafat-production ran."
  type        = number
  default     = 1
}

variable "max_instances" {
  description = "Cloud Run maximum instances. MUT-872 (ADR-550): the rate limits are counted in Upstash Redis (upstash.tf), so more than one instance no longer multiplies them. Still one by default, and raised only on Basel's word (MUT-1898, ADR-751: the sign-in lockout is shared in Upstash too, and the in-process timers only delete expired rows, except the sign-up review digest, which runs only with open_signup off): 2 × db_pool_size × max_instances + reserved must fit db_max_connections (main.tf precondition)."
  type        = number
  default     = 1
  validation {
    condition     = var.max_instances >= 1 && var.max_instances <= 10
    error_message = "max_instances must be between 1 and 10 (MUT-872: rate limits are shared in Upstash; the database connection precondition in main.tf is the real ceiling)."
  }
}

variable "db_pool_size" {
  description = "Prisma connection pool per Cloud Run instance: connection_limit in the DATABASE_URL secret (MUT-270). GET /v1/entries runs 4 queries per profile in parallel. mtb3a-production: 5 on db-f1-micro (MUT-511), so 2 × 5 × 1 + 10 = 20 ≤ 25."
  type        = number
  default     = 10
  validation {
    condition     = var.db_pool_size >= 1
    error_message = "db_pool_size must be at least 1."
  }
}

variable "db_max_connections" {
  description = "Cloud SQL max_connections flag, set explicitly (MUT-270). 50 is db-g1-small's own default, 25 db-f1-micro's (mtb3a-production, MUT-511); raise it with a bigger tier. Changing it restarts the instance."
  type        = number
  default     = 50
}

variable "rate_limit_per_minute" {
  description = "Per-API-key request budget over a 60 second sliding window."
  type        = number
  default     = 300
}

variable "log_level" {
  description = "pino level for the service."
  type        = string
  default     = "info"
}

variable "enable_uptime_check" {
  description = "Create the Cloud Monitoring uptime checks on GET /health, /ready and the portal page (MUT-328, monitoring.tf)."
  type        = bool
  default     = true
}

variable "alert_notification_channels" {
  description = "Existing Cloud Monitoring notification channel ids that receive every alert, on top of alert_email / alert_sms_number. With no channel at all: checks only, no alert policy."
  type        = list(string)
  default     = []
}

variable "uptime_host" {
  description = "Bare hostname the uptime checks probe (no scheme, path or port). Empty (default) = the portal host config/hosts.json names (MUT-326): the Cloud Run host until the custom domain is live, then app.<domain>. Set it only to override."
  type        = string
  default     = ""
  validation {
    condition     = var.uptime_host == "" || can(regex("^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$", var.uptime_host))
    error_message = "uptime_host must be a bare hostname such as app.example.com: no https://, path or port."
  }
}

variable "uptime_drill_path" {
  description = "Alert drill (MUT-328, DEPLOYMENT.md §6b): a path here adds a fourth check and its alert. /v1/uptime-drill (a 404) fires a real alert; /health makes it recover and close; empty (default) removes it."
  type        = string
  default     = ""
  validation {
    condition     = var.uptime_drill_path == "" || startswith(var.uptime_drill_path, "/")
    error_message = "uptime_drill_path must start with / (for example /v1/uptime-drill), or be empty."
  }
}

variable "alert_email" {
  description = "Email address that receives every alert (MUT-328). Empty = no email channel. Set it in production.tfvars."
  type        = string
  default     = ""
  validation {
    condition     = var.alert_email == "" || can(regex("^[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+$", var.alert_email))
    error_message = "alert_email must be an email address, or empty."
  }
}

variable "alert_sms_number" {
  description = "Phone number in E.164 (+972…) that receives every alert by SMS (MUT-328). Kept out of the repo: set it only in the git-ignored production.tfvars. Empty = no SMS channel."
  type        = string
  default     = ""
  sensitive   = true
  validation {
    condition     = var.alert_sms_number == "" || can(regex("^\\+[1-9][0-9]{6,14}$", var.alert_sms_number))
    error_message = "alert_sms_number must be in E.164 form: + then the country code and number, digits only."
  }
}

variable "attachments_url_ttl_seconds" {
  description = "Lifetime of signed upload/download URLs for attachments (M6)."
  type        = number
  default     = 900
}

variable "apple_team_id" {
  description = "Apple Developer Team ID for the iOS app (MUT-111 AASA / universal links and saved-password trust). Empty (default) disables app-association serving; must be set together with apple_bundle_id, android_package_name and android_sha256_fingerprints, or left empty with them — see the lifecycle precondition on google_cloud_run_v2_service.api."
  type        = string
  default     = ""
}

variable "apple_bundle_id" {
  description = "iOS bundle identifier (MUT-111). See apple_team_id."
  type        = string
  default     = ""
}

variable "android_package_name" {
  description = "Android applicationId (MUT-111 Digital Asset Links). See apple_team_id."
  type        = string
  default     = ""
}

variable "android_sha256_fingerprints" {
  description = "Comma-separated SHA-256 signing certificate fingerprints: in production, the Play app signing keys and the upload key, from Play Console's App signing page. Never a debug key (the API refuses to boot with it). See apple_team_id."
  type        = string
  default     = ""
}

# MUT-441: the server reads receipts (receipt_ocr.tf).
variable "server_ocr_enabled" {
  description = "MUT-441: the receipt-ocr service, its locked network, the receipt-reads queue, the 5-minute sweep and their service accounts, and SERVER_OCR=true plus OCR_URL, READ_QUEUE, API_ORIGIN, READ_INVOKER_SA and SWEEP_INVOKER_SA on the API. false (default) = none of it exists and the API gets SERVER_OCR=false. Even on, a receipt reads only for an uploader granted receipt_reading in the operator console. First apply after MUT-487's project move (docs/operations/before-release.md)."
  type        = bool
  default     = true
}

# MUT-791: bank statements (bank_statements.tf).
variable "bank_statements_enabled" {
  description = "MUT-791: reading bank and card statements on the receipt-ocr service: BANK_STATEMENTS=true on the API and the 5-minute statement sweep. Needs server_ocr_enabled; false (default) = none of it, and the API gets BANK_STATEMENTS=false."
  type        = bool
  default     = false
}

# MUT-507: the invoice inbox (income_invoices.tf).
variable "invoice_inbox_enabled" {
  description = "MUT-507: the invoice inbox, invoices issued elsewhere read on the receipt-ocr service: INVOICE_INBOX=true on the API and the 5-minute invoice sweep (reads and cleanup). Needs server_ocr_enabled; false (default) = none of it, and the API gets INVOICE_INBOX=false."
  type        = bool
  default     = false
}

variable "invoice_inbox_for_all" {
  description = "MUT-1294: sets INVOICE_INBOX_FOR_ALL=true, so every owner of a business profile gets the invoice inbox with no operator grant. false (default) = only people the operator granted `invoice_inbox` get it. Applies only while invoice_inbox_enabled."
  type        = bool
  default     = false
}

# MUT-1297: invoice copies by email (income_invoices.tf).
variable "invoice_copies" {
  description = "MUT-1297 (ADR-458): sets INVOICE_COPIES=true and mounts INBOUND_HMAC_SECRET (email_receipts.tf): each Business profile gets an inv-…@mtb3a.cloud address whose mail becomes invoice-inbox items. Needs invoice_inbox_enabled. Turn on only after the Worker and the receipts domain's catch-all change are live (docs/operations/before-release.md, MUT-1297). false (default) = the settings routes answer 404 and every copies address is refused."
  type        = bool
  default     = false
}

# MUT-1014: the receipt AI fallback (receipt_ai.tf).
variable "receipt_ai_enabled" {
  description = "MUT-1014: the API may call Claude to fill a receipt's date, total and vendor, on receipt_ai_provider (MUT-1319): sets RECEIPT_AI=true, RECEIPT_AI_PROVIDER, RECEIPT_AI_MODEL and RECEIPT_AI_ESCALATION_MODEL on the API, plus the Anthropic key as a secret env (anthropic) or VERTEX_PROJECT, VERTEX_LOCATION=eu, aiplatform.googleapis.com and roles/aiplatform.user (vertex). Needs server_ocr_enabled; false = none of it, and the API gets RECEIPT_AI=false. Never on before the privacy policy names the provider (MUT-1008, MUT-1319) and its prerequisites are done (docs/operations/before-release.md)."
  type        = bool
  default     = true
}

# MUT-1361 (ADR-536): the AI fallback on bank and card statement rows.
variable "statement_ai_enabled" {
  description = "MUT-1361 (ADR-536): one AI read per statement for the rows the rules leave open (clean vendor name, a category from the profile's list, a link the date window misses), on receipt AI's provider and RECEIPT_AI_MODEL: sets STATEMENT_AI=true on the API. Needs receipt_ai_enabled and bank_statements_enabled; false (default) = no env. Turn on only once the portal and the phone show the AI mark (MUT-1829, MUT-1360)."
  type        = bool
  default     = false
}

variable "receipt_ai_provider" {
  description = "MUT-1319 (ADR-464): who runs receipt AI. anthropic (default): Anthropic's own API, in whatever region Anthropic uses, with the key from Secret Manager (mutaba3a-api-anthropic-api-key, created empty whatever receipt_ai_enabled says; add the version before turning receipt AI on). vertex: Claude on Vertex AI in the eu multi-region (MUT-1014), with roles/aiplatform.user for the API's service account."
  type        = string
  default     = "anthropic"

  validation {
    condition     = contains(["anthropic", "vertex"], var.receipt_ai_provider)
    error_message = "receipt_ai_provider is anthropic or vertex."
  }
}

variable "receipt_ai_model" {
  description = "MUT-1014: the model id for the first read (Anthropic's id; on vertex, as Model Garden names it). Confirm the exact id before enabling."
  type        = string
  default     = "claude-haiku-5-5"
}

variable "receipt_ai_escalation_model" {
  description = "MUT-1014: the model id for fields the first read left empty (Anthropic's id; on vertex, as Model Garden names it)."
  type        = string
  default     = "claude-sonnet-5-5"
}

variable "attachment_scan_enabled" {
  description = "MUT-56: turn the malware scan of stored files on (API env ATTACHMENT_SCAN). Default false: the scanner infrastructure is created but the API serves files as before. Set true only after the apply has run and the signature mirror is filled (docs/operations/before-release.md); then every file must scan clean before it can be downloaded."
  type        = bool
  default     = false
}

variable "scanner_image_tag" {
  description = "MUT-56: tag of the mutaba3a-scanner image. null (default) = image_tag, the same commit as the API; deploy.sh passes it."
  type        = string
  default     = null
}

variable "ocr_image_tag" {
  description = "MUT-441: tag of the receipt-ocr image. null (default) = image_tag, the same commit as the API; deploy.sh passes it, and a rollback keeps the running one when the target commit has no OCR image (F6)."
  type        = string
  default     = null
}

variable "ocr_min_instances" {
  description = "MUT-441 (R4): receipt-ocr instances kept warm. 0 (default) sleeps when idle; the first read after a quiet spell takes about 12–18 s. Set 1 (about $50–70 a month) when pilots complain or volume grows."
  type        = number
  default     = 0
  validation {
    condition     = var.ocr_min_instances >= 0 && var.ocr_min_instances <= 3
    error_message = "ocr_min_instances must be 0 to 3 (the service's max instances)."
  }
}

variable "ocr_subnet_cidr" {
  description = "MUT-441 (R9): the receipt-ocr subnet Direct VPC egress takes instance IPs from. /26 or larger; it connects to nothing, so any private range the project doesn't use."
  type        = string
  default     = "10.80.0.0/26"
}

# ============================================================================
# MUT-487 (ADR-232): the move to mtb3a-production
# ============================================================================

variable "scheduler_paused" {
  description = "MUT-487 (R2, D3): pauses every Cloud Scheduler job of this stack. The new project sets true from its first apply until the cutover's open step, so its jobs never act on a rehearsal copy (duplicate trial mails, purges). false (default) = the jobs run. The legacy forwarder pauses them regardless."
  type        = bool
  default     = false
}

variable "api_public" {
  description = "MUT-487 (R3, D4): grants run.invoker to allUsers (the service authenticates every request itself). The new project sets false until the cutover's open step: then only callers with run.invoker reach it, through `gcloud run services proxy`. true (default) = public."
  type        = bool
  default     = true
}

variable "live_label" {
  description = "MUT-487 (AM7): the Cloud Run label mtb3a-live, the signal project-move.sh reads: it refuses to copy data over a service labelled live. The new project sets false until the cutover's open step. true (default) = live."
  type        = bool
  default     = true
}

variable "legacy_stack" {
  description = "MUT-487 (AM5): this is MTB3A's old project (malafat-production), applied with LEGACY_STACK=1 and legacy.tfvars. The forwarder token secret is then created empty, for project-move.sh secrets to copy the new project's value into, and the forwarder's own service account exists. false (default) = the production project, which generates the token."
  type        = bool
  default     = false
}

variable "previous_stack" {
  description = "MUT-1212 (ADR-433): this is the project a move left (mtb3a-production after the Tel Aviv move, ADR-433), applied with PREVIOUS_STACK=1 and previous.tfvars. Unlike legacy_stack it stays a full stack: it keeps generating its forwarder token (project-move.sh secrets carried the same value into the new project), its database, buckets and keys stay for the rollback; only the forwarder's own service account is added, so legacy_forwarder can turn it into a forwarder. false (default)."
  type        = bool
  default     = false
}

variable "legacy_forwarder" {
  description = "MUT-487 (D6/D7, AM4): runs the service as the legacy run.app forwarder (server/src/forwarder.ts) to forward_to: no database mount, no secrets but the forwarder token, its own service account, every Scheduler job paused. Only with legacy_stack or previous_stack (MUT-1212). MUT-521 retires it."
  type        = bool
  default     = false
}

variable "forward_to" {
  description = "MUT-487: the new service's origin the forwarder relays to (https://mutaba3a-api-<hash>-zf.a.run.app, no path). Required with legacy_forwarder."
  type        = string
  default     = null
}

variable "registry_cleanup_dry_run" {
  description = "MUT-511: Artifact Registry runs the cleanup policy (keep the 30 newest versions of each image, delete older ones after 14 days) as a dry run, logging what it would delete. False in production.tfvars."
  type        = bool
  default     = true
}

variable "billing_account_id" {
  description = "MUT-511: the billing account (XXXXXX-XXXXXX-XXXXXX) to put this project's monthly budget on (budget.tf). null (default) = no budget: set it only for MTB3A's own project."
  type        = string
  default     = null
}

variable "budget_amount" {
  description = "MUT-511: the monthly budget, in budget_currency, alerting at 50%, 90% and 100%. Required with billing_account_id. MUT-523: 25 (GBP) for mtb3a-production."
  type        = number
  default     = null
}

variable "budget_currency" {
  description = "MUT-511, MUT-523: the budget's currency, an ISO 4217 code. Google refuses any but the billing account's own: Barmajiyat Ltd's account 01E433-999491-75ECBD bills in GBP. Required with billing_account_id; nothing in the code names one."
  type        = string
  default     = null
  validation {
    condition     = var.budget_currency == null || can(regex("^[A-Z]{3}$", var.budget_currency))
    error_message = "budget_currency is a three-letter ISO 4217 code, such as GBP."
  }
}

# ----------------------------------------------------------------------------
# MUT-641 (ADR-265): issued-document signing (signing.tf)
# ----------------------------------------------------------------------------

variable "issuing_signing_key" {
  description = "MUT-641: creates the Cloud KMS key ring and HSM signing key for issued-document PDFs, and lets the API's service account sign with it (roles/cloudkms.signer on that key only). Nothing signs until issuing_signing_cert_chain is set too."
  type        = bool
  default     = false
}

variable "issuing_signing_algorithm" {
  description = "MUT-641: the key's algorithm, one the API's signer speaks. RSA 3072 is the widest-accepted choice for certifying authorities and PDF readers. Changing it after the key exists replaces the key (and its certificate)."
  type        = string
  default     = "RSA_SIGN_PKCS1_3072_SHA256"
  validation {
    condition     = contains(["RSA_SIGN_PKCS1_2048_SHA256", "RSA_SIGN_PKCS1_3072_SHA256", "RSA_SIGN_PKCS1_4096_SHA256", "EC_SIGN_P256_SHA256"], var.issuing_signing_algorithm)
    error_message = "issuing_signing_algorithm must be RSA_SIGN_PKCS1_{2048,3072,4096}_SHA256 or EC_SIGN_P256_SHA256 (what the API's CMS signer declares)."
  }
}

variable "issuing_signing_key_version" {
  description = "MUT-641: which version of the key signs (KMS creates version 1 with the key). Move it only with a certificate for the new version."
  type        = number
  default     = 1
}

variable "issuing_signing_cert_chain" {
  description = "MUT-641: the PEM certificate for the signing key, then its issuers: the interim self-issued one (`npm run signing:interim-cert`), later the certifying authority's. Public, never a key. Null (default) = the API doesn't sign and its PDF routes answer 503."
  type        = string
  default     = null
  validation {
    condition     = var.issuing_signing_cert_chain == null || (strcontains(coalesce(var.issuing_signing_cert_chain, "-"), "-----BEGIN CERTIFICATE-----") && !strcontains(coalesce(var.issuing_signing_cert_chain, "-"), "PRIVATE KEY"))
    error_message = "issuing_signing_cert_chain must hold PEM certificates and no private key: the signing key stays in Cloud KMS."
  }
}

variable "issuing_tsa_url" {
  description = "MUT-641: the RFC 3161 time-stamp authority on every signature: Sectigo's public service (https, checked 2026-11-22) until the certifying authority's. https only: over http anyone on the path could answer with a token of their own."
  type        = string
  default     = "https://timestamp.sectigo.com"
  validation {
    condition     = can(regex("^https://", var.issuing_tsa_url))
    error_message = "issuing_tsa_url must be an https URL (the API refuses plain http on production)."
  }
}


variable "auth_log_bucket_locked" {
  description = "MUT-710: lock the 12-month authentication-log bucket (auth_log.tf). Irreversible: the retention can't be shortened and the bucket can't be deleted. Turn on after the first month's records are checked (docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "two_factor_issuing_gate_enabled" {
  description = "MUT-710 (ADR-274 D10): sets TWO_FACTOR_ISSUING_GATE_ENABLED=true, so PUT /v1/issuer, issuing, the Tax Authority connect and allocation decisions need two-step sign-in on and a session that passed it (403 TWO_FACTOR_SETUP_REQUIRED). false (default) = issuing as before MUT-710. Turn on only after the portal and phone screens that turn two-step sign-in on are live, and after everyone already issuing has turned it on (docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "invoicing_jurisdictions" {
  description = "MUT-740 (ADR-287 D4): sets INVOICING_JURISDICTIONS, a comma list of ISO 3166-1 alpha-2 countries whose invoicing rules are live. A profile whose issuer country is not listed cannot save issuer details or issue. Default IL (Israel, the only pack there is); the variable sets the env only when it differs, so the deploy changes nothing today."
  type        = string
  default     = "IL"

  validation {
    condition     = can(regex("^[A-Za-z]{2}( *, *[A-Za-z]{2})*$", var.invoicing_jurisdictions))
    error_message = "invoicing_jurisdictions must be a comma list of two-letter country codes, e.g. \"IL\" or \"IL,SA\"."
  }
}

variable "billing_tax_jurisdictions" {
  description = "MUT-2740 (ADR-809): sets BILLING_TAX_JURISDICTIONS, a comma list of ISO 3166-1 alpha-2 countries whose tax we add to our own subscription prices. Empty (default) = none. Israel's 18% is \"IL\". Follow docs/operations/billing-tax.md before changing it: the server refuses to start with a country that has no layer."
  type        = string
  default     = ""

  validation {
    condition     = can(regex("^([A-Za-z]{2}( *, *[A-Za-z]{2})*)?$", var.billing_tax_jurisdictions))
    error_message = "billing_tax_jurisdictions must be empty or a comma list of two-letter country codes, e.g. \"IL\"."
  }
}

variable "starter_plan" {
  description = "MUT-731 (ADR-284): sets STARTER_PLAN=true: a person nothing else covers is ACTIVE on the free Starter plan, new sign-ups get no trial, and Starter's hard caps refuse with 409 PLAN_LIMIT. false (default) = today's read-only and locked states. Turn on with MUT-702 Part B, after the phone build that parses PLAN_LIMIT is live."
  type        = bool
  default     = false
}

variable "pilot_end" {
  description = "MUT-1102 (epic MUT-1101, ADR-388): sets PILOT_END=true: a pilot grant that ended by expiry keeps its tier for 7 Asia/Jerusalem days (the pilot grace), GET /v1/billing reports the pilot's stage, and the pilot-end mails, push and offer run (MUT-1104, MUT-1105, MUT-1107). false (default) = today's drop to Starter at the end. On in the release before 28 Jan 2027, after a production dry run."
  type        = bool
  default     = false
}

variable "malafat_pays" {
  description = "MUT-2812: sets MALAFAT_PAYS=true: a business connected to Malafat is covered only while its Malafat grant runs, and otherwise pays for MTB3A like any business. false (default) = the connection covers it. Run billing:malafat-grants first."
  type        = bool
  default     = false
}

variable "paid_business_caps" {
  description = "MUT-734 (ADR-291): sets PAID_BUSINESS_CAPS=true: Solo, Business and Firm keep their plan's business count active (the rest read-only until picked) and creating another is 409 PLAN_LIMIT businesses. false (default) = only Starter's count is enforced. On with the pricing release."
  type        = bool
  default     = false
}

variable "paid_hard_caps" {
  description = "MUT-733 (ADR-293): sets PAID_HARD_CAPS=true: Solo and Business monthly meters (documents, scans) refuse at the cap after a one-time gift per account; Firm stays soft. false (default) = counted, never refused. On only after plan_checkout, MUT-734's plan change and the phone build that shows the gift."
  type        = bool
  default     = false
}

variable "open_signup" {
  description = "MUT-737 (ADR-289): sets OPEN_SIGNUP=true: every verified self-service sign-up the domain screen lets through opens ACTIVE on Starter, with no operator review and no review digest. Needs starter_plan (the server refuses to boot otherwise). Before turning it on: npm --prefix server run signups:release -- --apply. false (default) = webmail and unverified domains wait for review."
  type        = bool
  default     = false

  validation {
    condition     = !var.open_signup || var.starter_plan
    error_message = "open_signup needs starter_plan: the server refuses OPEN_SIGNUP without STARTER_PLAN."
  }
}

variable "email_first_sign_in" {
  description = "MUT-2318 (epic MUT-2316, ADR-724): sets EMAIL_FIRST_SIGN_IN=true: GET /v1/self-service answers emailFirstSignIn, so the portal (MUT-2319) and the phone (MUT-2320) show the email-first sign-in and the sign-up screen with its terms and marketing boxes. Recording the boxes' answers does not depend on it. false (default) = the current screens."
  type        = bool
  default     = false
}

variable "device_signup" {
  description = "MUT-1044 (ADR-378): sets DEVICE_SIGNUP=true: the phone's Create an account (a /join partner link) mails an address with no account a sign-in code that creates the account, with no Turnstile unless device_signup_captcha (per-network and server-wide budgets, the domain screen and the mailbox proof instead). Needs self_signup_enabled and open_signup (the server refuses to boot otherwise). false (default) = the phone signs in existing accounts only."
  type        = bool
  default     = false

  validation {
    condition     = !var.device_signup || (var.self_signup_enabled && var.open_signup)
    error_message = "device_signup needs self_signup_enabled and open_signup: the server refuses DEVICE_SIGNUP without SELF_SIGNUP_ENABLED and OPEN_SIGNUP."
  }
}

variable "device_signup_captcha" {
  description = "MUT-1045 (ADR-378 §9): sets DEVICE_SIGNUP_CAPTCHA=true: the phone's create ask (POST /v1/device-sign-in-codes with a partnerCode) needs a passing Turnstile token (action device-signup, from the portal's /device-check page), 403 CHECK_FAILED otherwise; sign-in is unaffected. Needs device_signup (and so mail, which mounts the Turnstile secret; the server refuses to boot otherwise). Turn it on only once the minimum supported phone build sends the token (ios_min_build / android_min_build), or older builds get the refusal. false (default) = the token is ignored."
  type        = bool
  default     = false

  validation {
    condition     = !var.device_signup_captcha || var.device_signup
    error_message = "device_signup_captcha needs device_signup: the server refuses DEVICE_SIGNUP_CAPTCHA without DEVICE_SIGNUP."
  }
}

variable "plan_checkout" {
  description = "MUT-702 Part B (ADR-288): sets PLAN_CHECKOUT=true: Solo, Business and Firm are on sale through Stripe Checkout (GET /v1/billing plans), and Starter's limit refusals offer the upgrade. false (default) = only the legacy Freelancer Checkout. Turn on with MUT-703, after the live catalog run (npm run billing:plans -- --apply --live)."
  type        = bool
  default     = false
}

variable "payments_open" {
  description = "ADR-811: sets PAYMENTS_OPEN=true: people can subscribe and pay, whatever plan_checkout and billing_engine_enabled say. false (default) = every way to take a card or money is refused by the server, the billing engine collects nothing and no mail invites anyone to buy; reading, ending, Stripe's webhooks and operator grants go on. Turn on only on Basel's word (docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "more_currencies" {
  description = "MUT-2421 (ADR-816): sets MORE_CURRENCIES=true: GBP, EGP, LBP and KWD are accepted and offered. false (default) = they are refused like any unknown code. Turn on only after the phone build with MUT-2820 is out in both stores, and leave it on once records carry the codes (docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "accountant_provisioning" {
  description = "MUT-764..767 (ADR-292, 294, 295, 300): sets ACCOUNTANT_PROVISIONING=true: an operator-approved accountant creates a customer's account (POST /v1/accountant/customers), with the claim code, fresh links, the activation Checkout (also needs plan_checkout) and the daily unclaimed-sweep job (reminders, removal at 60 days). false (default) = those routes answer 404 and no sweep job exists; the operator can still approve an accountant ahead. Turn on only after the portal desk and claim page are live, TD-361 is settled in Stripe test mode and the restricted key allows Customers search (docs/operations/before-release.md, Switch rollout stage 5)."
  type        = bool
  default     = false
}

variable "accountant_trials" {
  description = "MUT-1352..1355 (ADR-469): sets ACCOUNTANT_TRIALS=true: an approved accountant gives the customer a free trial at set-up (Business 1-60 days until 2027-02-01, a chosen plan 1-30 days after), changes its length, and the after-pilot trial mails run. Needs accountant_provisioning. false (default) = a set-up with a trial is refused (422 TRIALS_OFF) and the desk offers none. The window's end and the cohort keep their code defaults (ACCOUNTANT_TRIAL_PILOT_ENDS_AT 2027-02-01, ACCOUNTANT_TRIAL_COHORT accountant)."
  type        = bool
  default     = false
}

variable "support_desk" {
  description = "MUT-1240 (epic MUT-1238, ADR-470): sets SUPPORT_DESK_ENABLED=true: people can ask for help from inside MTB3A (/v1/support/*, `support` in /v1/me features) and signed out (POST /v1/support/public, Turnstile). false (default) = those routes answer 404; the operator console's desk stays on so staff can test. MUT-1374: it also creates the 10-minute Cloud Scheduler job for POST /jobs/v1/support/sweep (nudges and retention) and turns on the support mail and pushes. MUT-1246: and the Monday 08:00 (Jerusalem) Cloud Scheduler job for POST /jobs/v1/support/weekly, the support numbers mailed to every operator. Turn on once S1a-S1d are merged and the security review is done."
  type        = bool
  default     = false
}

variable "document_actions" {
  description = "MUT-1589 (epic MUT-1584): sets DOCUMENT_ACTIONS=true: `document_actions` in /v1/me features, so the portal and the phone show the issued document's new page (the PDF as the page, a status line, the bottom action bar). false (default) = today's page."
  type        = bool
  default     = false
}

variable "document_send" {
  description = "MUT-1435 (epic MUT-1400): sets DOCUMENT_SEND=true: POST /v1/issued-documents/{id}/send answers (a link to the PDF, by email, covered by the customer's digital-document consent) and `document_send` is in /v1/me features, so the portal and the phone show Send. Off: the route answers 404."
  type        = bool
  default     = false
}

variable "document_sms" {
  description = "MUT-1436 (epic MUT-1400): sets DOCUMENT_SMS=true and SMS_PROVIDER=http: the SMS channel of the document send (a short signed link to the customer's mobile, metered per plan: Business 50, Firm 200 a month), `document_sms` in /v1/me features, and the provider's delivery receipts at POST /v1/sms/dlr. Needs document_send, and a version in the two secrets (SMS provider API key, receipt secret) with the provider's url in sms_provider_url, and sender id MTB3A registered. Off = the SMS channel answers 404."
  type        = bool
  default     = false
}

variable "sms_provider_url" {
  description = "MUT-1436: the SMS provider's send endpoint (https), used when document_sms is on."
  type        = string
  default     = null
}

variable "review_inbox" {
  description = "MUT-1489 (epic MUT-1402): sets REVIEW_INBOX=true: GET /v1/review and /v1/review/counts (one list and one count of everything waiting before the books, money in and out) and `review_inbox` in /v1/me features. No migration. false (default) = those routes answer 404 before auth. Turn on after QA of the portal and phone To review tickets (MUT-1491, MUT-1492)."
  type        = bool
  default     = false
}

variable "agent_reviews" {
  description = "MUT-1391 (epic MUT-432): sets AGENT_REVIEWS=true: the MCP tools send_for_review and list_reviews, their rows in To review, one push, and `agent_reviews` in /v1/me features. Needs the mut1391 migration, bank statements and review_inbox. false (default) = none of it. Turn on only once the phone build with MUT-1393 is live."
  type        = bool
  default     = false
}

variable "tax_details_required" {
  description = "MUT-1853 (epic MUT-1401, ADR-541): sets TAX_DETAILS_REQUIRED=true: `tax_details_required` in /v1/me features; a business customer is created (or switched to Business) only with its number and gets a tax invoice, invoice-receipt or credit note only with it; a business profile issues only once its tax identity is complete (409 ISSUING_SETUP_INCOMPLETE with TAX_IDENTITY); bookkeepers may remind the owners. Needs the mut1853 migration. false (default) = none of it. Turn on only after MUT-1855..1858 are merged and the phone build with MUT-1857/1858 is live (docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "customer_first_strict" {
  description = "MUT-2305 (MUT-1956, ADR-712): sets CUSTOMER_FIRST_STRICT=true: an issue of a receipt, or an invoice-receipt from a Received, with neither a customer nor skipCustomer is refused (422 CUSTOMER_OR_SKIP_REQUIRED). false (default) = that bare request issues as in api-v0.37.0. Turn on in the same apply that raises ios_min_build and android_min_build to 50, after iOS 0.14.0 is live and Android is at 100% (docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "withholding_tax" {
  description = "MUT-1322 (ADR-705, ADR-710): sets WITHHOLDING_TAX=true: `withholding_tax` in /v1/me features; the portal and the phone show the Withholding tax control on Record payment and the Reports withholding section, and `withholding` input is accepted. false (default) = hidden in both and a request carrying `withholding` answers 422 WITHHOLDING_UNAVAILABLE. Turn on with the API release that has MUT-1322 (docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "business_terms" {
  description = "MUT-2035 (epic MUT-2025, ADR-567): sets BUSINESS_TERMS=true: `business_terms` in /v1/me features; business profiles read the amount state as To collect / Collected / Partly collected and To pay / Paid / Partly paid in the portal and the phone. No migration. false (default) = every profile keeps today's words. Turn on with the web build that has MUT-2035 and the phone build that has MUT-2036 (docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "business_home" {
  description = "MUT-2043 (epic MUT-2041, ADR-630): sets BUSINESS_HOME=true: `business_home` in /v1/me features and GET /v1/profiles/{profileId}/home; business and firm profiles open the phone on Home. No migration. false (default) = the route is 404 and the apps keep today's bar. Turn on with the phone build that has the Home tab (MUT-2044/2045, docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "issue_first" {
  description = "MUT-2151 (epic MUT-2132, ADR-637): sets ISSUE_FIRST=true: `issue_first` in /v1/me features; the portal and the phone lead with Issue document wherever income is added, opening on the type GET /v1/issuing/type-suggestion answers. The route answers either way. No migration. false (default) = the apps keep today's entry points. Turn on with the web build that has MUT-2141 and the phone build that has MUT-2155 (docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "section_tools" {
  description = "MUT-1988 (epic MUT-1986, ADR-562): sets SECTION_TOOLS=true: `section_tools` in /v1/me features; the phone's Expenses and Income pages show search, filters and their own Add tiles. No migration; the list filters themselves are always on. false (default) = the apps keep their pages. Turn on with the phone build that has MUT-1989/1991 (docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "one_business_identity" {
  description = "MUT-1962 (MUT-1949, ADR-554): sets ONE_BUSINESS_IDENTITY=true: `one_business_identity` in /v1/me features; Business details own the legal name, business type and printed number, the profile owns its address (PATCH /v1/profiles takes it); the issuer details hold a copy the server writes in the owner's transaction; PUT /v1/issuer writes through to the owners; the setup read carries `identity`; the daily drift job runs. Needs client_identity. No migration. false (default) = none of it. Turn on only after the reconcile job (MUT-1963) has run (docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "business_details" {
  description = "MUT-1606 (plan mut-1580-1578, ADR-488): sets BUSINESS_DETAILS=true: `business_details` in /v1/me features; profiles take and return customersPayByTransfer (and a new one its printed transferAccount); bank accounts take and return their transfer details and the print mark. Needs the mut1606 migration. false (default) = those fields are refused (422 FEATURE_OFF) and absent. Turn on with the portal and phone tickets (MUT-1578, MUT-1580, MUT-1608, MUT-1609)."
  type        = bool
  default     = false
}

variable "cheques" {
  description = "MUT-1443 (epic MUT-1401, ADR-493): sets CHEQUES=true: cheques received and paid with (/v1/cheques*, /v1/cheque-bundles, the cheque field on money writes and on the issue request's payment line, D120 fields 1307-1311, `cheques` in /v1/me features). Needs the mut1443 migration. false (default) = the routes answer 404 and the cheque field is refused. Turn on after QA with the portal and phone tickets (MUT-1415, MUT-1480)."
  type        = bool
  default     = false
}

variable "partner_apps" {
  description = "MUT-1750 (epic MUT-1747, ADR-518): sets PARTNER_APPS=true: apps that joined after Malafat and Mthool (Sondok) may be connected. Needs the mut1750 migrations. false (default) = 404 wherever such an app is named. Malafat and Mthool do not depend on it."
  type        = bool
  default     = false
}

variable "partner_webhooks" {
  description = "MUT-1783 (ADR-519 d7): sets PARTNER_WEBHOOKS=true and makes the per-minute partner-events-deliver job: change notices to the addresses connected apps registered. Needs the mut1783 migration, and entitlements_api for entitlements.changed. false (default) = nothing is registered or sent; the feed keeps every event."
  type        = bool
  default     = false
}

variable "entitlements_api" {
  description = "MUT-1751 (ADR-519): sets ENTITLEMENTS_API=true: GET /v1/entitlements, and the version and items of GET /partner/v1/{provider}/entitlements. Needs the mut1751 migration. false (default) = 404, and the partner read answers as before it."
  type        = bool
  default     = false
}

variable "issuing_devices" {
  description = "MUT-1176 (ADR-518): sets ISSUING_DEVICES=true: a partner app's paired devices (Sondok's points of sale) issue documents for the profile they are paired to. Needs partner_apps and the mut1176 migrations. false (default) = their routes answer 404 and no device token works."
  type        = bool
  default     = false
}

variable "issuing_device_origins" {
  description = "MUT-1176: the web origins whose pages may call /v1/issuing-device/* (Sondok's web app), e.g. [\"https://pos.example.com\"]. Empty (default) = none; a native app needs none."
  type        = list(string)
  default     = []
}

variable "general_ledger" {
  description = "MUT-1280 (epic MUT-1277, ADR-564): sets GENERAL_LEDGER=true: the general ledger (chart and mappings at /v1/ledger/* and /v1/clients/{profileId}/ledger/*). Needs the mut1280 migration. false (default) = the routes answer 404 and no books open. Stays off until posting (MUT-1281/1282) and the replay (MUT-1283) are in."
  type        = bool
  default     = false
}

variable "general_ledger_accountant_open" {
  description = "MUT-1283: sets GENERAL_LEDGER_ACCOUNTANT_OPEN=true: a client's accountant opens the books from the desk. false (default) = only the operator does, with gl:replay (docs/operations/general-ledger-replay.md). Turn on after the first profiles were opened by hand."
  type        = bool
  default     = false
}

variable "accounting_export" {
  description = "MUT-1164 (epic MUT-1162): sets ACCOUNTING_EXPORT=true: the accounting-software export (the card map at /v1/profiles/{profileId}/accounting-export/*; the export itself follows with MUT-1165). Needs the mut1164 migration. false (default) = the routes answer 404. Turn on after QA with the portal ticket (MUT-1166)."
  type        = bool
  default     = false
}

variable "supplier_credits" {
  description = "MUT-1800 (epic MUT-1402, ADR-529): sets SUPPLIER_CREDITS=true: supplier credits set against bills and expenses (/v1/supplier-credits*, credits on bill and expense detail, `supplier_credits` in /v1/me features). Needs the mut1800 migration. false (default) = the routes answer 404. Turn on after QA with the portal ticket (MUT-1809)."
  type        = bool
  default     = false
}

variable "vat_at_risk_enabled" {
  description = "MUT-1795 (epic MUT-1402, ADR-635): sets VAT_AT_RISK_ENABLED=true: the VAT at risk on expenses still needing a receipt (GET /v1/expenses/vat-at-risk) and Books check R17. false (default) = the route answers 404 FEATURE_OFF and R17 never runs. Production turns it on from the 2026-12-18 release with the portal (MUT-1796); the phone (MUT-1797) follows (Basel, 2026-12-17)."
  type        = bool
  default     = false
}

variable "books_reconcile_enabled" {
  description = "MUT-1804 (epic MUT-1402, ADR-636): sets BOOKS_RECONCILE_ENABLED=true: Books check R18-R21 (bank and card statements against expenses and cheques) and `findings` on To review items. false (default) = those rules find nothing; R13 runs either way. Production turns it on from the 2026-12-18 release (Basel, 2026-12-17, overriding D2 (5))."
  type        = bool
  default     = false
}

variable "quotes" {
  description = "MUT-1975 (epic MUT-1588, ADR-627): sets QUOTES=true: the quote (הצעת מחיר) document type, its convert and `quotes` in /v1/me features. Needs the mut1975 migrations. false (default) = issuing or converting a quote is 422 FEATURE_OFF and the rules hide it. Turn on once the phone build with quotes is in the stores (D-B5)."
  type        = bool
  default     = false
}

variable "document_flow" {
  description = "MUT-2152 (epic MUT-2132, ADR-637): sets DOCUMENT_FLOW=true: each issued document carries `nextSteps` and `chain`, the rules carry each business type's flow map, /v1/me names `document_flow`. No migration. false (default) = the fields are absent. Turn on only after the accountant has reviewed the flow map (.claude/designs/mut-2132/flow-map.md) and with the portal/phone builds that show it (MUT-2142, MUT-2156)."
  type        = bool
  default     = false
}

variable "delivery_notes" {
  description = "MUT-2143 (epic MUT-2133, ADR-639): sets DELIVERY_NOTES=true: the delivery note (תעודת משלוח, code 200) in the rules and the issue route, the document-type switches in /v1/issuing/settings, `delivery_notes` in /v1/me. Needs the mut2143 migrations. false (default) = the type is hidden and issuing one is 422 FEATURE_OFF. Turn on only with a phone build that knows the type in the stores (MUT-2172) and the portal (MUT-2171)."
  type        = bool
  default     = false
}

variable "linked_papers" {
  description = "MUT-2175 (epic MUT-2175, ADR-643): sets LINKED_PAPERS=true: bills and expenses carry `linked[]`, issued documents `papers[]`, the paper link routes answer, /v1/me names `linked_papers`. MUT-2176 adds one migration (attachments.issued_document_id). false (default) = the fields are absent and the routes answer 404."
  type        = bool
  default     = false
}

variable "review_desk" {
  description = "MUT-2257 (epic MUT-2250): sets REVIEW_DESK=true: the accountant review desk (/v1/reviews, `review_desk` in /v1/me) for every reviewer. false (default) = only people holding the `review_desk` grant (given with the reviewer role)."
  type        = bool
  default     = false
}

variable "collections" {
  description = "MUT-2322 (epic MUT-2321): sets COLLECTIONS=true: collection sequences, steps through Remind, the contact log, Home's step card and the daily collections run (its Cloud Scheduler job). false (default). Production refuses to start with it on while a country's rules have no approval recorded in the jurisdiction pack (MUT-2326)."
  type        = bool
  default     = false
}

variable "one_profile" {
  description = "MUT-2314 (epic MUT-2310, ADR-726): sets ONE_PROFILE=true: `one_profile` in /v1/me features; the phone keeps one app-wide current profile, switched on the Account page and shown as a top-bar tag. No route, no migration. false (default) = the phone keeps ADR-487's per-page profiles. Turn on only with the phone build that has MUT-2313 (docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "personal_you" {
  description = "MUT-2449 (epic MUT-2445, ADR-750): sets PERSONAL_YOU=true: `personal_you` in /v1/me features and `you` beside it (the built-in Personal profile is the person), and no new accountant access to it (409). No migration. false (default) = every answer as before. Turn on only with the phone build that has MUT-2450 (docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "core_invoicing" {
  description = "MUT-2419 (epic MUT-2417, ADR-785): sets CORE_INVOICING=true: a business whose confirmed billing country has no rules of its own issues documents. Needs migration mut2419. On only with the portal's screens (MUT-2420). false (default) = off."
  type        = bool
  default     = false
}

variable "billing_details_due" {
  description = "MUT-2420 (ADR-785): the last day (YYYY-MM-DD) a business works without confirmed billing details; after it that business is read-only until its owner confirms them (a pilot grant's later end wins). Set only once the portal and the phone (MUT-907) can both confirm. \"\" (default) = no deadline."
  type        = string
  default     = ""

  validation {
    condition     = var.billing_details_due == "" || can(regex("^\\d{4}-\\d{2}-\\d{2}$", var.billing_details_due))
    error_message = "billing_details_due must be YYYY-MM-DD, or empty."
  }
}

variable "money_in" {
  description = "MUT-2622 (epic MUT-2445, ADR-796): sets MONEY_IN=true: `money_in` in /v1/me, personal money in on a person's own You. Needs migration mut2622. false (default) = off."
  type        = bool
  default     = false
}

variable "your_year" {
  description = "MUT-2462 (epic MUT-2447, ADR-777): sets YOUR_YEAR=true: `your_year` in /v1/me and /v1/regular-items, on a person's own You. Needs migration mut2462. false (default) = off, 404."
  type        = bool
  default     = false
}

variable "savings_goals" {
  description = "MUT-2456 (epic MUT-2446, ADR-750): sets SAVINGS_GOALS=true: `savings_goals` in /v1/me and /v1/savings-goals, a person's goals on their own You. Needs migrations mut2456 and mut2458. false (default) = the routes answer 404. The signed-out portal follows this line (deploy.sh). Turn on only with the phone build that has MUT-2457 and MUT-2458."
  type        = bool
  default     = false
}

variable "own_withdrawals" {
  description = "MUT-2452 (epic MUT-2445, ADR-750): sets OWN_WITHDRAWALS=true: `own_withdrawals` in /v1/me and /v1/own-withdrawals, Pay yourself for sole traders. Needs migration mut2452, and client_identity for the business type. false (default) = the routes answer 404 and no total reads a withdrawal. The signed-out portal follows this line (deploy.sh). Turn on only with the phone build that has MUT-2453."
  type        = bool
  default     = false
}

variable "how_to_pay" {
  description = "MUT-2274 (epic MUT-2005): sets HOW_TO_PAY=true: ways to pay for everyone (`how_to_pay` in /v1/me, /v1/pay-methods, a customer's choice, `pay` on the public statement page and its beacon). false (default) = only profiles whose owner holds the operator's `how_to_pay` grant."
  type        = bool
  default     = false
}

variable "customer_reminders" {
  description = "MUT-2006 (epic MUT-2005): sets CUSTOMER_REMINDERS=true: `customer_reminders` in /v1/me and its routes."
  type        = bool
  default     = false
}

variable "budget" {
  description = "MUT-1515 (epic MUT-1513, ADR-743): sets BUDGET=true: `budget` in /v1/me and its routes, for everyone."
  type        = bool
  default     = false
}

variable "portal_nav" {
  description = "MUT-2540 (epic MUT-2445): sets PORTAL_NAV=true: `portal_nav` in /v1/me (the portal's sidebar), for everyone."
  type        = bool
  default     = false
}

variable "client_answers" {
  description = "MUT-2687 (epic MUT-1840, ADR-801): sets CLIENT_ANSWERS=true: a client's owners hear of an accountant's document requests in MTB3A (push, bell, Home, Waiting for you). No migration. false (default) = as before. Turn on only with the phone build that opens them. Needs client_answers_offices."
  type        = bool
  default     = false
}

variable "client_answers_offices" {
  description = "MUT-1851 (ADR-801 d11): whose clients client_answers is for: the accountants' offices by organization id, or [\"all\"] for every office. Sets CLIENT_ANSWERS_OFFICES while client_answers is on. An office's id is the one its document requests are switched on with (`npm run entitlements`), and the one in its own portal address, after /p/."
  type        = list(string)
  default     = []

  validation {
    condition     = var.client_answers_offices == tolist(["all"]) || alltrue([for id in var.client_answers_offices : can(regex("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", id))])
    error_message = "client_answers_offices holds organization ids (lower-case UUIDs), or \"all\" alone."
  }
}

variable "approval_notices" {
  description = "MUT-2525 (epic MUT-2509, ADR-767): sets APPROVAL_NOTICES=true: approval notices (push and bell) and GET /v1/firm/approvers. No migration. false (default) = as before. Turn on once the texts are approved on the Review Desk."
  type        = bool
  default     = false
}

variable "phone_nav" {
  description = "MUT-2510 (epic MUT-2509, ADR-759): sets PHONE_NAV=true: `phone_nav` in /v1/me features (the phone's two bars). No migration. false (default) = every answer as before. Turn on only with the phone build that has the whole epic (docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "saved_items" {
  description = "MUT-2007 (epic MUT-2005): sets SAVED_ITEMS=true: `saved_items` in /v1/me and its routes."
  type        = bool
  default     = false
}

variable "quote_accept" {
  description = "MUT-2010: sets QUOTE_ACCEPT=true: a customer accepts a quote on its public link (the quote link routes, `acceptance` on quotes); needs QUOTES on. false (default) = its routes answer 404 and /v1/me never names `quote_accept`."
  type        = bool
  default     = false
}

variable "business_papers" {
  description = "MUT-2012: sets BUSINESS_PAPERS=true: standard business papers with expiry reminders and share links (the business paper routes, the daily sweep). Also schedules the daily sweep. false (default) = its routes answer 404 and /v1/me never names `business_papers`."
  type        = bool
  default     = false
}

variable "repeat_documents" {
  description = "MUT-2008: sets REPEAT_DOCUMENTS=true: documents repeated on a schedule (the repeat routes, REPEAT items in To issue, fromRepeat on the issue). false (default) = its routes answer 404 and /v1/me never names `repeat_documents`."
  type        = bool
  default     = false
}

variable "contact_import" {
  description = "MUT-2009 (epic MUT-2005): sets CONTACT_IMPORT=true: importing customers and suppliers from a CSV or Excel file: the /v1/contact-imports routes and `contact_import` in /v1/me features. false (default) = off."
  type        = bool
  default     = false
}

variable "list_export" {
  description = "MUT-2211 (epic MUT-2005): sets LIST_EXPORT=true: exporting a list as CSV or Excel: the /v1/list-exports routes and `list_export` in /v1/me features. false (default) = off."
  type        = bool
  default     = false
}

variable "issued_iqr" {
  description = "MUT-2017 (epic MUT-2005, ADR-673): true sets ISSUED_IQR=true: a newly issued document's PDF carries an iQR (a QR with its own data). false (default) = dark for the MUT-2005 ship; the operator's `issued_iqr` grant opens it for one person. Documents already issued keep their QR."
  type        = bool
  default     = false
}

variable "iqr_reader" {
  description = "MUT-2018 (epic MUT-2005): sets IQR_READER=true: a received receipt's iQR (a JSON QR) fills the expense exactly, for everyone. false (default) = dark; the operator's `iqr_reader` grant opens it on one owner's profiles."
  type        = bool
  default     = false
}

variable "category_setup" {
  description = "MUT-2136 (epic MUT-1402, ADR-648): sets CATEGORY_SETUP=true: /v1/me names `category_setup` (the portal and phone show grouped categories, New category and the categories review) and Get started gains the `categories` step on business profiles. Needs the mut2136 migration. The category groups, offers and review routes are additive and on either way. false (default) = the clients keep today's category picker."
  type        = bool
  default     = false
}

variable "write_off" {
  description = "MUT-1662 (epic MUT-1401, ADR-537): sets WRITE_OFF: Won't be paid (/v1/receivables/{id}/write-off, undo-write-off, /v1/receivables/written-off, the Books check's R14, `write_off` in /v1/me features). Needs the mut1662 migration. true (default) = on; false = the routes answer 404 and the portal and phone hide every write-off surface."
  type        = bool
  default     = true
}

variable "payment_lines" {
  description = "MUT-1481 (epic MUT-1401, ADR-534): sets PAYMENT_LINES=true: a receipt or invoice-receipt paid in several lines (payments[] on the issue request, a cheque bundle's receipt with CHEQUES, `payment_lines` in /v1/me features). Needs the mut1481 migrations (payment lines table + backfill). false (default) = one line only (422 PAYMENT_LINES_OFF). Turn on after QA with the portal and phone tickets (MUT-1415, MUT-1480)."
  type        = bool
  default     = false
}

variable "page_layout" {
  description = "MUT-2298 (epic MUT-2105, ADR-700): sets PAGE_LAYOUT=true: the business profile's page layout is editable (PUT /v1/business-brand `pageLayout`, `page_layout` in /v1/me). Needs document_look_v2. false (default) = a body with `pageLayout` is 422 PAGE_LAYOUT_OFF; every PDF prints its style's own layout."
  type        = bool
  default     = false
}

variable "document_look_v2" {
  description = "MUT-1614 (epic MUT-1611): sets DOCUMENT_LOOK_V2=true: issued-document PDFs print in the second look (direction B, colour band: the document's accent, the signature area with signature and stamp images, the footer band). Read at render time, so every copy, already-issued documents included, re-prints in the look that is on. false (default) = the first look (black or blue ink). Turn on after QA of MUT-1614/1615/1616."
  type        = bool
  default     = false
}

variable "document_inquiries" {
  description = "MUT-1563 (epic MUT-1561, ADR-747): sets DOCUMENT_INQUIRIES=true: the accountant asks a client about one record. Needs accountant messages. On only once the portal (MUT-1564, MUT-2439) is live; off, every inquiry route is 404."
  type        = bool
  default     = false
}

variable "projects_v2" {
  description = "MUT-1456 (epic MUT-1404, ADR-475): sets PROJECTS_V2=true: `projects_v2` in /v1/me features (the portal and the phone show projects instead of matters). Expense groups stay, as events beside projects, either way (MUT-2470). Turn on only with the portal (MUT-1457, MUT-2472) and the phone (MUT-1458, MUT-2473) (before-release.md)."
  type        = bool
  default     = false
}

variable "support_ai_drafts" {
  description = "MUT-1244 (epic MUT-1238, ADR-471): sets SUPPORT_AI_DRAFTS_ENABLED=true: staff can ask for an AI draft of a support reply (POST /v1/operator/support/threads/{id}/draft), written by Claude through receipt_ai_provider (the Anthropic key secret, or Vertex in the EU). false (default) = 404. Turn on only after `npm --prefix server run eval:support` passes (must-refuse 10/10, must-answer at least 16/20)."
  type        = bool
  default     = false
}

variable "support_ai_drafts_privacy_basis" {
  description = "MUT-1512: why support messages may go to the model: policy (the published privacy policy covers support messages and Anthropic) or consent (drafts only for requesters who agreed to AI processing). Required when support_ai_drafts is true; the API refuses to start without it."
  type        = string
  default     = ""
  validation {
    condition     = contains(["", "policy", "consent"], var.support_ai_drafts_privacy_basis)
    error_message = "support_ai_drafts_privacy_basis must be empty, policy or consent."
  }
}

variable "support_ai_model" {
  description = "MUT-1244: the model that writes support drafts (SUPPORT_AI_MODEL)."
  type        = string
  default     = "claude-sonnet-5-5"
}

variable "partner_program" {
  description = "MUT-580 (ADR-374): sets PARTNER_PROGRAM=true: approved partners (the per-user partner_program feature) get a /join link, the accounts created through it, the customers they create and the pilot testers they bring become their referrals, and the daily partner-referral-sweep job expires unpaid ones after 90 days. false (default) = partner routes answer 404, /v1/join answers {valid:false}, nothing is attributed and no sweep job exists. Turn on after the /join page and Partner page ship (MUT-1019, MUT-583) and MUT-585's terms (docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "fcm_project_id" {
  description = "MUT-780 (ADR-350): the Firebase project phone push goes through; sets FCM_PROJECT_ID. Empty (default) = push is dark (POST /v1/push-devices answers 404, the unclaimed sweep sends no push). The API sends as its own Cloud Run service account, which needs roles/firebasecloudmessaging.admin on that project (granted once with gcloud, TD-380)."
  type        = string
  default     = ""
}

variable "vat_period_reminders" {
  description = "MUT-782 (ADR-343): sets VAT_PERIOD_REMINDERS=true: when a client's VAT period ends, its owners are asked whether all receipts are sent and the accountant gets a digest; the client says Done, the accountant confirms or asks for more. Adds the daily sweep job (POST /jobs/v1/vat-periods/sweep). false (default) = every route and the job answer 404. Needs the MUT-782 migration applied first and a working mailer."
  type        = bool
  default     = false
}

variable "vat_detailed_report" {
  description = "MUT-1323: sets VAT_DETAILED_REPORT=true: an Israeli licensed dealer or company that issues in MTB3A (its owners, bookkeepers and accountants) downloads the detailed VAT report (PCN874) of an ended VAT period. false (default) = never offered, the type refused. Turn on only after the Tax Authority's PCN874 checker accepts docs/operations/tax-authority/pcn874/fixture/PCN874.TXT (AC6)."
  type        = bool
  default     = false
}

variable "accountant_messages" {
  description = "MUT-980/981 (epic MUT-977): sets ACCOUNTANT_MESSAGES=true: accountants write message templates, preview them, and send or schedule them to client books (app, push, email); clients read and mute them; adds the every-minute dispatch job (POST /jobs/v1/accountant-messages/dispatch). false (default) = every route and the job answer 404. Needs the MUT-980 and MUT-981 migrations applied first. Basel signs off the starter copy (MUT-979) and the cadence and caps (MUT-977) before this is turned on."
  type        = bool
  default     = false
}

variable "accountant_threads" {
  description = "MUT-1711 (MUT-1427 S1, epic MUT-1403, ADR-508): sets ACCOUNTANT_THREADS=true: accountant-client conversations on the support thread model (two-way, per profile), each accountant send also lands in the client's conversation, and the client's old message routes answer from the conversations. Needs accountant_messages on and the MUT-1711 migrations applied. false (default) = every thread route answers 404 and accountant messages work exactly as before. Turn on only with MUT-1712 (portal) and MUT-1713 (phone), on Basel's command."
  type        = bool
  default     = false
}

variable "accountant_office" {
  description = "MUT-1547 (epic MUT-1368, ADR-512): sets ACCOUNTANT_OFFICE=true: an accountant's client records (numbers, notes, identity-seen stamps) and numbering ranges are read and matched by their office (their Business profile) instead of their login. Needs the MUT-1547 migration applied. false (default) = read by the accountant exactly as before; both keys are written either way, so it can be turned on and off. Turn on only on Basel's command."
  type        = bool
  default     = false
}

variable "accountant_write" {
  description = "MUT-1725 (epic MUT-1368, ADR-512 d5): sets ACCOUNTANT_WRITE=true: an office with a writing grant (accountant_grants.canWrite, on by default) records and amends a client's expenses, receipts, income, payments, owed, customers, vendors and categories through the profile routes; issuing, sharing, members, billing, settings and tax identity stay refused. Needs the MUT-1725 migration applied. false (default) = an accountant only reads, exactly as before. Turn on only on Basel's command, with the one notice to client owners (docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "accountant_requests" {
  description = "MUT-2001 (MUT-1425 R1, ADR-626): sets ACCOUNTANT_REQUESTS=true: an approved accountant asks any address to share profiles (the same answer whether or not it has an account), the person accepts per profile, and the desk lists invites both ways; Add client on an address with an account sends a request. Needs the MUT-2001 migration applied and accountant access on. false (default) = every request route 404 and Add client answers exists as before. Turn on with the portal and phone tickets (MUT-2002, MUT-2003), on Basel's command."
  type        = bool
  default     = false
}

variable "accountant_request_note_to_thread" {
  description = "MUT-2001 (Basel, 2026-12-15, option A): when a client accepts an accountant's request, the accountant's note becomes the first message of each shared profile's conversation (needs conversations on). false sets ACCOUNTANT_REQUEST_NOTE_TO_THREAD=false. Default true, matching the API."
  type        = bool
  default     = true
}

variable "client_fees" {
  description = "MUT-1727 (epic MUT-1368, ADR-512): sets CLIENT_FEES=true: an accountant office sets each client's fee (monthly, every two months or yearly) and one-off charges, posted as owed income on the office's books, never a document. Needs accountant_office and the MUT-1727 migration applied. false (default) = every client-fee route answers 404. Turn on only on Basel's command."
  type        = bool
  default     = false
}

variable "payroll" {
  description = "MUT-992 (epic MUT-989, ADR-395, ADR-396): sets PAYROLL=true: owners and their accountants keep employees and their documents. false (default) = every payroll route answers 404. Needs the MUT-992 migrations applied first; PAYROLL_PII_KEY is generated in payroll.tf. Turned on only at the release, on Basel's command (docs/operations/before-release.md, MUT-1000)."
  type        = bool
  default     = false
}

variable "payroll_hours" {
  description = "MUT-2431 (epic MUT-1747, ADR-780): sets PAYROLL_HOURS=true: an HR app (Mthool) files approved months of hours to the accountant's office. false (default) = its routes answer 404 and no payroll.* event is recorded. Needs payroll and the mut2431 migration, and partner_webhooks for the per-minute check of expense changes. Stays false until the accountant can see the hours in the portal (MUT-2575, MUT-2576); then on Basel's command (docs/operations/before-release.md)."
  type        = bool
  default     = false
}

variable "client_identity" {
  description = "MUT-1406 (epic MUT-1400, ADR-474): sets CLIENT_IDENTITY=true: a business profile's tax identity (names, business type, company and ID numbers, withholding and VAT files) for owners, and /v1/me's taxIdentityState. false (default) = every route answers 404. Needs the MUT-1406 migration applied first and the ID backfill job run once after it (docs/operations/before-release.md); PROFILE_PII_KEY is generated in client_identity.tf. Turned on after QA, on Basel's command."
  type        = bool
  default     = false
}

variable "books_check" {
  description = "MUT-1060/1064 (epic MUT-1055, ADR-432): sets BOOKS_CHECK=true: the books check (report, fixes, Fix all, Undo) opens to every account, with the free plans seeing counts only. false (default) = every /v1/books-check route answers 404 and /v1/me has no booksCheck. Needs its migrations applied and the MUT-1092 hash backfill run first. Turned on only at the release, on Basel's command (docs/operations/before-release.md, MUT-1064)."
  type        = bool
  default     = false
}

variable "books_check_paid_with_since" {
  description = "MUT-1422 (epic MUT-1402): sets BOOKS_CHECK_PAID_WITH_SINCE: the Books check's R10 (How was it paid? left open) looks at expenses entered on or after this day (YYYY-MM-DD). Set it to the release day that shipped MUT-1420, so older rows never flood the report. null (default) = R10 is off. Needs books_check."
  type        = string
  default     = null
}

variable "books_check_public" {
  description = "MUT-1064: sets BOOKS_CHECK_PUBLIC=true with books_check: GET /v1/self-service says booksCheck: true and the website shows its Books check block. false (default) = the feature can be on for the testers while the website says nothing. Needs books_check."
  type        = bool
  default     = false
}

variable "reminders" {
  description = "MUT-603 (epic MUT-601, ADR-383): sets REMINDERS_ENABLED=true: period-status answers reminderDefaults.flags.reminders true, so the portal shows the period card and the phone plans its reminders. false (default) = the apps plan none. Needs the privacy policy (MUT-616) live on the website."
  type        = bool
  default     = false
}

variable "daily_checkin" {
  description = "MUT-1002 (ADR-385): sets DAILY_CHECKIN_ENABLED=true: the apps offer the opt-in daily expense check-in and the 15-minute sweep (POST /jobs/v1/daily-checkin/sweep) sends it. false (default) = the sweep answers 404. Turn on only after the privacy policy (MUT-616) is approved; needs the MUT-1002 migration applied, push (fcm_project_id) for the push channel and MUT-615 for the mail channel."
  type        = bool
  default     = false
}

variable "moments_engine" {
  description = "MUT-1222 (ADR-441, ADR-442): sets MOMENTS_ENGINE=true: the moments arbiter (GET /v1/me/moments/next, the push plan, the ledger and its budget) decides what the portal and the phone show, replacing the legacy per-feature prompts and the reminder caps. false (default) = the legacy routes run and the ledger still fills from them. Turn on when the portal and phone releases that carry the moments are live; Basel decides at the release. The holdout's salt (MOMENTS_HOLDOUT_SALT) is generated in moments.tf and is always set."
  type        = bool
  default     = false
}

variable "moments_learning" {
  description = "MUT-1230 (ADR-445): sets MOMENTS_LEARNING=true: the nightly job (POST /jobs/v1/moments/learn, 04:40 Jerusalem) learns each person's rhythm and moments multiplier and the arbiter applies them. Needs moments_engine and the MUT-1230 migration applied. false (default) = the job answers 200 enabled:false and writes nothing, and a stored profile is ignored (multiplier 1). The privacy policy wording (MUT-1234) is approved; Basel decides at the release."
  type        = bool
  default     = false
}

variable "product_news_mail" {
  description = "MUT-1233 (ADR-446): sets PRODUCT_NEWS_MAIL=true: the operator's Send on Operator > Product news mails an approved month's issue to everyone who has not opted out (POST /jobs/v1/product-news/send). Needs the MUT-1233 migration applied and the privacy policy (MUT-1234) live. false (default) = the job answers 200 skipped and sends nothing. Each month's draft still needs Basel's approval. Basel decides at the release."
  type        = bool
  default     = false
}

variable "product_news_hebrew" {
  description = "MUT-2533: sets PRODUCT_NEWS_HEBREW=true: Hebrew readers get promotional mail (product news, the weekly guide) in Hebrew. A guide with no Hebrew text is passed over for them; a product news issue with none goes in English. false (default) = English. Sends nothing by itself. Basel, 2026-12-24: on."
  type        = bool
  default     = false
}

variable "mail_link_tracking" {
  description = "MUT-2052 (epic MUT-2048, ADR-745): sets MAIL_LINK_TRACKING=true and creates the daily mail conversions job (06:00 Jerusalem): product news and the weekly guide carry tagged /go links, and their sends, clicks and conversions are recorded for 13 months. Needs the MUT-2052 migration applied and the privacy policy's line on promotional mail links live. false (default) = plain links and nothing recorded. Only Basel turns it on, after approving that line."
  type        = bool
  default     = false
}

variable "weekly_guide_mail" {
  description = "MUT-2053 (epic MUT-2048, ADR-745): sets WEEKLY_GUIDE_MAIL=true and, with mail on, creates the Sunday job (10:00 and 14:00 Jerusalem) that mails each owner who said yes to marketing email one guide about a feature they do not use yet; the apps then show its switch. Needs the MUT-2052 and MUT-2053 migrations applied, the approved layout, words and order (MUT-2055; without them the job answers order-not-approved) and the privacy policy naming the mail. false (default) = nobody is mailed. Only Basel turns it on."
  type        = bool
  default     = false
}

variable "email_receipts" {
  description = "MUT-1080 (epic MUT-1067, ADR-390): sets EMAIL_RECEIPTS=true and mounts INBOUND_HMAC_SECRET (generated in email_receipts.tf): receipts@ files forwarded receipts for people the operator granted email_receipts (stage 1), and the daily upkeep job (POST /jobs/v1/receipt-email/maintenance, 00:10 Jerusalem) runs. Needs server_ocr_enabled (the inbound task rides its READ_QUEUE). false (default) = every /v1/receipt-email route answers 404 and POST /v1/email/inbound answers 503. Turn on only once Cloudflare's Worker, the Email Routing rule and the MX/SPF of the receipts domain (receipts@mtb3a.cloud, MUT-1257; never the apex domain's, which are Microsoft 365's) are live (docs/operations/before-release.md, MUT-1080)."
  type        = bool
  default     = false
}

variable "email_receipts_all_paid" {
  description = "MUT-1072: sets EMAIL_RECEIPTS_ALL_PAID=true: every paid plan gets receipts by email without the operator's grant (launch stage 3). Needs email_receipts. false (default) = only granted people."
  type        = bool
  default     = false
}

variable "email_receipts_auto_forward" {
  description = "MUT-1088: Gmail automatic forwards file as AUTO under EMAIL_RECEIPTS. true (default) leaves the API's own default (on); false sets EMAIL_RECEIPTS_AUTO_FORWARD=false, the kill switch."
  type        = bool
  default     = true
}

variable "identity_project_id" {
  description = "BAR-38 (ADR-711 R1): sets IDENTITY_PROJECT_ID: the Firebase project whose ID tokens POST /v1/auth/identity accepts (issuer and audience). Empty (default) = the two identity routes answer 404. Production: barmajiyat-identity."
  type        = string
  default     = ""
}

variable "signup_barmajiyat_only" {
  description = "MUT-2598/2599/2600: sets SIGNUP_BARMAJIYAT_ONLY=true: a new account is made only through Barmajiyat. POST /v1/signups answers 404, the phone's create codes are not mailed, and an invitation or a first setup link is redeemed with a Barmajiyat ID token. Accounts that already sign in are unchanged. false (default) = as before. Needs identity_project_id. Turn on only after the store build with the Barmajiyat signup is out."
  type        = bool
  default     = false
}

variable "barmajiyat_required" {
  description = "Sets BARMAJIYAT_REQUIRED=true: nobody uses MTB3A without a linked Barmajiyat account, people who already have an MTB3A account included (Basel, 2026-12-30). The portal and connected agents follow at once; phones only from barmajiyat_required_ios_from_build / _android_from_build. false (default) = nothing changes. Needs identity_project_id. Turn on only after every operator is linked and the checks in docs/operations/before-release.md pass."
  type        = bool
  default     = false
}

variable "barmajiyat_required_ios_from_build" {
  description = "Sets BARMAJIYAT_REQUIRED_IOS_FROM_BUILD: the first iPhone build that has the Barmajiyat screen; older builds keep working without it. Needs barmajiyat_required. Set with barmajiyat_required_android_from_build or not at all. null (default) = no phone is asked."
  type        = number
  default     = null

  validation {
    condition     = var.barmajiyat_required_ios_from_build == null || try(var.barmajiyat_required_ios_from_build >= 1 && floor(var.barmajiyat_required_ios_from_build) == var.barmajiyat_required_ios_from_build, false)
    error_message = "barmajiyat_required_ios_from_build must be a whole number of at least 1."
  }
}

variable "barmajiyat_required_android_from_build" {
  description = "Sets BARMAJIYAT_REQUIRED_ANDROID_FROM_BUILD: the first Android build that has the Barmajiyat screen; older builds keep working without it. Needs barmajiyat_required. Set with barmajiyat_required_ios_from_build or not at all. null (default) = no phone is asked."
  type        = number
  default     = null

  validation {
    condition     = var.barmajiyat_required_android_from_build == null || try(var.barmajiyat_required_android_from_build >= 1 && floor(var.barmajiyat_required_android_from_build) == var.barmajiyat_required_android_from_build, false)
    error_message = "barmajiyat_required_android_from_build must be a whole number of at least 1."
  }
}

variable "malafat_sign_in" {
  description = "MUT-595 (ADR-254 D1): sets MALAFAT_SIGN_IN=true: Sign in with Malafat (GET /v1/self-service says malafatSignIn: true; the portal and phone doors show). false (default) = its routes answer 404. Turn on only after Malafat lists this server's callback in MTB3A_SIGN_IN_REDIRECT_URIS and releases it (MAL-1539)."
  type        = bool
  default     = false
}

variable "malafat_delegation" {
  description = "MUT-593 (ADR-254 D10): sets MALAFAT_DELEGATION=true: Malafat acts as each person with a delegated token, Connected apps and the operator's per-firm switch answer. false (default) = delegated tokens answer 401 and those routes 404. Turn on only after Malafat publishes its JWKS (MAL-1541) and its client is registered (npm run oauth:client -- register); each firm still needs the operator's per-firm switch."
  type        = bool
  default     = false
}

variable "solo_trial_offer_since" {
  description = "MUT-731 (ADR-284, Basel Q7): accounts created at or after this RFC 3339 instant are offered the one-time 14-day Solo trial in web onboarding (SOLO_TRIAL_OFFER_SINCE). Empty (default) = the step is off, until Solo can be bought (MUT-702 Part B)."
  type        = string
  default     = ""
}

variable "agent_access_for_all" {
  description = "MUT-1158 (Basel, 2026-12-03): sets AGENT_ACCESS_FOR_ALL=true, so everyone can connect their own AI over MCP with no operator grant, each person with an off switch in Settings (off disconnects their agents). false (default) = only people the operator granted `agent_access` can. Holders of the grant stay connected either way."
  type        = bool
  default     = false
}

variable "invoicing_for_all" {
  description = "MUT-736 (ADR-282): sets INVOICING_FOR_ALL=true, so every business profile issues invoices with no operator grant and /v1/me names `invoicing` for everyone (shipped phone builds open issuing with no update). false (default) = the operator's per-person `invoicing` grant decides (the kill switch). Starter's Tax Authority rule does not depend on it."
  type        = bool
  default     = false
}

variable "malafat_firm_issuing" {
  description = "MUT-725 (ADR-513, epic MUT-713): sets MALAFAT_FIRM_ISSUING=true, so Partners and Bookkeepers of a firm Malafat syncs issue invoices, receipts and credit notes (portal, phone and, from MUT-1738, Malafat). false (default) = every issuing route answers 404 on a Malafat firm, as before. Turn on only after MUT-727 (portal) and MUT-728 (phone) ship."
  type        = bool
  default     = false
}

variable "malafat_money_rights" {
  description = "MUT-2856 (ADR-841): sets MALAFAT_MONEY_RIGHTS=true: a Partner gives each person of a Malafat firm See, Record or Manage on its money, through Malafat. Only on firms whose team the Team service owns. false (default) = nothing is stored or read and the roles decide, as before. Needs team_access, and Malafat's half (MAL-1904)."
  type        = bool
  default     = false
}

variable "uniform_file_registration_number" {
  description = "MUT-569 (ADR-272): UNIFORM_FILE_REGISTRATION_NUMBER, the 8-digit Instruction 36 registration certificate number in the uniform file (A000 1006). null (default) = the API's 00000000 until MUT-567 issues the certificate."
  type        = string
  default     = null
  validation {
    condition     = var.uniform_file_registration_number == null || can(regex("^[0-9]{8}$", var.uniform_file_registration_number))
    error_message = "uniform_file_registration_number is 8 digits."
  }
}

variable "software_house_vat_id" {
  description = "MUT-569 (ADR-272): SOFTWARE_HOUSE_VAT_ID, the registering software house's 9-digit company number in the uniform file (A000 1009). The owner is Narabnd Studio Ltd, 517108775 (MUT-700). null (default) = the API's placeholder."
  type        = string
  default     = null
  validation {
    condition     = var.software_house_vat_id == null || can(regex("^[0-9]{9}$", var.software_house_vat_id))
    error_message = "software_house_vat_id is a 9-digit company number."
  }
}

variable "software_house_name" {
  description = "MUT-569 (ADR-272): SOFTWARE_HOUSE_NAME, the software house's registered name in the uniform file (A000 1010, at most 20 characters), e.g. נאראבנד סטודיו בע\"מ (MUT-700). null (default) = the API's placeholder."
  type        = string
  default     = null
  validation {
    condition     = var.software_house_name == null || (length(var.software_house_name) >= 1 && length(var.software_house_name) <= 20)
    error_message = "software_house_name is 1 to 20 characters."
  }
}


variable "auth_log_archive" {
  description = "MUT-1212 (ADR-433): creates the auth-log archive bucket (auth_log.tf) that project-move.sh auth-log fills with the previous project's last 365 days of authentication events at the Tel Aviv move. true on the project the move lands in (production-il.tfvars.example); false (default) elsewhere."
  type        = bool
  default     = false
}

# MUT-1211 (ADR-433 decision 3, ADR-453): the weekly encrypted copy of the books in a second place in Israel, AWS S3
# il-central-1. The GCP side is here (israel_backup.tf); the AWS side is its own stack, server/infrastructure/israel-backup.
variable "israel_backup_enabled" {
  description = "MUT-1211: the weekly Cloud Run job that exports the database and the stored files, age-encrypted, to AWS S3 in il-central-1. false (default) creates nothing. On, it needs every israel_backup_* value below and alert_email (DEPLOYMENT.md §6j)."
  type        = bool
  default     = false
}

variable "israel_backup_image_tag" {
  description = "MUT-1211: tag of the mutaba3a-israel-backup image (server/israel-backup/Dockerfile) in this stack's registry. Built and pushed by the operator (DEPLOYMENT.md §6j), not by deploy.sh: the job doesn't follow the API's commits."
  type        = string
  default     = null
}

variable "israel_backup_age_recipients" {
  description = "MUT-1211: the age public keys (age1…) every object is encrypted to, at least two: Basel's offline key and the offline recovery key. Public keys only; the private keys are in no GCP or AWS resource (docs/operations/israel-backup-keys.md)."
  type        = list(string)
  default     = []
  validation {
    condition     = alltrue([for r in var.israel_backup_age_recipients : can(regex("^age1[02-9ac-hj-np-z]{58}$", r))])
    error_message = "israel_backup_age_recipients holds age X25519 public keys (age1 followed by 58 bech32 characters), never a private key."
  }
}

variable "israel_backup_aws_role_arn" {
  description = "MUT-1211: the AWS role the job assumes by web identity (the israel-backup stack's backup_role_arn output). It is also the audience of the job's Google ID token, which the role's trust policy checks."
  type        = string
  default     = ""
  validation {
    condition     = var.israel_backup_aws_role_arn == "" || can(regex("^arn:aws:iam::[0-9]{12}:role/[A-Za-z0-9+=,.@_-]+$", var.israel_backup_aws_role_arn))
    error_message = "israel_backup_aws_role_arn is an IAM role ARN, arn:aws:iam::<12-digit account>:role/<name>."
  }
}

variable "israel_backup_weekly_bucket" {
  description = "MUT-1211: the S3 bucket for the weekly exports (the israel-backup stack's weekly_bucket output)."
  type        = string
  default     = ""
}

variable "israel_backup_quarter_bucket" {
  description = "MUT-1211: the S3 bucket for the first-week-of-quarter exports, Object Lock compliance 7 years (the israel-backup stack's quarter_bucket output)."
  type        = string
  default     = ""
}

variable "welcome_mail_enabled" {
  description = "MUT-469 (ADR-527): sets WELCOME_MAIL=true: one welcome mail per account replaces \"your password is set\" and \"your account is ready\", with the store badges from config/store-links.json. false (default) = those two mails go as before. Turned on after the client checks (docs/operations/before-release.md, MUT-469); needs mailer = \"resend\"."
  type        = bool
  default     = false
}

variable "store_links_file" {
  description = "The store listings config, relative to this module (MUT-469). Tests point it at a fixture."
  type        = string
  default     = "../../../config/store-links.json"
}

variable "mthool_service_token_secret" {
  description = "MUT-1881 (ADR-547): the id of the EXISTING Secret Manager secret holding Mthool's service token (production: mthool-service-token, created by hand, not by Terraform). Set, it is read as data, the API's service account may access it, and it reaches Cloud Run as MTHOOL_SERVICE_TOKEN, opening /partner/v1/MTHOOL/*. Empty (default) = no token mounted, the Mthool door answers 503 PARTNER_SERVICE_NOT_CONFIGURED."
  type        = string
  default     = ""
}

variable "malafat_service_token_secret" {
  description = "MUT-1970 (ADR-557): the id of the EXISTING Secret Manager secret holding Malafat's service token (production: malafat-service-token, created by hand, not by Terraform). Set, it reaches Cloud Run as MALAFAT_SERVICE_TOKEN, opening /partner/v1/MALAFAT/* (the business identity feed). Empty (default) = no token mounted, the Malafat door answers 503 PARTNER_SERVICE_NOT_CONFIGURED."
  type        = string
  default     = ""
}

variable "sondok_service_token_secret" {
  description = "MUT-1750 (ADR-518): the id of the EXISTING Secret Manager secret holding Sondok's service token (production: sondok-service-token, created by hand, not by Terraform). Set, it reaches Cloud Run as SONDOK_SERVICE_TOKEN, opening /partner/v1/SONDOK/* once partner_apps is on. Empty (default) = no token mounted, that door answers 503 PARTNER_SERVICE_NOT_CONFIGURED."
  type        = string
  default     = ""
}

variable "docs_service_token_secret" {
  description = "MUT-1843 (ADR-755): the id of the EXISTING Secret Manager secret holding Makhzan's service token (production: docs-service-token, created by hand, not by Terraform). Set, it reaches Cloud Run as DOCS_SERVICE_TOKEN, opening GET /partner/v1/DOCS/entitlements once partner_apps is on. Empty (default) = no token mounted, that door answers 503 PARTNER_SERVICE_NOT_CONFIGURED."
  type        = string
  default     = ""
}

variable "makhzan_url" {
  description = "MUT-2398 (ADR-774): the address of Makhzan's API, https and without a path: the Cloud Run service's own (`terraform -chdir=infra output -raw api_url` in the Makhzan repo). Not https://makhzan.brmajiyat.com, which serves only the pages people open. With makhzan_key_secret and makhzan_webhook_secret_secret it sets MAKHZAN_URL and creates the every-minute job for POST /jobs/v1/makhzan/sweep: an accountant's office can ask its clients for documents. Empty (default) = its routes answer 404 and its webhook 503."
  type        = string
  default     = ""

  validation {
    condition     = var.makhzan_url == "" || can(regex("^https://[a-z0-9.-]+$", var.makhzan_url))
    error_message = "makhzan_url is an https origin with no path."
  }
}

variable "makhzan_key_secret" {
  description = "MUT-2398: the id of the EXISTING Secret Manager secret holding this server's whole key at Makhzan, `mtb3a.<secret>` (production: makhzan-key-for-mtb3a, copied by hand from makhzan-production). Only referenced here. Used only with makhzan_url."
  type        = string
  default     = ""
}

variable "makhzan_webhook_secret_secret" {
  description = "MUT-2398: the id of the EXISTING Secret Manager secret Makhzan signs its webhooks to POST /webhooks/makhzan with (production: makhzan-webhook-secret-for-mtb3a, copied by hand from makhzan-production). Only referenced here. Used only with makhzan_url."
  type        = string
  default     = ""
}

variable "passkey_service_url" {
  description = "BAR-77 (ADR-720, ADR-721): the passkey service's base URL (barmajiyat-platform/services/passkey on Cloud Run). With passkey_service_secret it sets PASSKEY_SERVICE_URL: /v1/me says `identity.passkeys` so the passkey offer never shows to an account that has one, and the sign-in doors read the service's kill switch. Empty (default) = neither: the offer is hidden for linked accounts and the door stays on. Needs identity_project_id to matter."
  type        = string
  default     = ""
}

variable "team_reconciler_enabled" {
  description = "BAR-78 (BAR-46, ADR-711 d3): sets TEAM_RECONCILER_ENABLED=true and creates the 5-minute Cloud Scheduler job that runs POST /jobs/v1/team-reconcile: the Team service's copy of every MIRROR business is brought to MTB3A's memberships. false (default) = the route answers 404 and no job exists. Needs team_service_url and team_service_secret. The scheduler_paused switch still applies."
  type        = bool
  default     = false
}

variable "team_brand" {
  description = "MUT-2862: sets TEAM_BRAND=true: the 5-minute job also sends each business's names per language and its logo to the Team service, and takes back what was removed. Never a personal profile's. false (default) = none is sent. Needs team_reconciler_enabled, and a live Team service of 0.33.0 or later with its logo storage."
  type        = bool
  default     = false
}

variable "team_names" {
  description = "MUT-2722: sets TEAM_NAMES=true: the 5-minute job and the first registration also send each business's name to the Team service, and again after a rename. Never a personal profile's. false (default) = no name is sent. Needs team_reconciler_enabled, and a live Team service of 0.21.0 or later."
  type        = bool
  default     = false
}

variable "team_service_url" {
  description = "BAR-78: the Team service's base URL (barmajiyat-platform/services/team on Cloud Run). Reaches the API only while one of team_reconciler_enabled, team_confirm, team_profile_list and team_access is on."
  type        = string
  default     = ""
}

variable "team_confirm" {
  description = "BAR-85 (BAR-46): sets TEAM_CONFIRM=true: a team change made in MTB3A is confirmed on the Barmajiyat page first (POST /v1/team/*), and a person can accept a team invitation. false (default) = those routes answer 404. Needs team_service_url, team_service_secret, identity_project_id and identity_return_url."
  type        = bool
  default     = false
}

variable "identity_return_url" {
  description = "BAR-85: sets IDENTITY_RETURN_URL: the portal's /identity/return address, exactly as the Barmajiyat page's allowlist has it. Used only with team_confirm. Empty (default) = not set."
  type        = string
  default     = ""
}

variable "team_profile_list" {
  description = "BAR-69: sets TEAM_PROFILE_LIST=true: /v1/me's profile list follows the Team service for a person linked to Identity. false (default) = the list is MTB3A's own. Needs team_service_url and team_service_secret."
  type        = bool
  default     = false
}

variable "team_access" {
  description = "MUT-1893: sets TEAM_ACCESS=true: a person the team removed from a business whose team is TEAM is refused on their next request, within one minute, on every kind of session. MIRROR and LEGACY businesses are not asked about. false (default) = MTB3A's own memberships decide alone. Needs team_reconciler_enabled (the job records which businesses are TEAM), team_service_url and team_service_secret."
  type        = bool
  default     = false
}

variable "business_setup" {
  description = "MUT-2505 (ADR-806): sets BUSINESS_SETUP=true: the shared business setup page (business.brmajiyat.com) and connected apps' Money reads. false (default) = every setup route answers 404. Needs setup_service_token_secret and identity_project_id."
  type        = bool
  default     = false
}

variable "setup_service_token_secret" {
  description = "MUT-2505: the id of the EXISTING Secret Manager secret holding the setup page's token (32+ characters; the page's server holds the same value). Created by hand, only referenced here. Mounted as SETUP_SERVICE_TOKEN while business_setup is on."
  type        = string
  default     = ""
}

variable "passkey_service_secret" {
  description = "BAR-77: the id of the EXISTING Secret Manager secret holding this server's key for the passkey service (the raw secret; the service holds its SHA-256 under the app name mtb3a). Created by hand, only referenced here. Empty (default) = no passkey service."
  type        = string
  default     = ""
}

variable "team_service_secret" {
  description = "BAR-78: the id of the EXISTING Secret Manager secret holding this server's key for the Team service (the raw secret; the service holds its SHA-256 under the app name mtb3a). Created by hand, only referenced here. Mounted as team_service_url is."
  type        = string
  default     = ""
}

variable "email_code_service_url" {
  description = "BAR-38: the email-code service's base URL (barmajiyat-platform/services/email-code on Cloud Run). With email_code_service_secret it sets EMAIL_CODE_URL. Empty (default) = the code door answers 404."
  type        = string
  default     = ""
}

variable "email_code_service_secret" {
  description = "BAR-38: the id of the EXISTING Secret Manager secret holding this server's key for the email-code service (the raw secret; the service holds its SHA-256 under the app name mtb3a). Created by hand, only referenced here. Empty (default) = no email-code service."
  type        = string
  default     = ""
}

variable "billing_engine_enabled" {
  description = "MUT-2571: sets BILLING_ENGINE=true and creates the 5-minute Cloud Scheduler job that runs POST /jobs/v1/billing-engine: this server is Barmajiyat's billing engine for barmajiyat-platform/services/billing. false (default) = /engine/v1/** and the job answer 404 and nobody's plan is read from it. Needs Stripe, identity_project_id, billing_service_url, billing_engine_token_secret and billing_events_secret. The scheduler_paused switch still applies."
  type        = bool
  default     = false
}

variable "billing_service_url" {
  description = "MUT-2571: the billing service's base URL (barmajiyat-platform/services/billing on Cloud Run), where the engine sends its signed events. Used only with billing_engine_enabled."
  type        = string
  default     = ""
}

variable "billing_engine_token_secret" {
  description = "MUT-2571: the id of the EXISTING Secret Manager secret holding the key the billing service calls the engine with (at least 32 characters). Created by hand, only referenced here. Used only with billing_engine_enabled."
  type        = string
  default     = ""
}

variable "billing_engine_operator_token_secret" {
  description = "MUT-2571: the id of the EXISTING Secret Manager secret holding the operator's key for the operator's own calls of /engine/v1: the list of who pays, moving a person's plan or grant, and setup fees (BAR-152, BAR-238). Empty (default) = those routes are closed. Used only with billing_engine_enabled."
  type        = string
  default     = ""
}

variable "billing_events_secret" {
  description = "MUT-2571: the id of the EXISTING Secret Manager secret the engine signs its events with; the billing service holds the same one. Created by hand, only referenced here. Used only with billing_engine_enabled."
  type        = string
  default     = ""
}
