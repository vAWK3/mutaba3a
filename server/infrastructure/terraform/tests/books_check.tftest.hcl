# MUT-1064: the books check is off by default; BOOKS_CHECK_PUBLIC (the website's block) reaches Cloud Run only with it on.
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

run "off_by_default" {
  command = plan

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "BOOKS_CHECK" || e.name == "BOOKS_CHECK_PUBLIC"]) == 0
    error_message = "With books_check off the API gets neither BOOKS_CHECK nor BOOKS_CHECK_PUBLIC."
  }
}

run "on_for_the_testers_keeps_the_website_quiet" {
  command = plan

  variables {
    books_check = true
  }

  assert {
    condition     = [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "BOOKS_CHECK"] == ["true"]
    error_message = "books_check sets BOOKS_CHECK=true."
  }
  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "BOOKS_CHECK_PUBLIC"]) == 0
    error_message = "Without books_check_public the API gets no BOOKS_CHECK_PUBLIC: the website shows nothing."
  }
}

run "public_sets_the_website_switch" {
  command = plan

  variables {
    books_check        = true
    books_check_public = true
  }

  assert {
    condition     = [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "BOOKS_CHECK_PUBLIC"] == ["true"]
    error_message = "books_check_public with books_check sets BOOKS_CHECK_PUBLIC=true."
  }
}

run "public_does_nothing_with_the_books_check_off" {
  command = plan

  variables {
    books_check_public = true
  }

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "BOOKS_CHECK" || e.name == "BOOKS_CHECK_PUBLIC"]) == 0
    error_message = "books_check_public alone changes nothing."
  }
}
