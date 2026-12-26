# BAR-78 (BAR-46, ADR-711 d3): the MIRROR reconciler on the scheduler. Every 5 minutes it brings the Team service's copy of
# each MIRROR business to MTB3A's memberships (the `team:backfill --reconcile --apply` logic), idempotently. Off by default
# (team_reconciler_enabled): no scheduler job exists and the route answers 404. In MTB3A's own project, not the Identity project.

# BAR-46: the Team service's address and this server's key reach the API while any of these is on.
locals {
  team_service_used = var.team_reconciler_enabled || var.team_confirm || var.team_profile_list || var.team_access
}

data "google_secret_manager_secret" "team_service_secret" {
  count     = local.team_service_used ? 1 : 0
  project   = var.project_id
  secret_id = var.team_service_secret
}

resource "google_secret_manager_secret_iam_member" "api_reads_team_service_secret" {
  count     = local.team_service_used ? 1 : 0
  project   = var.project_id
  secret_id = data.google_secret_manager_secret.team_service_secret[0].secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}

resource "google_cloud_scheduler_job" "team_reconcile" {
  count            = var.team_reconciler_enabled ? 1 : 0
  project          = var.project_id
  name             = local.team_reconcile_job
  region           = var.region
  description      = "MIRROR reconciler, every 5 minutes (BAR-78)."
  schedule         = "*/5 * * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "120s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 1
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/team-reconcile?dryRun=false"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]

  lifecycle {
    precondition {
      condition     = var.team_service_url != "" && var.team_service_secret != ""
      error_message = "team_reconciler_enabled needs team_service_url and team_service_secret."
    }
  }
}
