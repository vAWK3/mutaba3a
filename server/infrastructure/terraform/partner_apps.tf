# MUT-1881 (ADR-547): the service token Mthool's server sends to /partner/v1/MTHOOL/* (provisioning, people directory,
# entitlements). The secret is created by hand and only referenced here (data, never a resource, never imported), like
# the front door's token in domain.tf. Unset = nothing mounted and the door answers 503.

locals {
  mthool_service_token_enabled = var.mthool_service_token_secret != ""
}

data "google_secret_manager_secret" "mthool_service_token" {
  count     = local.mthool_service_token_enabled ? 1 : 0
  project   = var.project_id
  secret_id = var.mthool_service_token_secret
}

resource "google_secret_manager_secret_iam_member" "api_reads_mthool_service_token" {
  count     = local.mthool_service_token_enabled ? 1 : 0
  project   = var.project_id
  secret_id = data.google_secret_manager_secret.mthool_service_token[0].secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}

# MUT-1970 (ADR-557): the service token Malafat's server sends to /partner/v1/MALAFAT/* (the business identity feed and
# read). Created by hand and only referenced here, as Mthool's. Unset = nothing mounted and the door answers 503.

locals {
  malafat_service_token_enabled = var.malafat_service_token_secret != ""
}

data "google_secret_manager_secret" "malafat_service_token" {
  count     = local.malafat_service_token_enabled ? 1 : 0
  project   = var.project_id
  secret_id = var.malafat_service_token_secret
}

resource "google_secret_manager_secret_iam_member" "api_reads_malafat_service_token" {
  count     = local.malafat_service_token_enabled ? 1 : 0
  project   = var.project_id
  secret_id = data.google_secret_manager_secret.malafat_service_token[0].secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}
