# MUT-1970 (ADR-557): MALAFAT_SERVICE_TOKEN reaches Cloud Run only when malafat_service_token_secret names the existing
# secret; the secret is read as data and the API's service account gets secretAccessor on it. Providers are mocked:
#   terraform init -backend=false && terraform test

mock_provider "google" {
  mock_resource "google_service_account" {
    defaults = {
      name  = "projects/test-project/serviceAccounts/mutaba3a-api@test-project.iam.gserviceaccount.com"
      email = "mutaba3a-api@test-project.iam.gserviceaccount.com"
    }
  }
  mock_resource "google_cloud_run_v2_service" {
    defaults = {
      uri = "https://mutaba3a-api-test.a.run.example"
    }
  }
}
mock_provider "random" {}

variables {
  project_id = "test-project"
  region     = "europe-west1"
  image_tag  = "test"
  hosts_file = "../../../config/fixtures/hosts.no-domain.json"
}

run "unset_mounts_nothing" {
  command = apply

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "MALAFAT_SERVICE_TOKEN"]) == 0
    error_message = "With malafat_service_token_secret empty the service gets no MALAFAT_SERVICE_TOKEN."
  }
  assert {
    condition     = length(google_secret_manager_secret_iam_member.api_reads_malafat_service_token) == 0
    error_message = "With malafat_service_token_secret empty no access is granted."
  }
}

run "set_mounts_the_existing_secret" {
  command = apply

  variables {
    malafat_service_token_secret = "malafat-service-token"
  }

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "MALAFAT_SERVICE_TOKEN" && e.value_source[0].secret_key_ref[0].secret == "malafat-service-token" && e.value_source[0].secret_key_ref[0].version == "latest"]) == 1
    error_message = "MALAFAT_SERVICE_TOKEN must come from the named secret, latest version."
  }
  assert {
    condition     = google_secret_manager_secret_iam_member.api_reads_malafat_service_token[0].role == "roles/secretmanager.secretAccessor"
    error_message = "The API's service account must hold secretAccessor on the secret."
  }
}
