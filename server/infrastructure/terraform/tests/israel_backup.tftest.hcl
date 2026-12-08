# MUT-1211 (ADR-433 decision 3, ADR-453): the GCP side of the weekly Israeli backup. Off (the default) creates nothing;
# on, the job runs in var.region, weekly from Scheduler, reaches AWS by web identity only (no AWS key in its
# environment), and a failed run mails Basel. The AWS side has its own test (infrastructure/israel-backup/tests).
# Only plans; providers are mocked:
#   terraform init -backend=false && terraform test

mock_provider "google" {
  mock_resource "google_service_account" {
    defaults = {
      name      = "projects/test-project/serviceAccounts/israel-backup@test-project.iam.gserviceaccount.com"
      email     = "israel-backup@test-project.iam.gserviceaccount.com"
      unique_id = "104857600000000000001"
    }
  }
  mock_resource "google_cloud_run_v2_service" {
    defaults = {
      uri = "https://mutaba3a-api-test.a.run.example"
    }
  }
  mock_data "google_project" {
    defaults = {
      number = "123456789012"
    }
  }
}
mock_provider "google" {
  alias = "billing"
}
mock_provider "random" {}

variables {
  project_id     = "test-project"
  region         = "me-west1"
  image_tag      = "test"
  hosts_file     = "../../../config/fixtures/hosts.placeholder.json"
  mail_reply_to  = "help@example.com"
  mail_daily_cap = 90
  alert_email    = "basel@example.com"
}

run "off_by_default_creates_nothing" {
  command = plan

  assert {
    condition = (
      length(google_cloud_run_v2_job.israel_backup) == 0
      && length(google_cloud_scheduler_job.israel_backup) == 0
      && length(google_service_account.israel_backup) == 0
      && length(google_service_account.israel_backup_invoker) == 0
      && length(google_project_iam_member.israel_backup_sql_client) == 0
      && length(google_storage_bucket_iam_member.israel_backup_reads_attachments) == 0
      && length(google_monitoring_alert_policy.israel_backup) == 0
    )
    error_message = "israel_backup_enabled defaults to false: merging MUT-1211 creates nothing."
  }
}

run "on_runs_weekly_in_the_stack_region" {
  command = plan

  variables {
    israel_backup_enabled        = true
    israel_backup_image_tag      = "b1"
    israel_backup_age_recipients = ["age1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq", "age1zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz"]
    israel_backup_aws_role_arn   = "arn:aws:iam::123456789012:role/mtb3a-israel-backup-writer"
    israel_backup_weekly_bucket  = "mtb3a-il-backup-weekly-123456789012"
    israel_backup_quarter_bucket = "mtb3a-il-backup-quarter-123456789012"
  }

  assert {
    condition     = google_cloud_run_v2_job.israel_backup[0].location == var.region && google_cloud_scheduler_job.israel_backup[0].region == var.region
    error_message = "The job and its trigger run in the stack's own region (me-west1 for production-il)."
  }

  assert {
    condition = (
      google_cloud_scheduler_job.israel_backup[0].schedule == "0 3 * * 0"
      && google_cloud_scheduler_job.israel_backup[0].time_zone == "Asia/Jerusalem"
      && google_cloud_scheduler_job.israel_backup[0].http_target[0].uri == "https://run.googleapis.com/v2/projects/test-project/locations/me-west1/jobs/mutaba3a-israel-backup:run"
    )
    error_message = "Scheduler starts the job every Sunday at 03:00 Israel time."
  }

  assert {
    condition = (
      google_cloud_run_v2_job.israel_backup[0].template[0].template[0].containers[0].image == "me-west1-docker.pkg.dev/test-project/mutaba3a/mutaba3a-israel-backup:b1"
      && length(google_cloud_run_v2_job.israel_backup[0].template[0].template[0].volumes[0].cloud_sql_instance) == 1
    )
    error_message = "The job runs the israel-backup image and reaches the stack's own Cloud SQL instance."
  }

  assert {
    condition = alltrue([
      for e in google_cloud_run_v2_job.israel_backup[0].template[0].template[0].containers[0].env :
      !contains(["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_PROFILE"], e.name)
    ])
    error_message = "AC2: the job reaches AWS only by web identity; no AWS key in its environment."
  }

  assert {
    condition = {
      for e in google_cloud_run_v2_job.israel_backup[0].template[0].template[0].containers[0].env : e.name => e.value if e.value != null && e.value != ""
      } == {
      BACKUP_BUCKETS    = "test-project-mutaba3a-attachments"
      AGE_RECIPIENTS    = "age1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq,age1zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz"
      AWS_ROLE_ARN      = "arn:aws:iam::123456789012:role/mtb3a-israel-backup-writer"
      AWS_REGION        = "il-central-1"
      S3_WEEKLY_BUCKET  = "mtb3a-il-backup-weekly-123456789012"
      S3_QUARTER_BUCKET = "mtb3a-il-backup-quarter-123456789012"
    }
    error_message = "The job gets the stored-file bucket, the two age recipients, the role, il-central-1 and the two S3 buckets; the database URL only from Secret Manager."
  }

  assert {
    condition     = google_storage_bucket_iam_member.israel_backup_reads_attachments[0].role == "roles/storage.objectViewer"
    error_message = "The job only reads the stored files."
  }

  assert {
    condition     = length(google_monitoring_alert_policy.israel_backup) == 2 && google_monitoring_alert_policy.israel_backup["run_failed"].conditions[0].condition_matched_log[0].filter == "resource.type=\"cloud_run_job\" AND resource.labels.job_name=\"mutaba3a-israel-backup\" AND severity>=ERROR"
    error_message = "AC7: a failed run, or a run Scheduler couldn't start, raises an alert."
  }
}

run "on_needs_two_recipients" {
  command = plan

  variables {
    israel_backup_enabled        = true
    israel_backup_image_tag      = "b1"
    israel_backup_age_recipients = ["age1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq"]
    israel_backup_aws_role_arn   = "arn:aws:iam::123456789012:role/mtb3a-israel-backup-writer"
    israel_backup_weekly_bucket  = "w"
    israel_backup_quarter_bucket = "q"
  }

  expect_failures = [google_cloud_run_v2_job.israel_backup]
}

run "on_needs_the_alert_email" {
  command = plan

  variables {
    alert_email                  = ""
    israel_backup_enabled        = true
    israel_backup_image_tag      = "b1"
    israel_backup_age_recipients = ["age1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq", "age1zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz"]
    israel_backup_aws_role_arn   = "arn:aws:iam::123456789012:role/mtb3a-israel-backup-writer"
    israel_backup_weekly_bucket  = "w"
    israel_backup_quarter_bucket = "q"
  }

  expect_failures = [google_cloud_run_v2_job.israel_backup]
}

run "refuses_an_age_private_key" {
  command = plan

  variables {
    israel_backup_age_recipients = ["AGE-SECRET-KEY-1QQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ"]
  }

  expect_failures = [var.israel_backup_age_recipients]
}
