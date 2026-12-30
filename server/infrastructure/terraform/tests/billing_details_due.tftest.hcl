# MUT-2743: a deadline for the billing details needs the form that ends it (CORE_INVOICING); alone it fails the plan. Providers are mocked:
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

run "the_deadline_alone_fails_the_plan" {
  command = plan

  variables {
    billing_details_due = "2027-02-01"
  }

  expect_failures = [google_cloud_run_v2_service.api]
}

run "with_core_invoicing_both_reach_the_service" {
  command = plan

  variables {
    billing_details_due = "2027-02-01"
    core_invoicing      = true
  }

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.name if contains(["BILLING_DETAILS_DUE", "CORE_INVOICING"], e.name)]) == 2
    error_message = "The deadline and the switch reach the service together."
  }
}
