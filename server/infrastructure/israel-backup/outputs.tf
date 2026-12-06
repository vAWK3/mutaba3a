# The API stack's israel_backup_* values (DEPLOYMENT.md §6j).
output "backup_role_arn" {
  description = "israel_backup_aws_role_arn in the API stack's tfvars."
  value       = one(aws_iam_role.writer[*].arn)
}

output "weekly_bucket" {
  description = "israel_backup_weekly_bucket in the API stack's tfvars."
  value       = try(aws_s3_bucket.backup["weekly"].bucket, null)
}

output "quarter_bucket" {
  description = "israel_backup_quarter_bucket in the API stack's tfvars."
  value       = try(aws_s3_bucket.backup["quarter"].bucket, null)
}
