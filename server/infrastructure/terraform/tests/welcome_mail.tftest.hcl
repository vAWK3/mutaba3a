# MUT-469: the welcome mail is off by default; the store listings reach the API from config/store-links.json.
# Providers are mocked:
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

run "off_by_default_but_the_store_links_are_set" {
  command = plan

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "WELCOME_MAIL"]) == 0
    error_message = "With welcome_mail_enabled off the API gets no WELCOME_MAIL."
  }
  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "STORE_LINK_IOS" || e.name == "STORE_LINK_ANDROID"]) == 2
    error_message = "The available store listings in config/store-links.json reach the API."
  }
}

run "on_sets_the_switch" {
  command = plan

  variables {
    welcome_mail_enabled = true
  }

  assert {
    condition     = [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "WELCOME_MAIL"] == ["true"]
    error_message = "welcome_mail_enabled sets WELCOME_MAIL=true."
  }
}
