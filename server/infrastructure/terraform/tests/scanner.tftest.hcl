# MUT-56: the malware scan (scanner.tf). The scanner's ingress is ALL and IAM is its only gate (eng review D4), so these
# assert the gate: no allUsers anywhere, exactly the API's account and the scheduler-invoker may call it, and the API can
# write the quarantine bucket but never read it. Providers are mocked:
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

override_resource {
  target = google_service_account.scanner
  values = {
    name  = "projects/test-project/serviceAccounts/mutaba3a-scanner@test-project.iam.gserviceaccount.com"
    email = "mutaba3a-scanner@test-project.iam.gserviceaccount.com"
  }
}
override_resource {
  target = google_service_account.scheduler_invoker
  values = {
    name  = "projects/test-project/serviceAccounts/scheduler-invoker@test-project.iam.gserviceaccount.com"
    email = "scheduler-invoker@test-project.iam.gserviceaccount.com"
  }
}
override_resource {
  target = google_cloud_run_v2_service.scanner
  values = {
    name = "mutaba3a-scanner"
    uri  = "https://mutaba3a-scanner-test.a.run.example"
  }
}

variables {
  project_id = "test-project"
  region     = "europe-west1"
  image_tag  = "abc1234"
  hosts_file = "../../../config/fixtures/hosts.no-domain.json"
}

run "only_the_api_and_the_scheduler_invoker_may_call_the_scanner" {
  # apply (mocked): the overridden service-account emails are only known after apply (override_during needs 1.11; CI runs 1.9).
  command = apply

  assert {
    condition = (
      sort(google_cloud_run_v2_service_iam_binding.scanner_invokers.members)
      == sort([
        "serviceAccount:mutaba3a-api@test-project.iam.gserviceaccount.com",
        "serviceAccount:scheduler-invoker@test-project.iam.gserviceaccount.com",
      ])
    )
    error_message = "The scanner is invokable by exactly the API's service account and scheduler-invoker."
  }

  assert {
    condition     = !contains([for m in google_cloud_run_v2_service_iam_binding.scanner_invokers.members : m], "allUsers") && !contains([for m in google_cloud_run_v2_service_iam_binding.scanner_invokers.members : m], "allAuthenticatedUsers")
    error_message = "The scanner must never be public: its ingress is ALL, so IAM is its only gate."
  }

  assert {
    condition     = google_cloud_run_v2_service_iam_binding.scanner_invokers.role == "roles/run.invoker"
    error_message = "The binding is run.invoker."
  }

  assert {
    condition     = google_cloud_run_v2_service.scanner.ingress == "INGRESS_TRAFFIC_ALL"
    error_message = "Ingress is ALL (the API has no VPC egress); the IAM binding is the gate."
  }
}

run "the_api_writes_quarantine_but_cannot_read_it" {
  command = plan

  assert {
    condition     = google_storage_bucket_iam_member.api_writes_quarantine.role == "roles/storage.objectCreator"
    error_message = "The API's account is objectCreator on the quarantine bucket, never a role that reads or deletes."
  }

  assert {
    condition     = google_storage_bucket.quarantine.public_access_prevention == "enforced" && google_storage_bucket.quarantine.uniform_bucket_level_access == true
    error_message = "The quarantine bucket is private with uniform access."
  }

  assert {
    condition = anytrue([for r in google_storage_bucket.quarantine.lifecycle_rule :
      anytrue([for c in r.condition : c.age == 30]) && anytrue([for a in r.action : a.type == "Delete"])
    ])
    error_message = "Quarantined objects are deleted after 30 days."
  }
}

run "the_scanner_reaches_only_the_mirror" {
  # apply (mocked): reads overridden values only known after apply.
  command = apply

  assert {
    condition     = google_storage_bucket_iam_member.scanner_mirror.bucket == google_storage_bucket.clamav_mirror.name && google_storage_bucket_iam_member.scanner_mirror.member == "serviceAccount:mutaba3a-scanner@test-project.iam.gserviceaccount.com"
    error_message = "The scanner's account is bound on the mirror bucket only."
  }
}

run "the_scan_is_off_by_default" {
  command = plan

  assert {
    condition     = [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "ATTACHMENT_SCAN"] == ["false"]
    error_message = "ATTACHMENT_SCAN is false until attachment_scan_enabled is set, so a release never blocks files before the scanner is applied and its mirror filled."
  }
}

run "the_scan_turns_on_with_the_variable" {
  command = plan

  variables {
    attachment_scan_enabled = true
  }

  assert {
    condition     = [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "ATTACHMENT_SCAN"] == ["true"]
    error_message = "attachment_scan_enabled = true sets ATTACHMENT_SCAN=true."
  }
}

run "the_sweep_runs_every_minute_and_the_api_is_wired" {
  # apply (mocked): reads overridden values only known after apply.
  command = apply

  assert {
    condition     = google_cloud_scheduler_job.attachment_scan_sweep.schedule == "* * * * *"
    error_message = "The sweep is the only trigger and runs every minute (D2)."
  }

  assert {
    condition     = [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "SCANNER_URL"] == ["https://mutaba3a-scanner-test.a.run.example"]
    error_message = "The API gets SCANNER_URL: it refuses to start with a bucket and no scanner."
  }

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.name if e.name == "QUARANTINE_BUCKET"]) == 1
    error_message = "The API gets QUARANTINE_BUCKET."
  }
}

run "the_stale_signature_alert_watches_the_scanner_not_each_revision" {
  command = plan

  variables {
    alert_email = "ops@example.com"
  }

  assert {
    condition = (
      google_monitoring_alert_policy.clamav_mirror_stale[0].conditions[0].condition_absent[0].aggregations[0].cross_series_reducer == "REDUCE_SUM"
      && length(coalesce(google_monitoring_alert_policy.clamav_mirror_stale[0].conditions[0].condition_absent[0].aggregations[0].group_by_fields, [])) == 0
    )
    error_message = "Every revision's updates count as one series: a revision that a release replaced must not raise the alert."
  }
}
