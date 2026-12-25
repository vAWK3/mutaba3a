# MUT-56: malware scan for every object in the attachments bucket (Malafat documents and expense receipts).
# Brief: .claude/designs/mut-56-attachment-malware-scan.md; ADR-381 (supersedes ADR-028 item 4).
#
#   Cloud Scheduler attachment-scan-sweep, every minute ──► POST <api>/jobs/v1/attachments/scan-sweep (X-Job-Token)
#   the sweep ──► streams each READY, unscanned object (pinned generation) ──► POST <scanner>/scan (ID token, as the API's service account)
#   the scanner ──► ClamAV INSTREAM ──► {verdict, engine, signatures}; it has no database, bucket or key access
#   INFECTED: the API moves the object to the quarantine bucket (30 days), so an earlier signed URL answers 404
#   Cloud Scheduler clamav-mirror-update, every 2 h (OIDC as scheduler-invoker) ──► POST <scanner>/update-mirror
#
# The scanner's ingress is ALL and IAM is the only gate (eng review D4: the API has no VPC egress, so an internal-only
# service would refuse every scan). Only the API's account and the scheduler-invoker account may call it: no allUsers,
# asserted by tests/scanner.tftest.hcl. Always on: the API refuses to start in production or staging with an
# attachments bucket and no SCANNER_URL.

locals {
  scanner_service_name = "mutaba3a-scanner${local.suffix}"
  scanner_image        = "${local.registry}/mutaba3a-scanner:${coalesce(var.scanner_image_tag, var.image_tag)}"
  scan_sweep_job       = "mutaba3a-attachment-scan-sweep${local.suffix}"
  clamav_mirror_job    = "mutaba3a-clamav-mirror-update${local.suffix}"
  # One scan's time limit in the API (SCAN_TIMEOUT_MS) stays under the scanner's request timeout (300 s), which covers a cold start.
  scan_timeout_ms = 120000
}

# ============================================================================
# Service accounts
# ============================================================================

# The scanner's runtime identity: objectAdmin on the signature mirror only, nothing else in the project.
resource "google_service_account" "scanner" {
  project      = var.project_id
  account_id   = "mutaba3a-scanner${local.suffix}"
  display_name = "MTB3A malware scanner, mirror bucket only (${var.environment})"
}

# What Cloud Scheduler carries an OIDC token for when it refreshes the signature mirror.
resource "google_service_account" "scheduler_invoker" {
  project      = var.project_id
  account_id   = "scheduler-invoker${local.suffix}"
  display_name = "MTB3A Scheduler identity for the scanner's mirror update (${var.environment})"
}

# ============================================================================
# Buckets
# ============================================================================

# Infected objects: written by the API, read by an operator by hand (runbook), deleted after 30 days.
resource "google_storage_bucket" "quarantine" {
  project                     = var.project_id
  name                        = "${var.project_id}-mutaba3a-quarantine${local.suffix}"
  location                    = var.region
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = false
  labels                      = local.labels

  versioning {
    enabled = false
  }

  lifecycle_rule {
    action {
      type = "Delete"
    }
    condition {
      age = 30
    }
  }
}

# The signature mirror (cvdupdate output). A cold scanner copies it at start, so its freshclam is never rate-limited.
resource "google_storage_bucket" "clamav_mirror" {
  project                     = var.project_id
  name                        = "${var.project_id}-mutaba3a-clamav-mirror${local.suffix}"
  location                    = var.region
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = false
  labels                      = local.labels
}

# The API writes (creates) quarantined objects and nothing more: it cannot read them back.
resource "google_storage_bucket_iam_member" "api_writes_quarantine" {
  bucket = google_storage_bucket.quarantine.name
  role   = "roles/storage.objectCreator"
  member = "serviceAccount:${google_service_account.api.email}"
}

resource "google_storage_bucket_iam_member" "scanner_mirror" {
  bucket = google_storage_bucket.clamav_mirror.name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${google_service_account.scanner.email}"
}

# ============================================================================
# The scanner (server/scanner/Dockerfile)
# ============================================================================

resource "google_cloud_run_v2_service" "scanner" {
  project  = var.project_id
  name     = local.scanner_service_name
  location = var.region
  # Ingress all, IAM only (D4): see the header. The binding below admits exactly two accounts.
  ingress = "INGRESS_TRAFFIC_ALL"
  labels  = merge(local.labels, { app = "scanner" })

  template {
    service_account                  = google_service_account.scanner.email
    execution_environment            = "EXECUTION_ENVIRONMENT_GEN2"
    timeout                          = "300s"
    max_instance_request_concurrency = 4

    # Asleep when idle (about $0.004 per cold burst); not min 1 (about $100+/mo).
    scaling {
      min_instance_count = 0
      max_instance_count = 3
    }

    containers {
      image = local.scanner_image

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "2"
          memory = "4Gi"
        }
        cpu_idle          = true
        startup_cpu_boost = true
      }

      env {
        name  = "MIRROR_BUCKET"
        value = google_storage_bucket.clamav_mirror.name
      }

      # 503 until clamd answers PING: a cold start loads the signatures (up to about 4 minutes in all, 240 s).
      startup_probe {
        http_get {
          path = "/healthz"
        }
        period_seconds    = 10
        timeout_seconds   = 5
        failure_threshold = 24
      }
    }
  }

  traffic {
    type    = "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST"
    percent = 100
  }

  lifecycle {
    ignore_changes = [client, client_version]
  }

  depends_on = [google_project_service.apis]
}

# Authoritative: the API and the mirror scheduler are the only principals that may call the scanner (never allUsers).
resource "google_cloud_run_v2_service_iam_binding" "scanner_invokers" {
  project  = var.project_id
  name     = google_cloud_run_v2_service.scanner.name
  location = var.region
  role     = "roles/run.invoker"
  members = [
    "serviceAccount:${google_service_account.api.email}",
    "serviceAccount:${google_service_account.scheduler_invoker.email}",
  ]
}

# Cloud Scheduler's service agent mints the OIDC token for scheduler-invoker.
data "google_project" "scanner" {
  project_id = var.project_id
}

resource "google_service_account_iam_member" "scheduler_agent_acts_as_invoker" {
  service_account_id = google_service_account.scheduler_invoker.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:service-${data.google_project.scanner.number}@gcp-sa-cloudscheduler.iam.gserviceaccount.com"
}

# ============================================================================
# Scheduler
# ============================================================================

# The only trigger (D2): scans new uploads, retries errors and backfills files from before the scanner. The run stops
# itself at about 200 s; 280 s stays under Cloud Run's 300 s request timeout. Overlapping runs are safe (row leases).
resource "google_cloud_scheduler_job" "attachment_scan_sweep" {
  project          = var.project_id
  name             = local.scan_sweep_job
  region           = var.region
  description      = "Every minute: scans the files waiting to be checked for malware (MUT-56)."
  schedule         = "* * * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 0
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/attachments/scan-sweep"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

resource "google_cloud_scheduler_job" "clamav_mirror_update" {
  project          = var.project_id
  name             = local.clamav_mirror_job
  region           = var.region
  description      = "Every 2 hours: refreshes the ClamAV signature mirror (MUT-56)."
  schedule         = "17 */2 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "300s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 2
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.scanner.uri}/update-mirror"

    oidc_token {
      service_account_email = google_service_account.scheduler_invoker.email
      audience              = google_cloud_run_v2_service.scanner.uri
    }
  }

  depends_on = [google_project_service.apis, google_service_account_iam_member.scheduler_agent_acts_as_invoker]
}

# ============================================================================
# Alerts
# ============================================================================

# Any file that ends FAILED stays blocked until an operator rescans it (`attachments rescan`), so it pages.
resource "google_monitoring_alert_policy" "attachment_scan_failed" {
  count        = local.alerting_enabled ? 1 : 0
  project      = var.project_id
  display_name = "A file could not be scanned"
  combiner     = "OR"
  severity     = "WARNING"

  conditions {
    display_name = "attachment.scan_failed"
    condition_matched_log {
      filter = "${local.stripe_api_logs} AND jsonPayload.msg=\"attachment.scan_failed\""
    }
  }

  alert_strategy {
    notification_rate_limit {
      period = "3600s"
    }
    auto_close = "1800s"
  }

  documentation {
    mime_type = "text/markdown"
    content   = "A file failed its malware scan 5 times or waited 30 minutes (`reason`: exhausted, missing, replaced). It stays blocked and reads \"couldn't check\" to the person. Check the scanner service's logs and `mutaba3a-attachment-scan-sweep`; once fixed, `npm run provision -- attachments rescan <attachment|expense_receipt> <id>` (runbook: DEPLOYMENT.md, malware scan)."
  }

  notification_channels = local.alert_channels
}

# The signature mirror is refreshed every 2 hours; none for 6 hours means signatures are going stale.
resource "google_logging_metric" "clamav_mirror_updated" {
  project = var.project_id
  name    = "clamav_mirror_updated${local.suffix}"
  filter  = "resource.type=\"cloud_run_revision\" AND resource.labels.service_name=\"${local.scanner_service_name}\" AND jsonPayload.msg=\"clamav.mirror_updated\""

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
  }
}

resource "google_monitoring_alert_policy" "clamav_mirror_stale" {
  count        = local.alerting_enabled ? 1 : 0
  project      = var.project_id
  display_name = "The malware signatures are stale"
  combiner     = "OR"
  severity     = "WARNING"

  conditions {
    display_name = "No mirror update for 6 hours"
    condition_absent {
      filter   = "metric.type=\"logging.googleapis.com/user/${google_logging_metric.clamav_mirror_updated.name}\" AND resource.type=\"cloud_run_revision\""
      duration = "21600s"
      aggregations {
        alignment_period   = "3600s"
        per_series_aligner = "ALIGN_SUM"
        # One series for the whole service: per revision, every deploy's replaced revision went absent and alerted.
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }

  documentation {
    mime_type = "text/markdown"
    content   = "The scanner's mirror update (`${local.clamav_mirror_job}`, every 2 hours) has not succeeded for 6 hours. Scans still run on the last signatures. Read the scheduler attempt and the scanner's logs; `gcloud scheduler jobs run ${local.clamav_mirror_job} --location=${var.region}`."
  }

  notification_channels = local.alert_channels
}
