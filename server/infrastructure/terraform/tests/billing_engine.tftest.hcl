# MUT-2571: the billing engine's variables, secrets and job exist only with billing_engine_enabled. Providers are mocked:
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
  project_id                  = "test-project"
  region                      = "europe-west1"
  image_tag                   = "test"
  hosts_file                  = "../../../config/fixtures/hosts.no-domain.json"
  billing_service_url         = "https://billing.example.test"
  billing_engine_token_secret = "billing-engine-token"
  billing_events_secret       = "billing-events-secret"
  identity_project_id         = "test-identity"
}

run "off_mounts_nothing" {
  command = apply

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if startswith(e.name, "BILLING_ENGINE") || e.name == "BILLING_EVENTS_SECRET" || e.name == "BILLING_SERVICE_URL"]) == 0
    error_message = "Off, the service gets none of the engine's variables."
  }
  assert {
    condition     = length(google_cloud_scheduler_job.billing_engine) == 0 && length(google_secret_manager_secret_iam_member.api_reads_billing_engine) == 0
    error_message = "Off, no job exists and no access is granted."
  }
}

run "on_mounts_the_keys_and_the_job" {
  command = apply

  variables {
    billing_engine_enabled = true
  }

  assert {
    condition     = toset([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.name if startswith(e.name, "BILLING_ENGINE") || e.name == "BILLING_EVENTS_SECRET" || e.name == "BILLING_SERVICE_URL"]) == toset(["BILLING_ENGINE", "BILLING_ENGINE_TOKEN", "BILLING_EVENTS_SECRET", "BILLING_SERVICE_URL"])
    error_message = "On, the service gets the switch, the URL and both secrets, and no operator key when none is named."
  }
  assert {
    condition     = google_cloud_scheduler_job.billing_engine[0].schedule == "*/5 * * * *"
    error_message = "The job runs every 5 minutes."
  }
}

run "on_without_its_events_secret_is_refused" {
  command = plan

  variables {
    billing_engine_enabled = true
    billing_events_secret  = ""
  }

  expect_failures = [google_cloud_scheduler_job.billing_engine]
}
