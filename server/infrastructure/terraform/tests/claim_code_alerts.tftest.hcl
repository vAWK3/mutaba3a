# MUT-844 (TD-360): the operator is mailed when a claim code locks and when many are created. Providers are mocked:
#   terraform init -backend=false && terraform test -filter=tests/claim_code_alerts.tftest.hcl

mock_provider "google" {
  mock_resource "google_service_account" {
    defaults = {
      name  = "projects/test-project/serviceAccounts/mutaba3a-api@test-project.iam.gserviceaccount.com"
      email = "mutaba3a-api@test-project.iam.gserviceaccount.com"
    }
  }
  mock_resource "google_cloud_run_v2_service" {
    defaults = {
      uri = "https://service-abc123-zf.a.run.example"
    }
  }
}
mock_provider "random" {}

variables {
  project_id  = "test-project"
  region      = "europe-west1"
  image_tag   = "test"
  hosts_file  = "../../../config/fixtures/hosts.no-domain.json"
  alert_email = "ops@example.com"
}

run "nothing_while_accountants_cannot_create_customers" {
  command = plan

  assert {
    condition     = length(google_monitoring_alert_policy.claim_code_locked) + length(google_monitoring_alert_policy.claim_code_spike) + length(google_logging_metric.claim_code_issued) == 0
    error_message = "No claim codes exist, so nothing watches them."
  }
}

run "a_lock_and_a_spike_page_the_operator" {
  command = plan

  variables {
    accountant_provisioning = true
  }

  assert {
    condition     = strcontains(google_monitoring_alert_policy.claim_code_locked[0].conditions[0].condition_matched_log[0].filter, "jsonPayload.event=\"claim_code_locked\"")
    error_message = "The lock policy matches the line routes/account-setup.ts logs."
  }

  assert {
    condition     = strcontains(google_logging_metric.claim_code_issued[0].filter, "jsonPayload.event=\"claim_code_issued\"") && strcontains(google_logging_metric.claim_code_issued[0].filter, "resource.labels.service_name=\"mutaba3a-api\"")
    error_message = "The spike counts the line routes/accountant-customers.ts logs, on the API only."
  }

  assert {
    condition     = google_monitoring_alert_policy.claim_code_spike[0].conditions[0].condition_threshold[0].threshold_value == 30 && google_monitoring_alert_policy.claim_code_spike[0].conditions[0].condition_threshold[0].aggregations[0].alignment_period == "3600s"
    error_message = "More than 30 in an hour."
  }

  assert {
    condition     = length(google_monitoring_alert_policy.claim_code_locked[0].notification_channels) == 1 && length(google_monitoring_alert_policy.claim_code_spike[0].notification_channels) == 1
    error_message = "Both page the email channel."
  }
}

run "no_policy_without_a_channel" {
  command = plan

  variables {
    accountant_provisioning = true
    alert_email             = ""
  }

  assert {
    condition     = length(google_monitoring_alert_policy.claim_code_locked) + length(google_monitoring_alert_policy.claim_code_spike) == 0
    error_message = "Like every policy, none without a channel to page."
  }
}
