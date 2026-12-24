# MUT-1222 (ADR-441..446): the moments' production switches. `moments_engine`, `moments_learning` and `product_news_mail`
# (variables.tf) set MOMENTS_ENGINE, MOMENTS_LEARNING and PRODUCT_NEWS_MAIL on Cloud Run; all three stay false until Basel
# decides at the release.
#
# The holdout salt (MOMENTS_HOLDOUT_SALT, MUT-1232) fixes who is in the 10% holdout: sha256(userId + salt) mod 100. It is
# generated here, never a tfvars value, and always exists and is always mounted, so turning the engine off and on never
# reshuffles the holdout. Replacing it would move people between the holdout and the exposed group and void the
# measurement, so no plan may destroy it.

locals {
  moments_env = merge(
    var.moments_engine ? { MOMENTS_ENGINE = "true" } : {},
    var.moments_learning ? { MOMENTS_LEARNING = "true" } : {},
    var.product_news_mail ? { PRODUCT_NEWS_MAIL = "true" } : {},
    # MUT-2533: Hebrew readers get product news and the weekly guide in Hebrew.
    var.product_news_hebrew ? { PRODUCT_NEWS_HEBREW = "true" } : {},
    # MUT-2052 (ADR-745): campaign mail's tagged links; not a moment, but product news is its first sender.
    var.mail_link_tracking ? { MAIL_LINK_TRACKING = "true" } : {},
    # MUT-2053 (ADR-745): the weekly guide mail.
    var.weekly_guide_mail ? { WEEKLY_GUIDE_MAIL = "true" } : {},
  )
}

resource "random_password" "moments_holdout_salt" {
  length  = 32
  special = false

  lifecycle {
    prevent_destroy = true
  }
}

resource "google_secret_manager_secret" "moments_holdout_salt" {
  project   = var.project_id
  secret_id = "mutaba3a-api-moments-holdout-salt${local.suffix}"
  labels    = local.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  lifecycle {
    prevent_destroy = true
  }

  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret_version" "moments_holdout_salt" {
  secret      = google_secret_manager_secret.moments_holdout_salt.id
  secret_data = random_password.moments_holdout_salt.result
}

resource "google_secret_manager_secret_iam_member" "api_reads_moments_holdout_salt" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.moments_holdout_salt.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}
