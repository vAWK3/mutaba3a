# MUT-1080 (epic MUT-1067, ADR-390): receipts by email.
#
#   receipts@inbox.<apex> ──► Cloudflare Email Routing ──► Worker inbound-mail.js (frontdoor/worker; deployed by hand, see
#                       docs/operations/before-release.md MUT-1080) ──► POST <api>/v1/email/inbound, HMAC-signed with
#                       INBOUND_HMAC_SECRET ──► stored, then filed by a Cloud Task on READ_QUEUE (receipt_ocr.tf)
#   Cloud Scheduler receipt-email-maintenance, daily 00:10 Jerusalem ──► POST <api>/jobs/v1/receipt-email/maintenance
#
# The HMAC key is generated here, never a tfvars value, and always exists, so turning the switch off and on keeps the
# Worker's copy valid. Replacing it would break the Worker until its binding is set again, so no plan may destroy it.
# The API mounts it only while email_receipts is on.

locals {
  email_receipts_on              = var.email_receipts
  receipt_email_maintenance_job  = "mutaba3a-receipt-email-maintenance${local.suffix}"
  receipt_email_maintenance_path = "/jobs/v1/receipt-email/maintenance"
  email_receipts_env = merge(
    local.email_receipts_on ? { EMAIL_RECEIPTS = "true" } : {},
    local.email_receipts_on && var.email_receipts_all_paid ? { EMAIL_RECEIPTS_ALL_PAID = "true" } : {},
    var.email_receipts_auto_forward ? {} : { EMAIL_RECEIPTS_AUTO_FORWARD = "false" },
  )
}

resource "random_password" "inbound_hmac_secret" {
  length  = 64
  special = false

  lifecycle {
    prevent_destroy = true
  }
}

resource "google_secret_manager_secret" "inbound_hmac_secret" {
  project   = var.project_id
  secret_id = "mutaba3a-api-inbound-hmac-secret${local.suffix}"
  labels    = local.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  lifecycle {
    prevent_destroy = true
  }

  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret_version" "inbound_hmac_secret" {
  secret      = google_secret_manager_secret.inbound_hmac_secret.id
  secret_data = random_password.inbound_hmac_secret.result
}

resource "google_secret_manager_secret_iam_member" "api_reads_inbound_hmac_secret" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.inbound_hmac_secret.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}

# Daily upkeep: files held mail oldest first while the payer has room (so it files right after the month turns),
# expires holds older than 31 days, retries mail stuck for 15 minutes, drops Gmail confirmations past 7 days.
# Each step is idempotent, so a retry is safe. Only while email_receipts is on.
resource "google_cloud_scheduler_job" "receipt_email_maintenance" {
  count = local.email_receipts_on ? 1 : 0

  project          = var.project_id
  name             = local.receipt_email_maintenance_job
  region           = var.region
  description      = "Receipts by email: daily upkeep (MUT-1073, MUT-1080)."
  schedule         = "10 0 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 2
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}${local.receipt_email_maintenance_path}"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}
