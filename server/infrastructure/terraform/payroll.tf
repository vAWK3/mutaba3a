# MUT-992 (epic MUT-989, ADR-393 d2): the key that seals employees' ID and passport numbers (PAYROLL_PII_KEY). Generated
# here, never a tfvars value, always mounted (config.ts requires it on production and staging while PAYROLL is on).
# Replacing it would make every stored ID number unreadable, so it can't be destroyed by a plan.

resource "random_password" "payroll_pii_key" {
  length  = 64
  special = false

  lifecycle {
    prevent_destroy = true
  }
}

resource "google_secret_manager_secret" "payroll_pii_key" {
  project   = var.project_id
  secret_id = "mutaba3a-api-payroll-pii-key${local.suffix}"
  labels    = local.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  lifecycle {
    prevent_destroy = true
  }

  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret_version" "payroll_pii_key" {
  secret      = google_secret_manager_secret.payroll_pii_key.id
  secret_data = random_password.payroll_pii_key.result
}

resource "google_secret_manager_secret_iam_member" "api_reads_payroll_pii_key" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.payroll_pii_key.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}
