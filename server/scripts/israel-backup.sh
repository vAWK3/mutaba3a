#!/usr/bin/env bash
# MTB3A — the weekly Israeli backup (MUT-1211, ADR-433 decision 3, ADR-453). Runs as the Cloud Run job
# mutaba3a-israel-backup (infrastructure/terraform/israel_backup.tf, image israel-backup/Dockerfile); nobody runs it by
# hand except to re-run a failed week (`gcloud run jobs execute`).
#
# Copies the books to the second place in Israel, AWS S3 il-central-1, each object age-encrypted before it leaves GCP:
#   <date>/db/mutaba3a.dump.age                    pg_dump -Fc of the database, from one exported snapshot
#   <date>/files/<gcs bucket>/<object>.age         every stored object (receipts, issued-document originals, attachments)
#   <date>/manifest.age                            last: per-table rows and checksums (in that same snapshot), every
#                                                  object's size and GCS md5. Its presence means the export is whole.
# The first week of January, April, July and October goes to the quarter bucket (Object Lock compliance 7 years), every
# other week to the weekly bucket (5 weeks); every object carries the S3 metadata mtb3a-copy=quarter|weekly.
#
# AWS by web identity only: a Google ID token for the job's service account, audience = the role's ARN, written to a
# token file the AWS CLI exchanges with sts:AssumeRoleWithWebIdentity. The role can only s3:PutObject. An AWS access key
# in the environment stops the run (AC2). Nothing plaintext is written to disk: every object streams
# source | age | aws s3 cp -. The temp dir holds the tokens and the manifest's numbers, and is removed on every exit.
#
# Environment (set by Terraform): DATABASE_URL (the API's, from Secret Manager), BACKUP_BUCKETS, AGE_RECIPIENTS (comma
# separated age1… public keys), AWS_ROLE_ARN, AWS_REGION, S3_WEEKLY_BUCKET, S3_QUARTER_BUCKET. BACKUP_DATE (YYYY-MM-DD)
# overrides today's Israeli date (tests, a re-run named for the missed Sunday).
# Logs are JSON lines Cloud Logging reads; an ERROR line or a failed execution raises the alert (AC7).
# Tests: src/scripts/__tests__/israel-backup.test.ts. Bash 3.2 compatible.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
METADATA="http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default"
GCS_API="https://storage.googleapis.com/storage/v1"
AGE_RECIPIENT_RE='^age1[02-9ac-hj-np-z]{58}$'

log() { # log <severity> <message>
  local msg="${2//\\/\\\\}"
  msg="${msg//\"/\\\"}"
  printf '{"severity":"%s","message":"israel-backup: %s"}\n' "$1" "${msg}"
}
info() { log INFO "$*"; }
warn() { log WARNING "$*" >&2; }
die()  { log ERROR "$*" >&2; exit 1; }

# shellcheck source-path=SCRIPTDIR source=lib/db-checks.sh
. "${SCRIPT_DIR}/lib/db-checks.sh"

WORK=""
HOLDER_PID=""
cleanup() {
  local rc=$?
  if [[ -n "${HOLDER_PID}" ]]; then
    { exec 3>&-; } 2>/dev/null || true
    kill "${HOLDER_PID}" 2>/dev/null || true
    wait "${HOLDER_PID}" 2>/dev/null || true
  fi
  [[ -n "${WORK}" ]] && rm -rf "${WORK}"
  exit "${rc}"
}
trap cleanup EXIT

# --- configuration -----------------------------------------------------------------------------------------------------

for var in AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_PROFILE; do
  [[ -z "${!var:-}" ]] || die "${var} is set: the backup reaches AWS by web identity only, never with an AWS key (MUT-1211 AC2)"
done
for var in DATABASE_URL BACKUP_BUCKETS AGE_RECIPIENTS AWS_ROLE_ARN S3_WEEKLY_BUCKET S3_QUARTER_BUCKET; do
  [[ -n "${!var:-}" ]] || die "${var} is not set"
done
export AWS_REGION="${AWS_REGION:-il-central-1}"
[[ "${AWS_REGION}" == "il-central-1" ]] || die "AWS_REGION is ${AWS_REGION}: the second Israeli place is il-central-1"

AGE_ARGS=()
IFS=',' read -r -a RECIPIENTS <<<"${AGE_RECIPIENTS}"
for r in "${RECIPIENTS[@]}"; do
  [[ "${r}" =~ ${AGE_RECIPIENT_RE} ]] || die "AGE_RECIPIENTS holds '${r:0:16}…', which is not an age public key"
  AGE_ARGS+=(-r "${r}")
done

DATE="${BACKUP_DATE:-$(TZ=Asia/Jerusalem date +%F)}"
[[ "${DATE}" =~ ^[0-9]{4}-([0-9]{2})-([0-9]{2})$ ]] || die "BACKUP_DATE ${DATE} is not YYYY-MM-DD"
MONTH="${BASH_REMATCH[1]}"
DAY="${BASH_REMATCH[2]}"
# The first week of a quarter: January, April, July or October, days 1–7. Each quarter gets exactly one such Sunday.
case "${MONTH}" in
  01|04|07|10) if (( 10#${DAY} <= 7 )); then KIND="quarter"; else KIND="weekly"; fi ;;
  *) KIND="weekly" ;;
esac
if [[ "${KIND}" == "quarter" ]]; then S3_BUCKET="${S3_QUARTER_BUCKET}"; else S3_BUCKET="${S3_WEEKLY_BUCKET}"; fi
PREFIX="${DATE}"

# The API's URL: postgresql://<user>:<password>@localhost/<db>?host=/cloudsql/<connection>&… (main.tf). The password
# is alphanumeric (random_password, special = false).
[[ "${DATABASE_URL}" =~ ^postgresql://([^:]+):([^@]+)@[^/]+/([^?]+)\?(.*&)?host=([^&]+) ]] \
  || die "DATABASE_URL has an unexpected shape"
export PGUSER="${BASH_REMATCH[1]}" PGPASSWORD="${BASH_REMATCH[2]}" PGDATABASE="${BASH_REMATCH[3]}" PGHOST="${BASH_REMATCH[5]}"

WORK="$(mktemp -d "${TMPDIR:-/tmp}/israel-backup-XXXXXX")"
chmod 700 "${WORK}"

# --- identities --------------------------------------------------------------------------------------------------------

# refresh_aws_identity: a fresh Google ID token (an hour's life) for the AWS CLI's web identity exchange.
export AWS_ROLE_ARN AWS_WEB_IDENTITY_TOKEN_FILE="${WORK}/web-identity-token" AWS_ROLE_SESSION_NAME="mtb3a-israel-backup"
refresh_aws_identity() {
  curl -sSf -H 'Metadata-Flavor: Google' \
    "${METADATA}/identity?audience=${AWS_ROLE_ARN}&format=full" >"${AWS_WEB_IDENTITY_TOKEN_FILE}" \
    || die "could not get a Google ID token from the metadata server"
}

# gcs_token: an access token for the GCS JSON API, as the job's service account.
gcs_token() {
  local json
  json="$(curl -sSf -H 'Metadata-Flavor: Google' "${METADATA}/token")" || return 1
  jq -er '.access_token' <<<"${json}"
}

# --- upload ------------------------------------------------------------------------------------------------------------

# encrypt_upload <key>: stdin → age (every recipient) → s3://<bucket>/<date>/<key>.age, tagged with the copy's kind.
encrypt_upload() {
  refresh_aws_identity
  age "${AGE_ARGS[@]}" \
    | aws s3 cp - "s3://${S3_BUCKET}/${PREFIX}/$1.age" --region "${AWS_REGION}" --metadata "mtb3a-copy=${KIND}" --only-show-errors
}

# --- the database, from one snapshot -----------------------------------------------------------------------------------

# open_snapshot: a session that holds a REPEATABLE READ transaction open and exports its snapshot, so the dump and the
# manifest's sums see the same rows. Sets SNAPSHOT and HOLDER_PID; fd 3 writes to the session.
open_snapshot() {
  mkfifo "${WORK}/holder.in"
  psql -X -A -t -q -v ON_ERROR_STOP=1 <"${WORK}/holder.in" >"${WORK}/holder.out" 2>"${WORK}/holder.err" &
  HOLDER_PID=$!
  exec 3>"${WORK}/holder.in"
  printf 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSELECT pg_export_snapshot();\n' >&3
  local _
  for _ in $(seq 1 300); do
    [[ -s "${WORK}/holder.out" ]] && break
    kill -0 "${HOLDER_PID}" 2>/dev/null || break
    sleep 0.1
  done
  SNAPSHOT="$(head -n 1 "${WORK}/holder.out" 2>/dev/null | tr -d '[:space:]')"
  [[ "${SNAPSHOT}" =~ ^[0-9A-F-]+$ ]] || die "could not export a snapshot: $(head -c 300 "${WORK}/holder.err" 2>/dev/null)"
}

close_snapshot() {
  printf 'COMMIT;\n' >&3
  exec 3>&-
  wait "${HOLDER_PID}" || die "the snapshot session ended with an error"
  HOLDER_PID=""
}

backup_database() {
  local query
  open_snapshot
  query="$(db_table_sums_query)" || die "could not list the tables"
  db_sql -F '|' -c "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET TRANSACTION SNAPSHOT '${SNAPSHOT}'; ${query}; COMMIT;" \
    >"${WORK}/sums" || die "could not read the per-table sums"
  pg_dump -Fc --snapshot="${SNAPSHOT}" | encrypt_upload "db/${PGDATABASE}.dump" \
    || die "the database export failed (pg_dump or its upload)"
  close_snapshot
  info "database: $(wc -l <"${WORK}/sums" | tr -d ' ') tables exported from snapshot ${SNAPSHOT}"
}

# --- the stored files --------------------------------------------------------------------------------------------------

# list_objects <bucket>: "name<TAB>size<TAB>md5Hash" for every object, every page, into ${WORK}/objects.<bucket>.
list_objects() {
  local bucket="$1" page="" json token
  : >"${WORK}/objects.${bucket}"
  while :; do
    token="$(gcs_token)" || die "could not get an access token from the metadata server"
    json="$(curl -sSf -H "Authorization: Bearer ${token}" \
      "${GCS_API}/b/${bucket}/o?fields=items(name,size,md5Hash),nextPageToken&maxResults=1000${page:+&pageToken=${page}}")" \
      || die "could not list gs://${bucket}"
    jq -r '.items[]? | [.name, .size, (.md5Hash // "-")] | @tsv' <<<"${json}" >>"${WORK}/objects.${bucket}" \
      || die "unexpected listing of gs://${bucket}"
    page="$(jq -r '.nextPageToken // empty' <<<"${json}")"
    [[ -n "${page}" ]] || break
  done
}

backup_bucket() {
  local bucket="$1" name size md5 token encoded count=0 bytes=0
  list_objects "${bucket}"
  # fd 4, so nothing in the loop can read the list from stdin.
  while IFS=$'\t' read -r name size md5 <&4; do
    [[ -n "${name}" ]] || continue
    token="$(gcs_token)" || die "could not get an access token from the metadata server"
    encoded="$(jq -rn --arg n "${name}" '$n | @uri')"
    curl -sSf -H "Authorization: Bearer ${token}" "${GCS_API}/b/${bucket}/o/${encoded}?alt=media" \
      | encrypt_upload "files/${bucket}/${name}" \
      || die "could not copy gs://${bucket}/${name}"
    printf 'object|%s|%s|%s|%s\n' "${bucket}" "${name}" "${size}" "${md5}" >>"${WORK}/objects.manifest"
    count=$((count + 1))
    bytes=$((bytes + size))
  done 4<"${WORK}/objects.${bucket}"
  printf 'bucket|%s|%s|%s\n' "${bucket}" "${count}" "${bytes}" >>"${WORK}/buckets.manifest"
  info "gs://${bucket}: ${count} objects, ${bytes} bytes"
}

# --- the manifest, last ------------------------------------------------------------------------------------------------

upload_manifest() {
  {
    printf 'mtb3a-israel-backup|1\n'
    printf 'date|%s\n' "${DATE}"
    printf 'kind|%s\n' "${KIND}"
    printf 'snapshot|%s\n' "${SNAPSHOT}"
    sed 's/^/table|/' "${WORK}/sums"
    cat "${WORK}/buckets.manifest"
    [[ -f "${WORK}/objects.manifest" ]] && cat "${WORK}/objects.manifest"
  } | encrypt_upload "manifest" || die "could not upload the manifest"
}

# --- run ---------------------------------------------------------------------------------------------------------------

info "${KIND} copy ${DATE} to s3://${S3_BUCKET}/${PREFIX}/ (${#RECIPIENTS[@]} recipients)"
SECONDS=0
backup_database
: >"${WORK}/buckets.manifest"
IFS=',' read -r -a BUCKETS <<<"${BACKUP_BUCKETS}"
for b in "${BUCKETS[@]}"; do backup_bucket "${b}"; done
upload_manifest
log NOTICE "done: ${KIND} copy ${DATE} in s3://${S3_BUCKET}/${PREFIX}/ after ${SECONDS} s"
