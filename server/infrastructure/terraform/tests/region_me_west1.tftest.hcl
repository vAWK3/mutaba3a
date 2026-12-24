# MUT-1119 (ADR-433, option A): the production stack in Tel Aviv, mtb3a-production-il in me-west1. With
# production-il.tfvars.example's values (infra-region.test.ts keeps the two in step) and every switch that adds a
# located resource turned on, every location in the plan is me-west1. Receipt AI runs on Anthropic's own API by default
# (MUT-1319, ADR-464); only on receipt_ai_provider = "vertex" is Vertex's `eu` endpoint an exception (ADR-433 decision 4),
# which stores nothing; the stack configures no Vertex
# request-response logging (infra-region.test.ts asserts no google_vertex_ai_* resource exists in any .tf). Only
# plans, so nothing here needs credentials or a project. Providers are mocked:
#   terraform init -backend=false && terraform test

mock_provider "google" {
  mock_resource "google_service_account" {
    defaults = {
      name  = "projects/mtb3a-production-il/serviceAccounts/mutaba3a-api@mtb3a-production-il.iam.gserviceaccount.com"
      email = "mutaba3a-api@mtb3a-production-il.iam.gserviceaccount.com"
    }
  }
  mock_resource "google_cloud_run_v2_service" {
    defaults = {
      uri = "https://mutaba3a-api-test-zf.a.run.example"
    }
  }
  mock_resource "google_kms_key_ring" {
    defaults = {
      id = "projects/mtb3a-production-il/locations/me-west1/keyRings/mutaba3a-issuing"
    }
  }
  mock_resource "google_kms_crypto_key" {
    defaults = {
      id = "projects/mtb3a-production-il/locations/me-west1/keyRings/mutaba3a-issuing/cryptoKeys/issued-documents"
    }
  }
  mock_data "google_project" {
    defaults = {
      number = "123456789012"
    }
  }
}
# MUT-523: the budget's own provider.
mock_provider "google" {
  alias = "billing"
}
mock_provider "random" {}
# sentry_enabled reads the Sentry stack's state; never the real bucket.
override_data {
  target = data.terraform_remote_state.sentry[0]
  values = {
    outputs = {
      dsn = { api = "https://publickey@o4501.ingest.de.sentry.io/4502" }
    }
  }
}

# production-il.tfvars.example, line for line where it sets a value.
variables {
  project_id          = "mtb3a-production-il"
  region              = "me-west1"
  environment         = "production"
  image_tag           = "test"
  db_tier             = "db-f1-micro"
  db_availability     = "ZONAL"
  db_backup_enabled   = true
  deletion_protection = true
  min_instances       = 0
  db_pool_size        = 5
  db_max_connections  = 25
  billing_account_id  = "01E433-999491-75ECBD"
  budget_amount       = 25
  budget_currency     = "GBP"
  scheduler_paused    = true
  api_public          = false
  live_label          = false
  sentry_state_bucket = "mtb3a-production-il-terraform-state"
  issuing_signing_key = true
  auth_log_archive    = true
  hosts_file          = "../../../config/fixtures/hosts.placeholder.json"
}

# Every switch that adds a located resource (a job, a secret, a queue, a service), so the plan holds all of them.
run "every_location_is_me_west1" {
  command = plan

  variables {
    stripe_enabled                  = true
    oauth_enabled                   = true
    sentry_enabled                  = true
    mailer                          = "resend"
    mail_reply_to                   = "support@example.com"
    mail_daily_cap                  = 90
    billing_gate_enabled            = true
    pilot_end                       = true
    comeback_mail_enabled           = true
    monthly_summary_mail_enabled    = true
    mail_link_tracking              = true
    weekly_guide_mail               = true
    tax_authority_reminders_enabled = true
    server_ocr_enabled              = true
    receipt_ai_enabled              = true
    bank_statements_enabled         = true
    email_receipts                  = true
    payroll                         = true
    client_identity                 = true
    accountant_provisioning         = true
    partner_program                 = true
    accountant_messages             = true
    vat_period_reminders            = true
    daily_checkin                   = true
    alert_email                     = "ops@example.com"
    # MUT-1211: the weekly Israeli backup job (its S3 side is il-central-1, in its own stack).
    israel_backup_enabled        = true
    israel_backup_image_tag      = "test"
    israel_backup_age_recipients = ["age1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq", "age1zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz"]
    israel_backup_aws_role_arn   = "arn:aws:iam::123456789012:role/mtb3a-israel-backup-writer"
    israel_backup_weekly_bucket  = "mtb3a-il-backup-weekly-123456789012"
    israel_backup_quarter_bucket = "mtb3a-il-backup-quarter-123456789012"
  }

  # The database and its backups (§25(ו): the backups are in Israel too).
  assert {
    condition = (
      google_sql_database_instance.postgres.region == "me-west1"
      && google_sql_database_instance.postgres.settings[0].backup_configuration[0].location == "me-west1"
      && google_sql_database_instance.postgres.settings[0].tier == "db-f1-micro"
      && google_sql_database_instance.postgres.settings[0].availability_type == "ZONAL"
    )
    error_message = "The database and its backups are in me-west1, db-f1-micro ZONAL (ADR-233)."
  }

  # Stored files: receipts and documents, the scanner's quarantine and its signature mirror.
  assert {
    condition = alltrue([
      for b in [google_storage_bucket.attachments, google_storage_bucket.quarantine, google_storage_bucket.clamav_mirror] :
      upper(b.location) == "ME-WEST1"
    ])
    error_message = "Every bucket is regional in me-west1 (no Israeli dual-region exists)."
  }

  # Every secret's one replica.
  assert {
    condition = alltrue([
      for s in concat(
        [
          google_secret_manager_secret.database_url,
          google_secret_manager_secret.admin_token,
          google_secret_manager_secret.session_pepper,
          google_secret_manager_secret.stripe_secret_key,
          google_secret_manager_secret.stripe_webhook_secret,
          google_secret_manager_secret.job_token,
          google_secret_manager_secret.oauth_derive_key,
          google_secret_manager_secret.resend_api_key,
          google_secret_manager_secret.resend_webhook_secret,
          google_secret_manager_secret.turnstile,
          google_secret_manager_secret.forwarder_token,
          google_secret_manager_secret.inbound_hmac_secret,
          google_secret_manager_secret.payroll_pii_key,
          google_secret_manager_secret.profile_pii_key,
          google_secret_manager_secret.two_factor_seal_key,
        ],
        google_secret_manager_secret.sentry_dsn,
      ) : length(s.replication[0].user_managed[0].replicas) == 1 && one(s.replication[0].user_managed[0].replicas[*].location) == "me-west1"
    ])
    error_message = "Every secret has exactly one replica, in me-west1."
  }

  # Every Scheduler job.
  assert {
    condition = alltrue([
      for j in concat(
        [
          google_cloud_scheduler_job.account_purge,
          google_cloud_scheduler_job.usage_prune,
          google_cloud_scheduler_job.moments_goals,
          google_cloud_scheduler_job.moments_learn,
          google_cloud_scheduler_job.attachment_scan_sweep,
          google_cloud_scheduler_job.clamav_mirror_update,
        ],
        google_cloud_scheduler_job.stripe_reconcile,
        google_cloud_scheduler_job.backup_cleanup,
        google_cloud_scheduler_job.oauth_cleanup,
        google_cloud_scheduler_job.trial_mail,
        google_cloud_scheduler_job.pilot_end,
        google_cloud_scheduler_job.renewal_mail,
        google_cloud_scheduler_job.card_failed_mail,
        google_cloud_scheduler_job.comeback_mail,
        google_cloud_scheduler_job.monthly_summary_mail,
        google_cloud_scheduler_job.mail_conversions,
        google_cloud_scheduler_job.weekly_guide,
        google_cloud_scheduler_job.tax_authority_reminders,
        google_cloud_scheduler_job.accountant_unclaimed_sweep,
        google_cloud_scheduler_job.partner_referral_sweep,
        google_cloud_scheduler_job.accountant_message_dispatch,
        google_cloud_scheduler_job.vat_period_sweep,
        google_cloud_scheduler_job.daily_checkin_sweep,
        google_cloud_scheduler_job.receipt_read_sweep,
        google_cloud_scheduler_job.statement_read_sweep,
        google_cloud_scheduler_job.receipt_email_maintenance,
        google_cloud_scheduler_job.payroll_retention_sweep,
        google_cloud_scheduler_job.israel_backup,
      ) : j.region == "me-west1"
    ])
    error_message = "Every Scheduler job is in me-west1."
  }

  # Cloud Run: the API, the OCR service, the scanner, and their IAM bindings; the OCR service's egress subnet.
  assert {
    condition = (
      google_cloud_run_v2_service.api.location == "me-west1"
      && google_cloud_run_v2_service.receipt_ocr[0].location == "me-west1"
      && google_cloud_run_v2_service.scanner.location == "me-west1"
      && google_cloud_run_v2_service_iam_binding.scanner_invokers.location == "me-west1"
      && google_cloud_run_v2_service_iam_binding.api_invokes_ocr[0].location == "me-west1"
      && google_compute_subnetwork.receipt_ocr[0].region == "me-west1"
      && google_cloud_run_v2_job.israel_backup[0].location == "me-west1"
      && google_cloud_run_v2_job_iam_member.israel_backup_invoker_runs_job[0].location == "me-west1"
    )
    error_message = "The API, OCR and scanner services, the Israeli backup job and their bindings are in me-west1."
  }

  # Cloud Tasks, Artifact Registry, the auth-log bucket (MUT-710, 365 days) and the signing key ring.
  assert {
    condition = (
      google_cloud_tasks_queue.receipt_reads[0].location == "me-west1"
      && google_cloud_tasks_queue_iam_member.api_enqueues_reads[0].location == "me-west1"
      && google_artifact_registry_repository.images.location == "me-west1"
      && google_logging_project_bucket_config.auth_events.location == "me-west1"
      && google_kms_key_ring.issuing[0].location == "me-west1"
      && upper(google_storage_bucket.auth_log_archive[0].location) == "ME-WEST1"
    )
    error_message = "The reads queue, the registry, the auth-log bucket, the auth-log archive (MUT-1212) and the issuing key ring are in me-west1."
  }

  # MUT-1319 (ADR-464): receipt AI runs on Anthropic's own API (the default provider), so the plan names no Vertex
  # location; the key's secret is in me-west1. On receipt_ai_provider = "vertex" the one exception would be Vertex's
  # `eu` multi-region (ADR-433 decision 4).
  assert {
    condition = (
      length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "VERTEX_LOCATION"]) == 0
      && length(google_project_iam_member.api_calls_vertex) == 0
      && google_secret_manager_secret.anthropic_api_key[0].replication[0].user_managed[0].replicas[0].location == "me-west1"
    )
    error_message = "Receipt AI on Anthropic names no Vertex location, and its key's secret is in me-west1."
  }
}

# ADR-433 decision 5 / AC4: a new HSM signing key in me-west1, signing nothing until the move's C3 sets its chain.
run "a_new_signing_key_in_me_west1_signs_nothing_yet" {
  command = plan

  assert {
    condition = (
      google_kms_key_ring.issuing[0].location == "me-west1"
      && google_kms_crypto_key.issuing_documents[0].version_template[0].protection_level == "HSM"
      && google_kms_crypto_key.issuing_documents[0].purpose == "ASYMMETRIC_SIGN"
    )
    error_message = "issuing_signing_key = true creates an HSM signing key in me-west1."
  }

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.name if startswith(e.name, "ISSUING_SIGN")]) == 0
    error_message = "Without issuing_signing_cert_chain the API gets no signer: nothing is signed with a key that has no certificate."
  }
}

# The new stack starts closed and paused (MUT-487 R2, R3, AM7), as production-il.tfvars.example says until C3.
run "the_new_stack_starts_closed_and_paused" {
  command = plan

  variables {
    stripe_enabled = true
  }

  assert {
    condition = (
      length(google_cloud_run_v2_service_iam_member.public) == 0
      && google_cloud_scheduler_job.account_purge.paused
      && google_cloud_scheduler_job.stripe_reconcile[0].paused
    )
    error_message = "api_public = false leaves no allUsers binding, and scheduler_paused pauses every job."
  }
}
