# BAR-77 (ADR-720, ADR-721): this server's key for the passkey service, mounted as PASSKEY_SERVICE_SECRET. The secret is made by
# hand and only referenced here, like the partner doors' tokens. Both variables set = on; either empty = nothing mounted.

locals {
  passkey_service_enabled = var.passkey_service_url != "" && var.passkey_service_secret != ""
}

data "google_secret_manager_secret" "passkey_service_secret" {
  count     = local.passkey_service_enabled ? 1 : 0
  project   = var.project_id
  secret_id = var.passkey_service_secret
}

resource "google_secret_manager_secret_iam_member" "api_reads_passkey_service_secret" {
  count     = local.passkey_service_enabled ? 1 : 0
  project   = var.project_id
  secret_id = data.google_secret_manager_secret.passkey_service_secret[0].secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}
