# MUT-1211 (ADR-433 decision 3, ADR-453) AC3, AC5: the AWS side of the weekly Israeli backup. Off (the default) creates
# nothing; on, both buckets are in il-central-1, versioned, Object Lock on (quarter copies compliance 7 years, weekly
# ones 5 weeks), public access blocked, and the writer role has exactly one permission, s3:PutObject on the two buckets,
# assumable only with the backup job's Google ID token. Nothing real is created: the provider is mocked:
#   terraform init -backend=false && terraform test

mock_provider "aws" {
  mock_resource "aws_s3_bucket" {
    defaults = {
      arn = "arn:aws:s3:::mock-bucket"
    }
  }
  mock_resource "aws_iam_role" {
    defaults = {
      arn = "arn:aws:iam::123456789012:role/mtb3a-israel-backup-writer"
    }
  }
}

variables {
  aws_account_id                = "123456789012"
  gcp_service_account_unique_id = "104857600000000000001"
}

run "off_by_default_creates_nothing" {
  command = plan

  assert {
    condition = (
      length(aws_s3_bucket.backup) == 0
      && length(aws_s3_bucket_object_lock_configuration.backup) == 0
      && length(aws_iam_role.writer) == 0
      && length(aws_iam_role_policy.writer) == 0
    )
    error_message = "israel_backup_enabled defaults to false: merging MUT-1211 creates nothing in AWS."
  }
}

run "buckets_in_tel_aviv_locked_and_private" {
  command = plan

  variables {
    israel_backup_enabled = true
  }

  assert {
    condition = (
      keys(aws_s3_bucket.backup) == ["quarter", "weekly"]
      && alltrue([for b in aws_s3_bucket.backup : b.region == "il-central-1" && b.object_lock_enabled])
      && alltrue([for v in aws_s3_bucket_versioning.backup : v.region == "il-central-1" && v.versioning_configuration[0].status == "Enabled"])
      && aws_s3_bucket.backup["weekly"].bucket == "mtb3a-il-backup-weekly-123456789012"
      && aws_s3_bucket.backup["quarter"].bucket == "mtb3a-il-backup-quarter-123456789012"
    )
    error_message = "AC3: both buckets are in il-central-1, versioned, with Object Lock on."
  }

  assert {
    condition = (
      aws_s3_bucket_object_lock_configuration.backup["quarter"].rule[0].default_retention[0].mode == "COMPLIANCE"
      && aws_s3_bucket_object_lock_configuration.backup["quarter"].rule[0].default_retention[0].years == 7
      && aws_s3_bucket_object_lock_configuration.backup["weekly"].rule[0].default_retention[0].days == 35
      && aws_s3_bucket_lifecycle_configuration.backup["weekly"].rule[0].expiration[0].days == 36
      && aws_s3_bucket_lifecycle_configuration.backup["quarter"].rule[0].expiration[0].days >= 7 * 365 + 2
    )
    error_message = "AC3: quarter copies are locked 7 years in compliance mode; weekly ones live 5 weeks."
  }

  assert {
    condition = alltrue([
      for p in aws_s3_bucket_public_access_block.backup :
      p.region == "il-central-1" && p.block_public_acls && p.block_public_policy && p.ignore_public_acls && p.restrict_public_buckets
    ])
    error_message = "AC3: every kind of public access is blocked on both buckets."
  }
}

# apply (mocked): the buckets' ARNs are only known after an apply.
run "writer_role_has_one_permission" {
  command = apply

  variables {
    israel_backup_enabled = true
  }

  assert {
    condition = (
      length(jsondecode(aws_iam_role_policy.writer[0].policy).Statement) == 1
      && jsondecode(aws_iam_role_policy.writer[0].policy).Statement[0].Effect == "Allow"
      && jsondecode(aws_iam_role_policy.writer[0].policy).Statement[0].Action == "s3:PutObject"
      && toset(flatten([jsondecode(aws_iam_role_policy.writer[0].policy).Statement[0].Resource])) == toset(["arn:aws:s3:::mock-bucket/*"])
    )
    error_message = "AC2: the writer role's only permission is s3:PutObject on the backup buckets' objects."
  }

  assert {
    condition = (
      jsondecode(aws_iam_role.writer[0].assume_role_policy).Statement[0].Action == "sts:AssumeRoleWithWebIdentity"
      && jsondecode(aws_iam_role.writer[0].assume_role_policy).Statement[0].Principal.Federated == "accounts.google.com"
      && jsondecode(aws_iam_role.writer[0].assume_role_policy).Statement[0].Condition.StringEquals["accounts.google.com:sub"] == "104857600000000000001"
      && jsondecode(aws_iam_role.writer[0].assume_role_policy).Statement[0].Condition.StringEquals["accounts.google.com:oaud"] == "arn:aws:iam::123456789012:role/mtb3a-israel-backup-writer"
    )
    error_message = "AC2: only the backup job's Google service account can assume the role, by web identity."
  }
}

run "on_needs_the_service_account" {
  command = plan

  variables {
    israel_backup_enabled         = true
    gcp_service_account_unique_id = ""
  }

  expect_failures = [aws_s3_bucket.backup]
}
