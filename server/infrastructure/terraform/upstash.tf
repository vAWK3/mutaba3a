# MUT-872 (ADR-550): the rate limits are counted in Upstash Redis (REST), so they hold across Cloud Run instances.
# Upstash is a sub-processor: it holds only hashed rate-limit keys and counters, each expiring two windows (plus a second) after its last request
# (docs/operations/rate-limit-store-upstash.md). The database is "MTB3A" on Upstash's free tier, made by hand.
#
# The two secrets were created by hand by Basel in mtb3a-production, with their values (Basel, 2026-12-13), so Terraform
# only READS them (data sources): it creates no secret and no version, and never sees a value. The names carry no suffix.
# This stack only grants the API's service account access and wires the env.

locals {
  secret_upstash_url   = "mutaba3a-api-upstash-redis-rest-url"
  secret_upstash_token = "mutaba3a-api-upstash-redis-rest-token"

  upstash_api_secret_env = {
    UPSTASH_REDIS_REST_URL   = data.google_secret_manager_secret.upstash_url.secret_id
    UPSTASH_REDIS_REST_TOKEN = data.google_secret_manager_secret.upstash_token.secret_id
  }
}

data "google_secret_manager_secret" "upstash_url" {
  project   = var.project_id
  secret_id = local.secret_upstash_url
}

data "google_secret_manager_secret" "upstash_token" {
  project   = var.project_id
  secret_id = local.secret_upstash_token
}

resource "google_secret_manager_secret_iam_member" "api_reads_upstash" {
  for_each  = { url = data.google_secret_manager_secret.upstash_url.secret_id, token = data.google_secret_manager_secret.upstash_token.secret_id }
  project   = var.project_id
  secret_id = each.value
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}
