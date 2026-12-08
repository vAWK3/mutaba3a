# MUT-1211 (ADR-433 decision 3, ADR-453): the second place in Israel (bookkeeping instructions §25(ו)). Every Sunday at
# 03:00 Israel time a Cloud Run job in this stack's region exports the database (pg_dump, custom format) and every
# object of the stored-file bucket (receipts, issued-document originals, attachments), each encrypted with age to
# offline public keys before it leaves GCP, into AWS S3 in il-central-1 (Tel Aviv). The job reaches AWS only by web
# identity: its Google ID token → the AWS role whose only permission is s3:PutObject on the two backup buckets. No AWS
# access key exists. The AWS side (buckets, Object Lock, lifecycle, the role) is its own stack,
# server/infrastructure/israel-backup, so the API stack's plans never need AWS credentials.
#
# Off by default (israel_backup_enabled = false): merging creates nothing. Operator steps: DEPLOYMENT.md §6j.
# The script: scripts/israel-backup.sh; the image: israel-backup/Dockerfile. Tests: tests/israel_backup.tftest.hcl.

locals {
  israel_backup_job     = "mutaba3a-israel-backup${local.suffix}"
  israel_backup_trigger = "mutaba3a-israel-backup-weekly${local.suffix}"
  israel_backup_image   = "${local.registry}/mutaba3a-israel-backup:${coalesce(var.israel_backup_image_tag, "unset")}"
  israel_backup_count   = var.israel_backup_enabled ? 1 : 0

  # Weekly, Sunday 03:00 Israel time: the quietest hour of the Israeli week (ADR-433 decision 3).
  israel_backup_schedule  = "0 3 * * 0"
  israel_backup_time_zone = "Asia/Jerusalem"

  # A run streams every object one by one; 12 hours leaves room for years of receipts. One retry: a second failure
  # raises the alert below and waits for the operator.
  israel_backup_timeout = "43200s"

  israel_backup_alerts = {
    run_failed = {
      display_name = "${local.israel_backup_job}: the weekly Israeli backup failed"
      filter       = "resource.type=\"cloud_run_job\" AND resource.labels.job_name=\"${local.israel_backup_job}\" AND severity>=ERROR"
      doc          = "The weekly export to AWS S3 il-central-1 (MUT-1211) failed: no copy of the books reached the second Israeli place this week. Read the job's execution logs (`gcloud run jobs executions list --job=${local.israel_backup_job} --region=${var.region}`), fix, then run it again: `gcloud run jobs execute ${local.israel_backup_job} --region=${var.region}`. DEPLOYMENT.md §6j."
    }
    not_started = {
      display_name = "${local.israel_backup_trigger}: the weekly Israeli backup did not start"
      filter       = "resource.type=\"cloud_scheduler_job\" AND resource.labels.job_id=\"${local.israel_backup_trigger}\" AND severity>=ERROR"
      doc          = "Cloud Scheduler could not start the weekly Israeli backup (MUT-1211): the invoker lost run.invoker, or the job is missing. Read the attempt in Scheduler's logs, fix, then `gcloud run jobs execute ${local.israel_backup_job} --region=${var.region}`. DEPLOYMENT.md §6j."
    }
  }
}

# The job's runtime identity: reads the database URL secret and the stored files, connects to Cloud SQL. Nothing else.
# AWS trusts this account's unique id (the israel-backup stack's gcp_service_account_unique_id).
resource "google_service_account" "israel_backup" {
  count        = local.israel_backup_count
  project      = var.project_id
  account_id   = "israel-backup${local.suffix}"
  display_name = "MTB3A weekly Israeli backup to AWS il-central-1 (${var.environment})"
}

# Only Cloud Scheduler uses this one: it may run the backup job, nothing else.
resource "google_service_account" "israel_backup_invoker" {
  count        = local.israel_backup_count
  project      = var.project_id
  account_id   = "israel-backup-invoker${local.suffix}"
  display_name = "MTB3A Scheduler identity for the weekly Israeli backup (${var.environment})"
}

resource "google_project_iam_member" "israel_backup_sql_client" {
  count   = local.israel_backup_count
  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = "serviceAccount:${google_service_account.israel_backup[0].email}"
}

resource "google_secret_manager_secret_iam_member" "israel_backup_reads_database_url" {
  count     = local.israel_backup_count
  project   = var.project_id
  secret_id = google_secret_manager_secret.database_url.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.israel_backup[0].email}"
}

# Read-only on the stored files: list and read objects, never write or delete.
resource "google_storage_bucket_iam_member" "israel_backup_reads_attachments" {
  count  = local.israel_backup_count
  bucket = google_storage_bucket.attachments.name
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${google_service_account.israel_backup[0].email}"
}

resource "google_cloud_run_v2_job" "israel_backup" {
  count    = local.israel_backup_count
  project  = var.project_id
  name     = local.israel_backup_job
  location = var.region
  labels   = merge(local.labels, { app = "israel-backup" })

  template {
    task_count  = 1
    parallelism = 1

    template {
      service_account = google_service_account.israel_backup[0].email
      timeout         = local.israel_backup_timeout
      max_retries     = 1

      containers {
        image = local.israel_backup_image

        resources {
          limits = {
            cpu    = "1"
            memory = "2Gi"
          }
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
          name  = "BACKUP_BUCKETS"
          value = google_storage_bucket.attachments.name
        }
        env {
          name  = "AGE_RECIPIENTS"
          value = join(",", var.israel_backup_age_recipients)
        }
        env {
          name  = "AWS_ROLE_ARN"
          value = var.israel_backup_aws_role_arn
        }
        env {
          name  = "AWS_REGION"
          value = "il-central-1"
        }
        env {
          name  = "S3_WEEKLY_BUCKET"
          value = var.israel_backup_weekly_bucket
        }
        env {
          name  = "S3_QUARTER_BUCKET"
          value = var.israel_backup_quarter_bucket
        }

        volume_mounts {
          name       = "cloudsql"
          mount_path = "/cloudsql"
        }
      }

      volumes {
        name = "cloudsql"
        cloud_sql_instance {
          instances = [google_sql_database_instance.postgres.connection_name]
        }
      }
    }
  }

  lifecycle {
    precondition {
      condition     = var.israel_backup_image_tag != null
      error_message = "israel_backup_enabled needs israel_backup_image_tag: build and push israel-backup/Dockerfile first (DEPLOYMENT.md §6j)."
    }
    precondition {
      condition     = length(distinct(var.israel_backup_age_recipients)) >= 2
      error_message = "israel_backup_enabled needs at least two age recipients (Basel's offline key and the recovery key), so losing one key doesn't lose the backups."
    }
    precondition {
      condition     = var.israel_backup_aws_role_arn != "" && var.israel_backup_weekly_bucket != "" && var.israel_backup_quarter_bucket != ""
      error_message = "israel_backup_enabled needs israel_backup_aws_role_arn, israel_backup_weekly_bucket and israel_backup_quarter_bucket: the israel-backup stack's outputs (DEPLOYMENT.md §6j)."
    }
    precondition {
      condition     = var.alert_email != ""
      error_message = "israel_backup_enabled needs alert_email: a failed weekly run mails Basel (MUT-1211 AC7)."
    }
  }

  depends_on = [google_project_service.apis]
}

resource "google_cloud_run_v2_job_iam_member" "israel_backup_invoker_runs_job" {
  count    = local.israel_backup_count
  project  = var.project_id
  location = var.region
  name     = google_cloud_run_v2_job.israel_backup[0].name
  role     = "roles/run.invoker"
  member   = "serviceAccount:${google_service_account.israel_backup_invoker[0].email}"
}

data "google_project" "israel_backup" {
  count      = local.israel_backup_count
  project_id = var.project_id
}

resource "google_service_account_iam_member" "scheduler_agent_acts_as_israel_backup_invoker" {
  count              = local.israel_backup_count
  service_account_id = google_service_account.israel_backup_invoker[0].name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:service-${data.google_project.israel_backup[0].number}@gcp-sa-cloudscheduler.iam.gserviceaccount.com"
}

resource "google_cloud_scheduler_job" "israel_backup" {
  count            = local.israel_backup_count
  project          = var.project_id
  name             = local.israel_backup_trigger
  region           = var.region
  description      = "Sundays 03:00 Israel time: the encrypted export of the books to AWS S3 il-central-1 (MUT-1211)."
  schedule         = local.israel_backup_schedule
  time_zone        = local.israel_backup_time_zone
  attempt_deadline = "60s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 1
  }

  # Starts an execution of the job (Cloud Run Admin API); the run itself is the job's, up to its own timeout.
  http_target {
    http_method = "POST"
    uri         = "https://run.googleapis.com/v2/projects/${var.project_id}/locations/${var.region}/jobs/${local.israel_backup_job}:run"

    oauth_token {
      service_account_email = google_service_account.israel_backup_invoker[0].email
      scope                 = "https://www.googleapis.com/auth/cloud-platform"
    }
  }

  depends_on = [google_cloud_run_v2_job_iam_member.israel_backup_invoker_runs_job]
}

# AC7: a failed run (the script logs severity ERROR, and Cloud Run logs the failed execution) or a run Scheduler could
# not start mails Basel (alert_email, required above).
resource "google_monitoring_alert_policy" "israel_backup" {
  for_each     = var.israel_backup_enabled ? local.israel_backup_alerts : {}
  project      = var.project_id
  display_name = each.value.display_name
  combiner     = "OR"
  severity     = "CRITICAL"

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
