# MUT-2505 (ADR-806): the shared business setup page's own token. A hand-made Secret Manager secret, only referenced here; the
# page's server holds the same value (barmajiyat-platform, secret business-records-key). Off by default (business_setup).
data "google_secret_manager_secret" "setup_service_token" {
  count     = var.business_setup ? 1 : 0
  project   = var.project_id
  secret_id = var.setup_service_token_secret
}

resource "google_secret_manager_secret_iam_member" "api_reads_setup_service_token" {
  count     = var.business_setup ? 1 : 0
  project   = var.project_id
  secret_id = data.google_secret_manager_secret.setup_service_token[0].secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}
