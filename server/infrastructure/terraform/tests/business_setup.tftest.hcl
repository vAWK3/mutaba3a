# MUT-2505 (ADR-806): the business setup switch sets its variable and mounts the page's token, and is off by default.
# Providers are mocked:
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

run "off_by_default" {
  command = apply

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if contains(["BUSINESS_SETUP", "SETUP_SERVICE_TOKEN"], e.name)]) == 0
    error_message = "With business_setup off the service gets neither variable."
  }
  assert {
    condition     = length(google_secret_manager_secret_iam_member.api_reads_setup_service_token) == 0
    error_message = "With business_setup off there is no access to the token."
  }
}

run "on_sets_the_switch_and_mounts_the_token" {
  command = apply

  variables {
    business_setup             = true
    setup_service_token_secret = "setup-service-token"
    identity_project_id        = "test-identity"
  }

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "BUSINESS_SETUP" && e.value == "true"]) == 1
    error_message = "business_setup sets BUSINESS_SETUP=true."
  }
  assert {
    condition     = one([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value_source[0].secret_key_ref[0].secret if e.name == "SETUP_SERVICE_TOKEN"]) == "setup-service-token"
    error_message = "SETUP_SERVICE_TOKEN is mounted from the named secret, never set as a value."
  }
  assert {
    condition     = google_secret_manager_secret_iam_member.api_reads_setup_service_token[0].role == "roles/secretmanager.secretAccessor"
    error_message = "The API's account can read the token."
  }
}

run "without_the_secret_is_refused" {
  command = plan

  variables {
    business_setup      = true
    identity_project_id = "test-identity"
  }

  expect_failures = [google_cloud_run_v2_service.api]
}

run "without_identity_is_refused" {
  command = plan

  variables {
    business_setup             = true
    setup_service_token_secret = "setup-service-token"
  }

  expect_failures = [google_cloud_run_v2_service.api]
}
