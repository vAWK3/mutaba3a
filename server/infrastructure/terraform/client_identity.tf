# MUT-1406 (epic MUT-1400, ADR-474 d3): the key that seals business profiles' ID numbers (PROFILE_PII_KEY), the tax
# identity's ת.ז. Generated here, never a tfvars value, always mounted (config.ts requires it on production and staging
# while CLIENT_IDENTITY is on). Replacing it would make every stored ID number unreadable, so a plan can't destroy it.

resource "random_password" "profile_pii_key" {
  length  = 64
  special = false

  lifecycle {
    prevent_destroy = true
  }
}

resource "google_secret_manager_secret" "profile_pii_key" {
  project   = var.project_id
  secret_id = "mutaba3a-api-profile-pii-key${local.suffix}"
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

resource "google_secret_manager_secret_version" "profile_pii_key" {
  secret      = google_secret_manager_secret.profile_pii_key.id
  secret_data = random_password.profile_pii_key.result
}

resource "google_secret_manager_secret_iam_member" "api_reads_profile_pii_key" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.profile_pii_key.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}
