# MUT-1297 (ADR-458): invoice copies by email. Off by default; on, the API gets INVOICE_COPIES=true and the inbound
# webhook's secret; on without the inbox, the plan fails. Providers are mocked:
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
  project_id = "test-project"
  region     = "europe-west1"
  image_tag  = "test"
  hosts_file = "../../../config/fixtures/hosts.no-domain.json"
}

run "off_by_default" {
  command = plan

  variables {
    server_ocr_enabled    = true
    invoice_inbox_enabled = true
  }

  assert {
    condition     = var.invoice_copies == false
    error_message = "invoice_copies must default to false."
  }
  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "INVOICE_COPIES"]) == 0
    error_message = "Off, the API gets no INVOICE_COPIES."
  }
  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "INBOUND_HMAC_SECRET"]) == 0
    error_message = "Off (and email_receipts off), the API mounts no INBOUND_HMAC_SECRET."
  }
}

run "on_sets_the_switch_and_mounts_the_secret" {
  command = plan

  variables {
    server_ocr_enabled    = true
    invoice_inbox_enabled = true
    invoice_copies        = true
  }

  assert {
    condition     = [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "INVOICE_COPIES"] == ["true"]
    error_message = "On, the API gets INVOICE_COPIES=true."
  }
  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "INBOUND_HMAC_SECRET"]) == 1
    error_message = "On, the API mounts INBOUND_HMAC_SECRET even with email_receipts off."
  }
}

run "on_without_the_inbox_fails" {
  command = plan

  variables {
    invoice_copies = true
  }

  expect_failures = [google_cloud_run_v2_service.api]
}
