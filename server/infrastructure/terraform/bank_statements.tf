# MUT-791: bank and card statements read into transactions (epic MUT-790), on receipt_ocr.tf's OCR service, queue and
# invoker accounts. Exists only once both server_ocr_enabled and bank_statements_enabled (default false), so merging
# creates nothing and the API gets BANK_STATEMENTS=false.
#
#   upload ──► API enqueues a task ──► Cloud Tasks queue receipt-reads ──► POST <api>/jobs/v1/bank-statements/read {readId}
#   (each run reads two pages and enqueues the next window)               (OIDC as receipt-read-invoker)
#   Cloud Scheduler statement-read-sweep, every 5 min ──► POST <api>/jobs/v1/bank-statements/read (no body: the sweep,
#   which also deletes reads and files past 7 days)                         (OIDC as receipt-sweep-invoker)

locals {
  statements_enabled  = local.ocr_enabled && var.bank_statements_enabled
  statement_read_path = "/jobs/v1/bank-statements/read"
  statements_api_env  = local.statements_enabled ? { BANK_STATEMENTS = "true" } : { BANK_STATEMENTS = "false" }
}

resource "google_cloud_scheduler_job" "statement_read_sweep" {
  count            = local.statements_enabled ? 1 : 0
  project          = var.project_id
  name             = "statement-read-sweep${local.suffix}"
  region           = var.region
  description      = "Re-enqueue statement reads whose claim lapsed, and delete reads past 7 days (MUT-791)."
  schedule         = "*/5 * * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "60s"

  retry_config {
    retry_count = 0
  }

  http_target {
    http_method = "POST"
    uri         = "${local.api_origin}${local.statement_read_path}"

    oidc_token {
      service_account_email = google_service_account.receipt_sweep_invoker[0].email
      audience              = local.api_origin
    }
  }

  depends_on = [google_project_service.apis]
}
