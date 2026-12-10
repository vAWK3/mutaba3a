# MUT-1436 (epic MUT-1400): sending an issued document by SMS through an Israeli provider.
#
# document_sms = false (default): nothing is set and the SMS channel answers 404. The two secrets exist empty so the
# operator can add their values first (an empty secret mounted would stop the revision); document_sms = true mounts them,
# sets SMS_PROVIDER=http and the provider's url. The provider's delivery receipts go to POST /v1/sms/dlr, signed with the
# receipt secret. Sender id MTB3A must be registered with the provider. Steps: docs/operations/before-release.md.

locals {
  sms_on = var.document_sms
  sms_env = local.sms_on ? merge(
    { DOCUMENT_SMS = "true", SMS_PROVIDER = "http" },
    var.sms_provider_url == null ? {} : { SMS_PROVIDER_URL = var.sms_provider_url },
  ) : {}
  sms_secret_env = local.sms_on ? {
    SMS_PROVIDER_API_KEY = google_secret_manager_secret.sms_provider_api_key.secret_id
    SMS_DLR_SECRET       = google_secret_manager_secret.sms_dlr_secret.secret_id
  } : {}
}

resource "google_secret_manager_secret" "sms_provider_api_key" {
  project   = var.project_id
  secret_id = "mutaba3a-api-sms-provider-api-key${local.suffix}"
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

resource "google_secret_manager_secret" "sms_dlr_secret" {
  project   = var.project_id
  secret_id = "mutaba3a-api-sms-dlr-secret${local.suffix}"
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

resource "google_secret_manager_secret_iam_member" "api_reads_sms_provider_api_key" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.sms_provider_api_key.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}

resource "google_secret_manager_secret_iam_member" "api_reads_sms_dlr_secret" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.sms_dlr_secret.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}
