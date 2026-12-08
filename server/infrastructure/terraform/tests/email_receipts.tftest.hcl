# MUT-1080 (epic MUT-1067): receipts by email (email_receipts.tf). Off by default: the HMAC key exists (so the Worker's
# copy survives a switch off and on) but the API gets neither EMAIL_RECEIPTS nor INBOUND_HMAC_SECRET, and there is no
# upkeep job. On: both, plus the daily job at 00:10 Jerusalem with the job token. The API must also get READ_QUEUE,
# API_ORIGIN and READ_INVOKER_SA, or config.ts refuses to start on production. Providers are mocked:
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
  mock_data "google_project" {
    defaults = {
      number = "123456789012"
    }
  }
}
mock_provider "random" {}

variables {
  project_id  = "test-project"
  region      = "europe-west1"
  image_tag   = "abc1234"
  environment = "production"
  hosts_file  = "../../../config/fixtures/hosts.no-domain.json"
}

run "off_by_default" {
  command = plan

  assert {
    condition     = var.email_receipts == false && var.email_receipts_all_paid == false
    error_message = "email_receipts and email_receipts_all_paid default to false: merging turns nothing on."
  }

  assert {
    condition = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.name if contains(
      ["EMAIL_RECEIPTS", "EMAIL_RECEIPTS_ALL_PAID", "EMAIL_RECEIPTS_AUTO_FORWARD", "INBOUND_HMAC_SECRET"], e.name
    )]) == 0
    error_message = "Off, the API gets none of the receipts-by-email env."
  }

  assert {
    condition     = length(google_cloud_scheduler_job.receipt_email_maintenance) == 0
    error_message = "Off, there is no upkeep job."
  }

  assert {
    condition     = length(google_logging_metric.receipt_email_received) == 0 && length(google_monitoring_dashboard.receipt_email) == 0
    error_message = "Off, there is no outcome metric and no dashboard (merging adds nothing)."
  }

  assert {
    condition     = google_secret_manager_secret.inbound_hmac_secret.secret_id == "mutaba3a-api-inbound-hmac-secret"
    error_message = "The HMAC key always exists, under the name the go-live steps read (production has no suffix)."
  }
}

run "on" {
  # apply (mocked), so the job's URI is known.
  command = apply

  variables {
    email_receipts = true
  }

  assert {
    condition     = [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "EMAIL_RECEIPTS"] == ["true"]
    error_message = "On, the API gets EMAIL_RECEIPTS=true, exactly once."
  }

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.name if e.name == "EMAIL_RECEIPTS_ALL_PAID"]) == 0
    error_message = "Stage 1: EMAIL_RECEIPTS_ALL_PAID stays unset until email_receipts_all_paid."
  }

  assert {
    condition = [for e in google_cloud_run_v2_service.api.template[0].containers[0].env :
      e.value_source[0].secret_key_ref[0].secret if e.name == "INBOUND_HMAC_SECRET"
    ] == ["mutaba3a-api-inbound-hmac-secret"]
    error_message = "On, INBOUND_HMAC_SECRET is mounted from Secret Manager, exactly once."
  }

  assert {
    condition = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.name if contains(
      ["READ_QUEUE", "API_ORIGIN", "READ_INVOKER_SA"], e.name
    )]) == 3
    error_message = "On production, config.ts needs READ_QUEUE, API_ORIGIN and READ_INVOKER_SA beside the HMAC key."
  }

  assert {
    condition     = length(google_cloud_scheduler_job.receipt_email_maintenance) == 1
    error_message = "On, the daily upkeep job exists."
  }

  assert {
    condition = (
      google_cloud_scheduler_job.receipt_email_maintenance[0].schedule == "10 0 * * *" &&
      google_cloud_scheduler_job.receipt_email_maintenance[0].time_zone == "Asia/Jerusalem" &&
      google_cloud_scheduler_job.receipt_email_maintenance[0].http_target[0].uri == "https://mutaba3a-api-test.a.run.example/jobs/v1/receipt-email/maintenance" &&
      google_cloud_scheduler_job.receipt_email_maintenance[0].http_target[0].http_method == "POST" &&
      google_cloud_scheduler_job.receipt_email_maintenance[0].http_target[0].headers["X-Job-Token"] == random_password.job_token.result
    )
    error_message = "The upkeep job POSTs /jobs/v1/receipt-email/maintenance daily at 00:10 Jerusalem with the job token."
  }
}

run "outcome_chart" {
  command = plan

  variables {
    email_receipts = true
  }

  assert {
    condition = (
      google_logging_metric.receipt_email_received[0].name == "receipt_email_received" &&
      strcontains(google_logging_metric.receipt_email_received[0].filter, "resource.labels.service_name=\"mutaba3a-api\"") &&
      strcontains(google_logging_metric.receipt_email_received[0].filter, "jsonPayload.event=\"receipt_email_received\"") &&
      google_logging_metric.receipt_email_received[0].label_extractors["outcome"] == "EXTRACT(jsonPayload.outcome)"
    )
    error_message = "The metric counts the API's receipt_email_received lines by outcome."
  }

  assert {
    condition     = length(google_monitoring_dashboard.receipt_email) == 1
    error_message = "On, the outcome dashboard exists."
  }
}

run "stage_3_and_kill_switch" {
  command = plan

  variables {
    email_receipts              = true
    email_receipts_all_paid     = true
    email_receipts_auto_forward = false
  }

  assert {
    condition     = [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "EMAIL_RECEIPTS_ALL_PAID"] == ["true"]
    error_message = "email_receipts_all_paid sets EMAIL_RECEIPTS_ALL_PAID=true."
  }

  assert {
    condition     = [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "EMAIL_RECEIPTS_AUTO_FORWARD"] == ["false"]
    error_message = "email_receipts_auto_forward = false sets the kill switch EMAIL_RECEIPTS_AUTO_FORWARD=false."
  }
}

run "needs_server_ocr" {
  command = plan

  variables {
    server_ocr_enabled = false
    email_receipts     = true
  }

  expect_failures = [google_cloud_run_v2_service.api]
}

run "all_paid_needs_the_switch" {
  command = plan

  variables {
    email_receipts_all_paid = true
  }

  expect_failures = [google_cloud_run_v2_service.api]
}
