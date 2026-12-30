# Basel, 2026-12-30: the Barmajiyat step ships off. BARMAJIYAT_REQUIRED and its two build numbers reach Cloud Run only once set, and
# the plan fails without identity_project_id. Providers are mocked:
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
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.name if startswith(e.name, "BARMAJIYAT_REQUIRED")]) == 0
    error_message = "With barmajiyat_required off the service gets none of its settings."
  }
}

run "on_sets_the_env" {
  command = apply

  variables {
    barmajiyat_required = true
    identity_project_id = "test-identity"
  }

  assert {
    condition     = [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.name if startswith(e.name, "BARMAJIYAT_REQUIRED")] == ["BARMAJIYAT_REQUIRED"]
    error_message = "With barmajiyat_required on and no build given, only BARMAJIYAT_REQUIRED is set: no phone is asked."
  }
}

run "builds_set_their_env" {
  command = apply

  variables {
    barmajiyat_required                    = true
    identity_project_id                    = "test-identity"
    barmajiyat_required_ios_from_build     = 60
    barmajiyat_required_android_from_build = 61
  }

  assert {
    condition     = toset([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : "${e.name}=${e.value}" if startswith(e.name, "BARMAJIYAT_REQUIRED")]) == toset(["BARMAJIYAT_REQUIRED=true", "BARMAJIYAT_REQUIRED_IOS_FROM_BUILD=60", "BARMAJIYAT_REQUIRED_ANDROID_FROM_BUILD=61"])
    error_message = "Each platform's build number reaches the service."
  }
}

run "refused_without_identity" {
  command = plan

  variables {
    barmajiyat_required = true
  }

  expect_failures = [google_cloud_run_v2_service.api]
}

run "builds_refused_while_off" {
  command = plan

  variables {
    identity_project_id                    = "test-identity"
    barmajiyat_required_ios_from_build     = 60
    barmajiyat_required_android_from_build = 61
  }

  expect_failures = [google_cloud_run_v2_service.api]
}

run "one_build_alone_refused" {
  command = plan

  variables {
    barmajiyat_required                = true
    identity_project_id                = "test-identity"
    barmajiyat_required_ios_from_build = 60
  }

  expect_failures = [google_cloud_run_v2_service.api]
}
