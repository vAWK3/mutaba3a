# MUT-2740 (ADR-809): no country's tax on our own prices ships on. BILLING_TAX_JURISDICTIONS reaches Cloud Run only when
# billing_tax_jurisdictions names a country. Providers are mocked:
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

run "default_is_none_and_sets_no_env" {
  command = plan

  assert {
    condition     = var.billing_tax_jurisdictions == ""
    error_message = "billing_tax_jurisdictions must default to none."
  }
  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "BILLING_TAX_JURISDICTIONS"]) == 0
    error_message = "With the default the service gets no BILLING_TAX_JURISDICTIONS."
  }
}

run "a_country_is_set_upper_cased_without_spaces" {
  command = plan

  variables {
    billing_tax_jurisdictions = "il, zz"
  }

  assert {
    condition     = [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "BILLING_TAX_JURISDICTIONS"] == ["IL,ZZ"]
    error_message = "The list reaches the service as BILLING_TAX_JURISDICTIONS=IL,ZZ."
  }
}

run "junk_is_refused_at_plan" {
  command = plan

  variables {
    billing_tax_jurisdictions = "ISR"
  }

  expect_failures = [var.billing_tax_jurisdictions]
}
