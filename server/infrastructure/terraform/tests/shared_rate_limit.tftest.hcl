# MUT-872 (ADR-550): the rate limits are counted in Upstash, so max_instances may rise; the two Upstash secrets (made by hand, read as data sources) reach the API as secret env. Providers are mocked; nothing is applied:
#   terraform init -backend=false && terraform test

mock_provider "google" {
  mock_resource "google_service_account" {
    defaults = {
      name  = "projects/test-project/serviceAccounts/mutaba3a-api@test-project.iam.gserviceaccount.com"
      email = "mutaba3a-api@test-project.iam.gserviceaccount.com"
    }
  }
}
mock_provider "random" {}

variables {
  project_id = "test-project"
  region     = "europe-west1"
  image_tag  = "test"
}

run "one_instance_by_default_and_the_upstash_secrets_reach_the_api" {
  command = plan

  assert {
    condition     = var.max_instances == 1
    error_message = "max_instances stays 1 until Basel raises it."
  }

  assert {
    condition     = data.google_secret_manager_secret.upstash_url.secret_id == "mutaba3a-api-upstash-redis-rest-url" && data.google_secret_manager_secret.upstash_token.secret_id == "mutaba3a-api-upstash-redis-rest-token"
    error_message = "The Upstash secrets follow the mutaba3a-api-* pattern."
  }

  assert {
    condition     = length([for v in values(google_secret_manager_secret_iam_member.api_reads_upstash) : v if v.role == "roles/secretmanager.secretAccessor"]) == 2
    error_message = "The API's service account reads both Upstash secrets."
  }

  assert {
    condition = length([
      for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e
      if contains(["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"], e.name) && length(e.value_source) == 1 && e.value == null
    ]) == 2
    error_message = "Both Upstash values come from Secret Manager, never a plain env value."
  }
}

run "two_instances_are_accepted_now_that_limits_are_shared" {
  command = plan

  variables {
    max_instances = 2 # 2 x 10 x 2 + 10 = 50 <= 50
  }

  assert {
    condition     = google_cloud_run_v2_service.api.template[0].scaling[0].max_instance_count == 2
    error_message = "max_instances = 2 must reach Cloud Run once the rate limits are shared."
  }
}

run "more_instances_than_the_database_can_serve_are_still_refused" {
  command = plan

  variables {
    max_instances = 3 # 2 x 10 x 3 + 10 = 70 > 50
  }

  expect_failures = [google_secret_manager_secret_version.database_url]
}

run "an_absurd_ceiling_is_refused" {
  command = plan

  variables {
    max_instances = 11
  }

  expect_failures = [var.max_instances]
}
