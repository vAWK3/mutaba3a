# MUT-2398 (ADR-774): MTB3A's side of Makhzan, where an accountant's office asks its clients for documents. The two secrets are
# made by hand (copied from makhzan-production) and only referenced here, like the partner doors' tokens. All three
# variables set = on; none = nothing mounted, no job, and the routes answer 404. Some but not all is refused at plan (the precondition in main.tf).

locals {
  makhzan_enabled = var.makhzan_url != "" && var.makhzan_key_secret != "" && var.makhzan_webhook_secret_secret != ""
  makhzan_partial = !local.makhzan_enabled && (var.makhzan_url != "" || var.makhzan_key_secret != "" || var.makhzan_webhook_secret_secret != "")
  makhzan_secrets = local.makhzan_enabled ? {
    MAKHZAN_SERVICE_KEY    = var.makhzan_key_secret
    MAKHZAN_WEBHOOK_SECRET = var.makhzan_webhook_secret_secret
  } : {}
}

data "google_secret_manager_secret" "makhzan" {
  for_each  = local.makhzan_secrets
  project   = var.project_id
  secret_id = each.value
}

resource "google_secret_manager_secret_iam_member" "api_reads_makhzan" {
  for_each  = local.makhzan_secrets
  project   = var.project_id
  secret_id = data.google_secret_manager_secret.makhzan[each.key].secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}

resource "google_cloud_scheduler_job" "makhzan_sweep" {
  count = local.makhzan_enabled ? 1 : 0

  project          = var.project_id
  name             = "mutaba3a-makhzan-sweep${local.suffix}"
  region           = var.region
  description      = "Every minute: works Makhzan's events and fetches the documents clients sent (MUT-2398)."
  schedule         = "* * * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 0
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/makhzan/sweep"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-2496 (ADR-822): apart from the sweep, so a slow file never holds up the requests. Until the operator turns a business on
# it finds nothing to send.
resource "google_cloud_scheduler_job" "makhzan_papers" {
  count = local.makhzan_enabled ? 1 : 0

  project          = var.project_id
  name             = "mutaba3a-makhzan-papers${local.suffix}"
  region           = var.region
  description      = "Every 5 minutes: copies changed business papers to Makhzan, and erases there what was deleted here (MUT-2496)."
  schedule         = "*/5 * * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 0
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/makhzan/papers"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}
