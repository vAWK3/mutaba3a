# MUT-542 (WR-1, WD-1): deploy.sh's two-step roll. With serving_revision set, that revision keeps 100% and the new
# one (LATEST) starts at 0% under the tag "rc"; unset, LATEST takes 100% as before, with no tag and no label, so
# every other apply (first deploys, the legacy forwarder, project-move.sh) plans exactly as it did. Mocked providers:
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
      traffic_statuses = [
        { type = "TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION", revision = "mutaba3a-api-00041-old", percent = 100, tag = "", uri = "" },
        { type = "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST", revision = "", percent = 0, tag = "candidate", uri = "https://candidate---mutaba3a-api-test.a.run.example" },
      ]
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

run "unset_is_one_step_latest_100" {
  command = plan

  assert {
    condition     = length(google_cloud_run_v2_service.api.traffic) == 1
    error_message = "Without serving_revision there is one traffic target, as before MUT-542."
  }
  assert {
    condition     = google_cloud_run_v2_service.api.traffic[0].type == "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST" && google_cloud_run_v2_service.api.traffic[0].percent == 100
    error_message = "Without serving_revision the latest revision takes 100%."
  }
  assert {
    condition     = google_cloud_run_v2_service.api.traffic[0].tag == null
    error_message = "Without serving_revision there is no rc tag."
  }
  assert {
    condition     = google_cloud_run_v2_service.api.template[0].labels == null
    error_message = "Without release_gate_run the revision carries no label. Once a gated release has labelled the live template, a plain apply removes the label and so makes a new, unlabelled revision at 100%: only deploy.sh applies (MUT-542 review)."
  }
}

run "rc_at_zero_while_the_old_revision_serves" {
  command = plan

  variables {
    serving_revision = "mutaba3a-api-00041-old"
    release_gate_run = "a1b2c3d4e5"
  }

  assert {
    condition     = length(google_cloud_run_v2_service.api.traffic) == 2
    error_message = "The rc apply has two targets: the serving revision and LATEST."
  }
  assert {
    condition = (
      google_cloud_run_v2_service.api.traffic[0].type == "TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION" &&
      google_cloud_run_v2_service.api.traffic[0].revision == "mutaba3a-api-00041-old" &&
      google_cloud_run_v2_service.api.traffic[0].percent == 100
    )
    error_message = "The revision that served keeps 100% until the rc smoke passes."
  }
  assert {
    condition = (
      google_cloud_run_v2_service.api.traffic[1].type == "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST" &&
      google_cloud_run_v2_service.api.traffic[1].percent == 0 &&
      google_cloud_run_v2_service.api.traffic[1].tag == "candidate"
    )
    error_message = "The new revision (LATEST) takes 0% under the tag candidate."
  }
  assert {
    condition     = length(google_cloud_run_v2_service.api.traffic[1].tag) >= 3 && length(google_cloud_run_v2_service.api.traffic[1].tag) <= 47
    error_message = "Cloud Run refuses a traffic tag outside 3-47 characters (MUT-542 rehearsal: `rc` gave 400 on the rc apply)."
  }
  assert {
    condition     = google_cloud_run_v2_service.api.template[0].labels["release-gate"] == "a1b2c3d4e5"
    error_message = "The new revision carries the release gate's record id (WD-1)."
  }
}

run "switch_is_latest_100_with_the_same_label" {
  command = plan

  variables {
    release_gate_run = "a1b2c3d4e5"
  }

  assert {
    condition     = length(google_cloud_run_v2_service.api.traffic) == 1 && google_cloud_run_v2_service.api.traffic[0].percent == 100 && google_cloud_run_v2_service.api.traffic[0].tag == null
    error_message = "The switch apply sends 100% to LATEST and drops the rc tag."
  }
  assert {
    condition     = google_cloud_run_v2_service.api.template[0].labels["release-gate"] == "a1b2c3d4e5"
    error_message = "The switch keeps the rc apply's label, so the template is unchanged and no new revision is made."
  }
}

run "rc_url_reads_the_rc_tag" {
  command = apply

  variables {
    serving_revision = "mutaba3a-api-00041-old"
    release_gate_run = "a1b2c3d4e5"
  }

  assert {
    condition     = output.rc_url == "https://candidate---mutaba3a-api-test.a.run.example"
    error_message = "rc_url is the URL of the revision under the tag candidate."
  }
}

# MUT-542 rehearsal: google 5.45.2 plans traffic_statuses as known (its value from before the apply), so an output read
# from it lags one apply: null right after the rc apply, still the rc URL after the switch (and every later plan then
# shows an output change, which the rollback drift gate reads as drift). The mock keeps an rc status here, as the state
# does right after the switch: the output follows serving_revision instead.
run "rc_url_follows_serving_revision_not_the_stale_status" {
  command = apply

  variables {
    release_gate_run = "a1b2c3d4e5"
  }

  assert {
    condition     = output.rc_url == null
    error_message = "rc_url is null once serving_revision is unset (after the switch), whatever traffic_statuses still says."
  }
}

run "rejects_a_bad_run_id" {
  command = plan

  variables {
    release_gate_run = "Not A Run"
  }

  expect_failures = [var.release_gate_run]
}
