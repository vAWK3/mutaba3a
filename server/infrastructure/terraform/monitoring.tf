# Monitoring (MUT-328): uptime checks on /health, /ready and the portal, an
# opt-in drill check, email + SMS channels, and alerts for the checks and Cloud SQL.
# Brief: .claude/designs/mut-328-uptime-alerts.md. Operator steps: server/DEPLOYMENT.md §6b.

locals {
  # A bare hostname. Empty uptime_host = where users reach the portal (MUT-326, domain.tf): the
  # config/hosts.json portal host, which is the Cloud Run host until the custom domain's stage is
  # "live", then app.<domain>. An environment the config doesn't name falls back to the service's URL.
  uptime_host = var.uptime_host != "" ? var.uptime_host : local.public_portal_host

  uptime_period_seconds = 300

  # One failed round holds the failing-region count for at most one period, until the
  # next round replaces it, so period + 60 s pages only on two failed rounds in a row.
  uptime_alert_after = "${local.uptime_period_seconds + 60}s"

  # The portal is served by this same Cloud Run service (MUT-45). Its shell carries
  # #root, so a JSON 404, a proxy error or a parked-domain page fails the check.
  uptime_targets = merge(
    {
      health = { display_name = "${local.service_name} /health", path = "/health", content = null }
      ready  = { display_name = "${local.service_name} /ready", path = "/ready", content = null }
      portal = { display_name = "${local.service_name} portal /", path = "/", content = "id=\"root\"" }
    },
    var.uptime_drill_path == "" ? {} : {
      drill = { display_name = "${local.service_name} drill ${var.uptime_drill_path}", path = var.uptime_drill_path, content = null }
    },
  )
  uptime_checks = var.enable_uptime_check ? local.uptime_targets : {}

  # Whether a channel is set is not a secret; the number itself stays sensitive.
  sms_enabled = nonsensitive(var.alert_sms_number != "")
  alert_channels = concat(
    google_monitoring_notification_channel.email[*].name,
    google_monitoring_notification_channel.sms[*].name,
    var.alert_notification_channels,
  )
  alerting_enabled = var.alert_email != "" || local.sms_enabled || length(var.alert_notification_channels) > 0

  # By name, not by reference: a targeted monitoring apply (DEPLOYMENT.md §6b) then never plans the instance itself.
  cloud_sql_database_id = "${var.project_id}:${local.instance_id}"
  cloud_sql_alerts = {
    disk = {
      display_name = "${local.instance_id} disk above 80%"
      metric       = "cloudsql.googleapis.com/database/disk/utilization"
      threshold    = 0.8
      doc          = "Cloud SQL `${local.instance_id}` has used more than 80% of its disk for 15 minutes. `disk_autoresize` grows it (and the bill) on its own; check what is growing before it does."
    }
    # MUT-511 (ADR-233): on db-f1-micro these two are MUT-512's triggers to move up a tier.
    cpu = {
      display_name = "${local.instance_id} CPU above 80%"
      metric       = "cloudsql.googleapis.com/database/cpu/utilization"
      threshold    = 0.8
      doc          = "Cloud SQL `${local.instance_id}` has run above 80% CPU for 15 minutes. Look for a slow query in Query Insights; if it is load, this is MUT-512's trigger to raise `db_tier` (a restart of a few minutes, ADR-233)."
    }
    memory = {
      display_name = "${local.instance_id} memory above 90%"
      metric       = "cloudsql.googleapis.com/database/memory/utilization"
      threshold    = 0.9
      doc          = "Cloud SQL `${local.instance_id}` has used more than 90% of its memory for 15 minutes. db-f1-micro has about 0.6 GB: this is MUT-512's trigger to raise `db_tier` (a restart of a few minutes, ADR-233)."
    }
  }
}

# ============================================================================
# Uptime checks
# ============================================================================

resource "google_monitoring_uptime_check_config" "endpoint" {
  for_each     = local.uptime_checks
  project      = var.project_id
  display_name = each.value.display_name
  timeout      = "10s"
  period       = "${local.uptime_period_seconds}s"

  # selected_regions unset = all six regions (at least 3, as the ticket asks).

  http_check {
    path         = each.value.path
    port         = 443
    use_ssl      = true
    validate_ssl = true
  }

  dynamic "content_matchers" {
    for_each = each.value.content == null ? [] : [each.value.content]
    content {
      content = content_matchers.value
      matcher = "CONTAINS_STRING"
    }
  }

  monitored_resource {
    type = "uptime_url"
    labels = {
      project_id = var.project_id
      host       = local.uptime_host
    }
  }

  depends_on = [google_project_service.apis]

  # A new host replaces the check (the domain move, MUT-112). Google refuses to delete a
  # check an alert policy still names, so create the new one, repoint the policy, then
  # delete the old one.
  lifecycle {
    create_before_destroy = true
  }
}

# The single /health check and its optional policy existed before MUT-328.
moved {
  from = google_monitoring_uptime_check_config.health[0]
  to   = google_monitoring_uptime_check_config.endpoint["health"]
}

moved {
  from = google_monitoring_alert_policy.health[0]
  to   = google_monitoring_alert_policy.endpoint_down["health"]
}

# ============================================================================
# Notification channels (Basel, 2026-10-19: email + SMS). Set in the operator's tfvars.
# ============================================================================

resource "google_monitoring_notification_channel" "email" {
  count        = var.alert_email != "" ? 1 : 0
  project      = var.project_id
  display_name = "${local.service_name} alerts (email)"
  type         = "email"
  labels = {
    email_address = var.alert_email
  }

  depends_on = [google_project_service.apis]
}

# Cloud Monitoring leaves an SMS channel unverified until the code it texts is
# confirmed (DEPLOYMENT.md §6b); until then only email arrives.
resource "google_monitoring_notification_channel" "sms" {
  count        = local.sms_enabled ? 1 : 0
  project      = var.project_id
  display_name = "${local.service_name} alerts (SMS)"
  type         = "sms"
  labels = {
    number = var.alert_sms_number
  }

  depends_on = [google_project_service.apis]
}

# ============================================================================
# Alert policies
# ============================================================================

resource "google_monitoring_alert_policy" "endpoint_down" {
  for_each     = local.alerting_enabled ? local.uptime_checks : {}
  project      = var.project_id
  display_name = "${each.value.display_name} is down"
  combiner     = "OR"
  severity     = "CRITICAL"

  conditions {
    display_name = "${each.value.path} failing from 2+ regions, two rounds in a row"
    condition_threshold {
      filter          = "metric.type=\"monitoring.googleapis.com/uptime_check/check_passed\" AND resource.type=\"uptime_url\" AND metric.label.check_id=\"${google_monitoring_uptime_check_config.endpoint[each.key].uptime_check_id}\""
      comparison      = "COMPARISON_GT"
      threshold_value = 1
      duration        = local.uptime_alert_after

      aggregations {
        alignment_period     = "${local.uptime_period_seconds}s"
        per_series_aligner   = "ALIGN_NEXT_OLDER"
        cross_series_reducer = "REDUCE_COUNT_FALSE"
        group_by_fields      = ["resource.label.*"]
      }

      trigger {
        count = 1
      }
    }
  }

  alert_strategy {
    auto_close = "1800s"
  }

  documentation {
    mime_type = "text/markdown"
    content   = "`https://${local.uptime_host}${each.value.path}` failed from at least two regions twice in a row. A recovery notice follows when it passes again. What to check first: server/DEPLOYMENT.md §6b."
  }

  notification_channels = local.alert_channels
}

resource "google_monitoring_alert_policy" "cloud_sql" {
  for_each     = local.alerting_enabled ? local.cloud_sql_alerts : {}
  project      = var.project_id
  display_name = each.value.display_name
  combiner     = "OR"
  severity     = "WARNING"

  conditions {
    display_name = each.value.display_name
    condition_threshold {
      filter          = "metric.type=\"${each.value.metric}\" AND resource.type=\"cloudsql_database\" AND resource.label.database_id=\"${local.cloud_sql_database_id}\""
      comparison      = "COMPARISON_GT"
      threshold_value = each.value.threshold
      duration        = "900s"

      aggregations {
        alignment_period   = "300s"
        per_series_aligner = "ALIGN_MEAN"
      }

      trigger {
        count = 1
      }
    }
  }

  alert_strategy {
    auto_close = "86400s"
  }

  documentation {
    mime_type = "text/markdown"
    content   = each.value.doc
  }

  notification_channels = local.alert_channels
}

# MUT-360: the Stripe sync and the nightly reconcile log what needs the operator (server/src/billing/stripe/sync.ts,
# pino's `msg`), and Cloud Scheduler logs every attempt that got a non-2xx answer or no answer (502
# RECONCILE_FAILED when Stripe couldn't be listed, 409 RECONCILE_RUNNING, a 401 from a rotated token, a timeout)
# at ERROR. Created with the job (stripe_enabled), on the MUT-328 channels. One email per policy per hour at most:
# a bad night of per-subscription errors is one notice, not hundreds. The filters are
# unproven against live entries until each first fires: note it in DEPLOYMENT.md §7 when it does.
locals {
  stripe_api_logs = "resource.type=\"cloud_run_revision\" AND resource.labels.service_name=\"${local.service_name}\""
  stripe_alerts = {
    sync = {
      display_name = "Stripe sync needs the operator"
      severity     = "WARNING"
      filter       = "${local.stripe_api_logs} AND jsonPayload.msg=(\"stripe sync needs the operator\" OR \"stripe event failed; Stripe will redeliver\" OR \"stripe refused a re-fetch\")"
      doc          = "A Stripe webhook event couldn't be mirrored. `stripe sync needs the operator` names the codes (pilot runbook §1.7 step 5); `stripe refused a re-fetch` is a lasting Stripe error (the key can't read the object?): the event got a 200 and won't come back, the nightly reconcile retries it. `stripe event failed; Stripe will redeliver` is transient: act only if the same event id keeps failing. Logs: Cloud Run → mutaba3a-api → Logs, search `stripe`."
    }
    reconcile = {
      display_name = "Stripe reconcile needs the operator"
      severity     = "WARNING"
      filter       = "${local.stripe_api_logs} AND jsonPayload.msg=(\"stripe reconcile needs the operator\" OR \"stripe reconcile could not list\")"
      doc          = "The nightly Stripe reconcile left subscriptions it couldn't mirror (`needs the operator`, one line per subscription with its code), or couldn't list Stripe at all (`could not list`: a bad or under-scoped key). Run `npm run billing:reconcile -- --url \"$URL\"` and read its errors: pilot runbook §1.7 step 5, DEPLOYMENT.md §6e."
    }
    scheduler = {
      display_name = "Stripe reconcile job failed"
      severity     = "ERROR"
      filter       = "resource.type=\"cloud_scheduler_job\" AND resource.labels.job_id=\"${local.stripe_reconcile_job}\" AND severity>=ERROR"
      doc          = "Cloud Scheduler's `${local.stripe_reconcile_job}` got no 2xx: 502 RECONCILE_FAILED (Stripe couldn't be listed), 409 RECONCILE_RUNNING (a run was already going), 401 (job token rotated, the revision not rolled), 503 (Stripe not configured) or a timeout. Missed webhooks stop healing until it runs. Read the attempt in Scheduler's logs, fix, then `gcloud scheduler jobs run ${local.stripe_reconcile_job} --location=${var.region}`: DEPLOYMENT.md §6e."
    }
  }
}

# MUT-333 (D11, D12): the hourly hard delete logs `account purge needs the operator` for a person it had to skip (Stripe
# failed or isn't configured), one it failed on, or a bucket prefix it couldn't empty; `account closure needs the
# operator` when Keep my account couldn't turn a subscription back on. Scheduler logs a run that got no 2xx. Always on,
# like the job: a closed account that isn't deleted on time breaks the privacy policy's promise.
locals {
  account_purge_alerts = {
    run = {
      display_name = "Account deletion needs the operator"
      severity     = "WARNING"
      filter       = "${local.stripe_api_logs} AND jsonPayload.msg=(\"account purge needs the operator\" OR \"account closure needs the operator: a subscription could not be turned back on\")"
      doc          = "A closed account couldn't be deleted on time (`reason`: stripe-failed, stripe-unavailable, error, storage), or a kept account's subscription couldn't be turned back on. Run `npm run accounts:purge -- --url \"$URL\" --dry-run` to see who is due, fix the cause (Stripe key scope: Write on Customers and Subscriptions; the attachments bucket), then run it without --dry-run: pilot runbook §7, DEPLOYMENT.md §6g."
    }
    scheduler = {
      display_name = "Account deletion job failed"
      severity     = "ERROR"
      filter       = "resource.type=\"cloud_scheduler_job\" AND resource.labels.job_id=\"${local.account_purge_job}\" AND severity>=ERROR"
      doc          = "Cloud Scheduler's `${local.account_purge_job}` got no 2xx: 401 (job token rotated, the revision not rolled), 503 JOBS_NOT_CONFIGURED, or a timeout. Closed accounts stop being deleted until it runs. Read the attempt in Scheduler's logs, fix, then `gcloud scheduler jobs run ${local.account_purge_job} --location=${var.region}`: DEPLOYMENT.md §6g."
    }
  }
}

resource "google_monitoring_alert_policy" "account_purge" {
  for_each     = local.alerting_enabled ? local.account_purge_alerts : {}
  project      = var.project_id
  display_name = each.value.display_name
  combiner     = "OR"
  severity     = each.value.severity

  conditions {
    display_name = each.value.display_name
    condition_matched_log {
      filter = each.value.filter
    }
  }

  alert_strategy {
    notification_rate_limit {
      period = "3600s"
    }
    auto_close = "1800s"
  }

  documentation {
    mime_type = "text/markdown"
    content   = each.value.doc
  }

  notification_channels = local.alert_channels
}

resource "google_monitoring_alert_policy" "stripe" {
  for_each     = var.stripe_enabled && local.alerting_enabled ? local.stripe_alerts : {}
  project      = var.project_id
  display_name = each.value.display_name
  combiner     = "OR"
  severity     = each.value.severity

  conditions {
    display_name = each.value.display_name
    condition_matched_log {
      filter = each.value.filter
    }
  }

  alert_strategy {
    notification_rate_limit {
      period = "3600s"
    }
    auto_close = "1800s"
  }

  documentation {
    mime_type = "text/markdown"
    content   = each.value.doc
  }

  notification_channels = local.alert_channels
}

# MUT-1151 (ADR-420, SHAAM security appendix §20 and §9–11): the operator hears of an attack at once. The API logs one
# `security.attack_suspected` auth_event when failed sign-ins in a 10-minute window cross ATTACK_IP_FAILURES from one IP
# or ATTACK_SITE_FAILURES site-wide (counted in Postgres across instances; it also opens a security_incidents row), and
# one `tax_authority.token_refresh_failed` line whose outcome says the Tax Authority refused the refresh (the consent is
# gone, or the token was misused). Always on where alerting is: the incident procedure starts from these mails.
locals {
  security_auth_events = "${local.stripe_api_logs} AND jsonPayload.event=\"auth_event\""
  security_alerts = {
    attack = {
      display_name = "Sign-in attack suspected"
      severity     = "CRITICAL"
      filter       = "${local.security_auth_events} AND jsonPayload.kind=\"security.attack_suspected\""
      doc          = "Failed sign-ins crossed the burst threshold in a 10-minute window (`outcome` is `ip:<count>` or `site:<count>`). An incident row is open: `npm run security:incidents -- --url \"$URL\" --open`. Follow docs/operations/incident-procedure.md: contain, keep the evidence (the auth-events bucket), and notify the Tax Authority at once (lakohot-bt@taxes.gov.il) if any account that issues through it may be reached."
    }
    refresh_refused = {
      display_name = "Tax Authority refused a token refresh"
      severity     = "ERROR"
      filter       = "${local.security_auth_events} AND jsonPayload.kind=\"tax_authority.token_refresh_failed\" AND jsonPayload.outcome=(\"invalid_grant\" OR \"400\" OR \"401\" OR \"403\")"
      doc          = "The Tax Authority refused to refresh a profile's token: the owner withdrew consent, or the token was misused. The profile's owners were mailed; an incident row is open (`npm run security:incidents -- --url \"$URL\" --open`). Follow docs/operations/incident-procedure.md; if misuse can't be ruled out, notify the Tax Authority at once (lakohot-bt@taxes.gov.il)."
    }
  }
}

resource "google_monitoring_alert_policy" "security" {
  for_each     = local.alerting_enabled ? local.security_alerts : {}
  project      = var.project_id
  display_name = each.value.display_name
  combiner     = "OR"
  severity     = each.value.severity

  conditions {
    display_name = each.value.display_name
    condition_matched_log {
      filter = each.value.filter
    }
  }

  alert_strategy {
    notification_rate_limit {
      period = "3600s"
    }
    auto_close = "1800s"
  }

  documentation {
    mime_type = "text/markdown"
    content   = each.value.doc
  }

  notification_channels = local.alert_channels
}

# MUT-865 (TD-223): the daily trial reminders page like the reconcile does. The run logs `trial mail run incomplete` at
# ERROR when its time budget ran out (the next run continues, but a run that never finishes means reminders are late),
# and Scheduler logs an attempt that got no 2xx at ERROR. Only while the job exists, on the MUT-328 channels.
locals {
  trial_mail_alerts = {
    run = {
      display_name = "Trial reminders run incomplete"
      severity     = "ERROR"
      filter       = "${local.stripe_api_logs} AND jsonPayload.msg=\"trial mail run incomplete\""
      doc          = "The daily trial-reminder run hit its time budget before reaching everyone in a reminder window. The next run continues, but reminders are late until it finishes. Run `npm --prefix server run billing:trial-mail -- --dry-run` against the API to see how many are due, and check whether the store reads are slow."
    }
    scheduler = {
      display_name = "Trial reminders job failed"
      severity     = "ERROR"
      filter       = "resource.type=\"cloud_scheduler_job\" AND resource.labels.job_id=\"${local.trial_mail_job}\" AND severity>=ERROR"
      doc          = "Cloud Scheduler's `${local.trial_mail_job}` got no 2xx: 401 (job token rotated, the revision not rolled), 503 (jobs not configured) or a timeout. Trial reminders stop until it runs. Read the attempt in Scheduler's logs, fix, then `gcloud scheduler jobs run ${local.trial_mail_job} --location=${var.region}`."
    }
  }
}

resource "google_monitoring_alert_policy" "trial_mail" {
  for_each     = local.alerting_enabled && local.trial_mail_enabled ? local.trial_mail_alerts : {}
  project      = var.project_id
  display_name = each.value.display_name
  combiner     = "OR"
  severity     = each.value.severity

  conditions {
    display_name = each.value.display_name
    condition_matched_log {
      filter = each.value.filter
    }
  }

  alert_strategy {
    notification_rate_limit {
      period = "3600s"
    }
    auto_close = "1800s"
  }

  documentation {
    mime_type = "text/markdown"
    content   = each.value.doc
  }

  notification_channels = local.alert_channels
}

# MUT-844 (TD-360): claim codes hand a provisioned customer their account. Five wrong tries lock one (`claim_code_locked`)
# and every code made logs `claim_code_issued`, both without the code or the address. Only while accountants can create
# customers. The spike is counted by a log metric: more than 30 codes in an hour is an import run wild or a stolen
# accountant session, not a day's work.
resource "google_monitoring_alert_policy" "claim_code_locked" {
  count        = var.accountant_provisioning && local.alerting_enabled ? 1 : 0
  project      = var.project_id
  display_name = "Claim code locked"
  combiner     = "OR"
  severity     = "WARNING"

  conditions {
    display_name = "Claim code locked"
    condition_matched_log {
      filter = "${local.stripe_api_logs} AND jsonPayload.event=\"claim_code_locked\""
    }
  }

  alert_strategy {
    notification_rate_limit {
      period = "3600s"
    }
    auto_close = "1800s"
  }

  documentation {
    mime_type = "text/markdown"
    content   = "Someone typed wrong claim codes for a customer an accountant created until the code locked. One is usually a confused customer: their accountant sends a new link. Several within a day, or one the customer denies, is guessing: follow docs/operations/incident-procedure.md. The log line names the `userId`, never the code or the address."
  }

  notification_channels = local.alert_channels
}

resource "google_logging_metric" "claim_code_issued" {
  count   = var.accountant_provisioning ? 1 : 0
  project = var.project_id
  name    = "claim_code_issued${local.suffix}"
  filter  = "${local.stripe_api_logs} AND jsonPayload.event=\"claim_code_issued\""

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
  }
}

resource "google_monitoring_alert_policy" "claim_code_spike" {
  count        = var.accountant_provisioning && local.alerting_enabled ? 1 : 0
  project      = var.project_id
  display_name = "Many claim codes created"
  combiner     = "OR"
  severity     = "WARNING"

  conditions {
    display_name = "More than 30 claim codes in an hour"
    condition_threshold {
      filter          = "metric.type=\"logging.googleapis.com/user/${google_logging_metric.claim_code_issued[0].name}\" AND resource.type=\"cloud_run_revision\""
      comparison      = "COMPARISON_GT"
      threshold_value = 30
      duration        = "0s"

      aggregations {
        alignment_period     = "3600s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }

      trigger {
        count = 1
      }
    }
  }

  alert_strategy {
    auto_close = "1800s"
  }

  documentation {
    mime_type = "text/markdown"
    content   = "More than 30 customer accounts or new links were created by accountants within an hour. In the API's logs, search `claim_code_issued` and read `accountantUserId`: one accountant bringing a client list over is fine, ask them. If they didn't, their session is stolen: disable the account in the operator console, then follow docs/operations/incident-procedure.md."
  }

  notification_channels = local.alert_channels
}
