# BAR-38: EMAIL_CODE_URL and EMAIL_CODE_SECRET reach Cloud Run only when both email_code_service_* are set; the
# secret is read as data and the API service account gets secretAccessor on it. Providers are mocked:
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
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "EMAIL_CODE_URL" || e.name == "EMAIL_CODE_SECRET"]) == 0
    error_message = "With the email-code variables empty the service gets neither variable."
  }
  assert {
    condition     = length(google_secret_manager_secret_iam_member.api_reads_email_code_service_secret) == 0
    error_message = "With the email-code variables empty no access is granted."
  }
}

run "set_mounts_url_and_secret" {
  command = apply

  variables {
    email_code_service_url    = "https://codes.brmajiyat.com"
    email_code_service_secret = "identity-email-code-secret"
  }

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "EMAIL_CODE_URL" && e.value == "https://codes.brmajiyat.com"]) == 1
    error_message = "EMAIL_CODE_URL must carry the service URL."
  }
  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "EMAIL_CODE_SECRET" && e.value_source[0].secret_key_ref[0].secret == "identity-email-code-secret" && e.value_source[0].secret_key_ref[0].version == "latest"]) == 1
    error_message = "EMAIL_CODE_SECRET must come from the named secret, latest version."
  }
  assert {
    condition     = google_secret_manager_secret_iam_member.api_reads_email_code_service_secret[0].role == "roles/secretmanager.secretAccessor"
    error_message = "The API's service account must hold secretAccessor on the secret."
  }
}

run "url_without_secret_mounts_nothing" {
  command = apply

  variables {
    email_code_service_url = "https://codes.brmajiyat.com"
  }

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "EMAIL_CODE_URL"]) == 0
    error_message = "Both variables are needed; a URL alone mounts nothing."
  }
}
