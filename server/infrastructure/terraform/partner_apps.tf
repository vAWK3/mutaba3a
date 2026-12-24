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

# MUT-1750 (ADR-518): the service token Sondok's server sends to /partner/v1/SONDOK/*. Created by hand and only referenced
# here, as the others. Not required on production until Sondok is live (then add it to partner_tokens_missing below).

locals {
  sondok_service_token_enabled = var.sondok_service_token_secret != ""
}

data "google_secret_manager_secret" "sondok_service_token" {
  count     = local.sondok_service_token_enabled ? 1 : 0
  project   = var.project_id
  secret_id = var.sondok_service_token_secret
}

resource "google_secret_manager_secret_iam_member" "api_reads_sondok_service_token" {
  count     = local.sondok_service_token_enabled ? 1 : 0
  project   = var.project_id
  secret_id = data.google_secret_manager_secret.sondok_service_token[0].secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}

# MUT-1843 (ADR-755): the service token Makhzan's server sends to /partner/v1/DOCS/entitlements. Created by hand and only referenced
# here, as the others. Not required on production until Makhzan is live (then add it to partner_tokens_missing below).

locals {
  docs_service_token_enabled = var.docs_service_token_secret != ""
}

data "google_secret_manager_secret" "docs_service_token" {
  count     = local.docs_service_token_enabled ? 1 : 0
  project   = var.project_id
  secret_id = var.docs_service_token_secret
}

resource "google_secret_manager_secret_iam_member" "api_reads_docs_service_token" {
  count     = local.docs_service_token_enabled ? 1 : 0
  project   = var.project_id
  secret_id = data.google_secret_manager_secret.docs_service_token[0].secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}

# 2026-12-17 Mthool outage: the production project must never apply without its partner doors' tokens. A tfvars that lacks one drops the
# env var from the next revision and the door answers 503 (Mthool, 2026-12-15 to 2026-12-17: production.tfvars never
# carried mthool_service_token_secret, so the release apply removed the hand-attached MTHOOL_SERVICE_TOKEN). The project
# comes from config/gcp.json (the one file the release guards read), so a move's C3 step carries the rule to the new
# project. Other stacks (legacy, previous, a dev project) keep the secrets optional. Used by the precondition in main.tf.

variable "gcp_config_file" {
  description = "2026-12-17 Mthool outage: the GCP projects config, relative to this module. Tests point it at config/fixtures/."
  type        = string
  default     = "../../../config/gcp.json"
}

locals {
  production_project_id = jsondecode(file("${path.module}/${var.gcp_config_file}")).production.project
  is_production_project = var.project_id == local.production_project_id
  partner_tokens_missing = compact([
    var.mthool_service_token_secret == "" ? "mthool_service_token_secret" : "",
    var.malafat_service_token_secret == "" ? "malafat_service_token_secret" : "",
  ])
}
