# Mutaba3a hosted API — production in one region (a staging environment can be added later).
#
# Shape mirrors Malafat's infrastructure/terraform/modules/regional-stack:
# Cloud SQL + Cloud Run + Secret Manager + a dedicated service account.
# Terraform owns every resource including the running image tag. Everything
# that can run on the operator's machine does (ADR-026): scripts/deploy.sh
# builds the image with the local Docker daemon, pushes it, runs
# `prisma migrate deploy` through the Cloud SQL Auth Proxy, then applies this
# with -var image_tag. Nothing builds or migrates inside GCP.

locals {
  suffix          = var.environment == "production" ? "" : "-${var.environment}"
  key_environment = var.environment == "production" ? "live" : "test"

  service_name = "mutaba3a-api${local.suffix}"
  instance_id  = "mutaba3a-pg${local.suffix}"
  db_name      = "mutaba3a"

  db_user = "mutaba3a_api"

  registry  = "${var.region}-docker.pkg.dev/${var.project_id}/${var.artifact_repository}"
  api_image = "${local.registry}/mutaba3a-api:${var.image_tag}"

  # Operator-side migrations: Cloud SQL Auth Proxy listens here (scripts/deploy.sh).
  proxy_port = 5440

  # MUT-270: connections outside the API's pool — `prisma migrate deploy` and the operator's proxy session, plus
  # the few Cloud SQL keeps for its own superuser and maintenance.
  db_reserved_connections = 10

  # TD-190: daily backups kept, and deleted receipt files kept as long, so a database restored to
  # the oldest backup can still find every receipt's file. The privacy policy promises this number
  # (scripts/__tests__/legal-terms.test.ts reads it from here).
  db_retained_backups             = 14
  attachments_soft_delete_seconds = local.db_retained_backups * 24 * 60 * 60

  secret_database_url   = "mutaba3a-api-database-url${local.suffix}"
  secret_admin_token    = "mutaba3a-api-admin-token${local.suffix}"
  secret_session_pepper = "mutaba3a-api-session-pepper${local.suffix}"

  # MUT-360: the Stripe secrets get their values from Basel (`gcloud secrets versions add`, DEPLOYMENT.md §6e),
  # never from Terraform. The job token is generated here.
  secret_stripe_secret_key     = "mutaba3a-api-stripe-secret-key${local.suffix}"
  secret_stripe_webhook_secret = "mutaba3a-api-stripe-webhook-secret${local.suffix}"
  secret_job_token             = "mutaba3a-api-job-token${local.suffix}"
  # MUT-434: generated here, like the job token.
  secret_oauth_derive_key = "mutaba3a-api-oauth-derive-key${local.suffix}"
  oauth_cleanup_job       = "mutaba3a-oauth-cleanup${local.suffix}"
  # By name, so monitoring.tf's alert on its failed attempts never plans the job itself.
  stripe_reconcile_job = "mutaba3a-stripe-reconcile${local.suffix}"
  account_purge_job    = "mutaba3a-account-purge${local.suffix}"
  # MUT-865: by name too, for the alert on its failed attempts and its incomplete runs.
  trial_mail_job = "mutaba3a-trial-mail${local.suffix}"
  # MUT-735 (ADR-281 §12): the daily usage retention (events 13 months, counters 25, route statistics 90 days).
  usage_prune_job = "mutaba3a-usage-prune${local.suffix}"
  # MUT-1962 (ADR-554): the daily business identity drift count.
  business_identity_drift_job = "mutaba3a-business-identity-drift${local.suffix}"
  team_reconcile_job          = "mutaba3a-team-reconcile${local.suffix}"
  billing_engine_job          = "mutaba3a-billing-engine${local.suffix}"
  # MUT-767 (ADR-300): the daily sweep of accounts an accountant created that nobody claimed.
  accountant_unclaimed_sweep_job = "mutaba3a-accountant-unclaimed-sweep${local.suffix}"
  # MUT-580 (ADR-374): the daily expiry of partner referrals with no first payment after 90 days.
  partner_referral_sweep_job = "mutaba3a-partner-referral-sweep${local.suffix}"
  # MUT-782 (ADR-343): the daily VAT period reminders (clients and accountants).
  vat_period_sweep_job = "mutaba3a-vat-period-sweep${local.suffix}"
  # MUT-981 (epic MUT-977): accountant messages: due sends and waiting push/email, every minute.
  accountant_message_dispatch_job = "mutaba3a-accountant-message-dispatch${local.suffix}"
  # MUT-1232 (ADR-444): the nightly moment goals: a goal row for everyone who reached a moment's goal inside its window.
  moments_goals_job = "mutaba3a-moments-goals${local.suffix}"
  moments_learn_job = "mutaba3a-moments-learn${local.suffix}"
  # MUT-2052 (ADR-745): the daily check of whether a campaign mail led to its feature being used.
  mail_conversions_job = "mutaba3a-mail-conversions${local.suffix}"
  # MUT-2053 (ADR-745): the Sunday guide mail.
  weekly_guide_job = "mutaba3a-weekly-guide-send${local.suffix}"
  # MUT-1002 (ADR-385): the opt-in daily check-in, every 15 minutes.
  daily_checkin_sweep_job   = "mutaba3a-daily-checkin-sweep${local.suffix}"
  business_papers_sweep_job = "mutaba3a-business-papers-sweep${local.suffix}"
  # MUT-2322 (epic MUT-2321): the daily collections run (ends paid ones, resumes lapsed promises, auto start).
  collections_sweep_job = "mutaba3a-collections-sweep${local.suffix}"
  # MUT-2339: the daily collections push.
  collections_push_job = "mutaba3a-collections-push${local.suffix}"
  # MUT-1374 (ADR-476): the support desk's reply-clock sweep, every 10 minutes.
  support_sweep_job  = "mutaba3a-support-sweep${local.suffix}"
  support_weekly_job = "mutaba3a-support-weekly${local.suffix}"
  # MUT-419: the daily trial reminders need mail, Stripe (their Subscribe links) and the lapse gate (what they announce).
  trial_mail_enabled = var.mailer == "resend" && var.stripe_enabled && var.billing_gate_enabled
  # MUT-1104 (ADR-388): the daily pilot-end mails need mail, Stripe (the per-tester offer and the Subscribe step) and PILOT_END.
  pilot_end_mail_enabled = var.mailer == "resend" && var.stripe_enabled && var.pilot_end
  # MUT-1355 (ADR-469): the accountant-trial end notices need mail and ACCOUNTANT_TRIALS (their Subscribe step is the portal's).
  accountant_trial_mail_enabled = var.mailer == "resend" && var.accountant_trials
  # MUT-525: the launch-offer renewal notices need mail and Stripe; they announce a price, not the lapse gate.
  renewal_mail_enabled = var.mailer == "resend" && var.stripe_enabled
  # MUT-533: the hourly failed-card mails need mail and Stripe (its open invoices decide who is mailed).
  card_failed_mail_enabled = var.mailer == "resend" && var.stripe_enabled
  # MUT-534: the daily come-back mails need mail and Stripe, and the operator's go-ahead after a reviewed dry run.
  comeback_mail_enabled = var.mailer == "resend" && var.stripe_enabled && var.comeback_mail_enabled
  # MUT-535: the monthly summary needs mail and the operator's go-ahead; without Stripe it mails without the yearly line.
  monthly_summary_mail_enabled = var.mailer == "resend" && var.monthly_summary_mail_enabled
  # MUT-2053: the weekly guide needs mail and its switch.
  weekly_guide_mail_enabled = var.mailer == "resend" && var.weekly_guide_mail
  # MUT-571 AC3: the Tax Authority re-consent reminders need mail and the operator's go-ahead (the connection is configured).
  tax_authority_reminders_enabled = var.mailer == "resend" && var.tax_authority_reminders_enabled

  # MUT-111: empty (default) = no env vars below, feature off — matches
  # config.ts treating all four as absent. Set together in production.tfvars.
  app_association_env = var.apple_team_id == "" ? {} : {
    APPLE_TEAM_ID               = var.apple_team_id
    APPLE_BUNDLE_ID             = var.apple_bundle_id
    ANDROID_PACKAGE_NAME        = var.android_package_name
    ANDROID_SHA256_FINGERPRINTS = var.android_sha256_fingerprints
  }

  # MUT-293 / MUT-457: the phone's minimum and recommended builds, only those set. Nothing set = no env
  # var, so the gate stays off as before. The kill switch goes out only as "true": absent is off.
  min_build_env = merge(
    { for name, build in {
      IOS_MIN_BUILD             = var.ios_min_build
      ANDROID_MIN_BUILD         = var.android_min_build
      IOS_RECOMMENDED_BUILD     = var.ios_recommended_build
      ANDROID_RECOMMENDED_BUILD = var.android_recommended_build
    } : name => tostring(build) if build != null },
    var.min_build_check_disabled ? { MIN_BUILD_CHECK_DISABLED = "true" } : {},
    # MUT-551: the phone app's maintenance switch, guarded with the floors (release-guard.sh).
    var.maintenance_mode ? { MAINTENANCE_MODE = "true" } : {},
  )

  # MUT-558 (MUT-577/579): epic MUT-558's global kill switches, only those on. The API reads each as off when unset
  # (config.ts), so a switch turned off sends nothing. On, an owner still shares only once the operator grants that
  # person the accountant_access feature (features.ts); the Accountant plan stays dormant (accountants are free).
  accountant_env = merge(
    var.accountant_access_enabled ? { ACCOUNTANT_ACCESS = "true" } : {},
    var.share_links_enabled ? { SHARE_LINKS = "true" } : {},
    var.period_downloads_enabled ? { PERIOD_DOWNLOADS = "true" } : {},
    var.documents_zip_job ? { DOCUMENTS_ZIP_JOB = "true" } : {},
    var.accountant_plan_enabled ? { ACCOUNTANT_PLAN = "true" } : {},
    # MUT-1098 (ADR-387): co-owner invites.
    var.owner_invites_enabled ? { OWNER_INVITES = "true" } : {},
  )

  # MUT-569 (ADR-272): the uniform file's software fields (A000 1006/1009/1010), only those set. Unset, the API writes
  # its placeholders (zeros, "MTB3A"). The software house is the registering owner: Narabnd Studio Ltd (MUT-700).
  uniform_file_env = merge(
    var.uniform_file_registration_number == null ? {} : { UNIFORM_FILE_REGISTRATION_NUMBER = var.uniform_file_registration_number },
    var.software_house_vat_id == null ? {} : { SOFTWARE_HOUSE_VAT_ID = var.software_house_vat_id },
    var.software_house_name == null ? {} : { SOFTWARE_HOUSE_NAME = var.software_house_name },
  )

  # MUT-487 (R2): the new project keeps its jobs paused until the cutover; behind the forwarder the old ones would
  # reach the new service a second time, so they stay paused whatever scheduler_paused says.
  scheduler_paused = var.scheduler_paused || var.legacy_forwarder

  labels = {
    app         = "mutaba3a-api"
    environment = var.environment
    managed-by  = "terraform"
  }
}

# ============================================================================
# APIs
# ============================================================================

resource "google_project_service" "apis" {
  for_each = toset(concat([
    "run.googleapis.com",
    "sqladmin.googleapis.com",
    "secretmanager.googleapis.com",
    "artifactregistry.googleapis.com",
    "monitoring.googleapis.com",
    "storage.googleapis.com",
    "iamcredentials.googleapis.com",
    "cloudscheduler.googleapis.com",
    ],
    # MUT-441: the read queue, and the sidecar's locked network (receipt_ocr.tf).
    local.ocr_enabled ? ["cloudtasks.googleapis.com", "compute.googleapis.com"] : [],
    # MUT-1014: Claude on Vertex AI (receipt_ai.tf); MUT-1319: not for the anthropic provider.
    local.ai_on_vertex || local.support_drafts_on_vertex ? ["aiplatform.googleapis.com"] : [],
    # MUT-511: the budget (budget.tf) takes its quota from this project.
    var.billing_account_id == null ? [] : ["billingbudgets.googleapis.com"],
    # MUT-641: the issued-document signing key (signing.tf).
    var.issuing_signing_key ? ["cloudkms.googleapis.com"] : [],
  ))
  project            = var.project_id
  service            = each.key
  disable_on_destroy = false
}

# ============================================================================
# Artifact Registry (images are built and pushed from the operator's machine)
# ============================================================================

# MUT-347: tags are never pushed over (deploy.sh), because a rollback (make rollback-server) deploys a commit's
# existing image. The cleanup policy deletes whole releases older than 14 days and always keeps the 30 newest
# versions of each image: a release is 3 versions (an index and its 2 parts), so the last 10 can be rolled back to.
# Never delete by UNTAGGED: the parts of every tagged release are untagged. registry_cleanup_dry_run turns it on.
resource "google_artifact_registry_repository" "images" {
  project       = var.project_id
  location      = var.region
  repository_id = var.artifact_repository
  format        = "DOCKER"
  description   = "Mutaba3a API service image"
  labels        = local.labels

  cleanup_policy_dry_run = var.registry_cleanup_dry_run

  cleanup_policies {
    id     = "keep-30-newest"
    action = "KEEP"
    most_recent_versions {
      keep_count = 30
    }
  }

  cleanup_policies {
    id     = "delete-after-14-days"
    action = "DELETE"
    condition {
      tag_state  = "ANY"
      older_than = "1209600s"
    }
  }

  depends_on = [google_project_service.apis]
}

# ============================================================================
# Cloud SQL PostgreSQL 16
# ============================================================================

resource "random_password" "db" {
  length  = 32
  special = false
}

resource "google_sql_database_instance" "postgres" {
  project          = var.project_id
  name             = local.instance_id
  database_version = "POSTGRES_16"
  region           = var.region

  settings {
    tier              = var.db_tier
    availability_type = var.db_availability
    disk_autoresize   = true
    disk_size         = 10
    user_labels       = local.labels

    # Google refuses the delete too (console, gcloud), not only `terraform destroy`.
    deletion_protection_enabled = var.deletion_protection

    backup_configuration {
      enabled                        = var.db_backup_enabled
      point_in_time_recovery_enabled = var.db_backup_enabled
      start_time                     = "03:00"
      transaction_log_retention_days = 7
      # MUT-382 (B4): keep backups in the service's own region, as the privacy policy says; without it Cloud SQL picks a
      # multi-region. MUT-523: var.region, each project's own (config/gcp.json).
      location = var.region

      backup_retention_settings {
        retained_backups = local.db_retained_backups
      }
    }

    # No authorized networks: Cloud Run reaches the instance through the Cloud
    # SQL connector (unix socket) and the operator through the Cloud SQL Auth
    # Proxy; both authenticate with IAM, so the public IP is never open.
    ip_configuration {
      ipv4_enabled = true
      ssl_mode     = "ENCRYPTED_ONLY"
    }

    maintenance_window {
      day          = 7
      hour         = 3
      update_track = "stable"
    }

    # MUT-270: chosen, not inherited, so it stays above every client's pool (see the precondition on the
    # DATABASE_URL secret). Changing it restarts the instance.
    database_flags {
      name  = "max_connections"
      value = tostring(var.db_max_connections)
    }
  }

  deletion_protection = var.deletion_protection

  depends_on = [google_project_service.apis]
}

resource "google_sql_database" "mutaba3a" {
  project  = var.project_id
  name     = local.db_name
  instance = google_sql_database_instance.postgres.name
}

resource "google_sql_user" "api" {
  project  = var.project_id
  name     = local.db_user
  instance = google_sql_database_instance.postgres.name
  password = random_password.db.result
}

# ============================================================================
# Secret Manager (regional replication keeps the data in-region)
# ============================================================================

resource "google_secret_manager_secret" "database_url" {
  project   = var.project_id
  secret_id = local.secret_database_url
  labels    = local.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret_version" "database_url" {
  secret = google_secret_manager_secret.database_url.id
  # MUT-270: connection_limit sizes Prisma's pool per instance. Its default is derived from the CPU count it sees,
  # which in a container can be the host's; GET /v1/entries runs 4 queries per profile in parallel.
  secret_data = "postgresql://${local.db_user}:${random_password.db.result}@localhost/${local.db_name}?host=/cloudsql/${google_sql_database_instance.postgres.connection_name}&connection_limit=${var.db_pool_size}"

  lifecycle {
    # No create_before_destroy: Terraform would propagate it to the instance and the secret, whose fixed names would
    # then clash on any future replacement. A changed URL replaces this version destroy-first; INFRA.md covers the gap.
    precondition {
      # × 2: during a deploy the old and the new revision both hold a pool.
      condition     = 2 * var.db_pool_size * var.max_instances + local.db_reserved_connections <= var.db_max_connections
      error_message = "2 × db_pool_size × max_instances (old and new revisions overlap during a deploy) plus ${local.db_reserved_connections} reserved connections (migrations, the operator's proxy, Cloud SQL's own) must fit within db_max_connections."
    }
  }
}

resource "random_password" "admin_token" {
  length  = 48
  special = false
}

resource "google_secret_manager_secret" "admin_token" {
  project   = var.project_id
  secret_id = local.secret_admin_token
  labels    = local.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret_version" "admin_token" {
  secret      = google_secret_manager_secret.admin_token.id
  secret_data = random_password.admin_token.result
}

# HMAC key for hosted-portal session digests (MUT-38, ADR-037). Generated here,
# never a tfvars value. Rotating it (`-replace=random_password.session_pepper`,
# then redeploy) signs every portal user out at once.
resource "random_password" "session_pepper" {
  length  = 64
  special = false
}

resource "google_secret_manager_secret" "session_pepper" {
  project   = var.project_id
  secret_id = local.secret_session_pepper
  labels    = local.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret_version" "session_pepper" {
  secret      = google_secret_manager_secret.session_pepper.id
  secret_data = random_password.session_pepper.result
}

# MUT-360: Stripe's restricted key and webhook signing secret. Created without a version, whatever
# stripe_enabled says, so Basel can add the values before the flag mounts them (DEPLOYMENT.md §6e).
resource "google_secret_manager_secret" "stripe_secret_key" {
  project   = var.project_id
  secret_id = local.secret_stripe_secret_key
  labels    = local.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret" "stripe_webhook_secret" {
  project   = var.project_id
  secret_id = local.secret_stripe_webhook_secret
  labels    = local.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-360 (D2): the Cloud Scheduler job's credential for /jobs/*. It opens nothing else, and the admin
# token doesn't open /jobs/*. Generated here, never a tfvars value. Rotate with
# -replace=random_password.job_token, then redeploy: the job's header changes at once, the service on its next revision.
resource "random_password" "job_token" {
  length  = 64
  special = false
}

resource "google_secret_manager_secret" "job_token" {
  project   = var.project_id
  secret_id = local.secret_job_token
  labels    = local.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret_version" "job_token" {
  secret      = google_secret_manager_secret.job_token.id
  secret_data = random_password.job_token.result
}

# MUT-434 (D19): the key an MCP agent's renewed tokens are derived under, so a retried refresh gets the same pair.
# Generated here, never a tfvars value. Rotating it (-replace=random_password.oauth_derive_key) only breaks retries
# inside the 30-second window; rotating the session pepper is what signs agents out.
resource "random_password" "oauth_derive_key" {
  length  = 64
  special = false
}

resource "google_secret_manager_secret" "oauth_derive_key" {
  project   = var.project_id
  secret_id = local.secret_oauth_derive_key
  labels    = local.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret_version" "oauth_derive_key" {
  secret      = google_secret_manager_secret.oauth_derive_key.id
  secret_data = random_password.oauth_derive_key.result
}

# ============================================================================
# Service account and least-privilege IAM
# ============================================================================

resource "google_service_account" "api" {
  project      = var.project_id
  account_id   = "mutaba3a-api${local.suffix}"
  display_name = "Mutaba3a API (${var.environment})"
}

resource "google_project_iam_member" "api_sql_client" {
  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = "serviceAccount:${google_service_account.api.email}"
}

resource "google_secret_manager_secret_iam_member" "api_reads_database_url" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.database_url.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}

resource "google_secret_manager_secret_iam_member" "api_reads_admin_token" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.admin_token.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}

resource "google_secret_manager_secret_iam_member" "api_reads_session_pepper" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.session_pepper.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}

resource "google_secret_manager_secret_iam_member" "api_reads_stripe_secret_key" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.stripe_secret_key.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}

resource "google_secret_manager_secret_iam_member" "api_reads_stripe_webhook_secret" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.stripe_webhook_secret.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}

resource "google_secret_manager_secret_iam_member" "api_reads_job_token" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.job_token.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}

resource "google_secret_manager_secret_iam_member" "api_reads_oauth_derive_key" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.oauth_derive_key.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}

# ============================================================================
# Cloud Run service
# ============================================================================

resource "google_cloud_run_v2_service" "api" {
  project  = var.project_id
  name     = local.service_name
  location = var.region
  ingress  = var.api_ingress
  # MUT-487 (AM7): mtb3a-live is the live signal project-move.sh reads; Terraform owns it, so a release can't strip it.
  labels = merge(local.labels, { "mtb3a-live" = tostring(var.live_label) })

  template {
    # MUT-542 (WD-1): each revision a gated release makes carries its release-gate record id, which
    # `release-gate audit` and the post-deploy WD-1 check read back. Unset (every other apply) adds no label.
    labels = var.release_gate_run == null ? null : { "release-gate" = var.release_gate_run }

    # MUT-487 (D6, AM4): the legacy forwarder runs as its own account, which may read only the forwarder token.
    service_account = var.legacy_forwarder ? one(google_service_account.forwarder[*].email) : google_service_account.api.email

    scaling {
      min_instance_count = var.min_instances
      max_instance_count = var.max_instances
    }

    # MUT-314 (ADR-248, D13): a period's receipts zip (at most 500 MiB) streams in one request; 900 s fits it at about
    # 0.6 MB/s. Cloud Run's default is 300 s. Every other route answers in well under a second, so nothing else changes.
    timeout = "900s"

    # The API, unless this is the old project's forwarder (forwarder.tf).
    dynamic "containers" {
      for_each = var.legacy_forwarder ? [] : [local.api_image]
      content {
        image = containers.value

        # Cloud Run injects PORT=<container_port> itself and rejects a PORT env
        # entry ("reserved env names were provided: PORT"), so it is not set
        # below; config.PORT reads the injected value (default 8787 locally).
        ports {
          container_port = 8787
        }

        # MUT-1148: one inbound 25 MiB message needs ~300 MiB (spike §5); Cloud Run's default concurrency of 80 can put
        # two on an instance, which 512Mi could not hold.
        resources {
          limits = {
            cpu    = "1000m"
            memory = "1Gi"
          }
          cpu_idle = true
          # 2026-12-07: more CPU while the container starts (the heavier api image failed its first probe window).
          startup_cpu_boost = true
        }

        env {
          name  = "NODE_ENV"
          value = "production"
        }
        env {
          name  = "LOG_LEVEL"
          value = var.log_level
        }
        env {
          name  = "API_KEY_ENVIRONMENT"
          value = local.key_environment
        }
        env {
          name  = "RATE_LIMIT_PER_MINUTE"
          value = tostring(var.rate_limit_per_minute)
        }
        env {
          name  = "SERVICE_VERSION"
          value = var.image_tag
        }
        env {
          name  = "ATTACHMENTS_BUCKET"
          value = google_storage_bucket.attachments.name
        }
        env {
          name  = "ATTACHMENTS_URL_TTL_SECONDS"
          value = tostring(var.attachments_url_ttl_seconds)
        }
        # MUT-56: the malware scan, off until attachment_scan_enabled. With it on, the API refuses to start with a bucket and no scanner.
        env {
          name  = "ATTACHMENT_SCAN"
          value = var.attachment_scan_enabled ? "true" : "false"
        }
        env {
          name  = "SCANNER_URL"
          value = google_cloud_run_v2_service.scanner.uri
        }
        env {
          name  = "QUARANTINE_BUCKET"
          value = google_storage_bucket.quarantine.name
        }
        env {
          name  = "SCAN_TIMEOUT_MS"
          value = tostring(local.scan_timeout_ms)
        }
        env {
          name = "DATABASE_URL"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.database_url.secret_id
              version = "latest"
            }
          }
        }
        env {
          name = "MUTABA3A_ADMIN_TOKEN"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.admin_token.secret_id
              version = "latest"
            }
          }
        }
        env {
          name = "SESSION_TOKEN_PEPPER"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.session_pepper.secret_id
              version = "latest"
            }
          }
        }
        # MUT-360: always set, so /jobs/* answers the Scheduler job once stripe_enabled creates it.
        env {
          name = "MUTABA3A_JOB_TOKEN"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.job_token.secret_id
              version = "latest"
            }
          }
        }

        # MUT-710: seals two-step sign-in secrets; required on production (config.ts), generated in two_factor.tf.
        env {
          name = "TWO_FACTOR_SEAL_KEY"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.two_factor_seal_key.secret_id
              version = "latest"
            }
          }
        }

        # MUT-992: seals employees' ID numbers; required on production while PAYROLL is on (config.ts), generated in payroll.tf.
        env {
          name = "PAYROLL_PII_KEY"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.payroll_pii_key.secret_id
              version = "latest"
            }
          }
        }

        # MUT-1406: seals business profiles' ID numbers; required on production while CLIENT_IDENTITY is on (config.ts), generated in client_identity.tf.
        env {
          name = "PROFILE_PII_KEY"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.profile_pii_key.secret_id
              version = "latest"
            }
          }
        }

        # MUT-434: OAuth for MCP agents stays off (503) until oauth_enabled; the key always holds a version.
        dynamic "env" {
          for_each = var.oauth_enabled ? toset(["OAUTH_DERIVE_KEY"]) : toset([])
          content {
            name = env.value
            value_source {
              secret_key_ref {
                secret  = google_secret_manager_secret.oauth_derive_key.secret_id
                version = "latest"
              }
            }
          }
        }

        # MUT-360: Stripe stays off (routes answer 503) until stripe_enabled. The secrets must hold a version
        # by then, or the new revision fails to start.
        dynamic "env" {
          for_each = var.stripe_enabled ? {
            STRIPE_SECRET_KEY     = google_secret_manager_secret.stripe_secret_key.secret_id
            STRIPE_WEBHOOK_SECRET = google_secret_manager_secret.stripe_webhook_secret.secret_id
          } : {}
          content {
            name = env.key
            value_source {
              secret_key_ref {
                secret  = env.value
                version = "latest"
              }
            }
          }
        }

        # MUT-359: mail (email.tf). MAILER always; the sender, reply-to, cap and Resend secrets only with mailer = "resend".
        dynamic "env" {
          for_each = local.mail_env
          content {
            name  = env.key
            value = env.value
          }
        }
        dynamic "env" {
          for_each = local.mail_secret_env
          content {
            name = env.key
            value_source {
              secret_key_ref {
                secret  = env.value
                version = "latest"
              }
            }
          }
        }

        # MUT-148 (ADR-091): error reports, once sentry_enabled (sentry.tf).
        dynamic "env" {
          for_each = var.sentry_enabled ? [google_secret_manager_secret.sentry_dsn[0].secret_id] : []
          content {
            name = "SENTRY_DSN"
            value_source {
              secret_key_ref {
                secret  = env.value
                version = "latest"
              }
            }
          }
        }
        # MUT-1018: the server's receipt_ai_read event; the project key is public (phc_). Empty = nothing is sent.
        dynamic "env" {
          for_each = var.posthog_project_key != "" ? { POSTHOG_PROJECT_KEY = var.posthog_project_key } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        dynamic "env" {
          for_each = var.sentry_enabled ? { SENTRY_ENVIRONMENT = var.environment } : {}
          content {
            name  = env.key
            value = env.value
          }
        }

        # MUT-641 (ADR-265): issued-document PDFs are signed with the KMS key once its certificate is set (signing.tf).
        # Without it ISSUING_SIGNER stays unset, which the API reads as off in production (the PDF routes answer 503).
        dynamic "env" {
          for_each = local.issuing_signing_env
          content {
            name  = env.key
            value = env.value
          }
        }

        # MUT-361: the lapse gate is on unless billing_gate_enabled = false (the kill switch).
        dynamic "env" {
          for_each = var.billing_gate_enabled ? {} : { BILLING_GATE = "false" }
          content {
            name  = env.key
            value = env.value
          }
        }

        # MUT-535 (D12): the monthly summary's sends per run; 40 (the API's default) stays unset.
        dynamic "env" {
          for_each = var.monthly_summary_daily_sends == 40 ? {} : { MONTHLY_SUMMARY_DAILY_SENDS = tostring(var.monthly_summary_daily_sends) }
          content {
            name  = env.key
            value = env.value
          }
        }

        # MUT-533 (D3): the Smart Retries window the failed-card reminder is timed in; 14 (Stripe's default) stays unset.
        dynamic "env" {
          for_each = var.billing_retry_window_days == 14 ? {} : { BILLING_RETRY_WINDOW_DAYS = tostring(var.billing_retry_window_days) }
          content {
            name  = env.key
            value = env.value
          }
        }

        # MUT-389/659: the receipts library. Always set: the API defaults to on, so "false" must be said to turn it off.
        dynamic "env" {
          for_each = { RECEIPTS_LIBRARY = var.receipts_library_enabled ? "true" : "false" }
          content {
            name  = env.key
            value = env.value
          }
        }

        # MUT-441: the server reads receipts (receipt_ocr.tf); SERVER_OCR=false and nothing else until server_ocr_enabled.
        dynamic "env" {
          for_each = local.ocr_api_env
          content {
            name  = env.key
            value = env.value
          }
        }

        # MUT-791: bank statements (bank_statements.tf); BANK_STATEMENTS=false until bank_statements_enabled.
        dynamic "env" {
          for_each = local.statements_api_env
          content {
            name  = env.key
            value = env.value
          }
        }

        # MUT-507: the invoice inbox (income_invoices.tf); INVOICE_INBOX=false until invoice_inbox_enabled.
        dynamic "env" {
          for_each = local.invoice_inbox_api_env
          content {
            name  = env.key
            value = env.value
          }
        }

        # MUT-1014: the receipt AI fallback (receipt_ai.tf); RECEIPT_AI=false and nothing else until receipt_ai_enabled.
        dynamic "env" {
          for_each = local.ai_api_env
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1361: the AI fallback on statement rows (receipt_ai.tf); nothing until statement_ai_enabled.
        dynamic "env" {
          for_each = local.statement_ai_api_env
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-872 (ADR-550): the shared rate-limit store (upstash.tf). Both secrets must hold a version before the revision
        # deploys, or it fails to start (before-release.md); the server refuses to start without them on production.
        dynamic "env" {
          for_each = local.upstash_api_secret_env
          content {
            name = env.key
            value_source {
              secret_key_ref {
                secret  = env.value
                version = "latest"
              }
            }
          }
        }
        # MUT-1319: Anthropic's key, from Secret Manager, only while receipt AI is on with the anthropic provider. The secret
        # must hold a version by then, or the new revision fails to start (before-release.md).
        dynamic "env" {
          for_each = local.ai_api_secret_env
          content {
            name = env.key
            value_source {
              secret_key_ref {
                secret  = env.value
                version = "latest"
              }
            }
          }
        }

        # MUT-558: accountant access, share links, period downloads and the (dormant) Accountant plan.
        dynamic "env" {
          for_each = local.accountant_env
          content {
            name  = env.key
            value = env.value
          }
        }

        # MUT-569: the uniform file's software house and registration number (locals.uniform_file_env).
        dynamic "env" {
          for_each = local.uniform_file_env
          content {
            name  = env.key
            value = env.value
          }
        }

        # MUT-710 (ADR-274 D10): issuing needs two-step sign-in only once the screens that turn it on have shipped.
        dynamic "env" {
          for_each = var.two_factor_issuing_gate_enabled ? { TWO_FACTOR_ISSUING_GATE_ENABLED = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }

        # MUT-731 (ADR-284): the free Starter plan; off = today's read-only and locked states.
        dynamic "env" {
          for_each = var.starter_plan ? { STARTER_PLAN = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }

        # MUT-1102 (ADR-388): the pilot's end (7-day grace, stages, and the pilot-end series); off = today's straight drop.
        dynamic "env" {
          for_each = var.pilot_end ? { PILOT_END = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }

        # MUT-2812: a Malafat connection covers a business only while its Malafat grant runs; off = the connection covers it.
        dynamic "env" {
          for_each = var.malafat_pays ? { MALAFAT_PAYS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }

        # MUT-734 (ADR-291): the paid plans' business counts enforced; off = Starter's only.
        dynamic "env" {
          for_each = var.paid_business_caps ? { PAID_BUSINESS_CAPS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }

        # MUT-733 (ADR-293): Solo and Business monthly caps refuse after the one-time gift; off = counted, never refused.
        dynamic "env" {
          for_each = var.paid_hard_caps ? { PAID_HARD_CAPS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }

        # MUT-737 (ADR-289): open sign-up (every verified sign-up opens on Starter, no review); needs starter_plan.
        dynamic "env" {
          for_each = var.open_signup ? { OPEN_SIGNUP = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2318 (ADR-724): the email-first sign-in and the sign-up screen with its two boxes (the doors' emailFirstSignIn).
        dynamic "env" {
          for_each = var.email_first_sign_in ? { EMAIL_FIRST_SIGN_IN = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1044 (ADR-378): the phone's Create an account; needs self_signup_enabled and open_signup.
        dynamic "env" {
          for_each = var.device_signup ? { DEVICE_SIGNUP = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1045 (ADR-378 §9): the Turnstile check on the phone's create ask; needs device_signup (and mail, so the secret).
        dynamic "env" {
          for_each = var.device_signup_captcha ? { DEVICE_SIGNUP_CAPTCHA = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-980/981 (epic MUT-977): accountant message templates, preview, sending and the minute dispatch; off = those routes answer 404.
        dynamic "env" {
          for_each = var.accountant_messages ? { ACCOUNTANT_MESSAGES = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1711 (ADR-508): accountant-client conversations on the support thread model (needs accountant_messages); off = every thread route answers 404.
        dynamic "env" {
          for_each = var.accountant_threads ? { ACCOUNTANT_THREADS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1547 (ADR-512): accountant client records and ranges read by the accountant's office; off = by the accountant.
        dynamic "env" {
          for_each = var.accountant_office ? { ACCOUNTANT_OFFICE = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1725 (ADR-512 d5): an office with a writing grant records and amends in a client's books; off = read-only.
        dynamic "env" {
          for_each = var.accountant_write ? { ACCOUNTANT_WRITE = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2001 (ADR-626): accountant client requests and the desk's Invites list; off = every request route 404.
        dynamic "env" {
          for_each = var.accountant_requests ? { ACCOUNTANT_REQUESTS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2001 (Basel, 2026-12-15): an accepted request's note becomes the first message of the conversation; false turns it off.
        dynamic "env" {
          for_each = var.accountant_request_note_to_thread ? {} : { ACCOUNTANT_REQUEST_NOTE_TO_THREAD = "false" }
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1727 (ADR-512): an office bills its clients' fees and services on its own books; off = every client-fee route 404.
        dynamic "env" {
          for_each = var.client_fees ? { CLIENT_FEES = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-992 (ADR-395): payroll (employees and their documents); off = every payroll route answers 404.
        dynamic "env" {
          for_each = var.payroll ? { PAYROLL = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2431 (ADR-780): an HR app files months of hours to the accountant; off = 404. Needs payroll.
        dynamic "env" {
          for_each = var.payroll && var.payroll_hours ? { PAYROLL_HOURS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1589 (epic MUT-1584): the issued document's new page; off = /v1/me does not name document_actions.
        dynamic "env" {
          for_each = var.document_actions ? { DOCUMENT_ACTIONS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1435 (epic MUT-1400): send an issued document to a customer by email; off = the send route answers 404 and /v1/me does not name document_send.
        dynamic "env" {
          for_each = var.document_send ? { DOCUMENT_SEND = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1436 (epic MUT-1400): the SMS channel of that send (sms.tf); off = the SMS channel answers 404 and /v1/me does not name document_sms.
        dynamic "env" {
          for_each = local.sms_env
          content {
            name  = env.key
            value = env.value
          }
        }
        dynamic "env" {
          for_each = local.sms_secret_env
          content {
            name = env.key
            value_source {
              secret_key_ref {
                secret  = env.value
                version = "latest"
              }
            }
          }
        }
        # MUT-1489 (epic MUT-1402): To review, one list and one count over every intake source; off = /v1/review* answers 404 and /v1/me does not name review_inbox.
        dynamic "env" {
          for_each = var.review_inbox ? { REVIEW_INBOX = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1391 (epic MUT-432): what a person's own Claude sends for review; off = no send_for_review or list_reviews tool.
        dynamic "env" {
          for_each = var.agent_reviews ? { AGENT_REVIEWS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1422: R10's start day; unset = the rule is off.
        dynamic "env" {
          for_each = var.books_check && var.books_check_paid_with_since != null ? { BOOKS_CHECK_PAID_WITH_SINCE = var.books_check_paid_with_since } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1406 (ADR-474): a business profile's tax identity; off = its routes answer 404 and /v1/me says nothing of it.
        dynamic "env" {
          for_each = var.client_identity ? { CLIENT_IDENTITY = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1060/1064 (ADR-432): the books check, and the website's block for it; off = every books-check route answers 404.
        dynamic "env" {
          for_each = merge(
            var.books_check ? { BOOKS_CHECK = "true" } : {},
            var.books_check && var.books_check_public ? { BOOKS_CHECK_PUBLIC = "true" } : {},
          )
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-782 (ADR-343): VAT period reminders and "all receipts sent"; off = those routes and the daily job answer 404.
        dynamic "env" {
          for_each = var.vat_period_reminders ? { VAT_PERIOD_REMINDERS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1323: the detailed VAT report (PCN874) as a period download; off = never offered, the type refused.
        dynamic "env" {
          for_each = var.vat_detailed_report ? { VAT_DETAILED_REPORT = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-603 (epic MUT-601): the phone and portal reminders; off = period-status says flags.reminders false and the apps plan none.
        dynamic "env" {
          for_each = var.reminders ? { REMINDERS_ENABLED = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1002 (ADR-385): the opt-in daily check-in; off = the 15-minute sweep answers 404 and the apps don't offer it.
        dynamic "env" {
          for_each = var.daily_checkin ? { DAILY_CHECKIN_ENABLED = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1222 (moments.tf): the moments engine, learning and the product-news mail; each off = its routes and jobs do nothing.
        dynamic "env" {
          for_each = local.moments_env
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1232: the holdout's salt, generated once (moments.tf); never changes.
        env {
          name = "MOMENTS_HOLDOUT_SALT"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.moments_holdout_salt.secret_id
              version = "latest"
            }
          }
        }
        # MUT-1080 (ADR-390): receipts by email (email_receipts.tf); off = /v1/receipt-email answers 404, the webhook 503.
        dynamic "env" {
          for_each = local.email_receipts_env
          content {
            name  = env.key
            value = env.value
          }
        }
        dynamic "env" {
          # MUT-1297: invoice copies use the same intake and its secret.
          for_each = local.email_receipts_on || local.invoice_copies_on ? toset(["INBOUND_HMAC_SECRET"]) : toset([])
          content {
            name = env.value
            value_source {
              secret_key_ref {
                secret  = google_secret_manager_secret.inbound_hmac_secret.secret_id
                version = "latest"
              }
            }
          }
        }
        # MUT-780 (ADR-350): phone push through Firebase Cloud Messaging; unset = push is dark.
        dynamic "env" {
          for_each = var.fcm_project_id != "" ? { FCM_PROJECT_ID = var.fcm_project_id } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-764..767 (ADR-292): an approved accountant creates customers' accounts; off = those routes answer 404.
        dynamic "env" {
          for_each = var.accountant_provisioning ? { ACCOUNTANT_PROVISIONING = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1352 (ADR-469): an approved accountant gives the customer a free trial at set-up; off = a set-up with a trial is 422.
        dynamic "env" {
          for_each = var.accountant_trials ? { ACCOUNTANT_TRIALS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1563 (ADR-747): the accountant's questions about one record; off = every inquiry route is 404.
        dynamic "env" {
          for_each = var.document_inquiries ? { DOCUMENT_INQUIRIES = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1456 (ADR-475): projects replace expense groups for the clients; off = the group routes answer as before.
        dynamic "env" {
          for_each = var.projects_v2 ? { PROJECTS_V2 = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1606 (ADR-488): the business's details (transfer answer, printed account); off = those fields are refused and absent.
        dynamic "env" {
          for_each = var.business_details ? { BUSINESS_DETAILS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1962 (ADR-554): one business identity; off = nothing changes. On only after the MUT-1963 reconcile has run.
        dynamic "env" {
          for_each = var.one_business_identity ? { ONE_BUSINESS_IDENTITY = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1853 (ADR-541): tax details required; off = nothing changes. On only after the phone build with MUT-1857/1858 is live.
        dynamic "env" {
          for_each = var.tax_details_required ? { TAX_DETAILS_REQUIRED = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2305 (ADR-712): the S4 refusal of a receipt with no customer and no Skip; off = the bare request issues.
        dynamic "env" {
          for_each = var.customer_first_strict ? { CUSTOMER_FIRST_STRICT = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1322 (ADR-710): withholding tax controls and input; off = hidden in the clients, `withholding` input answers 422.
        dynamic "env" {
          for_each = var.withholding_tax ? { WITHHOLDING_TAX = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2035 (ADR-567): business profiles' state words; off = every profile keeps today's words.
        dynamic "env" {
          for_each = var.business_terms ? { BUSINESS_TERMS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2043 (ADR-630): the phone's business Home; off = the Home route is 404 and the apps keep today's bar.
        dynamic "env" {
          for_each = var.business_home ? { BUSINESS_HOME = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2151 (ADR-637): Issue document leads; off = the apps keep today's entry points. The type-suggestion route answers either way.
        dynamic "env" {
          for_each = var.issue_first ? { ISSUE_FIRST = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1988 (ADR-562): the phone's section tools; off = nothing changes. On with the phone build that has them.
        dynamic "env" {
          for_each = var.section_tools ? { SECTION_TOOLS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1443 (ADR-493): cheques; off = their routes answer 404 and the cheque field is refused.
        dynamic "env" {
          for_each = var.cheques ? { CHEQUES = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1975 (ADR-627): quotes; off = issuing or converting one is 422 FEATURE_OFF.
        dynamic "env" {
          for_each = var.quotes ? { QUOTES = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2152 (ADR-637): each document's next steps and linked documents; off = the fields are absent.
        dynamic "env" {
          for_each = var.document_flow ? { DOCUMENT_FLOW = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2143 (ADR-639): the delivery note; off = issuing one is 422 FEATURE_OFF and the rules hide it.
        dynamic "env" {
          for_each = var.delivery_notes ? { DELIVERY_NOTES = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2009 (epic MUT-2005): importing customers and suppliers from a CSV or Excel file: the /v1/contact-imports routes and `contact_import` in /v1/me features.
        dynamic "env" {
          for_each = var.contact_import ? { CONTACT_IMPORT = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2211 (epic MUT-2005): exporting a list as CSV or Excel: the /v1/list-exports routes and `list_export` in /v1/me features.
        dynamic "env" {
          for_each = var.list_export ? { LIST_EXPORT = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2017 (ADR-673): the iQR on newly issued documents; dark for the MUT-2005 ship (default false, per-person grant `issued_iqr`).
        dynamic "env" {
          for_each = var.issued_iqr ? { ISSUED_IQR = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2018 (epic MUT-2005): the iQR reader on received receipts; dark by default.
        dynamic "env" {
          for_each = var.iqr_reader ? { IQR_READER = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2175 (ADR-643): papers linked from outside MTB3A; off = the fields are absent and the routes answer 404.
        dynamic "env" {
          for_each = var.linked_papers ? { LINKED_PAPERS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2010: off = its routes answer 404.
        dynamic "env" {
          for_each = var.quote_accept ? { QUOTE_ACCEPT = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2012: business papers; off = its routes answer 404.
        dynamic "env" {
          for_each = var.business_papers ? { BUSINESS_PAPERS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2008: off = its routes answer 404.
        dynamic "env" {
          for_each = var.repeat_documents ? { REPEAT_DOCUMENTS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2136 (ADR-648): grouped categories and the categories review in the clients; off = today's picker.
        dynamic "env" {
          for_each = var.category_setup ? { CATEGORY_SETUP = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2007 (epic MUT-2005): saved_items
        dynamic "env" {
          for_each = var.saved_items ? { SAVED_ITEMS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2257 (epic MUT-2250): review_desk; off = only people with the `review_desk` grant (given with the reviewer role).
        dynamic "env" {
          for_each = var.review_desk ? { REVIEW_DESK = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1515 (epic MUT-1513, ADR-743): budget; off = only people with the `budget` grant.
        dynamic "env" {
          for_each = var.budget ? { BUDGET = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2540 (epic MUT-2445): the portal's sidebar; off = only people with the `portal_nav` grant.
        dynamic "env" {
          for_each = var.portal_nav ? { PORTAL_NAV = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2510 (epic MUT-2509, ADR-759): the phone's new navigation; on only with the phone build that has the whole epic.
        dynamic "env" {
          for_each = var.phone_nav ? { PHONE_NAV = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        dynamic "env" {
          for_each = var.client_answers ? { CLIENT_ANSWERS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        dynamic "env" {
          for_each = var.client_answers ? { CLIENT_ANSWERS_OFFICES = join(",", var.client_answers_offices) } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        dynamic "env" {
          for_each = var.approval_notices ? { APPROVAL_NOTICES = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2274 (epic MUT-2005): how_to_pay; off = only owners with the `how_to_pay` grant.
        dynamic "env" {
          for_each = var.how_to_pay ? { HOW_TO_PAY = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2322 (epic MUT-2321): collections. The API refuses to start with it on in production while a
        # country's pack has no approval recorded (reviewed.on, MUT-2326).
        dynamic "env" {
          for_each = var.collections ? { COLLECTIONS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2314 (epic MUT-2310, ADR-726): the phone's one current profile; on only with the phone build that has MUT-2313.
        dynamic "env" {
          for_each = var.one_profile ? { ONE_PROFILE = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2449 (epic MUT-2445, ADR-750): the built-in Personal is You; on only with the phone build that has MUT-2450.
        dynamic "env" {
          for_each = var.personal_you ? { PERSONAL_YOU = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2456 (epic MUT-2446, ADR-750): a person's goals; on only with the phone build that has MUT-2457 and MUT-2458.
        dynamic "env" {
          for_each = var.savings_goals ? { SAVINGS_GOALS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2622 (ADR-796): personal money in.
        dynamic "env" {
          for_each = var.money_in ? { MONEY_IN = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2419 (ADR-785): issuing under the core rules.
        dynamic "env" {
          for_each = var.core_invoicing ? { CORE_INVOICING = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2420 (ADR-785): the last day a business works without confirmed billing details.
        dynamic "env" {
          for_each = var.billing_details_due != "" ? { BILLING_DETAILS_DUE = var.billing_details_due } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2462 (epic MUT-2447, ADR-777): Your year.
        dynamic "env" {
          for_each = var.your_year ? { YOUR_YEAR = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2452 (epic MUT-2445, ADR-750): Pay yourself; on only with the phone build that has MUT-2453.
        dynamic "env" {
          for_each = var.own_withdrawals ? { OWN_WITHDRAWALS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2006 (epic MUT-2005): customer_reminders
        dynamic "env" {
          for_each = var.customer_reminders ? { CUSTOMER_REMINDERS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1164 (epic MUT-1162): the accounting-software export; off = its routes answer 404.
        dynamic "env" {
          for_each = var.accounting_export ? { ACCOUNTING_EXPORT = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1750 (ADR-518): apps behind the switch (Sondok) may be connected; off = 404 wherever one is named.
        dynamic "env" {
          for_each = var.partner_apps ? { PARTNER_APPS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1783 (ADR-519 d7): change notices to connected apps; off = nothing is registered or sent.
        dynamic "env" {
          for_each = var.partner_webhooks ? { PARTNER_WEBHOOKS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1751 (ADR-519): the suite's entitlements read; off = 404.
        dynamic "env" {
          for_each = var.entitlements_api ? { ENTITLEMENTS_API = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1176 (ADR-518): partner apps' paired devices; off = their routes answer 404 and no device token works.
        dynamic "env" {
          for_each = var.issuing_devices ? { ISSUING_DEVICES = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        dynamic "env" {
          for_each = length(var.issuing_device_origins) > 0 ? { ISSUING_DEVICE_ORIGINS = join(",", var.issuing_device_origins) } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1280 (epic MUT-1277): the general ledger; off = its routes answer 404 and no books open.
        dynamic "env" {
          for_each = merge(
            var.general_ledger ? { GENERAL_LEDGER = "true" } : {},
            var.general_ledger && var.general_ledger_accountant_open ? { GENERAL_LEDGER_ACCOUNTANT_OPEN = "true" } : {},
          )
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1800 (ADR-529): supplier credits; off = their routes answer 404.
        dynamic "env" {
          for_each = var.supplier_credits ? { SUPPLIER_CREDITS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1804 (ADR-636): Books check R18-R21 and findings on To review items; off = they find nothing.
        dynamic "env" {
          for_each = var.books_reconcile_enabled ? { BOOKS_RECONCILE_ENABLED = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1795 (ADR-635): the VAT at risk and Books check R17; off = the route answers 404 FEATURE_OFF.
        dynamic "env" {
          for_each = var.vat_at_risk_enabled ? { VAT_AT_RISK_ENABLED = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1662 (ADR-537): Won't be paid; on by default, WRITE_OFF=false turns its routes 404 and drops it from /v1/me.
        env {
          name  = "WRITE_OFF"
          value = var.write_off ? "true" : "false"
        }
        # MUT-1481 (ADR-534): several payment lines on one receipt; off = one line only (422 PAYMENT_LINES_OFF).
        dynamic "env" {
          for_each = var.payment_lines ? { PAYMENT_LINES = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1614 (epic MUT-1611): issued-document PDFs in the second look; off = the first look.
        dynamic "env" {
          for_each = var.document_look_v2 ? { DOCUMENT_LOOK_V2 = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2298 (epic MUT-2105): the page layout is editable; off = PUT /v1/business-brand refuses `pageLayout`.
        dynamic "env" {
          for_each = var.page_layout ? { PAGE_LAYOUT = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-469 (ADR-527): the welcome mail; off = "your password is set" and "your account is ready" go as before.
        dynamic "env" {
          for_each = var.welcome_mail_enabled ? { WELCOME_MAIL = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-469: the store listings the welcome's badges link to, from config/store-links.json (an unavailable one is left out).
        dynamic "env" {
          for_each = local.store_link_env
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1240 (ADR-470): the support desk's person-facing routes; off = they answer 404 (the operator's desk stays on).
        dynamic "env" {
          for_each = var.support_desk ? { SUPPORT_DESK_ENABLED = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1244 (ADR-471): AI drafts for staff (support_ai.tf); off = nothing set and the draft route answers 404.
        dynamic "env" {
          for_each = local.support_drafts_api_env
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1244: Anthropic's key for drafts when the receipt AI doesn't already mount it. The secret must hold a version.
        dynamic "env" {
          for_each = local.support_drafts_secret_env
          content {
            name = env.key
            value_source {
              secret_key_ref {
                secret  = env.value
                version = "latest"
              }
            }
          }
        }
        # MUT-580 (ADR-374): the accountant partner program; off = partner routes 404 and nothing is attributed.
        dynamic "env" {
          for_each = var.partner_program ? { PARTNER_PROGRAM = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # BAR-38 (ADR-711 R1): Sign in with Barmajiyat Identity; unset = its routes answer 404.
        dynamic "env" {
          for_each = var.identity_project_id != "" ? { IDENTITY_PROJECT_ID = var.identity_project_id } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2598: MTB3A's own signup closed; unset = as before.
        dynamic "env" {
          for_each = var.signup_barmajiyat_only ? { SIGNUP_BARMAJIYAT_ONLY = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # Basel, 2026-12-30: no MTB3A without a Barmajiyat account; unset = as before.
        dynamic "env" {
          for_each = merge(
            var.barmajiyat_required ? { BARMAJIYAT_REQUIRED = "true" } : {},
            var.barmajiyat_required_ios_from_build != null ? { BARMAJIYAT_REQUIRED_IOS_FROM_BUILD = tostring(var.barmajiyat_required_ios_from_build) } : {},
            var.barmajiyat_required_android_from_build != null ? { BARMAJIYAT_REQUIRED_ANDROID_FROM_BUILD = tostring(var.barmajiyat_required_android_from_build) } : {},
          )
          content {
            name  = env.key
            value = env.value
          }
        }
        # BAR-77: the passkey service (the offer's passkey count, the door's kill switch); unset = the offer is hidden for linked accounts and the door stays on.
        dynamic "env" {
          for_each = local.passkey_service_enabled ? { PASSKEY_SERVICE_URL = var.passkey_service_url } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # BAR-38: the email-code service (the code door, the second factor); unset = the code door answers 404.
        dynamic "env" {
          for_each = local.email_code_service_enabled ? { EMAIL_CODE_URL = var.email_code_service_url } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        dynamic "env" {
          for_each = local.email_code_service_enabled ? [var.email_code_service_secret] : []
          content {
            name = "EMAIL_CODE_SECRET"
            value_source {
              secret_key_ref {
                secret  = env.value
                version = "latest"
              }
            }
          }
        }
        # BAR-78 (BAR-46): the MIRROR reconciler job; off (default) = POST /jobs/v1/team-reconcile answers 404. The Team service URL
        # and this server's key in its list (a hand-made Secret Manager secret, team_service_secret) come with it or with any switch below
        # (team_reconciler.tf).
        dynamic "env" {
          for_each = var.team_reconciler_enabled ? merge({ TEAM_RECONCILER_ENABLED = "true", TEAM_SERVICE_URL = var.team_service_url }, var.team_names ? { TEAM_NAMES = "true" } : {}, var.team_brand ? { TEAM_BRAND = "true" } : {}) : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        dynamic "env" {
          for_each = local.team_service_used && !var.team_reconciler_enabled ? { TEAM_SERVICE_URL = var.team_service_url } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # BAR-85: team changes confirmed on the Barmajiyat page; off (default) = /v1/team/* answers 404.
        dynamic "env" {
          for_each = var.team_confirm ? { TEAM_CONFIRM = "true", IDENTITY_RETURN_URL = var.identity_return_url } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # BAR-69: /v1/me's profile list follows the Team service; off (default) = MTB3A's own list.
        dynamic "env" {
          for_each = var.team_profile_list ? { TEAM_PROFILE_LIST = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1893: refuse a person the team removed, on the request path; off (default) = MTB3A's own memberships decide alone.
        dynamic "env" {
          for_each = var.team_access ? { TEAM_ACCESS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2505 (ADR-806): the shared business setup page; off (default) = its routes answer 404 (business_setup.tf).
        dynamic "env" {
          for_each = var.business_setup ? { BUSINESS_SETUP = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        dynamic "env" {
          for_each = var.business_setup ? [var.setup_service_token_secret] : []
          content {
            name = "SETUP_SERVICE_TOKEN"
            value_source {
              secret_key_ref {
                secret  = env.value
                version = "latest"
              }
            }
          }
        }
        dynamic "env" {
          for_each = local.passkey_service_enabled ? [var.passkey_service_secret] : []
          content {
            name = "PASSKEY_SERVICE_SECRET"
            value_source {
              secret_key_ref {
                secret  = env.value
                version = "latest"
              }
            }
          }
        }
        dynamic "env" {
          for_each = local.team_service_used ? [var.team_service_secret] : []
          content {
            name = "TEAM_SERVICE_SECRET"
            value_source {
              secret_key_ref {
                secret  = env.value
                version = "latest"
              }
            }
          }
        }
        # MUT-2571: Barmajiyat's billing engine; off (default) = /engine/v1/** and its job answer 404 (billing_engine.tf).
        dynamic "env" {
          for_each = var.billing_engine_enabled ? { BILLING_ENGINE = "true", BILLING_SERVICE_URL = var.billing_service_url } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        dynamic "env" {
          for_each = local.billing_engine_secrets
          content {
            name = env.key
            value_source {
              secret_key_ref {
                secret  = env.value
                version = "latest"
              }
            }
          }
        }
        # MUT-595 (ADR-254 D1): Sign in with Malafat; off = its routes answer 404.
        dynamic "env" {
          for_each = var.malafat_sign_in ? { MALAFAT_SIGN_IN = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-593 (ADR-254 D10): Malafat acting as each person; off = delegated tokens are refused.
        dynamic "env" {
          for_each = var.malafat_delegation ? { MALAFAT_DELEGATION = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-702 Part B (ADR-288): Solo, Business and Firm on sale; off = only the legacy Freelancer Checkout.
        dynamic "env" {
          for_each = var.plan_checkout ? { PLAN_CHECKOUT = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # ADR-811: whether anybody can pay at all (plans, packs, the billing engine, the selling mails); off = nobody.
        dynamic "env" {
          for_each = var.payments_open ? { PAYMENTS_OPEN = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2421 (ADR-816): GBP, EGP, LBP and KWD; off = the server answers as it did before them.
        dynamic "env" {
          for_each = var.more_currencies ? { MORE_CURRENCIES = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-731 (Basel Q7): the one-time Solo trial in onboarding, for accounts created from this instant.
        dynamic "env" {
          for_each = var.solo_trial_offer_since != "" ? { SOLO_TRIAL_OFFER_SINCE = var.solo_trial_offer_since } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-740 (ADR-287 D4): the countries whose invoicing rules are live; unset = Israel only (the server's default).
        dynamic "env" {
          for_each = upper(replace(var.invoicing_jurisdictions, " ", "")) == "IL" ? {} : { INVOICING_JURISDICTIONS = upper(replace(var.invoicing_jurisdictions, " ", "")) }
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2740 (ADR-809): the countries whose tax we add to our own subscription prices; unset = none.
        dynamic "env" {
          for_each = var.billing_tax_jurisdictions != "" ? { BILLING_TAX_JURISDICTIONS = upper(replace(var.billing_tax_jurisdictions, " ", "")) } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-1158: connecting your own AI for everyone, each person with their own off switch; off = the operator's `agent_access` grant decides.
        dynamic "env" {
          for_each = var.agent_access_for_all ? { AGENT_ACCESS_FOR_ALL = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-736 (ADR-282): invoicing for every business profile; off = the operator grant decides (the kill switch).
        dynamic "env" {
          for_each = var.invoicing_for_all ? { INVOICING_FOR_ALL = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-725 (ADR-513): issuing on Malafat firms; off until MUT-727/728 ship (docs/operations/before-release.md).
        dynamic "env" {
          for_each = var.malafat_firm_issuing ? { MALAFAT_FIRM_ISSUING = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-2856 (ADR-841): See, Record and Manage on Malafat firms; off until Malafat's roles screen ships (docs/operations/before-release.md).
        dynamic "env" {
          for_each = var.malafat_money_rights ? { MALAFAT_MONEY_RIGHTS = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }

        # MUT-436 (review D3/D5): agents may add to the inbox only once the phone decodes 'mcp' (its minimum build raised).
        dynamic "env" {
          for_each = var.mcp_inbox_writes_enabled ? { MCP_INBOX_WRITES = "true" } : {}
          content {
            name  = env.key
            value = env.value
          }
        }

        # MUT-457: the phone floor (MUT-293), set in production.tfvars (DEPLOYMENT.md "Raise the minimum app build").
        dynamic "env" {
          for_each = local.min_build_env
          content {
            name  = env.key
            value = env.value
          }
        }

        dynamic "env" {
          for_each = local.app_association_env
          content {
            name  = env.key
            value = env.value
          }
        }

        # MUT-326: the custom domain's front door (domain.tf); empty while config/hosts.json names no domain.
        dynamic "env" {
          for_each = local.front_door_env
          content {
            name  = env.key
            value = env.value
          }
        }
        # MUT-487 (R5, D9): the forwarder's token, trusted only for the caller's IP. The new project generates it.
        dynamic "env" {
          for_each = var.legacy_stack ? [] : [google_secret_manager_secret.forwarder_token.secret_id]
          content {
            name = "FORWARDER_TOKEN"
            value_source {
              secret_key_ref {
                secret  = env.value
                version = "latest"
              }
            }
          }
        }
        # MUT-1881 (ADR-547): Mthool's service token for /partner/v1/MTHOOL/*; only when mthool_service_token_secret names the secret (partner_apps.tf).
        dynamic "env" {
          for_each = local.mthool_service_token_enabled ? [var.mthool_service_token_secret] : []
          content {
            name = "MTHOOL_SERVICE_TOKEN"
            value_source {
              secret_key_ref {
                secret  = env.value
                version = "latest"
              }
            }
          }
        }
        # MUT-1970 (ADR-557): Malafat's service token for /partner/v1/MALAFAT/*; only when malafat_service_token_secret names the secret (partner_apps.tf).
        dynamic "env" {
          for_each = local.malafat_service_token_enabled ? [var.malafat_service_token_secret] : []
          content {
            name = "MALAFAT_SERVICE_TOKEN"
            value_source {
              secret_key_ref {
                secret  = env.value
                version = "latest"
              }
            }
          }
        }
        # MUT-1750 (ADR-518): Sondok's service token for /partner/v1/SONDOK/*; only when sondok_service_token_secret names the secret (partner_apps.tf).
        dynamic "env" {
          for_each = local.sondok_service_token_enabled ? [var.sondok_service_token_secret] : []
          content {
            name = "SONDOK_SERVICE_TOKEN"
            value_source {
              secret_key_ref {
                secret  = env.value
                version = "latest"
              }
            }
          }
        }
        # MUT-2398 (ADR-774): this server's side of Makhzan: its address, our key there and the secret of its webhooks (makhzan.tf).
        dynamic "env" {
          for_each = local.makhzan_enabled ? { MAKHZAN_URL = var.makhzan_url } : {}
          content {
            name  = env.key
            value = env.value
          }
        }
        dynamic "env" {
          for_each = local.makhzan_secrets
          content {
            name = env.key
            value_source {
              secret_key_ref {
                secret  = env.value
                version = "latest"
              }
            }
          }
        }
        # MUT-1843 (ADR-755): Makhzan's service token for /partner/v1/DOCS/entitlements; only when docs_service_token_secret names the secret (partner_apps.tf).
        dynamic "env" {
          for_each = local.docs_service_token_enabled ? [var.docs_service_token_secret] : []
          content {
            name = "DOCS_SERVICE_TOKEN"
            value_source {
              secret_key_ref {
                secret  = env.value
                version = "latest"
              }
            }
          }
        }
        dynamic "env" {
          for_each = local.front_door_enabled ? [local.front_door_token_secret] : []
          content {
            name = "FRONT_DOOR_TOKEN"
            value_source {
              secret_key_ref {
                secret  = env.value
                version = "latest"
              }
            }
          }
        }

        startup_probe {
          http_get {
            path = "/health"
          }
          initial_delay_seconds = 2
          period_seconds        = 3
          # 2026-12-07: api 0.28.1 did not answer /health in the old 32 s window (10 x 3 s) and logged nothing; 40 x 3 s
          # gives a slow cold start of the heavier image (native thumbnail deps) room.
          failure_threshold = 40
        }

        liveness_probe {
          http_get {
            path = "/health"
          }
          period_seconds = 30
        }

        volume_mounts {
          name       = "cloudsql"
          mount_path = "/cloudsql"
        }
      }
    }

    # MUT-487 (D6, AM4, R5): the same image's forwarder entrypoint. No database, no secrets but its own token.
    dynamic "containers" {
      for_each = var.legacy_forwarder ? [local.api_image] : []
      content {
        image   = containers.value
        command = ["node"]
        args    = ["dist/forwarder.js"]

        ports {
          container_port = 8787
        }

        resources {
          limits = {
            cpu    = "1000m"
            memory = "256Mi"
          }
          cpu_idle = true
        }

        env {
          name  = "FORWARD_TO"
          value = coalesce(var.forward_to, "unset")
        }
        env {
          name = "FORWARDER_TOKEN"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.forwarder_token.secret_id
              version = "latest"
            }
          }
        }

        startup_probe {
          http_get {
            path = local.forwarder_health_path
          }
          initial_delay_seconds = 1
          period_seconds        = 3
          failure_threshold     = 10
        }
      }
    }

    dynamic "volumes" {
      for_each = var.legacy_forwarder ? [] : [google_sql_database_instance.postgres.connection_name]
      content {
        name = "cloudsql"
        cloud_sql_instance {
          instances = [volumes.value]
        }
      }
    }
  }

  # MUT-542 (WR-1): deploy before traffic. scripts/deploy.sh applies twice. First with serving_revision = the
  # revision that serves now: it keeps 100% and the new revision (LATEST) starts at 0% under the tag "candidate" (Cloud Run refuses a tag under 3 characters: the MUT-542 rehearsal got 400 for "rc"), whose
  # URL (output rc_url) the smoke and the release gate's rc phase check. Then without it: LATEST takes 100%. The
  # template is the same in both applies, so the second makes no new revision. Unset (first deploys, the legacy
  # forwarder, project-move.sh, a plain apply) is the one-step LATEST at 100% it always was.
  dynamic "traffic" {
    for_each = var.serving_revision == null ? [] : [var.serving_revision]
    content {
      type     = "TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION"
      revision = traffic.value
      percent  = 100
    }
  }
  traffic {
    type    = "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST"
    percent = var.serving_revision == null ? 100 : 0
    tag     = var.serving_revision == null ? null : "candidate"
  }

  lifecycle {
    ignore_changes = [client, client_version]

    precondition {
      # MUT-111: config.ts enforces this again at server boot; catching it
      # here surfaces the mistake at `terraform plan`, before a deploy. All
      # four "is empty" booleans must agree — either all set or all empty.
      condition = length(distinct([
        var.apple_team_id == "",
        var.apple_bundle_id == "",
        var.android_package_name == "",
        var.android_sha256_fingerprints == "",
      ])) == 1
      error_message = "apple_team_id, apple_bundle_id, android_package_name and android_sha256_fingerprints must all be set, or all left empty (MUT-111)."
    }

    precondition {
      # BAR-46: config.ts refuses these again at boot; here they fail the plan.
      condition     = !local.team_service_used || (var.team_service_url != "" && var.team_service_secret != "")
      error_message = "team_reconciler_enabled, team_confirm, team_profile_list and team_access need team_service_url and team_service_secret (BAR-46)."
    }

    precondition {
      condition     = !var.signup_barmajiyat_only || var.identity_project_id != ""
      error_message = "signup_barmajiyat_only needs identity_project_id, or nobody new could get in (MUT-2598)."
    }

    precondition {
      # MUT-2743: config.ts refuses this again at boot; here it fails the plan.
      condition     = var.billing_details_due == "" || var.core_invoicing
      error_message = "billing_details_due needs core_invoicing: without it a business past the day can't open the form that ends it (MUT-2743)."
    }

    precondition {
      # config.ts refuses these again at boot; here they fail the plan.
      condition     = !var.barmajiyat_required || var.identity_project_id != ""
      error_message = "barmajiyat_required needs identity_project_id, or everyone would be asked for an account nobody can link."
    }

    precondition {
      condition     = var.barmajiyat_required || (var.barmajiyat_required_ios_from_build == null && var.barmajiyat_required_android_from_build == null)
      error_message = "barmajiyat_required_ios_from_build and barmajiyat_required_android_from_build need barmajiyat_required."
    }

    precondition {
      condition     = (var.barmajiyat_required_ios_from_build == null) == (var.barmajiyat_required_android_from_build == null)
      error_message = "Set both barmajiyat_required_ios_from_build and barmajiyat_required_android_from_build or neither, or a phone that names the other platform is never asked."
    }

    precondition {
      condition     = !var.team_confirm || (var.identity_project_id != "" && var.identity_return_url != "")
      error_message = "team_confirm needs identity_project_id and identity_return_url (BAR-85)."
    }

    precondition {
      condition     = !var.team_names || var.team_reconciler_enabled
      error_message = "team_names needs team_reconciler_enabled: its job sends them (MUT-2722)."
    }

    precondition {
      condition     = !var.team_brand || var.team_reconciler_enabled
      error_message = "team_brand needs team_reconciler_enabled: its job sends them (MUT-2862)."
    }

    precondition {
      condition     = !var.business_setup || (var.setup_service_token_secret != "" && var.identity_project_id != "")
      error_message = "business_setup needs setup_service_token_secret and identity_project_id, or the page's calls are refused (MUT-2505)."
    }

    precondition {
      condition     = !var.team_access || var.team_reconciler_enabled
      error_message = "team_access needs team_reconciler_enabled: its job records which businesses the Team service owns (MUT-1893)."
    }
    precondition {
      condition     = !var.malafat_money_rights || var.team_access
      error_message = "malafat_money_rights needs team_access: somebody removed from the team must lose their right within a minute (MUT-2856)."
    }

    precondition {
      # MUT-359: config.ts refuses these again at boot; here they fail the plan, before a release.
      condition     = var.mailer != "resend" || (local.domain != null && var.mail_reply_to != null && var.mail_daily_cap != null)
      error_message = "mailer = \"resend\" needs a domain in config/hosts.json (the sender is no-reply@<domain>), mail_reply_to and mail_daily_cap (MUT-359, DEPLOYMENT.md §6f)."
    }

    precondition {
      # MUT-641: the certificate is for the KMS key; without the key there is nothing to sign with.
      condition     = var.issuing_signing_cert_chain == null || var.issuing_signing_key
      error_message = "issuing_signing_cert_chain needs issuing_signing_key = true: the certificate is for that KMS key (signing.tf)."
    }

    precondition {
      # MUT-558/565: the plan sells through Stripe; without it an accountant at the 4th client has no way to pay.
      condition     = !var.accountant_plan_enabled || var.stripe_enabled
      error_message = "accountant_plan_enabled needs stripe_enabled: the Accountant plan is sold through Stripe (MUT-565, pilot runbook §1.12)."
    }

    precondition {
      # MUT-366: the server refuses this again at boot; signup mails a link, so it needs mail on.
      condition     = !var.self_signup_enabled || var.mailer == "resend"
      error_message = "self_signup_enabled needs mailer = \"resend\": signup mails a link (MUT-366, DEPLOYMENT.md §6f)."
    }

    precondition {
      # MUT-457: the server only nudges a platform that has a floor (minimum-build.ts), and config.ts refuses a
      # recommended build below it. null checks short-circuit with try(), since required_version allows < 1.12.
      condition = alltrue([for p in [
        { min = var.ios_min_build, recommended = var.ios_recommended_build },
        { min = var.android_min_build, recommended = var.android_recommended_build },
      ] : p.recommended == null || try(p.min != null && p.recommended >= p.min, false)])
      error_message = "ios_recommended_build / android_recommended_build each need that platform's min build, and must be at least it: without a floor the server ignores them (MUT-457, DEPLOYMENT.md \"Raise the minimum app build\")."
    }

    precondition {
      # MUT-487 (D6): the forwarder exists only on an old project's stack, and needs the new service's https URL.
      # MUT-1212: the forwarder project (legacy_stack) or the project a move left (previous_stack).
      condition     = !var.legacy_forwarder || ((var.legacy_stack || var.previous_stack) && can(regex("^https://[^/]+$", coalesce(var.forward_to, "-"))))
      error_message = "legacy_forwarder needs legacy_stack = true (legacy.tfvars) or previous_stack = true (previous.tfvars), and forward_to = the new service's https://… origin, no path (MUT-487, MUT-1212, DEPLOYMENT.md §6d, §6i)."
    }

    precondition {
      # MUT-1212: one old role per stack: the forwarder project (legacy.tfvars) or the project a move left (previous.tfvars).
      condition     = !(var.legacy_stack && var.previous_stack)
      error_message = "legacy_stack and previous_stack are two different old projects: set at most one (MUT-1212, DEPLOYMENT.md §6i)."
    }

    precondition {
      # MUT-1080: config.ts refuses EMAIL_RECEIPTS with INBOUND_HMAC_SECRET on production without READ_QUEUE (and READ_QUEUE
      # needs API_ORIGIN and READ_INVOKER_SA): all three come from server_ocr_enabled (receipt_ocr.tf).
      condition     = !var.email_receipts || var.server_ocr_enabled
      error_message = "email_receipts needs server_ocr_enabled: inbound mail is filed by a Cloud Task on its READ_QUEUE (MUT-1073, MUT-1080)."
    }

    precondition {
      condition     = !var.email_receipts_all_paid || var.email_receipts
      error_message = "email_receipts_all_paid needs email_receipts (MUT-1072: stage 3 widens a switch that is on)."
    }

    precondition {
      condition     = !var.client_answers || length(var.client_answers_offices) > 0
      error_message = "client_answers needs client_answers_offices: the offices by organization id, or [\"all\"] (MUT-1851). With none named it would be on for nobody."
    }

    precondition {
      condition     = !local.makhzan_partial
      error_message = "Set makhzan_url, makhzan_key_secret and makhzan_webhook_secret_secret together, or none of them (makhzan.tf)."
    }
    precondition {
      # 2026-12-17 Mthool outage: a release must not drop a partner door's token (partner_apps.tf). Production only.
      condition     = !local.is_production_project || length(local.partner_tokens_missing) == 0
      error_message = "The production project needs ${join(" and ", local.partner_tokens_missing)} in its tfvars (production: \"mthool-service-token\" and \"malafat-service-token\"). Without it the service loses that partner's service token and the door answers 503 PARTNER_SERVICE_NOT_CONFIGURED (Mthool outage 2026-12-17)."
    }

    precondition {
      # MUT-1297: config.ts refuses INVOICE_COPIES without INVOICE_INBOX (copies become inbox items).
      condition     = !var.invoice_copies || (var.invoice_inbox_enabled && var.server_ocr_enabled)
      error_message = "invoice_copies needs invoice_inbox_enabled (and server_ocr_enabled): copies become invoice-inbox items (MUT-1297)."
    }
  }

  depends_on = [
    google_secret_manager_secret_version.database_url,
    google_secret_manager_secret_version.admin_token,
    google_secret_manager_secret_version.session_pepper,
    google_secret_manager_secret_version.job_token,
    google_secret_manager_secret_version.oauth_derive_key,
    google_secret_manager_secret_iam_member.api_reads_oauth_derive_key,
    google_secret_manager_secret_version.two_factor_seal_key,
    google_secret_manager_secret_iam_member.api_reads_two_factor_seal_key,
    google_secret_manager_secret_version.payroll_pii_key,
    google_secret_manager_secret_iam_member.api_reads_payroll_pii_key,
    google_secret_manager_secret_version.profile_pii_key,
    google_secret_manager_secret_iam_member.api_reads_profile_pii_key,
    google_secret_manager_secret_version.inbound_hmac_secret,
    google_secret_manager_secret_iam_member.api_reads_inbound_hmac_secret,
    google_secret_manager_secret_version.moments_holdout_salt,
    google_secret_manager_secret_iam_member.api_reads_moments_holdout_salt,
    google_secret_manager_secret_iam_member.api_reads_database_url,
    google_secret_manager_secret_iam_member.api_reads_admin_token,
    google_secret_manager_secret_iam_member.api_reads_session_pepper,
    google_secret_manager_secret_iam_member.api_reads_front_door_token,
    google_secret_manager_secret_iam_member.api_reads_mthool_service_token,
    google_secret_manager_secret_iam_member.api_reads_malafat_service_token,
    google_secret_manager_secret_iam_member.api_reads_sondok_service_token,
    google_secret_manager_secret_iam_member.api_reads_docs_service_token,
    google_secret_manager_secret_iam_member.api_reads_makhzan,
    google_secret_manager_secret_iam_member.api_reads_passkey_service_secret,
    google_secret_manager_secret_iam_member.api_reads_email_code_service_secret,
    google_secret_manager_secret_iam_member.api_reads_team_service_secret,
    google_secret_manager_secret_iam_member.api_reads_setup_service_token,
    google_secret_manager_secret_iam_member.api_reads_billing_engine,
    google_secret_manager_secret_iam_member.api_reads_job_token,
    google_secret_manager_secret_iam_member.api_reads_stripe_secret_key,
    google_secret_manager_secret_iam_member.api_reads_stripe_webhook_secret,
    google_secret_manager_secret_iam_member.api_reads_anthropic_api_key,
    google_secret_manager_secret_iam_member.api_reads_upstash,
    google_secret_manager_secret_version.sentry_dsn,
    google_secret_manager_secret_iam_member.api_reads_sentry_dsn,
    google_secret_manager_secret_iam_member.api_reads_resend_api_key,
    google_secret_manager_secret_iam_member.api_reads_resend_webhook_secret,
    google_secret_manager_secret_iam_member.api_reads_turnstile,
    google_secret_manager_secret_version.forwarder_token,
    google_secret_manager_secret_iam_member.api_reads_forwarder_token,
    google_secret_manager_secret_iam_member.forwarder_reads_token,
  ]
}

# Unauthenticated at the edge: every request is authenticated by the service
# itself (organization API key or operator admin token), never by Cloud Run IAM.
# MUT-487 (R3, D4): api_public = false while the new project is rehearsed: then only a caller with run.invoker
# (Basel, through `gcloud run services proxy`) reaches it. The cutover's open step sets it true.
resource "google_cloud_run_v2_service_iam_member" "public" {
  count = var.api_public ? 1 : 0

  project  = var.project_id
  name     = google_cloud_run_v2_service.api.name
  location = var.region
  role     = "roles/run.invoker"
  member   = "allUsers"
}

moved {
  from = google_cloud_run_v2_service_iam_member.public
  to   = google_cloud_run_v2_service_iam_member.public[0]
}

# Uptime checks and alerts: monitoring.tf (MUT-328).

# ============================================================================
# Nightly Stripe reconcile (MUT-360)
# ============================================================================

# The job token opens /jobs/* only: this route (MUT-360 D2) and, since MUT-419, the trial reminders below. Reconcile answers 200 with its error list, so the
# retries only follow a run that never completed: 502 RECONCILE_FAILED (Stripe couldn't be listed), 409
# RECONCILE_RUNNING (overlap), a timeout or a cold start that failed. 280 s stays under Cloud Run's 300 s
# request timeout; the server stops its own run at about 200 s and reports TIME_BUDGET. Failed attempts
# page: monitoring.tf (stripe alerts).
resource "google_cloud_scheduler_job" "stripe_reconcile" {
  count = var.stripe_enabled ? 1 : 0

  project          = var.project_id
  name             = local.stripe_reconcile_job
  region           = var.region
  description      = "Nightly Stripe reconcile: mirrors every subscription (MUT-360)."
  schedule         = "30 3 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  # MUT-487 (R2, D3): paused in the new project until the cutover, and on the old one once it forwards.
  paused = local.scheduler_paused

  retry_config {
    retry_count = 3
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/billing/stripe-reconcile"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-419 (ADR-184, D7/D8): the daily trial reminders (ending within 3 days, read-only, locking within 3 days). At
# 10:00 Jerusalem time, a waking hour. Only with mail on, Stripe on (every mail links to Subscribe) and the lapse gate
# on (the mails announce what it does). The run stops itself at about 200 s and answers 200 with `incomplete`; the
# next day continues. A second run the same day sends nothing new, so the retries are safe. The job token now also
# triggers customer mail: a leaked token can only re-run that idempotent mail (D15).
resource "google_cloud_scheduler_job" "trial_mail" {
  count = local.trial_mail_enabled ? 1 : 0

  project          = var.project_id
  name             = local.trial_mail_job
  region           = var.region
  description      = "Daily trial reminders (MUT-419)."
  schedule         = "0 10 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  # MUT-487 (R2, D3): paused in the new project until the cutover, and on the old one once it forwards.
  paused = local.scheduler_paused

  retry_config {
    retry_count = 3
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/billing/trial-mail"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-1104 (ADR-388, plan T9): the daily pilot-end mails (30, 14, 7 and 1 days before the end, the last day, and when the
# 7-day grace runs out). At 09:30 Jerusalem time, before the 10:00 jobs, so it takes its share of the daily mail cap first
# (its own budget and headroom, PILOT_END_MAIL_*). Only with mail, Stripe and PILOT_END on. Each stage is mailed once per
# person (pilot_end_notices), so retries and a missed day are safe; the run stops itself at about 200 s.
resource "google_cloud_scheduler_job" "pilot_end" {
  count = local.pilot_end_mail_enabled ? 1 : 0

  project          = var.project_id
  name             = "mutaba3a-pilot-end${local.suffix}"
  region           = var.region
  description      = "Daily pilot-end mails (MUT-1104)."
  schedule         = "30 9 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  # MUT-487 (R2, D3): paused in the new project until the cutover, and on the old one once it forwards.
  paused = local.scheduler_paused

  retry_config {
    retry_count = 3
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/billing/pilot-end"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-1355 (ADR-469): the daily end-of-trial notices for after-pilot trials accountants gave (3 to 1 days before the last
# day, and 1 to 3 days after it), mail and push. At 09:40 Jerusalem time, after the pilot-end run. Each stage once per
# trial grant (the mailer's send log), so retries and a missed day are safe; the run stops itself at about 200 s.
resource "google_cloud_scheduler_job" "accountant_trial_mail" {
  count = local.accountant_trial_mail_enabled ? 1 : 0

  project          = var.project_id
  name             = "mutaba3a-accountant-trial-mail${local.suffix}"
  region           = var.region
  description      = "Daily accountant-trial end notices (MUT-1355)."
  schedule         = "40 9 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 3
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/billing/accountant-trial-mail"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-525 (ADR-237, DD8): the daily launch-offer renewal notices, about 30 days before a campaign subscription's first
# renewal (its price rises to the list price). At 10:15 Jerusalem time, after the trial mails. Only with mail and
# Stripe on (Stripe's own subscription decides who is told and at what price). The run stops itself at about 200 s;
# the window is 30 days and each subscription's renewal is mailed once, so retries and a missed day are safe.
resource "google_cloud_scheduler_job" "renewal_mail" {
  count = local.renewal_mail_enabled ? 1 : 0

  project          = var.project_id
  name             = "mutaba3a-renewal-mail${local.suffix}"
  region           = var.region
  description      = "Daily launch-offer renewal notices (MUT-525)."
  schedule         = "15 10 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 3
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/billing/renewal-mail"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-533 (ADR-242, D1): the hourly failed-card mails, our own ar + en in place of Stripe's English one. At minute 7,
# so a first failure is mailed within the hour. Only with mail and Stripe on (its open invoices decide). The run stops
# itself at about 200 s; each stage of each failed invoice is mailed once, so retries and a missed hour are safe.
resource "google_cloud_scheduler_job" "card_failed_mail" {
  count = local.card_failed_mail_enabled ? 1 : 0

  project          = var.project_id
  name             = "mutaba3a-card-failed-mail${local.suffix}"
  region           = var.region
  description      = "Hourly failed-card mails (MUT-533)."
  schedule         = "7 * * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 3
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/billing/card-failed-mail"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-534 (ADR-243, D11): the daily come-back mails, 30 and 90 days after a paid plan ended. At 10:30 Jerusalem time,
# after the renewal notice. Only with mail and Stripe on, and once comeback_mail_enabled says the operator read a dry
# run (the first run after endedAt is filled would mail everyone in a window). Each stage is recorded once per person,
# ever, so retries and a missed day are safe.
resource "google_cloud_scheduler_job" "comeback_mail" {
  count = local.comeback_mail_enabled ? 1 : 0

  project          = var.project_id
  name             = "mutaba3a-comeback-mail${local.suffix}"
  region           = var.region
  description      = "Daily come-back mails (MUT-534)."
  schedule         = "30 10 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 3
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/billing/comeback-mail"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-535 (ADR-259, D12, D13): the monthly summary mails, on days 1-7 of each month at 14:00 Jerusalem (12:00 UTC, when
# the 1st has begun in every zone down to UTC-12). Each run sends at most monthly_summary_daily_sends and stops at the
# first mail the daily cap refuses; the next day continues, and each person is mailed once a month (the send log).
# Only with mail on and once monthly_summary_mail_enabled says the operator read a dry run. Retries are safe.
resource "google_cloud_scheduler_job" "monthly_summary_mail" {
  count = local.monthly_summary_mail_enabled ? 1 : 0

  project          = var.project_id
  name             = "mutaba3a-monthly-summary-mail${local.suffix}"
  region           = var.region
  description      = "Monthly summary mails, days 1-7 (MUT-535)."
  schedule         = "0 14 1-7 * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 3
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/billing/monthly-summary-mail"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-571 AC3: the Tax Authority re-consent reminders, daily at 09:00 Jerusalem. The owner of each connected profile is
# mailed once ten days before the 90-day consent ends and once when it has ended; each stage once per consent (the send
# log), so a retry or a second run sends nothing new. Only with mail on and once tax_authority_reminders_enabled says the
# Tax Authority connection is configured here and the operator read a dry run.
resource "google_cloud_scheduler_job" "tax_authority_reminders" {
  count = local.tax_authority_reminders_enabled ? 1 : 0

  project          = var.project_id
  name             = "mutaba3a-tax-authority-reminders${local.suffix}"
  region           = var.region
  description      = "Tax Authority re-consent reminders, daily (MUT-571)."
  schedule         = "0 9 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 3
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/issuing/tax-authority-reminders"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-333 (ADR-188, D11): the hourly hard delete of closed accounts whose 30 days of grace have run out. Always on:
# closing is a promise (the privacy policy's 30 days), so no switch turns it off. At minute 15, so a deletion lands
# within the hour of its deadline and the mailed day stays true. The run stops itself at about 200 s or 25 accounts
# and answers 200 with `incomplete`; the next hour continues. A retry re-runs it safely: a purged person is gone and
# a claimed one is resumed. A person Stripe fails for is retried next hour and alerts (monitoring.tf account_purge).
resource "google_cloud_scheduler_job" "account_purge" {
  project          = var.project_id
  name             = local.account_purge_job
  region           = var.region
  description      = "Hourly hard delete of closed accounts (MUT-333)."
  schedule         = "15 * * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  # MUT-487 (R2, D3): paused in the new project until the cutover, and on the old one once it forwards.
  paused = local.scheduler_paused

  retry_config {
    retry_count = 2
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/accounts/purge"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-735 (ADR-281 §12): the daily prune of the usage ledger: events older than this month and the 12 before it,
# counters older than 25 months, route statistics older than 90 days. Counts only; a retry or a second run deletes
# nothing new.
resource "google_cloud_scheduler_job" "usage_prune" {
  project          = var.project_id
  name             = local.usage_prune_job
  region           = var.region
  description      = "Daily usage retention (MUT-735)."
  schedule         = "40 3 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "120s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 2
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/usage/prune"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-1962 (ADR-554): the daily drift count, 03:50 Jerusalem: business profiles whose printed identity (issuer details)
# differs from Business details and the profile address. Read-only, counts only; a warning in the log when any differ.
# Created only while one_business_identity is on (the route answers 404 otherwise).
resource "google_cloud_scheduler_job" "business_identity_drift" {
  count            = var.one_business_identity ? 1 : 0
  project          = var.project_id
  name             = local.business_identity_drift_job
  region           = var.region
  description      = "Daily business identity drift count (MUT-1962)."
  schedule         = "50 3 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "120s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 2
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/business-identity/drift"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-1232 (ADR-444): the nightly moment goals, 04:10 Jerusalem (after the usage prune): for everyone shown a moment, or held
# out of it, in the last 90 days, one goal row when they reached its goal inside its window. Counts only; a retry or a
# second run writes nothing new. Needs no switch: the ledger fills from the legacy routes even with MOMENTS_ENGINE off.
resource "google_cloud_scheduler_job" "moments_goals" {
  project          = var.project_id
  name             = local.moments_goals_job
  region           = var.region
  description      = "Nightly moment goals (MUT-1232)."
  schedule         = "10 4 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "300s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 2
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/moments/goals"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-1230 (ADR-445): the nightly moments learning, 04:40 Jerusalem (after the goals job): each person's rhythm and moments
# budget multiplier from their own entries and ledger, 500 people a batch. The route does nothing while MOMENTS_LEARNING is
# off, so a scheduler that runs before MUT-1234's privacy text is approved changes nothing. A retry or a second run writes nothing new.
resource "google_cloud_scheduler_job" "moments_learn" {
  project          = var.project_id
  name             = local.moments_learn_job
  region           = var.region
  description      = "Nightly moments learning (MUT-1230)."
  schedule         = "40 4 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "900s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 1
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/moments/learn"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-2052 (ADR-745): campaign mail's conversions, daily at 06:00 Jerusalem: who used, within 7 days of a mail, the feature it
# teaches. Only with mail_link_tracking (off, nothing is recorded to check). A retry or a second run counts nothing twice.
resource "google_cloud_scheduler_job" "mail_conversions" {
  count = var.mail_link_tracking ? 1 : 0

  project          = var.project_id
  name             = local.mail_conversions_job
  region           = var.region
  description      = "Campaign mail conversions, daily (MUT-2052)."
  schedule         = "0 6 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 3
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/mail/conversions"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-2053 (ADR-745): the weekly guide mail, Sundays at 10:00 Jerusalem, and at 14:00 for whoever the first run did not reach
# (the day's mail cap, a failure). Once per person and week (the send log), so a retry or the second run mails nobody twice.
# Only with mail on and weekly_guide_mail.
resource "google_cloud_scheduler_job" "weekly_guide" {
  count = local.weekly_guide_mail_enabled ? 1 : 0

  project          = var.project_id
  name             = local.weekly_guide_job
  region           = var.region
  description      = "Weekly guide mail, Sundays (MUT-2053)."
  schedule         = "0 10,14 * * 0"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 3
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/weekly-guide/send"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-767 (ADR-300): the daily sweep of unclaimed accounts an accountant created, at 10:00 Jerusalem: the customer's
# reminders on days 3, 10, 30 and 53 (each sent once, the audit row), one digest per accountant a day, and on day 60
# an unpaid one is closed with its grace over, so the hourly account purge deletes it (paid ones are kept and flagged).
# Only with accountant_provisioning: while it is off the route answers 404. A retry or a second run sends nothing new.
resource "google_cloud_scheduler_job" "accountant_unclaimed_sweep" {
  count = var.accountant_provisioning ? 1 : 0

  project          = var.project_id
  name             = local.accountant_unclaimed_sweep_job
  region           = var.region
  description      = "Daily sweep of unclaimed accountant-created accounts (MUT-767)."
  schedule         = "0 10 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 2
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/accountants/unclaimed-sweep"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-580 (ADR-374): the daily partner referral sweep at 04:30 Jerusalem: referrals still SIGNED_UP 90 days on with
# no first payment become EXPIRED, in bounded batches. Only with partner_program: while it is off the route answers 404.
# A retry or a second run moves nothing more.
resource "google_cloud_scheduler_job" "partner_referral_sweep" {
  count = var.partner_program ? 1 : 0

  project          = var.project_id
  name             = local.partner_referral_sweep_job
  region           = var.region
  description      = "Daily expiry of partner referrals with no first payment after 90 days (MUT-580)."
  schedule         = "30 4 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 2
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/partners/referral-sweep"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-782 (ADR-343): the daily VAT period sweep at 08:00 Jerusalem: on the first day after a client's period ends, its
# owners are asked whether all receipts are sent and each accountant gets one digest; a follow-up goes 5 days later
# while the period is open. Each period is announced once (a unique row), so a retry or a second run sends nothing new.
# Only with vat_period_reminders: while it is off the route answers 404.
# MUT-981 (epic MUT-977): every minute, the scheduled accountant messages whose time has come are written for each
# client, and waiting push and email rows (quiet hours end at 08:30) are delivered. Claims are row-locked, so a retry
# or an overlapping run sends nothing twice. Only with accountant_messages: while it is off the route answers 404.
resource "google_cloud_scheduler_job" "accountant_message_dispatch" {
  count = var.accountant_messages ? 1 : 0

  project          = var.project_id
  name             = local.accountant_message_dispatch_job
  region           = var.region
  description      = "Accountant messages: due sends and waiting deliveries (MUT-981)."
  schedule         = "* * * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "55s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 0
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/accountant-messages/dispatch"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-1783 (ADR-519 d7): every minute, connected apps are told what changed: each connected profile's entitlements are read
# (so a trial that simply ended is noticed) and due notices are sent. Events are leased, so overlapping runs send one once.
# Only with partner_webhooks.
resource "google_cloud_scheduler_job" "partner_events_deliver" {
  count = var.partner_webhooks ? 1 : 0

  project          = var.project_id
  name             = "mutaba3a-partner-events-deliver${local.suffix}"
  region           = var.region
  description      = "Change notices to connected apps (MUT-1783)."
  schedule         = "* * * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "55s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 0
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/partner-events/deliver"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-1640 (ADR-742): the background queue; its first work is the general ledger's replay. MUT-2407: the ECB's daily rate.
resource "google_cloud_scheduler_job" "background_run" {
  count = var.general_ledger || var.documents_zip_job ? 1 : 0

  project          = var.project_id
  name             = "mutaba3a-background-run${local.suffix}"
  region           = var.region
  description      = "Works the background jobs (MUT-1640)."
  schedule         = "* * * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "300s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 0
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/background/run"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

resource "google_cloud_scheduler_job" "fx_rates_store" {
  count = var.general_ledger ? 1 : 0

  project          = var.project_id
  name             = "mutaba3a-fx-rates-store${local.suffix}"
  region           = var.region
  description      = "Keeps the daily exchange rates (MUT-2407)."
  schedule         = "15 6 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "120s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 2
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/fx-rates/store"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

resource "google_cloud_scheduler_job" "vat_period_sweep" {
  count = var.vat_period_reminders ? 1 : 0

  project          = var.project_id
  name             = local.vat_period_sweep_job
  region           = var.region
  description      = "Daily VAT period reminders (MUT-782)."
  schedule         = "0 8 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 2
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/vat-periods/sweep"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-2339: one push per person at 09:00 Israel time when reminders are due; a second run the same day sends nothing.
resource "google_cloud_scheduler_job" "collections_push" {
  count = var.collections ? 1 : 0

  project          = var.project_id
  name             = local.collections_push_job
  region           = var.region
  description      = "Daily collections push (MUT-2339)."
  schedule         = "0 9 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 2
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/collections/push"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-2322 (epic MUT-2321): the daily collections run at 07:00 Israel time: a sequence with nothing overdue ends, a
# lapsed promise resumes, and profiles that turned auto start on get theirs. Every write is at the version read, so a
# retry does nothing twice. No push, no mail. Only with collections.
resource "google_cloud_scheduler_job" "collections_sweep" {
  count = var.collections ? 1 : 0

  project          = var.project_id
  name             = local.collections_sweep_job
  region           = var.region
  description      = "Daily collections run (MUT-2322)."
  schedule         = "0 7 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 2
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/collections/sweep"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-1002 (ADR-385): the opt-in daily check-in, every 15 minutes: each person whose time fell in the last 15 minutes
# of their own zone gets one push and/or one mail, unless they logged an expense that day. One row per person, day and
# channel makes a retry or a second run send nothing twice; a late run never sends a missed slot. Only with daily_checkin.
resource "google_cloud_scheduler_job" "daily_checkin_sweep" {
  count = var.daily_checkin ? 1 : 0

  project          = var.project_id
  name             = local.daily_checkin_sweep_job
  region           = var.region
  description      = "Opt-in daily expense check-in (MUT-1002)."
  schedule         = "*/15 * * * *"
  time_zone        = "Etc/UTC"
  attempt_deadline = "180s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 1
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/daily-checkin/sweep"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-1374 (ADR-476): the support desk's reply-clock sweep, every 10 minutes: one mail and push to the thread's owner (or every
# operator) when a reply is close to its time and again when it is late, once each (nudged_at, late_nudged_at), and the purge of
# threads past retention. Only with support_desk; a retry or a second run changes nothing.
resource "google_cloud_scheduler_job" "support_sweep" {
  count = var.support_desk ? 1 : 0

  project          = var.project_id
  name             = local.support_sweep_job
  region           = var.region
  description      = "Support desk reply-clock nudges and retention purge (MUT-1374)."
  schedule         = "*/10 * * * *"
  time_zone        = "Etc/UTC"
  attempt_deadline = "180s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 1
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/support/sweep"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-1246 (ADR-478): Monday's support numbers, mailed to every operator at 08:00 Jerusalem time: last week against the week
# before. Only with support_desk. One mail per operator and week (the key holds the week's first day), so a retry changes nothing.
resource "google_cloud_scheduler_job" "support_weekly" {
  count = var.support_desk ? 1 : 0

  project          = var.project_id
  name             = local.support_weekly_job
  region           = var.region
  description      = "Monday support numbers mailed to the operators (MUT-1246)."
  schedule         = "0 8 * * 1"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "180s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 1
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/support/weekly"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-434: the nightly OAuth housekeeping — expired consent requests and codes, tokens of grants that ended a week ago,
# and registered clients that never got a grant after 30 days. Only with oauth_enabled. A retry re-runs it safely.
resource "google_cloud_scheduler_job" "oauth_cleanup" {
  count            = var.oauth_enabled ? 1 : 0
  project          = var.project_id
  name             = local.oauth_cleanup_job
  region           = var.region
  description      = "Nightly OAuth housekeeping for MCP agents (MUT-434)."
  schedule         = "40 3 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "120s"
  # MUT-487 (R2, D3): see stripe_reconcile.
  paused = local.scheduler_paused

  retry_config {
    retry_count = 2
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/oauth/cleanup"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# ============================================================================
# Attachments bucket (M6): private, uniform access, reached only through
# short-lived V4 signed URLs the API mints with its own service account.
# ============================================================================

resource "google_storage_bucket" "attachments" {
  project                     = var.project_id
  name                        = "${var.project_id}-mutaba3a-attachments${local.suffix}"
  location                    = var.region
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = false
  labels                      = local.labels

  versioning {
    enabled = false
  }

  # TD-190: deleting a receipt deletes its object, and the database backups don't hold files.
  # Deleted objects stay restorable as long as the oldest backup (14 days), so a restored receipt
  # row can still find its file (pilot runbook §4.4). Soft-deleted bytes bill at STANDARD rates.
  soft_delete_policy {
    retention_duration_seconds = local.attachments_soft_delete_seconds
  }

  # The portal PUTs a receipt's bytes from the browser to a signed URL here (receiptUpload.ts), a different
  # origin, so the bucket must answer the CORS preflight for the portal's origins and the signed headers.
  # Downloads open as images and frames, which need no CORS.
  dynamic "cors" {
    for_each = length(local.portal_origins) > 0 ? [local.portal_origins] : []
    content {
      origin          = cors.value
      method          = ["PUT"]
      response_header = ["Content-Type", "x-goog-content-length-range"]
      max_age_seconds = 3600
    }
  }

  lifecycle_rule {
    action {
      type = "AbortIncompleteMultipartUpload"
    }
    condition {
      age = 1
    }
  }

  # MUT-2211 (ADR-672): a list export's file lives from its POST to its one read (two minutes); one never read goes after a day.
  lifecycle_rule {
    action {
      type = "Delete"
    }
    condition {
      age            = 1
      matches_prefix = ["list-exports/"]
    }
  }

  # MUT-1640 (ADR-742): a documents zip built in the background, and the copies made for it, go after a day.
  lifecycle_rule {
    action {
      type = "Delete"
    }
    condition {
      age            = 1
      matches_prefix = ["zip-exports/"]
    }
  }
}

# Read/write/delete objects in the bucket, nothing else in the project.
resource "google_storage_bucket_iam_member" "api_objects" {
  bucket = google_storage_bucket.attachments.name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${google_service_account.api.email}"
}

# V4 signed URLs without a key file: the service account signs through IAM signBlob on itself.
resource "google_service_account_iam_member" "api_signs_as_itself" {
  service_account_id = google_service_account.api.name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = "serviceAccount:${google_service_account.api.email}"
}

# MUT-2012 (ADR-656): business papers, daily at 07:00 UTC (outside quiet hours in Israel): the expiry reminders (30 and
# 7 days before, and on lapse; each once per paper and expiry) and the removal of versions older than 30 days. Only with
# business_papers; a retry or a second run sends nothing twice. Epic MUT-2005: always scheduled, since the operator's
# `business_papers` grant opens papers to one owner while the flag is off; the job reminds only where the flag or the
# owner's grant says so.
resource "google_cloud_scheduler_job" "business_papers_sweep" {
  count = 1

  project          = var.project_id
  name             = local.business_papers_sweep_job
  region           = var.region
  description      = "Business paper expiry reminders and old-version removal (MUT-2012)."
  schedule         = "0 7 * * *"
  time_zone        = "Etc/UTC"
  attempt_deadline = "180s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 1
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/business-papers/sweep"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}
