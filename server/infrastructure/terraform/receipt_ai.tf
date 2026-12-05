# MUT-1014 (epic MUT-1006): the API may call Claude on Vertex AI, in the `eu` multi-region, to fill a receipt's date,
# total and vendor when OCR can't. Exists only once both server_ocr_enabled and receipt_ai_enabled (default false), so
# merging creates nothing and the API gets RECEIPT_AI=false.
#
#   the API's job route ──► Vertex AI (eu) ──► Claude Haiku 5.5, then Sonnet 5.5 for fields Haiku left empty
#   (as the API's service account, roles/aiplatform.user)
#
# The receipt-ocr service is untouched: it keeps no role and no egress (receipt_ocr.tf R9), and the API makes the call.
# The API's own egress is open already (Cloud SQL, Stripe, mail), so there is no network change. Which person's receipts
# may go is decided in the API (opt-in, paid plan, monthly cap), never here.

locals {
  ai_enabled = local.ocr_enabled && var.receipt_ai_enabled
  # The multi-region endpoint (aiplatform.eu.rep.googleapis.com): processing stays in the EU. Not a variable on purpose.
  # ADR-433 decision 4 (MUT-1174): it stays `eu` when the stack moves to Tel Aviv. Claude isn't offered in Tel Aviv and
  # Google publishes no in-region processing guarantee there; a request and an answer about one receipt image, nothing
  # stored (no Vertex request-response logging is configured: infra-region.test.ts), declared in the privacy policy
  # and asked of the lawyer (MUT-732). If the answer is no: receipt_ai_enabled = false, OCR-only in var.region.
  # The only location outside var.region in the stack (tests/region_me_west1.tftest.hcl).
  ai_location = "eu"

  # The API's env (main.tf). Off: RECEIPT_AI=false and nothing else.
  ai_api_env = local.ai_enabled ? {
    RECEIPT_AI                  = "true"
    VERTEX_PROJECT              = var.project_id
    VERTEX_LOCATION             = local.ai_location
    RECEIPT_AI_MODEL            = var.receipt_ai_model
    RECEIPT_AI_ESCALATION_MODEL = var.receipt_ai_escalation_model
  } : { RECEIPT_AI = "false" }
}

# The only role this adds. It lets the API's service account call models; it reads and writes none of our data.
resource "google_project_iam_member" "api_calls_vertex" {
  count   = local.ai_enabled ? 1 : 0
  project = var.project_id
  role    = "roles/aiplatform.user"
  member  = "serviceAccount:${google_service_account.api.email}"

  depends_on = [google_project_service.apis]
}
