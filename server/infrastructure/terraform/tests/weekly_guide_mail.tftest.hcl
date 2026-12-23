# MUT-2053 (ADR-745): the weekly guide mail is off by default; weekly_guide_mail sets WEEKLY_GUIDE_MAIL on Cloud Run and, with
# mail on, the Sunday job that posts to its route with the job token at 10:00 and 14:00 Jerusalem. Providers are mocked:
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

run "off_by_default_even_with_mail_on" {
  command = plan

  variables {
    mailer = "resend"
  }

  assert {
    condition     = length(google_cloud_scheduler_job.weekly_guide) == 0
    error_message = "No weekly guide job until weekly_guide_mail is on."
  }
  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "WEEKLY_GUIDE_MAIL"]) == 0
    error_message = "The service gets no WEEKLY_GUIDE_MAIL by default."
  }
}

run "on_sets_the_switch_and_the_sunday_job" {
  command = apply

  variables {
    mailer            = "resend"
    weekly_guide_mail = true
  }

  assert {
    condition     = one([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "WEEKLY_GUIDE_MAIL"]) == "true"
    error_message = "weekly_guide_mail = true sets WEEKLY_GUIDE_MAIL=true."
  }
  assert {
    condition = (
      google_cloud_scheduler_job.weekly_guide[0].name == "mutaba3a-weekly-guide-send"
      && google_cloud_scheduler_job.weekly_guide[0].schedule == "0 10,14 * * 0"
      && google_cloud_scheduler_job.weekly_guide[0].time_zone == "Asia/Jerusalem"
      && google_cloud_scheduler_job.weekly_guide[0].http_target[0].http_method == "POST"
      && google_cloud_scheduler_job.weekly_guide[0].http_target[0].uri == "https://mutaba3a-api-test.a.run.example/jobs/v1/weekly-guide/send"
      && google_cloud_scheduler_job.weekly_guide[0].http_target[0].headers["X-Job-Token"] == random_password.job_token.result
    )
    error_message = "The job posts to the weekly guide route with the job token, Sundays at 10:00 and 14:00 Jerusalem."
  }
}

run "never_without_mail" {
  command = plan

  variables {
    mailer            = "noop"
    weekly_guide_mail = true
  }

  assert {
    condition     = length(google_cloud_scheduler_job.weekly_guide) == 0
    error_message = "With no real mailer there is nothing to send."
  }
}
