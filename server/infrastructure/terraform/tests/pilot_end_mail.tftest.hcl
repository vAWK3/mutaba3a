# MUT-1104 (ADR-388): the daily pilot-end mail job exists only with mail, Stripe and PILOT_END all on, and calls
# /jobs/v1/billing/pilot-end with the job token at 09:30 Jerusalem time. Providers are mocked:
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
  project_id     = "test-project"
  region         = "europe-west1"
  image_tag      = "test"
  hosts_file     = "../../../config/fixtures/hosts.placeholder.json"
  mail_reply_to  = "help@example.com"
  mail_daily_cap = 90
}

run "no_job_by_default" {
  command = plan

  assert {
    condition     = length(google_cloud_scheduler_job.pilot_end) == 0
    error_message = "With PILOT_END off there is no pilot-end mail job."
  }
}

run "no_job_without_the_flag" {
  command = plan

  variables {
    mailer         = "resend"
    stripe_enabled = true
  }

  assert {
    condition     = length(google_cloud_scheduler_job.pilot_end) == 0
    error_message = "Mail and Stripe on, pilot_end off: no job."
  }
}

run "no_job_without_stripe" {
  command = plan

  variables {
    mailer    = "resend"
    pilot_end = true
  }

  assert {
    condition     = length(google_cloud_scheduler_job.pilot_end) == 0
    error_message = "Without Stripe the offer and the Subscribe step lead nowhere: no job."
  }
}

run "mail_stripe_and_the_flag_schedule_the_daily_job" {
  command = apply

  variables {
    mailer         = "resend"
    stripe_enabled = true
    pilot_end      = true
  }

  assert {
    condition = (
      google_cloud_scheduler_job.pilot_end[0].name == "mutaba3a-pilot-end"
      && google_cloud_scheduler_job.pilot_end[0].schedule == "30 9 * * *"
      && google_cloud_scheduler_job.pilot_end[0].time_zone == "Asia/Jerusalem"
      && google_cloud_scheduler_job.pilot_end[0].attempt_deadline == "280s"
    )
    error_message = "One daily job at 09:30 Jerusalem time, before the 10:00 jobs."
  }

  assert {
    condition = (
      google_cloud_scheduler_job.pilot_end[0].http_target[0].uri == "https://mutaba3a-api-test.a.run.example/jobs/v1/billing/pilot-end"
      && google_cloud_scheduler_job.pilot_end[0].http_target[0].http_method == "POST"
      && google_cloud_scheduler_job.pilot_end[0].http_target[0].headers["X-Job-Token"] == random_password.job_token.result
    )
    error_message = "The job posts to the pilot-end route with the job token."
  }
}
