# The Israeli backup's age keys (MUT-1211 AC4, ADR-453)

The weekly copy of the books in AWS S3 il-central-1 (server/DEPLOYMENT.md §6j) is encrypted with `age` to two
public keys before it leaves GCP. Whoever holds one of the two private keys can read every copy; nobody else can,
Google and Amazon included. **A private key is never in a GCP or AWS resource, a repo, a server, an environment
variable, a CI secret or a chat.** Terraform holds only the public keys (`israel_backup_age_recipients`).

| Key | Public key (`israel_backup_age_recipients`) | Held by | Where | Copy |
|---|---|---|---|---|
| Basel's | `age1…` *(Basel fills in at §6j step 2)* | **Basel Sader** *(Basel confirms)* | his password manager, as a secure note holding the key file's text | a printed copy, sealed, *(place: Basel decides)* |
| Recovery | `age1…` *(Basel fills in)* | *(Basel names the second holder: a director of Barmajiyat, which owns the AWS account, MUT-1174)* | *(Basel decides: e.g. the second holder's password manager)* | a printed copy, sealed, in a different place from Basel's |

## Rules

- Two holders, two places: losing one key or one place loses no backup.
- The restore drill (`npm run backup:restore-drill`, pilot runbook §8) reads the key file from the holder's own
  machine (`--identity`, mode 600) and deletes nothing but its scratch instance. Alternate the key each quarter, so
  both are proved.
- A key that may have leaked: make a new pair, replace its public key in `production.tfvars`, apply. Copies made
  before stay readable by the old key until they expire (5 weeks; quarter copies 7 years), so keep the old private key
  as long as the newest copy it can read.
- A holder who leaves: the same as a leak, and the replacement holder is written in the table above.

## Changes

| Date | Change | By |
|---|---|---|
| | Keys generated (§6j step 2) | |
