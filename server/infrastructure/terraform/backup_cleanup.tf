# MUT-2476: the release gate takes an on-demand backup before every production migration (MUT-543). Cloud SQL never
# expires those, and the terms say backups clear 14 days after an account is deleted. Once a day this Cloud Run job
# deletes the ones that are 13 days old (src/scripts/backup-cleanup.ts). Automatic backups rotate by themselves
# (main.tf, db_retained_backups) and are left alone.
#
# The job runs the API's image under its own identity. The API's identity gets no permission over backups, so a hole in
# the public API can't reach them. IAM can't tell an on-demand backup from an automatic one; the script does.
# Tests: tests/backup_cleanup.tftest.hcl.

locals {
  backup_cleanup_job     = "mutaba3a-backup-cleanup${local.suffix}"
  backup_cleanup_trigger = "mutaba3a-backup-cleanup-daily${local.suffix}"
  backup_cleanup_count   = var.db_backup_enabled ? 1 : 0

  backup_cleanup_alerts = {
    run_failed = {
      display_name = "${local.backup_cleanup_job}: old database backups were not deleted"
      filter       = "resource.type=\"cloud_run_job\" AND resource.labels.job_name=\"${local.backup_cleanup_job}\" AND severity>=ERROR"
      doc          = "The daily deletion of on-demand database backups (MUT-2476) failed. They must be gone before they are 14 days old, and the job deletes at 13, so there is about a day to fix it. Read the job's logs, fix, then `gcloud run jobs execute ${local.backup_cleanup_job} --region=${var.region} --project=${var.project_id}`. By hand: `gcloud sql backups list --instance=${local.instance_id} --project=${var.project_id} --filter=type=ON_DEMAND`, then `gcloud sql backups delete <id> --instance=${local.instance_id} --project=${var.project_id}`."
    }
    not_started = {
      display_name = "${local.backup_cleanup_trigger}: the daily backup deletion did not start"
      filter       = "resource.type=\"cloud_scheduler_job\" AND resource.labels.job_id=\"${local.backup_cleanup_trigger}\" AND severity>=ERROR"
      doc          = "Cloud Scheduler could not start the daily deletion of on-demand database backups (MUT-2476). Read the attempt in Scheduler's logs, fix, then `gcloud run jobs execute ${local.backup_cleanup_job} --region=${var.region} --project=${var.project_id}`."
    }
  }
}

resource "google_service_account" "backup_cleanup" {
  count        = local.backup_cleanup_count
  project      = var.project_id
  account_id   = "backup-cleanup${local.suffix}"
  display_name = "MTB3A daily deletion of old on-demand database backups (${var.environment})"
}

resource "google_project_iam_custom_role" "backup_cleanup" {
  count       = local.backup_cleanup_count
  project     = var.project_id
  role_id     = "backupCleanup${replace(local.suffix, "-", "_")}"
  title       = "Backup cleanup${local.suffix}"
  description = "List and delete Cloud SQL backups, nothing else (MUT-2476)."
  permissions = ["cloudsql.backupRuns.delete", "cloudsql.backupRuns.list"]
}

resource "google_project_iam_member" "backup_cleanup" {
  count   = local.backup_cleanup_count
  project = var.project_id
  role    = google_project_iam_custom_role.backup_cleanup[0].id
  member  = "serviceAccount:${google_service_account.backup_cleanup[0].email}"
}

resource "google_cloud_run_v2_job" "backup_cleanup" {
  count    = local.backup_cleanup_count
  project  = var.project_id
  name     = local.backup_cleanup_job
  location = var.region
  labels   = merge(local.labels, { app = "backup-cleanup" })

  template {
    task_count  = 1
    parallelism = 1

    template {
      service_account = google_service_account.backup_cleanup[0].email
      timeout         = "1800s"
      max_retries     = 1

      containers {
        image   = local.api_image
        command = ["node"]
        args    = ["dist/scripts/backup-cleanup.js"]

        resources {
          limits = {
            cpu    = "1"
            memory = "512Mi"
          }
        }

        env {
          name  = "GCP_PROJECT"
          value = var.project_id
        }
        env {
          name  = "SQL_INSTANCE"
          value = google_sql_database_instance.postgres.name
        }
      }
    }
  }

  depends_on = [google_project_service.apis, google_project_iam_member.backup_cleanup]
}

resource "google_cloud_run_v2_job_iam_member" "scheduler_runs_backup_cleanup" {
  count    = local.backup_cleanup_count
  project  = var.project_id
  location = var.region
  name     = google_cloud_run_v2_job.backup_cleanup[0].name
  role     = "roles/run.invoker"
  member   = "serviceAccount:${google_service_account.scheduler_invoker.email}"
}

# 10:20 Israel time: after the automatic backup (03:00 UTC, up to about three hours) and with someone awake to read an alert.
resource "google_cloud_scheduler_job" "backup_cleanup" {
  count            = local.backup_cleanup_count
  project          = var.project_id
  name             = local.backup_cleanup_trigger
  region           = var.region
  description      = "Daily: deletes on-demand database backups that are 13 days old (MUT-2476)."
  schedule         = "20 10 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "60s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 1
  }

  # Starts an execution of the job (Cloud Run Admin API); the run itself is the job's, up to its own timeout.
  http_target {
    http_method = "POST"
    uri         = "https://run.googleapis.com/v2/projects/${var.project_id}/locations/${var.region}/jobs/${local.backup_cleanup_job}:run"

    oauth_token {
      service_account_email = google_service_account.scheduler_invoker.email
      scope                 = "https://www.googleapis.com/auth/cloud-platform"
    }
  }

  depends_on = [google_cloud_run_v2_job_iam_member.scheduler_runs_backup_cleanup, google_service_account_iam_member.scheduler_agent_acts_as_invoker]
}

resource "google_monitoring_alert_policy" "backup_cleanup" {
  for_each     = var.db_backup_enabled && var.alert_email != "" ? local.backup_cleanup_alerts : {}
  project      = var.project_id
  display_name = each.value.display_name
  combiner     = "OR"
  severity     = "ERROR"

  conditions {
    display_name = each.value.display_name
    condition_matched_log {
      filter = each.value.filter
    }
  }

  alert_strategy {
    notification_rate_limit {
      period = "3600s"
    }
    auto_close = "604800s"
  }

  documentation {
    mime_type = "text/markdown"
    content   = each.value.doc
  }

  notification_channels = local.alert_channels
}
