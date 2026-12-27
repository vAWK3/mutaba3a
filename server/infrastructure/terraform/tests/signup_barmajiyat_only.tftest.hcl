# MUT-2598: closing MTB3A's own signup ships off. SIGNUP_BARMAJIYAT_ONLY reaches Cloud Run only once
# signup_barmajiyat_only, and the plan fails without identity_project_id. Providers are mocked:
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

run "off_by_default_no_env" {
  command = apply

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "SIGNUP_BARMAJIYAT_ONLY"]) == 0
    error_message = "With signup_barmajiyat_only off the service gets no SIGNUP_BARMAJIYAT_ONLY."
  }
}

run "on_sets_the_env" {
  command = apply

  variables {
    signup_barmajiyat_only = true
    identity_project_id    = "test-identity"
  }

  assert {
    condition     = [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "SIGNUP_BARMAJIYAT_ONLY"] == ["true"]
    error_message = "With signup_barmajiyat_only on the service gets SIGNUP_BARMAJIYAT_ONLY=true."
  }
}

run "refused_without_identity" {
  command = plan

  variables {
    signup_barmajiyat_only = true
  }

  expect_failures = [google_cloud_run_v2_service.api]
}
