# MUT-2476: on-demand database backups are deleted daily, by an identity that can do nothing else. Only plans;
# providers are mocked:
#   terraform init -backend=false && terraform test

mock_provider "google" {
  mock_resource "google_service_account" {
    defaults = {
      name  = "projects/test-project/serviceAccounts/sa@test-project.iam.gserviceaccount.com"
      email = "sa@test-project.iam.gserviceaccount.com"
    }
  }
  mock_resource "google_cloud_run_v2_service" {
    defaults = {
      uri = "https://mutaba3a-api-test.a.run.example"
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
  image_tag      = "abc1234"
  hosts_file     = "../../../config/fixtures/hosts.placeholder.json"
  mail_reply_to  = "help@example.com"
  mail_daily_cap = 90
  alert_email    = "basel@example.com"
}

run "runs_daily_on_the_api_image_with_its_own_identity" {
  command = plan

  assert {
    condition     = toset(google_project_iam_custom_role.backup_cleanup[0].permissions) == toset(["cloudsql.backupRuns.delete", "cloudsql.backupRuns.list"])
    error_message = "The job's role may only list and delete backups."
  }
  assert {
    condition     = google_service_account.backup_cleanup[0].account_id != google_service_account.api.account_id
    error_message = "The API's identity must not be the one that deletes backups."
  }
  assert {
    condition = (
      endswith(google_cloud_run_v2_job.backup_cleanup[0].template[0].template[0].containers[0].image, "/mutaba3a-api:abc1234")
      && google_cloud_run_v2_job.backup_cleanup[0].template[0].template[0].containers[0].args == tolist(["dist/scripts/backup-cleanup.js"])
      && { for e in google_cloud_run_v2_job.backup_cleanup[0].template[0].template[0].containers[0].env : e.name => e.value } == { GCP_PROJECT = "test-project", SQL_INSTANCE = google_sql_database_instance.postgres.name }
    )
    error_message = "The job runs the released image's script on this stack's instance, with no secret."
  }
  assert {
    condition = (
      google_cloud_scheduler_job.backup_cleanup[0].schedule == "20 10 * * *"
      && google_cloud_scheduler_job.backup_cleanup[0].paused == false
      && endswith(google_cloud_scheduler_job.backup_cleanup[0].http_target[0].uri, "/projects/test-project/locations/me-west1/jobs/${google_cloud_run_v2_job.backup_cleanup[0].name}:run")
    )
    error_message = "Once a day: a longer gap lets a backup pass 14 days."
  }
  assert {
    condition     = toset(keys(google_monitoring_alert_policy.backup_cleanup)) == toset(["run_failed", "not_started"])
    error_message = "A failed run and a run that did not start both mail."
  }
}

run "no_backups_no_job" {
  command = plan
  variables {
    db_backup_enabled = false
  }
  assert {
    condition     = length(google_cloud_run_v2_job.backup_cleanup) == 0 && length(google_cloud_scheduler_job.backup_cleanup) == 0 && length(google_project_iam_custom_role.backup_cleanup) == 0 && length(google_monitoring_alert_policy.backup_cleanup) == 0
    error_message = "A stack without backups gets no cleanup."
  }
}
