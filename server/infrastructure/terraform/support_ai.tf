# MUT-1244 (epic MUT-1238, ADR-471): AI drafts of support replies for staff. The API calls Claude through the receipt
# reader's provider (receipt_ai_provider: Anthropic's own API with the key in Secret Manager, or Vertex AI in the EU),
# independent of receipt_ai_enabled. The input is the thread's words, its context pack and the published guides: never a
# person's account records. Off (support_ai_drafts = false, the default) = the API gets nothing and the route is 404.

locals {
  support_drafts_on        = var.support_ai_drafts
  support_drafts_on_vertex = local.support_drafts_on && var.receipt_ai_provider == "vertex"
  support_drafts_candidate_env = local.support_drafts_on ? merge(
    { SUPPORT_AI_DRAFTS_ENABLED = "true", RECEIPT_AI_PROVIDER = var.receipt_ai_provider, SUPPORT_AI_MODEL = var.support_ai_model, SUPPORT_AI_DRAFTS_PRIVACY_BASIS = var.support_ai_drafts_privacy_basis },
    local.support_drafts_on_vertex ? { VERTEX_PROJECT = var.project_id, VERTEX_LOCATION = local.ai_location } : {},
  ) : {}
  # Cloud Run refuses a name twice: what the receipt AI already sets (same values) is left out here.
  support_drafts_api_env = { for k, v in local.support_drafts_candidate_env : k => v if !contains(keys(local.ai_api_env), k) }
  support_drafts_secret_env = local.support_drafts_on && var.receipt_ai_provider == "anthropic" && length(local.ai_api_secret_env) == 0 ? {
    RECEIPT_AI_ANTHROPIC_API_KEY = google_secret_manager_secret.anthropic_api_key[0].secret_id
  } : {}
}
