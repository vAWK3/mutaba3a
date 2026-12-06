terraform {
  # mock_provider in tests/ needs 1.7.
  required_version = ">= 1.7.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }

  # Its own state (gs://<bucket>/mutaba3a-israel-backup/<environment>), apart from the API stack: deploy.sh never
  # plans it, so a release never needs AWS credentials. Applied by the operator (DEPLOYMENT.md §6j).
  backend "gcs" {}
}

# MUT-1211 (ADR-453): credentials for an apply only, from the operator's shell (AWS SSO / `aws configure sso`, never an
# access key in a file or a variable). allowed_account_ids stops an apply in any other account; apply_role_arn, when
# set, is the role the operator's session assumes in the backup account (an organisation's member account).
provider "aws" {
  region              = local.region
  allowed_account_ids = [var.aws_account_id]

  dynamic "assume_role" {
    for_each = var.apply_role_arn == "" ? [] : [var.apply_role_arn]
    content {
      role_arn     = assume_role.value
      session_name = "mtb3a-israel-backup-terraform"
    }
  }

  default_tags {
    tags = {
      app         = "mtb3a"
      purpose     = "israel-backup"
      environment = var.environment
      managed-by  = "terraform"
      ticket      = "MUT-1211"
    }
  }
}
