# BAR-38: this server's key for the email-code service, mounted as EMAIL_CODE_SECRET (the code door and the second factor).
# The secret is made by hand and only referenced here, like passkey_service_secret. Both variables set = on; either empty = the code door answers 404.

locals {
  email_code_service_enabled = var.email_code_service_url != "" && var.email_code_service_secret != ""
}

data "google_secret_manager_secret" "email_code_service_secret" {
  count     = local.email_code_service_enabled ? 1 : 0
  project   = var.project_id
  secret_id = var.email_code_service_secret
}

resource "google_secret_manager_secret_iam_member" "api_reads_email_code_service_secret" {
  count     = local.email_code_service_enabled ? 1 : 0
  project   = var.project_id
  secret_id = data.google_secret_manager_secret.email_code_service_secret[0].secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}
