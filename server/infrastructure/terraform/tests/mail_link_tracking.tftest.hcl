# MUT-2052 (ADR-745): campaign mail is measured only with mail_link_tracking: then MAIL_LINK_TRACKING reaches Cloud Run and
# the daily conversions job posts to its route with the job token at 06:00 Jerusalem. Providers are mocked:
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
    condition     = length(google_cloud_scheduler_job.mail_conversions) == 0
    error_message = "No conversions job while nothing is measured."
  }
  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "MAIL_LINK_TRACKING"]) == 0
    error_message = "The service gets no MAIL_LINK_TRACKING by default."
  }
}

run "on_sets_the_switch_and_the_daily_job" {
  command = apply

  variables {
    mail_link_tracking = true
  }

  assert {
    condition     = one([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "MAIL_LINK_TRACKING"]) == "true"
    error_message = "mail_link_tracking = true sets MAIL_LINK_TRACKING=true."
  }
  assert {
    condition = (
      google_cloud_scheduler_job.mail_conversions[0].name == "mutaba3a-mail-conversions"
      && google_cloud_scheduler_job.mail_conversions[0].schedule == "0 6 * * *"
      && google_cloud_scheduler_job.mail_conversions[0].time_zone == "Asia/Jerusalem"
      && google_cloud_scheduler_job.mail_conversions[0].http_target[0].http_method == "POST"
      && google_cloud_scheduler_job.mail_conversions[0].http_target[0].uri == "https://mutaba3a-api-test.a.run.example/jobs/v1/mail/conversions"
      && google_cloud_scheduler_job.mail_conversions[0].http_target[0].headers["X-Job-Token"] == random_password.job_token.result
    )
    error_message = "The job posts to the conversions route with the job token, daily at 06:00 Jerusalem."
  }
}

run "paused_with_the_other_jobs" {
  command = apply

  variables {
    mail_link_tracking = true
    scheduler_paused   = true
  }

  assert {
    condition     = google_cloud_scheduler_job.mail_conversions[0].paused == true
    error_message = "scheduler_paused pauses it with the rest."
  }
}
