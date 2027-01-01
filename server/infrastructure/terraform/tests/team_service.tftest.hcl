# BAR-46 (BAR-85, BAR-69, MUT-1893): each Team switch sets its own variable, the Team service's address and key come with
# any of them, and all of it is off by default. Providers are mocked:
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

run "defaults_set_nothing" {
  command = apply

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if startswith(e.name, "TEAM_") || e.name == "IDENTITY_RETURN_URL"]) == 0
    error_message = "With every Team switch off the service gets none of the Team variables."
  }
  assert {
    condition     = length(google_secret_manager_secret_iam_member.api_reads_team_service_secret) == 0 && length(google_cloud_scheduler_job.team_reconcile) == 0
    error_message = "With every Team switch off there is no access and no job."
  }
}

run "reconciler_alone_is_unchanged" {
  command = apply

  variables {
    team_reconciler_enabled = true
    team_service_url        = "https://team.example"
    team_service_secret     = "team-service-secret"
  }

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "TEAM_RECONCILER_ENABLED" && e.value == "true"]) == 1 && length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "TEAM_SERVICE_URL" && e.value == "https://team.example"]) == 1 && length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "TEAM_SERVICE_SECRET"]) == 1
    error_message = "The reconciler carries its switch, the address and the key, once each."
  }
  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "TEAM_CONFIRM"]) + length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "TEAM_PROFILE_LIST"]) + length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "TEAM_ACCESS" || e.name == "TEAM_NAMES"]) + length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "IDENTITY_RETURN_URL"]) == 0
    error_message = "The reconciler turns nothing else on."
  }
}

run "each_switch_brings_the_service" {
  command = apply

  variables {
    team_confirm        = true
    team_profile_list   = true
    identity_project_id = "test-identity"
    identity_return_url = "https://app.example.com/identity/return"
    team_service_url    = "https://team.example"
    team_service_secret = "team-service-secret"
  }

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "TEAM_CONFIRM" && e.value == "true"]) == 1 && length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "IDENTITY_RETURN_URL" && e.value == "https://app.example.com/identity/return"]) == 1 && length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "TEAM_PROFILE_LIST" && e.value == "true"]) == 1
    error_message = "team_confirm and team_profile_list set their variables."
  }
  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "TEAM_SERVICE_URL" && e.value == "https://team.example"]) == 1 && length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "TEAM_SERVICE_SECRET"]) == 1 && length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "TEAM_RECONCILER_ENABLED"]) == 0
    error_message = "The address and the key come without the reconciler."
  }
  assert {
    condition     = length(google_cloud_scheduler_job.team_reconcile) == 0 && google_secret_manager_secret_iam_member.api_reads_team_service_secret[0].role == "roles/secretmanager.secretAccessor"
    error_message = "The key is readable and no job exists."
  }
}

run "access_with_the_reconciler" {
  command = apply

  variables {
    team_access             = true
    team_reconciler_enabled = true
    team_service_url        = "https://team.example"
    team_service_secret     = "team-service-secret"
  }

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "TEAM_ACCESS" && e.value == "true"]) == 1 && length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "TEAM_SERVICE_URL"]) == 1
    error_message = "team_access sets TEAM_ACCESS; the address is there once."
  }
}

run "names_with_the_reconciler" {
  command = apply

  variables {
    team_names              = true
    team_reconciler_enabled = true
    team_service_url        = "https://team.example"
    team_service_secret     = "team-service-secret"
  }

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "TEAM_NAMES" && e.value == "true"]) == 1
    error_message = "team_names sets TEAM_NAMES, once."
  }
}

run "names_without_the_reconciler_are_refused" {
  command = plan

  variables {
    team_names = true
  }

  expect_failures = [google_cloud_run_v2_service.api]
}

run "brand_with_the_reconciler" {
  command = apply

  variables {
    team_brand              = true
    team_reconciler_enabled = true
    team_service_url        = "https://team.example"
    team_service_secret     = "team-service-secret"
  }

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "TEAM_BRAND" && e.value == "true"]) == 1
    error_message = "team_brand sets TEAM_BRAND, once."
  }
}

run "brand_without_the_reconciler_is_refused" {
  command = plan

  variables {
    team_brand = true
  }

  expect_failures = [google_cloud_run_v2_service.api]
}

run "access_without_the_reconciler_is_refused" {
  command = plan

  variables {
    team_access         = true
    team_service_url    = "https://team.example"
    team_service_secret = "team-service-secret"
  }

  expect_failures = [google_cloud_run_v2_service.api]
}

run "a_switch_without_the_service_is_refused" {
  command = plan

  variables {
    team_profile_list = true
    team_service_url  = "https://team.example"
  }

  expect_failures = [google_cloud_run_v2_service.api]
}

run "confirm_without_the_return_address_is_refused" {
  command = plan

  variables {
    team_confirm        = true
    identity_project_id = "test-identity"
    team_service_url    = "https://team.example"
    team_service_secret = "team-service-secret"
  }

  expect_failures = [google_cloud_run_v2_service.api]
}
