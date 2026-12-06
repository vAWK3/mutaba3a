# MUT-1230 (ADR-445): the nightly moments learning job posts to the learn route with the job token at 04:40 Jerusalem, is
# named without a suffix in production, and is paused with the other jobs. The route itself does nothing while MOMENTS_LEARNING is off. Providers are mocked:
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
      google_cloud_scheduler_job.moments_learn.schedule == "40 4 * * *"
      && google_cloud_scheduler_job.moments_learn.time_zone == "Asia/Jerusalem"
      && google_cloud_scheduler_job.moments_learn.http_target[0].http_method == "POST"
      && google_cloud_scheduler_job.moments_learn.http_target[0].uri == "https://mutaba3a-api-test.a.run.example/jobs/v1/moments/learn"
      && google_cloud_scheduler_job.moments_learn.http_target[0].headers["X-Job-Token"] == random_password.job_token.result
    )
    error_message = "The job posts to the learn route with the job token, nightly at 04:10 Jerusalem."
  }
  assert {
    condition     = google_cloud_scheduler_job.moments_learn.name == "mutaba3a-moments-learn"
    error_message = "Production's job is named without a suffix."
  }
  assert {
    condition     = google_cloud_scheduler_job.moments_learn.paused == false
    error_message = "Running by default."
  }
}

run "paused_with_the_other_jobs" {
  command = apply

  variables {
    scheduler_paused = true
  }

  assert {
    condition     = google_cloud_scheduler_job.moments_learn.paused == true
    error_message = "scheduler_paused pauses it with the rest."
  }
}
