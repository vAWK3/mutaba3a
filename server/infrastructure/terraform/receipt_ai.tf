# MUT-1014 (epic MUT-1006): the API may call Claude to fill a receipt's date, total and vendor when OCR can't. Exists only
# once both server_ocr_enabled and receipt_ai_enabled, so the API otherwise gets RECEIPT_AI=false. Which person's
# receipts may go is decided in the API (opt-in agreement, paid plan, monthly cap), never here.
#
# MUT-1319 (ADR-464, Basel 2026-12-06): receipt_ai_provider picks who runs the model.
#   anthropic (default): the API's job route ──► Anthropic's own API, in whatever region Anthropic uses, with the key
#     in Secret Manager (mutaba3a-api-anthropic-api-key, created empty: Basel adds the version, before-release.md).
#   vertex: the API's job route ──► Vertex AI (eu), as the API's service account (roles/aiplatform.user).
#   Either way: Claude Haiku 5.5 first, then Sonnet 5.5 for fields Haiku left empty.
#
# The receipt-ocr service is untouched: it keeps no role and no egress (receipt_ocr.tf R9), and the API makes the call.
# The API's own egress is open already (Cloud SQL, Stripe, mail), so there is no network change.

locals {
  ai_enabled = local.ocr_enabled && var.receipt_ai_enabled
  # MUT-1361 (ADR-536): the AI fallback on statement rows rides on receipt AI's provider and model; it needs both
  # switches on (the API refuses STATEMENT_AI without RECEIPT_AI and BANK_STATEMENTS). Off: no env at all.
  statement_ai_api_env = local.ai_enabled && local.statements_enabled && var.statement_ai_enabled ? { STATEMENT_AI = "true" } : {}
  ai_on_vertex         = local.ai_enabled && var.receipt_ai_provider == "vertex"
  ai_on_anthropic      = local.ai_enabled && var.receipt_ai_provider == "anthropic"
  # MUT-1319: the key's secret exists whenever the provider is anthropic, so the version can be added before the switch.
  secret_anthropic_api_key = "mutaba3a-api-anthropic-api-key${local.suffix}"
  # The multi-region endpoint (aiplatform.eu.rep.googleapis.com): processing stays in the EU. Not a variable on purpose.
  # ADR-433 decision 4 (MUT-1174): it stays `eu` when the stack moves to Tel Aviv. Claude isn't offered in Tel Aviv and
  # Google publishes no in-region processing guarantee there; a request and an answer about one receipt image, nothing
  # stored (no Vertex request-response logging is configured: infra-region.test.ts), declared in the privacy policy
  # and asked of the lawyer (MUT-732). If the answer is no: receipt_ai_enabled = false, OCR-only in var.region.
  # The only location outside var.region in the stack (tests/region_me_west1.tftest.hcl).
  ai_location = "eu"

  # The API's env (main.tf). Off: RECEIPT_AI=false and nothing else. On Anthropic, the key is a secret env (main.tf).
  ai_api_env = local.ai_on_vertex ? {
    RECEIPT_AI                  = "true"
    RECEIPT_AI_PROVIDER         = "vertex"
    VERTEX_PROJECT              = var.project_id
    VERTEX_LOCATION             = local.ai_location
    RECEIPT_AI_MODEL            = var.receipt_ai_model
    RECEIPT_AI_ESCALATION_MODEL = var.receipt_ai_escalation_model
    } : local.ai_on_anthropic ? {
    RECEIPT_AI                  = "true"
    RECEIPT_AI_PROVIDER         = "anthropic"
    RECEIPT_AI_MODEL            = var.receipt_ai_model
    RECEIPT_AI_ESCALATION_MODEL = var.receipt_ai_escalation_model
  } : { RECEIPT_AI = "false" }

  ai_api_secret_env = local.ai_on_anthropic ? { RECEIPT_AI_ANTHROPIC_API_KEY = google_secret_manager_secret.anthropic_api_key[0].secret_id } : {}
}

# MUT-1319: Anthropic's API key. Created without a version (Basel adds it: before-release.md), only for the anthropic
# provider. The API's service account may read it; nothing else does.
resource "google_secret_manager_secret" "anthropic_api_key" {
  count     = var.receipt_ai_provider == "anthropic" ? 1 : 0
  project   = var.project_id
  secret_id = local.secret_anthropic_api_key
  labels    = local.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret_iam_member" "api_reads_anthropic_api_key" {
  count     = var.receipt_ai_provider == "anthropic" ? 1 : 0
  project   = var.project_id
  secret_id = google_secret_manager_secret.anthropic_api_key[0].secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}

# Vertex only: the only role this adds. It lets the API's service account call models; it reads and writes none of our data.
resource "google_project_iam_member" "api_calls_vertex" {
  # MUT-1244: support drafts on Vertex need the same role.
  count   = local.ai_on_vertex || local.support_drafts_on_vertex ? 1 : 0
  project = var.project_id
  role    = "roles/aiplatform.user"
  member  = "serviceAccount:${google_service_account.api.email}"

  depends_on = [google_project_service.apis]
}
