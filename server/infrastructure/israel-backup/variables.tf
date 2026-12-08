variable "israel_backup_enabled" {
  description = "MUT-1211: creates the two backup buckets and the writer role. false (default) creates nothing."
  type        = bool
  default     = false
}

variable "environment" {
  description = "production (the only environment for now)."
  type        = string
  default     = "production"
  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "environment must be staging or production."
  }
}

variable "aws_account_id" {
  description = "The AWS account that holds the Israeli backup (Basel's decision, MUT-1174: Narabnd's or Barmajiyat's). The provider refuses to apply in any other account."
  type        = string
  validation {
    condition     = can(regex("^[0-9]{12}$", var.aws_account_id))
    error_message = "aws_account_id is the 12-digit AWS account id."
  }
}

variable "apply_role_arn" {
  description = "Optional: the role the operator's AWS session assumes to apply in aws_account_id (e.g. OrganizationAccountAccessRole when the account is an organisation member). Empty = the session's own identity."
  type        = string
  default     = ""
  validation {
    condition     = var.apply_role_arn == "" || can(regex("^arn:aws:iam::[0-9]{12}:role/[A-Za-z0-9+=,.@_/-]+$", var.apply_role_arn))
    error_message = "apply_role_arn is an IAM role ARN, or empty."
  }
}

variable "gcp_service_account_unique_id" {
  description = "The backup job's GCP service account unique id (the API stack's israel_backup_service_account_unique_id output, a 21-digit number). The writer role trusts Google ID tokens for this account only."
  type        = string
  default     = ""
  validation {
    condition     = var.gcp_service_account_unique_id == "" || can(regex("^[0-9]{21}$", var.gcp_service_account_unique_id))
    error_message = "gcp_service_account_unique_id is the service account's 21-digit unique id, not its email."
  }
}
