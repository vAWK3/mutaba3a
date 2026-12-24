output "service_url" {
  description = "Base URL of the API. Put this in Malafat's malafat-web-mutaba3a-api-url secret (MUTABA3A_API_URL)."
  value       = google_cloud_run_v2_service.api.uri
}

# MUT-542 (WR-1): the URL of the revision tagged rc at 0% (deploy.sh's first apply), or null when there is none.
output "rc_url" {
  description = "URL of the new revision while it takes no traffic (tag rc); null after the switch. For people: deploy.sh reads the rc revision's URL from the service itself (gcloud), which never lags."
  # MUT-542 rehearsal: google 5.45.2 plans traffic_statuses as known (its value from before the apply), so an output read
  # from it lagged one apply: null after the rc apply, the old rc URL after the switch, and an output change in every
  # later plan. A tagged revision's URL is https://<tag>---<the service's host> (Cloud Run "Testing with tags"); uri and
  # serving_revision are both known when the plan is made, so this changes exactly when the traffic split does.
  value = var.serving_revision == null ? null : "https://candidate---${trimprefix(google_cloud_run_v2_service.api.uri, "https://")}"
}

output "service_name" {
  value = google_cloud_run_v2_service.api.name
}

output "proxy_port" {
  description = "Local port scripts/deploy.sh gives the Cloud SQL Auth Proxy for migrations."
  value       = local.proxy_port
}

output "local_database_url" {
  description = "DATABASE_URL for `prisma migrate deploy` from the operator's machine while the Cloud SQL Auth Proxy listens on proxy_port. Sensitive."
  value       = "postgresql://${local.db_user}:${random_password.db.result}@127.0.0.1:${local.proxy_port}/${local.db_name}"
  sensitive   = true
}

output "cloud_sql_connection_name" {
  description = "The instance the API serves from. deploy.sh, db.sh and project-move.sh proxy to it."
  value       = google_sql_database_instance.postgres.connection_name
}

output "cloud_sql_instance_name" {
  description = "Name of the instance the API serves from. The restore drill reads it when --instance is absent."
  value       = google_sql_database_instance.postgres.name
}

output "artifact_registry" {
  description = "Image prefix: <registry>/mutaba3a-api:<tag>"
  value       = local.registry
}

output "service_account_email" {
  value = google_service_account.api.email
}

output "admin_token_secret" {
  description = "Secret Manager id of the operator token. Read it with: gcloud secrets versions access latest --secret=<id>"
  value       = google_secret_manager_secret.admin_token.secret_id
}

output "session_pepper_secret" {
  description = "Secret Manager id of the session HMAC key (MUT-38). Never needed by an operator; rotate with -replace=random_password.session_pepper."
  value       = google_secret_manager_secret.session_pepper.secret_id
}

output "database_url_secret" {
  value = google_secret_manager_secret.database_url.secret_id
}

output "key_environment" {
  description = "live or test — which API keys this deployment issues and accepts."
  value       = local.key_environment
}

output "attachments_bucket" {
  description = "Private bucket for Money attachments (M6); the API reaches it as its service account."
  value       = google_storage_bucket.attachments.name
}

output "public_portal_origin" {
  description = "MUT-326: where users reach the portal: the custom domain's portal host from stage live on, else the legacy one (config/hosts.json). deploy.sh smoke-tests it too when it differs from service_url."
  value       = local.public_portal_origin
}

output "uptime_host" {
  description = "Host the uptime checks probe (MUT-328): uptime_host, else the Cloud Run host."
  value       = local.uptime_host
}

output "uptime_check_ids" {
  description = "Uptime check ids by target (health, ready, portal, and drill while uptime_drill_path is set)."
  value       = { for key, check in google_monitoring_uptime_check_config.endpoint : key => check.uptime_check_id }
}

output "alert_sms_channel" {
  description = "Resource name of the SMS notification channel, for the one-time verification in DEPLOYMENT.md §6b. null without alert_sms_number."
  value       = one(google_monitoring_notification_channel.sms[*].name)
}

output "receipt_ocr_url" {
  description = "MUT-441: the receipt-ocr service's URL (the API's OCR_URL); null until server_ocr_enabled."
  value       = one(google_cloud_run_v2_service.receipt_ocr[*].uri)
}

output "receipt_read_queue" {
  description = "MUT-441: the receipt-reads Cloud Tasks queue (the API's READ_QUEUE); null until server_ocr_enabled."
  value       = local.read_queue_id
}

output "issuing_signing_key_version" {
  description = "MUT-641: the KMS key version that signs issued-document PDFs; pass it to `npm run signing:interim-cert -- --key …` (null until issuing_signing_key)."
  value       = local.issuing_signing_key_version
}

# MUT-1211: the israel-backup stack's gcp_service_account_unique_id (the AWS role trusts only this account's tokens).
output "israel_backup_service_account_unique_id" {
  description = "The weekly Israeli backup job's service account unique id; null while israel_backup_enabled is false."
  value       = one(google_service_account.israel_backup[*].unique_id)
}

output "israel_backup_service_account_email" {
  description = "The weekly Israeli backup job's service account; null while israel_backup_enabled is false."
  value       = one(google_service_account.israel_backup[*].email)
}
