# MUT-1232 (ADR-444): the nightly moment goals job posts to the goals route with the job token at 04:10 Jerusalem, is
# named without a suffix in production, and is paused with the other jobs. It needs no switch. Providers are mocked:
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

run "nightly_job_with_the_job_token" {
  command = apply

  assert {
    condition = (
      google_cloud_scheduler_job.moments_goals.schedule == "10 4 * * *"
      && google_cloud_scheduler_job.moments_goals.time_zone == "Asia/Jerusalem"
      && google_cloud_scheduler_job.moments_goals.http_target[0].http_method == "POST"
      && google_cloud_scheduler_job.moments_goals.http_target[0].uri == "https://mutaba3a-api-test.a.run.example/jobs/v1/moments/goals"
      && google_cloud_scheduler_job.moments_goals.http_target[0].headers["X-Job-Token"] == random_password.job_token.result
    )
    error_message = "The job posts to the goals route with the job token, nightly at 04:10 Jerusalem."
  }
  assert {
    condition     = google_cloud_scheduler_job.moments_goals.name == "mutaba3a-moments-goals"
    error_message = "Production's job is named without a suffix."
  }
  assert {
    condition     = google_cloud_scheduler_job.moments_goals.paused == false
    error_message = "Running by default."
  }
}

run "paused_with_the_other_jobs" {
  command = apply

  variables {
    scheduler_paused = true
  }

  assert {
    condition     = google_cloud_scheduler_job.moments_goals.paused == true
    error_message = "scheduler_paused pauses it with the rest."
  }
}
