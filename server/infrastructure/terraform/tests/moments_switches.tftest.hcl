# MUT-1222 (ADR-441..446): the moments' production switches. MOMENTS_ENGINE, MOMENTS_LEARNING and PRODUCT_NEWS_MAIL reach
# Cloud Run only when their variable is set (all default false), and the holdout's salt is always a generated Secret
# Manager secret, mounted as MOMENTS_HOLDOUT_SALT, so it is set once and never changes. Providers are mocked:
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

run "off_by_default_no_switch_env" {
  command = apply

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if contains(["MOMENTS_ENGINE", "MOMENTS_LEARNING", "PRODUCT_NEWS_MAIL", "PRODUCT_NEWS_HEBREW"], e.name)]) == 0
    error_message = "With every moments switch off the service gets none of MOMENTS_ENGINE, MOMENTS_LEARNING, PRODUCT_NEWS_MAIL, PRODUCT_NEWS_HEBREW."
  }
}

run "the_holdout_salt_is_always_a_generated_secret" {
  command = apply

  assert {
    condition     = google_secret_manager_secret.moments_holdout_salt.secret_id == "mutaba3a-api-moments-holdout-salt"
    error_message = "Production's secret is named without a suffix."
  }
  assert {
    condition     = length(random_password.moments_holdout_salt.result) >= 8 && google_secret_manager_secret_version.moments_holdout_salt.secret_data == random_password.moments_holdout_salt.result
    error_message = "The salt is generated (config needs 8 to 128 characters) and stored as the secret's version."
  }
  assert {
    condition = one([
      for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value_source[0].secret_key_ref[0].secret if e.name == "MOMENTS_HOLDOUT_SALT"
    ]) == google_secret_manager_secret.moments_holdout_salt.secret_id
    error_message = "MOMENTS_HOLDOUT_SALT is mounted from the secret even with every switch off, so the holdout never reshuffles."
  }
  assert {
    condition     = google_secret_manager_secret_iam_member.api_reads_moments_holdout_salt.member == "serviceAccount:mutaba3a-api@test-project.iam.gserviceaccount.com"
    error_message = "The API's service account reads the secret."
  }
}

run "each_switch_sets_its_own_env" {
  command = apply

  variables {
    moments_engine    = true
    moments_learning  = true
    product_news_mail = true
  }

  assert {
    condition     = one([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "MOMENTS_ENGINE"]) == "true"
    error_message = "moments_engine = true sets MOMENTS_ENGINE=true."
  }
  assert {
    condition     = one([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "MOMENTS_LEARNING"]) == "true"
    error_message = "moments_learning = true sets MOMENTS_LEARNING=true."
  }
  assert {
    condition     = one([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "PRODUCT_NEWS_MAIL"]) == "true"
    error_message = "product_news_mail = true sets PRODUCT_NEWS_MAIL=true."
  }
}

run "switches_are_independent" {
  command = apply

  variables {
    product_news_mail = true
  }

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if contains(["MOMENTS_ENGINE", "MOMENTS_LEARNING"], e.name)]) == 0
    error_message = "Turning the mail on does not turn the engine or learning on."
  }
  assert {
    condition     = one([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "PRODUCT_NEWS_MAIL"]) == "true"
    error_message = "product_news_mail = true sets PRODUCT_NEWS_MAIL=true on its own."
  }
}

run "hebrew_mail_has_its_own_switch" {
  command = apply

  variables {
    product_news_hebrew = true
  }

  assert {
    condition     = one([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "PRODUCT_NEWS_HEBREW"]) == "true"
    error_message = "product_news_hebrew = true sets PRODUCT_NEWS_HEBREW=true."
  }
  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if contains(["PRODUCT_NEWS_MAIL", "WEEKLY_GUIDE_MAIL"], e.name)]) == 0
    error_message = "Hebrew mail on sends nothing by itself."
  }
}
