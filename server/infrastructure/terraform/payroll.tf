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

# MUT-1147 (epic MUT-989, ADR-396 d7; Basel, 2026-12-03: delete 7 years after leaving): the daily retention sweep. Deletes
# an employee's records (details, checklist, upload links, payslips, files and their storage objects) once seven years
# have passed since their end day, one audit row each. Idempotent, so a retry is safe. Only while payroll is on; the API
# answers 404 after the job token while PAYROLL is off.
resource "google_cloud_scheduler_job" "payroll_retention_sweep" {
  count = var.payroll ? 1 : 0

  project          = var.project_id
  name             = "mutaba3a-payroll-retention-sweep${local.suffix}"
  region           = var.region
  description      = "Payroll: deletes departed employees' records seven years after their end day (MUT-1147)."
  schedule         = "40 1 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 2
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/payroll/retention-sweep"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}

# MUT-2009 (epic MUT-2005, ADR-671): the daily sweep of contact imports: deletes the file and row of an import 24 hours
# after its commit, or 7 days after its upload. Idempotent. Epic MUT-2005: always scheduled, since the operator's
# `contact_import` grant opens imports to one person while CONTACT_IMPORT is off; with no imports it deletes nothing.
resource "google_cloud_scheduler_job" "contact_import_sweep" {
  count = 1

  project          = var.project_id
  name             = "mutaba3a-contact-import-sweep${local.suffix}"
  region           = var.region
  description      = "Contact imports: deletes expired import files and rows (MUT-2009)."
  schedule         = "50 1 * * *"
  time_zone        = "Asia/Jerusalem"
  attempt_deadline = "280s"
  paused           = local.scheduler_paused

  retry_config {
    retry_count = 2
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}/jobs/v1/contact-imports/sweep"
    headers = {
      "X-Job-Token"  = random_password.job_token.result
      "Content-Type" = "application/json"
    }
  }

  depends_on = [google_project_service.apis]
}
