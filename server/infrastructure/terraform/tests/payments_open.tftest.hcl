# ADR-811: payments ship closed. PAYMENTS_OPEN reaches Cloud Run only once its variable is set, so neither a deploy nor
# plan_checkout sells anything. Providers are mocked:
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

run "off_by_default_even_with_the_plans_on" {
  command = apply

  variables {
    plan_checkout = true
  }

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "PAYMENTS_OPEN"]) == 0
    error_message = "With payments_open off the service gets no PAYMENTS_OPEN."
  }
}

run "on_sets_it" {
  command = apply

  variables {
    payments_open = true
  }

  assert {
    condition     = [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "PAYMENTS_OPEN"] == ["true"]
    error_message = "With payments_open on the service gets PAYMENTS_OPEN=true."
  }
}
