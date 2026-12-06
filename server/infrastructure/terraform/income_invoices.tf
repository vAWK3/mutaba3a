# MUT-507 (epic MUT-1294, ADR-448): the invoice inbox, invoices a business issued elsewhere read into To-review items, on
# receipt_ocr.tf's OCR service, queue and invoker accounts. Exists only once both server_ocr_enabled and
# invoice_inbox_enabled (default false), so merging creates nothing and the API gets INVOICE_INBOX=false.
#
#   upload complete ──► API enqueues a task ──► Cloud Tasks queue receipt-reads ──► POST <api>/jobs/v1/income-invoices/read {invoiceId}
#                                                                                (OIDC as receipt-read-invoker)
#   Cloud Scheduler invoice-read-sweep, every 5 min ──► POST <api>/jobs/v1/income-invoices/read (no body: the sweep, which
#   also removes discarded files after 30 days and uploads never finished after a day)  (OIDC as receipt-sweep-invoker)

locals {
  invoice_inbox_enabled = local.ocr_enabled && var.invoice_inbox_enabled
  # MUT-1297 (ADR-458): invoice copies by email ride the inbox and the receipts intake's Worker, webhook and secret.
  invoice_copies_on = local.invoice_inbox_enabled && var.invoice_copies
  invoice_read_path = "/jobs/v1/income-invoices/read"
  # MUT-1294: off for_all, the operator's per-person `invoice_inbox` grant opens the inbox (INVOICE_INBOX_FOR_ALL unset).
  invoice_inbox_api_env = local.invoice_inbox_enabled ? merge(
    { INVOICE_INBOX = "true" },
    var.invoice_inbox_for_all ? { INVOICE_INBOX_FOR_ALL = "true" } : {},
    local.invoice_copies_on ? { INVOICE_COPIES = "true" } : {}
  ) : { INVOICE_INBOX = "false" }
}

resource "google_cloud_scheduler_job" "invoice_read_sweep" {
  count            = local.invoice_inbox_enabled ? 1 : 0
  project          = var.project_id
  name             = "invoice-read-sweep${local.suffix}"
  region           = var.region
  description      = "Re-enqueue invoice inbox reads whose claim lapsed, and clean up discarded files and unfinished uploads (MUT-507)."
  schedule         = "*/5 * * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "60s"

  retry_config {
    retry_count = 0
  }

  http_target {
    http_method = "POST"
    uri         = "${local.api_origin}${local.invoice_read_path}"

    oidc_token {
      service_account_email = google_service_account.receipt_sweep_invoker[0].email
      audience              = local.api_origin
    }
  }

  depends_on = [google_project_service.apis]
}
