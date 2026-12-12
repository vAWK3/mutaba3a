# MUT-1158: connecting your own AI for everyone ships off. AGENT_ACCESS_FOR_ALL reaches Cloud Run only once
# agent_access_for_all, so merging changes nobody's connecting until the operator turns it on. Providers are mocked:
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

run "off_by_default_no_env" {
  command = apply

  assert {
    condition     = var.agent_access_for_all == false
    error_message = "agent_access_for_all must default to false: the operator turns it on at release."
  }
  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "AGENT_ACCESS_FOR_ALL"]) == 0
    error_message = "With agent_access_for_all off the service gets no AGENT_ACCESS_FOR_ALL."
  }
}

run "on_sets_agent_access_for_all_true" {
  command = apply

  variables {
    agent_access_for_all = true
  }

  assert {
    condition     = [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "AGENT_ACCESS_FOR_ALL"] == ["true"]
    error_message = "With agent_access_for_all on the service gets AGENT_ACCESS_FOR_ALL=true."
  }
}
