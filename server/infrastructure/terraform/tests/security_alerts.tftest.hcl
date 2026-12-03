# MUT-1151 (ADR-420, SHAAM security appendix §20, §9–11): the operator is paged on a suspected sign-in attack and on a
# refused Tax Authority refresh. Providers are mocked:
#   terraform init -backend=false && terraform test -filter=tests/security_alerts.tftest.hcl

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
  project_id = "test-project"
  region     = "europe-west1"
  image_tag  = "test"
  hosts_file = "../../../config/fixtures/hosts.no-domain.json"
}

run "no_security_policies_without_a_channel" {
  command = plan

  assert {
    condition     = length(google_monitoring_alert_policy.security) == 0
    error_message = "Like every policy, none without a channel to page."
  }
}

run "attack_and_refused_refresh_page_every_channel" {
  command = plan

  variables {
    alert_email                 = "ops@example.com"
    alert_notification_channels = ["projects/test-project/notificationChannels/111"]
  }

  assert {
    condition     = toset(keys(google_monitoring_alert_policy.security)) == toset(["attack", "refresh_refused"])
    error_message = "One policy for a suspected sign-in attack, one for a refused Tax Authority refresh."
  }

  assert {
    condition = alltrue([
      for p in values(google_monitoring_alert_policy.security) :
      strcontains(p.conditions[0].condition_matched_log[0].filter, "resource.labels.service_name=\"mutaba3a-api\"") &&
      strcontains(p.conditions[0].condition_matched_log[0].filter, "jsonPayload.event=\"auth_event\"")
    ])
    error_message = "Both read only the API's auth_event lines."
  }

  assert {
    condition     = strcontains(google_monitoring_alert_policy.security["attack"].conditions[0].condition_matched_log[0].filter, "jsonPayload.kind=\"security.attack_suspected\"")
    error_message = "The attack policy matches the burst line the API logs (security/attack-alerts.ts)."
  }

  assert {
    condition = (
      strcontains(google_monitoring_alert_policy.security["refresh_refused"].conditions[0].condition_matched_log[0].filter, "jsonPayload.kind=\"tax_authority.token_refresh_failed\"") &&
      strcontains(google_monitoring_alert_policy.security["refresh_refused"].conditions[0].condition_matched_log[0].filter, "\"invalid_grant\"")
    )
    error_message = "The refresh policy matches a refused refresh (invalid_grant or a 4xx), not an outage."
  }

  assert {
    condition     = google_monitoring_alert_policy.security["attack"].severity == "CRITICAL"
    error_message = "A suspected attack is critical."
  }

  assert {
    condition = alltrue([
      for p in values(google_monitoring_alert_policy.security) :
      contains(p.notification_channels, "projects/test-project/notificationChannels/111") && length(p.notification_channels) == 2
    ])
    error_message = "Both page the email channel and every existing channel."
  }

  assert {
    condition     = alltrue([for p in values(google_monitoring_alert_policy.security) : strcontains(p.documentation[0].content, "incident-procedure.md")])
    error_message = "Each mail points at the incident procedure."
  }
}
