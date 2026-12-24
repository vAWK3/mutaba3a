# MUT-542 rehearsal: one Cloud Run service shaped like mini-crm's api, on a throwaway project (or the local fake).
# The four MUT-542 pieces below are copied exactly from server/infrastructure/terraform (main.tf, variables.tf,
# outputs.tf); rehearse.sh checks they still match before it runs. Everything else is the least a service needs.

terraform {
  required_version = ">= 1.6"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 5.0" # as mini-crm's versions.tf; .terraform.lock.hcl pins the same 5.45.2
    }
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
  # Local runs only (rehearse.sh --target fake): the fake Cloud Run Admin API and a dummy token. Both null on Google.
  cloud_run_v2_custom_endpoint = var.cloud_run_v2_endpoint
  access_token                 = var.access_token
}

variable "project_id" {
  type = string
}

variable "region" {
  type    = string
  default = "europe-west1"
}

variable "service_name" {
  type    = string
  default = "rehearsal"
}

variable "image" {
  description = "Google's public sample (no Artifact Registry)."
  type        = string
  default     = "us-docker.pkg.dev/cloudrun/container/hello"
}

variable "cloud_run_v2_endpoint" {
  type    = string
  default = null
}

variable "access_token" {
  type      = string
  default   = null
  sensitive = true
}

# ---- copied from mini-crm variables.tf (image_tag's description is its own there) ----
variable "image_tag" {
  description = "Tag of the mutaba3a-api image to run (the short git SHA that scripts/deploy.sh built and pushed from your Docker daemon). Also reported as SERVICE_VERSION."
  type        = string
}

# MUT-542 (WR-1, WD-1): set only by scripts/deploy.sh's two-step roll; see the traffic blocks in main.tf.
variable "serving_revision" {
  description = "The revision that keeps 100% of the traffic while the new one starts at 0% under the tag rc (deploy.sh's first apply). null: the latest revision takes 100%."
  type        = string
  default     = null
  validation {
    condition     = var.serving_revision == null || can(regex("^[a-z][a-z0-9-]{0,62}$", var.serving_revision))
    error_message = "serving_revision must be a Cloud Run revision name (lowercase letters, digits, dashes)."
  }
}

variable "release_gate_run" {
  description = "The release gate's record id for this release, set as the revision label release-gate (WD-1). null: no label."
  type        = string
  default     = null
  validation {
    condition     = var.release_gate_run == null || can(regex("^[a-z0-9][a-z0-9-]{3,39}$", var.release_gate_run))
    error_message = "release_gate_run must be 4-40 lowercase letters, digits or dashes (a release-gate run id)."
  }
}
# ---- end of the copy ----

resource "google_cloud_run_v2_service" "api" {
  project  = var.project_id
  name     = var.service_name
  location = var.region
  ingress  = "INGRESS_TRAFFIC_ALL"

  template {
    # ---- copied from mini-crm main.tf ----
    # MUT-542 (WD-1): each revision a gated release makes carries its release-gate record id, which
    # `release-gate audit` and the post-deploy WD-1 check read back. Unset (every other apply) adds no label.
    labels = var.release_gate_run == null ? null : { "release-gate" = var.release_gate_run }
    # ---- end of the copy ----

    # As mini-crm's api, except no minimum: nothing runs while nobody calls it.
    scaling {
      min_instance_count = 0
      max_instance_count = 1
    }
    timeout = "900s"

    containers {
      image = var.image
      resources {
        limits = {
          cpu    = "1000m"
          memory = "1Gi"
        }
        cpu_idle          = true
        startup_cpu_boost = true
      }
      env {
        name  = "SERVICE_VERSION"
        value = var.image_tag
      }
    }
  }

  # ---- copied from mini-crm main.tf ----
  # MUT-542 (WR-1): deploy before traffic. scripts/deploy.sh applies twice. First with serving_revision = the
  # revision that serves now: it keeps 100% and the new revision (LATEST) starts at 0% under the tag "candidate" (Cloud Run refuses a tag under 3 characters: the MUT-542 rehearsal got 400 for "rc"), whose
  # URL (output rc_url) the smoke and the release gate's rc phase check. Then without it: LATEST takes 100%. The
  # template is the same in both applies, so the second makes no new revision. Unset (first deploys, the legacy
  # forwarder, project-move.sh, a plain apply) is the one-step LATEST at 100% it always was.
  dynamic "traffic" {
    for_each = var.serving_revision == null ? [] : [var.serving_revision]
    content {
      type     = "TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION"
      revision = traffic.value
      percent  = 100
    }
  }
  traffic {
    type    = "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST"
    percent = var.serving_revision == null ? 100 : 0
    tag     = var.serving_revision == null ? null : "candidate"
  }

  lifecycle {
    ignore_changes = [client, client_version]
  }
  # ---- end of the copy (the lifecycle's preconditions are mini-crm's own settings, not traffic) ----
}

resource "google_cloud_run_v2_service_iam_member" "public" {
  project  = var.project_id
  location = var.region
  name     = google_cloud_run_v2_service.api.name
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# ---- copied from mini-crm outputs.tf ----
output "rc_url" {
  description = "URL of the new revision while it takes no traffic (tag rc); null after the switch. For people: deploy.sh reads the rc revision's URL from the service itself (gcloud), which never lags."
  # MUT-542 rehearsal: google 5.45.2 plans traffic_statuses as known (its value from before the apply), so an output read
  # from it lagged one apply: null after the rc apply, the old rc URL after the switch, and an output change in every
  # later plan. A tagged revision's URL is https://<tag>---<the service's host> (Cloud Run "Testing with tags"); uri and
  # serving_revision are both known when the plan is made, so this changes exactly when the traffic split does.
  value = var.serving_revision == null ? null : "https://candidate---${trimprefix(google_cloud_run_v2_service.api.uri, "https://")}"
}
# ---- end of the copy ----

output "service_url" {
  value = google_cloud_run_v2_service.api.uri
}
