# 2026-12-17 Mthool outage: on the production project (config/gcp.json) the plan fails when a partner door's service token secret is
# unset, so a release can never drop MTHOOL_SERVICE_TOKEN or MALAFAT_SERVICE_TOKEN again. Other projects are unaffected.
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

run "other_project_may_leave_both_unset" {
  command = plan

  assert {
    condition     = length(local.partner_tokens_missing) == 2 && !local.is_production_project
    error_message = "A project that is not the production project keeps both secrets optional."
  }
}

run "production_without_mthool_fails" {
  command = plan

  variables {
    gcp_config_file              = "../../../config/fixtures/gcp.test-project.json"
    malafat_service_token_secret = "malafat-service-token"
  }

  expect_failures = [google_cloud_run_v2_service.api]
}

run "production_without_malafat_fails" {
  command = plan

  variables {
    gcp_config_file             = "../../../config/fixtures/gcp.test-project.json"
    mthool_service_token_secret = "mthool-service-token"
  }

  expect_failures = [google_cloud_run_v2_service.api]
}

run "production_with_both_plans" {
  command = plan

  variables {
    gcp_config_file              = "../../../config/fixtures/gcp.test-project.json"
    mthool_service_token_secret  = "mthool-service-token"
    malafat_service_token_secret = "malafat-service-token"
  }

  assert {
    condition     = length(local.partner_tokens_missing) == 0
    error_message = "Both secrets set: nothing is missing on the production project."
  }
}
