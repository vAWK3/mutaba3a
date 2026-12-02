# MUT-1014 (epic MUT-1006): the API may call Claude on Vertex AI (receipt_ai.tf). Off by default: no API enabled, no role,
# and the API gets RECEIPT_AI=false. On (with server_ocr_enabled): aiplatform.googleapis.com, one role for the API's
# service account and nothing else, and the five env names config.ts reads. The receipt-ocr egress lock is untouched
# (receipt_ocr.tftest.hcl keeps asserting it). Providers are mocked:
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
  image_tag  = "abc1234"
  hosts_file = "../../../config/fixtures/hosts.no-domain.json"
}

run "on_by_default" {
  command = plan

  assert {
    condition     = var.receipt_ai_enabled == true && var.server_ocr_enabled == true
    error_message = "receipt_ai_enabled and server_ocr_enabled default to true (Basel, 2026-12-02), so the release carries them."
  }
}

run "off_adds_nothing" {
  command = plan

  variables {
    server_ocr_enabled = true
    receipt_ai_enabled = false
  }

  assert {
    condition     = length(google_project_iam_member.api_calls_vertex) == 0 && !contains(keys(google_project_service.apis), "aiplatform.googleapis.com")
    error_message = "Off, no Vertex API is enabled and no role is granted."
  }

  assert {
    condition     = [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "RECEIPT_AI"] == ["false"]
    error_message = "Off, the API gets RECEIPT_AI=false, exactly once."
  }

  assert {
    condition = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.name if contains(
      ["VERTEX_PROJECT", "VERTEX_LOCATION", "RECEIPT_AI_MODEL", "RECEIPT_AI_ESCALATION_MODEL", "RECEIPT_AI_FAKE"], e.name
    )]) == 0
    error_message = "Off, the API gets none of the Vertex wiring (and never the QA fake)."
  }
}

run "needs_server_ocr" {
  command = plan

  variables {
    server_ocr_enabled = false
    receipt_ai_enabled = true
  }

  assert {
    condition     = length(google_project_iam_member.api_calls_vertex) == 0 && [for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "RECEIPT_AI"] == ["false"]
    error_message = "receipt_ai_enabled without server_ocr_enabled does nothing: AI reading runs inside the receipt reads."
  }
}

run "on_wires_the_api" {
  command = apply

  variables {
    server_ocr_enabled = true
    receipt_ai_enabled = true
  }

  assert {
    condition     = contains(keys(google_project_service.apis), "aiplatform.googleapis.com")
    error_message = "On, the Vertex AI API is enabled in the project."
  }

  assert {
    condition = (
      google_project_iam_member.api_calls_vertex[0].role == "roles/aiplatform.user"
      && google_project_iam_member.api_calls_vertex[0].member == "serviceAccount:mutaba3a-api@test-project.iam.gserviceaccount.com"
    )
    error_message = "On, the API's service account holds roles/aiplatform.user."
  }

  assert {
    condition = { for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.name => e.value if contains(
      ["RECEIPT_AI", "VERTEX_PROJECT", "VERTEX_LOCATION", "RECEIPT_AI_MODEL", "RECEIPT_AI_ESCALATION_MODEL"], e.name
      ) } == {
      RECEIPT_AI                  = "true"
      VERTEX_PROJECT              = "test-project"
      VERTEX_LOCATION             = "eu"
      RECEIPT_AI_MODEL            = "claude-haiku-5-5"
      RECEIPT_AI_ESCALATION_MODEL = "claude-sonnet-5-5"
    }
    error_message = "On, the API gets RECEIPT_AI=true, its project, the eu location and the two model ids."
  }

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "RECEIPT_AI"]) == 1
    error_message = "RECEIPT_AI is set exactly once."
  }

  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e if e.name == "RECEIPT_AI_FAKE"]) == 0
    error_message = "The QA fake model is never set by Terraform."
  }
}

run "models_come_from_tfvars" {
  command = plan

  variables {
    server_ocr_enabled          = true
    receipt_ai_enabled          = true
    receipt_ai_model            = "claude-haiku-5-5@20261101"
    receipt_ai_escalation_model = "claude-sonnet-5-5@20261101"
  }

  assert {
    condition = { for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.name => e.value if contains(
      ["RECEIPT_AI_MODEL", "RECEIPT_AI_ESCALATION_MODEL"], e.name
    ) } == { RECEIPT_AI_MODEL = "claude-haiku-5-5@20261101", RECEIPT_AI_ESCALATION_MODEL = "claude-sonnet-5-5@20261101" }
    error_message = "The model ids are the ones in tfvars, as Model Garden names them."
  }
}
