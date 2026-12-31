# MUT-2398 (ADR-774): Makhzan reaches Cloud Run only with its address and both secrets named; the secrets are read as data and
# the API's service account gets secretAccessor on them. Providers are mocked:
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
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if startswith(e.name, "MAKHZAN_")]) == 0
    error_message = "With the variables empty the service gets no MAKHZAN_ setting."
  }
  assert {
    condition     = length(google_secret_manager_secret_iam_member.api_reads_makhzan) == 0 && length(google_cloud_scheduler_job.makhzan_sweep) == 0 && length(google_cloud_scheduler_job.makhzan_papers) == 0
    error_message = "With the variables empty no access is granted and no job exists."
  }
}

run "set_mounts_the_existing_secrets_and_the_sweep" {
  command = apply

  variables {
    makhzan_url                   = "https://makhzan-api-test.a.run.example"
    makhzan_key_secret            = "makhzan-key-for-mtb3a"
    makhzan_webhook_secret_secret = "makhzan-webhook-secret-for-mtb3a"
  }

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "MAKHZAN_URL" && e.value == "https://makhzan-api-test.a.run.example"]) == 1
    error_message = "MAKHZAN_URL must be the address given."
  }
  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "MAKHZAN_SERVICE_KEY" && try(e.value_source[0].secret_key_ref[0].secret, "") == "makhzan-key-for-mtb3a" && try(e.value_source[0].secret_key_ref[0].version, "") == "latest"]) == 1
    error_message = "MAKHZAN_SERVICE_KEY must come from its secret, latest version."
  }
  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "MAKHZAN_WEBHOOK_SECRET" && try(e.value_source[0].secret_key_ref[0].secret, "") == "makhzan-webhook-secret-for-mtb3a" && try(e.value_source[0].secret_key_ref[0].version, "") == "latest"]) == 1
    error_message = "MAKHZAN_WEBHOOK_SECRET must come from its secret, latest version."
  }
  assert {
    condition     = length(google_secret_manager_secret_iam_member.api_reads_makhzan) == 2 && alltrue([for m in google_secret_manager_secret_iam_member.api_reads_makhzan : m.role == "roles/secretmanager.secretAccessor"])
    error_message = "The API's service account must hold secretAccessor on both secrets."
  }
  assert {
    condition     = google_cloud_scheduler_job.makhzan_sweep[0].schedule == "* * * * *" && endswith(google_cloud_scheduler_job.makhzan_sweep[0].http_target[0].uri, "/jobs/v1/makhzan/sweep")
    error_message = "The sweep must run every minute."
  }
  assert {
    condition     = google_cloud_scheduler_job.makhzan_papers[0].schedule == "*/5 * * * *" && endswith(google_cloud_scheduler_job.makhzan_papers[0].http_target[0].uri, "/jobs/v1/makhzan/papers")
    error_message = "The papers' job must run every 5 minutes."
  }
}

run "some_but_not_all_is_refused" {
  command = plan

  variables {
    makhzan_url        = "https://makhzan-api-test.a.run.example"
    makhzan_key_secret = "makhzan-key-for-mtb3a"
  }

  expect_failures = [google_cloud_run_v2_service.api]
}

run "plain_http_is_refused" {
  command = plan

  variables {
    makhzan_url = "http://makhzan-api-test.a.run.example"
  }

  expect_failures = [var.makhzan_url]
}
