# MUT-2571: this server as Barmajiyat's billing engine (BILLING_ENGINE), and the 5-minute job that passes its days, tries the cards
# that are due and sends the billing service its news. Off by default (billing_engine_enabled): no job exists, no secret is read,
# and /engine/v1/** and the job answer 404. The secrets are made by hand and only referenced here.

locals {
  billing_engine_secrets = var.billing_engine_enabled ? {
    for name, id in {
      BILLING_ENGINE_TOKEN          = var.billing_engine_token_secret
      BILLING_ENGINE_OPERATOR_TOKEN = var.billing_engine_operator_token_secret
      BILLING_EVENTS_SECRET         = var.billing_events_secret
    } : name => id if id != ""
  } : {}
}

data "google_secret_manager_secret" "billing_engine" {
  for_each  = local.billing_engine_secrets
  project   = var.project_id
  secret_id = each.value
}

resource "google_secret_manager_secret_iam_member" "api_reads_billing_engine" {
  for_each  = data.google_secret_manager_secret.billing_engine
  project   = var.project_id
  secret_id = each.value.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}

resource "google_cloud_scheduler_job" "billing_engine" {
  count            = var.billing_engine_enabled ? 1 : 0
  project          = var.project_id
  name             = local.billing_engine_job
  region           = var.region
  description      = "Barmajiyat's billing engine, every 5 minutes (MUT-2571)."
  schedule         = "*/5 * * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "300s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 1
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/billing-engine"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]

  lifecycle {
    precondition {
      condition     = var.billing_service_url != "" && var.billing_engine_token_secret != "" && var.billing_events_secret != "" && var.identity_project_id != ""
      error_message = "billing_engine_enabled needs billing_service_url, billing_engine_token_secret, billing_events_secret and identity_project_id."
    }
  }
}
