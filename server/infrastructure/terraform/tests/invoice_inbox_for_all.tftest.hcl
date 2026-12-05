# MUT-1294: the invoice inbox opens per person (the operator's `invoice_inbox` grant) unless invoice_inbox_for_all.
# INVOICE_INBOX_FOR_ALL reaches Cloud Run only with the inbox itself on. Providers are mocked:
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

run "grant_only_by_default" {
  command = plan

  variables {
    server_ocr_enabled    = true
    invoice_inbox_enabled = true
  }

  assert {
    condition     = var.invoice_inbox_for_all == false
    error_message = "invoice_inbox_for_all must default to false: the operator's grant decides."
  }
  assert {
    condition     = [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "INVOICE_INBOX"] == ["true"]
    error_message = "With the inbox on the API gets INVOICE_INBOX=true."
  }
  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "INVOICE_INBOX_FOR_ALL"]) == 0
    error_message = "With invoice_inbox_for_all off the API gets no INVOICE_INBOX_FOR_ALL."
  }
}

run "for_all_sets_the_switch" {
  command = plan

  variables {
    server_ocr_enabled    = true
    invoice_inbox_enabled = true
    invoice_inbox_for_all = true
  }

  assert {
    condition     = [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "INVOICE_INBOX_FOR_ALL"] == ["true"]
    error_message = "With invoice_inbox_for_all on the API gets INVOICE_INBOX_FOR_ALL=true."
  }
}

run "for_all_does_nothing_with_the_inbox_off" {
  command = plan

  variables {
    invoice_inbox_for_all = true
  }

  assert {
    condition     = [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "INVOICE_INBOX"] == ["false"]
    error_message = "With the inbox off the API gets INVOICE_INBOX=false."
  }
  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "INVOICE_INBOX_FOR_ALL"]) == 0
    error_message = "With the inbox off the API gets no INVOICE_INBOX_FOR_ALL."
  }
}
