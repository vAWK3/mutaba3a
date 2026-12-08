# MUT-1211 (ADR-433 decision 3, ADR-453): the second place in Israel for the books' backups (bookkeeping instructions
# §25(ו)): AWS S3 in il-central-1 (Tel Aviv), another provider than Google Cloud me-west1 where the books are kept.
#
#   weekly bucket   every Sunday's export; Object Lock governance 35 days, then the lifecycle deletes it (5 weeks).
#   quarter bucket  the export of the first week of January, April, July and October; Object Lock compliance 7 years
#                   (nobody can delete or shorten it, not even the account's root user), then the lifecycle deletes it.
#
# Two buckets rather than one with per-object retention: a bucket's default retention applies to every PutObject, so
# the writer role needs s3:PutObject and nothing else (AC2); per-object retention headers would need
# s3:PutObjectRetention too. Both buckets: versioned, every public access blocked, owner-enforced, TLS only.
#
# The writer role is assumed only with a Google ID token of the backup job's service account (Google is one of IAM's
# built-in web identity providers, no OIDC provider resource needed): the token's sub and azp must be that account's
# unique id and its audience this role's ARN. No AWS access key exists for it. What the job writes is age-encrypted
# before it leaves GCP; the private keys are in no AWS or GCP resource (docs/operations/israel-backup-keys.md).
#
# Off by default (israel_backup_enabled = false): creates nothing. Operator steps: DEPLOYMENT.md §6j.
# Tests (offline, the provider mocked): terraform init -backend=false && terraform test

locals {
  # Tel Aviv. Not a variable: the whole point of this stack is that the copy is in Israel.
  region = "il-central-1"
  count  = var.israel_backup_enabled ? 1 : 0

  weekly_bucket  = "mtb3a-il-backup-weekly-${var.aws_account_id}"
  quarter_bucket = "mtb3a-il-backup-quarter-${var.aws_account_id}"

  weekly_lock_days    = 35 # 5 weeks
  quarter_lock_years  = 7
  quarter_expire_days = 7 * 365 + 2 + 7 # 7 years with their leap days, plus a week

  # By name, not by reference: the trust policy names the role's own ARN as the token's audience.
  writer_role_name = "mtb3a-israel-backup-writer"
  writer_role_arn  = "arn:aws:iam::${var.aws_account_id}:role/${local.writer_role_name}"

  buckets = {
    weekly = {
      name        = local.weekly_bucket
      lock_mode   = "GOVERNANCE"
      lock_days   = local.weekly_lock_days
      lock_years  = null
      expire_days = local.weekly_lock_days + 1
    }
    quarter = {
      name        = local.quarter_bucket
      lock_mode   = "COMPLIANCE"
      lock_days   = null
      lock_years  = local.quarter_lock_years
      expire_days = local.quarter_expire_days
    }
  }
  enabled_buckets = var.israel_backup_enabled ? local.buckets : {}
}

resource "aws_s3_bucket" "backup" {
  for_each            = local.enabled_buckets
  region              = local.region
  bucket              = each.value.name
  object_lock_enabled = true
  force_destroy       = false

  lifecycle {
    precondition {
      condition     = var.gcp_service_account_unique_id != ""
      error_message = "israel_backup_enabled needs gcp_service_account_unique_id: the API stack's israel_backup_service_account_unique_id output (DEPLOYMENT.md §6j)."
    }
  }
}

resource "aws_s3_bucket_versioning" "backup" {
  for_each = local.enabled_buckets
  region   = local.region
  bucket   = aws_s3_bucket.backup[each.key].id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_object_lock_configuration" "backup" {
  for_each = local.enabled_buckets
  region   = local.region
  bucket   = aws_s3_bucket.backup[each.key].id

  rule {
    default_retention {
      mode  = each.value.lock_mode
      days  = each.value.lock_days
      years = each.value.lock_years
    }
  }

  depends_on = [aws_s3_bucket_versioning.backup]
}

resource "aws_s3_bucket_public_access_block" "backup" {
  for_each                = local.enabled_buckets
  region                  = local.region
  bucket                  = aws_s3_bucket.backup[each.key].id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "backup" {
  for_each = local.enabled_buckets
  region   = local.region
  bucket   = aws_s3_bucket.backup[each.key].id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

# At rest also under S3's own key; the content is already age-encrypted.
resource "aws_s3_bucket_server_side_encryption_configuration" "backup" {
  for_each = local.enabled_buckets
  region   = local.region
  bucket   = aws_s3_bucket.backup[each.key].id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

# Deletes a copy once its lock has passed: weekly ones after 5 weeks, quarter ones after 7 years. A version a delete
# marker hid goes a day later; S3 never removes a version while its lock holds.
resource "aws_s3_bucket_lifecycle_configuration" "backup" {
  for_each = local.enabled_buckets
  region   = local.region
  bucket   = aws_s3_bucket.backup[each.key].id

  rule {
    id     = "expire-after-retention"
    status = "Enabled"

    filter {}

    expiration {
      days = each.value.expire_days
    }

    noncurrent_version_expiration {
      noncurrent_days = 1
    }

    abort_incomplete_multipart_upload {
      days_after_initiation = 1
    }
  }

  depends_on = [aws_s3_bucket_versioning.backup]
}

resource "aws_s3_bucket_policy" "backup" {
  for_each = local.enabled_buckets
  region   = local.region
  bucket   = aws_s3_bucket.backup[each.key].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "TlsOnly"
      Effect    = "Deny"
      Principal = "*"
      Action    = "s3:*"
      Resource  = [aws_s3_bucket.backup[each.key].arn, "${aws_s3_bucket.backup[each.key].arn}/*"]
      Condition = { Bool = { "aws:SecureTransport" = "false" } }
    }]
  })

  depends_on = [aws_s3_bucket_public_access_block.backup]
}

# ============================================================================
# The writer role: web identity from the backup job's Google service account, s3:PutObject only.
# ============================================================================

# sub: the service account's unique id. aud: IAM maps Google's azp here, the same id for a service account's token.
# oaud: the token's own audience, which the job sets to this role's ARN (scripts/israel-backup.sh).
locals {
  writer_trust_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRoleWithWebIdentity"
      Principal = { Federated = "accounts.google.com" }
      Condition = {
        StringEquals = {
          "accounts.google.com:sub"  = var.gcp_service_account_unique_id
          "accounts.google.com:aud"  = var.gcp_service_account_unique_id
          "accounts.google.com:oaud" = local.writer_role_arn
        }
      }
    }]
  })
}

resource "aws_iam_role" "writer" {
  count                = local.count
  name                 = local.writer_role_name
  description          = "MUT-1211: the weekly Israeli backup job (GCP) writes encrypted exports; s3:PutObject only."
  assume_role_policy   = local.writer_trust_policy
  max_session_duration = 43200 # a run may take hours; the CLI renews the session from a fresh token anyway
}

resource "aws_iam_role_policy" "writer" {
  count = local.count
  name  = "put-backup-objects"
  role  = aws_iam_role.writer[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid      = "PutBackupObjects"
      Effect   = "Allow"
      Action   = "s3:PutObject"
      Resource = [for b in aws_s3_bucket.backup : "${b.arn}/*"]
    }]
  })
}
