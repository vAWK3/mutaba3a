# MUT-1851 (ADR-801 d11): CLIENT_ANSWERS reaches Cloud Run only with the offices it is for. Providers are mocked:
#   terraform init -backend=false && terraform test -filter=tests/client_answers.tftest.hcl

mock_provider "google" {
  mock_resource "google_service_account" {
    defaults = {
      name  = "projects/test-project/serviceAccounts/mutaba3a-api@test-project.iam.gserviceaccount.com"
      email = "mutaba3a-api@test-project.iam.gserviceaccount.com"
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

run "off_sets_nothing" {
  command = plan

  variables {
    client_answers_offices = ["0b9a1c5e-5a55-4a3c-9d0e-6f1d2c3b4a5f"]
  }
  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if startswith(e.name, "CLIENT_ANSWERS")]) == 0
    error_message = "With client_answers off the service gets neither variable."
  }
}

run "on_names_its_offices" {
  command = plan

  variables {
    client_answers         = true
    client_answers_offices = ["0b9a1c5e-5a55-4a3c-9d0e-6f1d2c3b4a5f", "1c9a1c5e-5a55-4a3c-9d0e-6f1d2c3b4a5f"]
  }
  assert {
    condition     = join(";", [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : "${e.name}=${e.value}" if startswith(e.name, "CLIENT_ANSWERS")]) == "CLIENT_ANSWERS=true;CLIENT_ANSWERS_OFFICES=0b9a1c5e-5a55-4a3c-9d0e-6f1d2c3b4a5f,1c9a1c5e-5a55-4a3c-9d0e-6f1d2c3b4a5f"
    error_message = "client_answers sets both variables."
  }
}

run "on_for_nobody_is_refused" {
  command = plan

  variables {
    client_answers = true
  }
  expect_failures = [google_cloud_run_v2_service.api]
}

run "a_name_is_not_an_id" {
  command = plan

  variables {
    client_answers         = true
    client_answers_offices = ["Some Office"]
  }
  expect_failures = [var.client_answers_offices]
}
