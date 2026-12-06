#!/usr/bin/env bash
# MTB3A — the Israeli backup's restore drill (MUT-1211 AC6, ADR-433 decision 3, ADR-453). `npm run backup:restore-drill`.
# Basel runs it each quarter (docs/operations/pilot-runbook.md); nothing in CI runs it against production.
#
# Proves the copy in AWS S3 il-central-1 restores, without touching production:
#   1. finds the latest finished export (one with its manifest) in the weekly and the quarter bucket, or --date's;
#   2. decrypts its manifest with the age identity Basel holds (the file never leaves his machine);
#   3. creates a throwaway Cloud SQL instance in me-west1 and restores the dump into it, streamed
#      aws s3 cp | age -d | pg_restore, so nothing decrypted touches the disk;
#   4. compares every table's row count and checksum with the manifest (production's, read in the dump's own
#      snapshot), counts the stored objects, and decrypts a sample of them against their GCS md5;
#   5. prints the rows for INFRA.md's "Israeli backup drills" log and deletes the scratch instance on every exit
#      (unless --keep).
#
#   scripts/israel-backup-restore-drill.sh --identity <age identity file> --weekly-bucket <b> --quarter-bucket <b>
#        [--project <id>] [--date YYYY-MM-DD] [--sample N] [--keep] [--yes] [--dry-run]
#
# AWS: read access to the two buckets from the operator's own AWS session (AWS SSO, `aws sso login`); the backup's
# writer role can't read. GCP: the drill project (default: config/gcp.json's production project) as deploy.env's
# GCP_ACCOUNT. Every command that creates or deletes an instance names the scratch instance
# mutaba3a-pg-ildrill-<yyyymmdd>t<hhmmss>; anything else is refused. Tests:
# src/scripts/__tests__/israel-backup-restore-drill.test.ts. Bash 3.2 compatible.
set -euo pipefail

SERVER_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REGION="me-west1" # AC6: the drill restores in Israel, where the books are kept
SCRATCH_RE='^mutaba3a-pg-ildrill-[0-9]{8}t[0-9]{6}$'
DB_NAME="mutaba3a"
PORT="${DRILL_PROXY_PORT:-5447}"

PROJECT="${GCP_PROJECT_ID:-}"
IDENTITY=""
WEEKLY_BUCKET="${S3_WEEKLY_BUCKET:-}"
QUARTER_BUCKET="${S3_QUARTER_BUCKET:-}"
DATE=""
SAMPLE=20
KEEP=0
DRY_RUN=0
YES=0

info() { printf '\033[0;36m[il-drill]\033[0m %s\n' "$*"; }
warn() { printf '\033[0;33m[il-drill] %s\033[0m\n' "$*" >&2; }
die()  { printf '\033[0;31m[il-drill] %s\033[0m\n' "$*" >&2; exit 1; }

# shellcheck source-path=SCRIPTDIR source=lib/script-helpers.sh
. "${SERVER_DIR}/scripts/lib/script-helpers.sh"
# shellcheck source-path=SCRIPTDIR source=lib/db-checks.sh
. "${SERVER_DIR}/scripts/lib/db-checks.sh"
# shellcheck source-path=SCRIPTDIR source=lib/gcp-identity.sh
. "${SERVER_DIR}/scripts/lib/gcp-identity.sh"
# shellcheck source-path=SCRIPTDIR source=lib/legacy-stack.sh
. "${SERVER_DIR}/scripts/lib/legacy-stack.sh"
DEPLOY_ENV_FILE="${DEPLOY_ENV_FILE:-${SERVER_DIR}/../deploy.env}"
GCP_CONFIG="${GCP_CONFIG:-${SERVER_DIR}/../config/gcp.json}"

usage() {
  cat >&2 <<EOF
usage: npm run backup:restore-drill -- --identity <file> --weekly-bucket <b> --quarter-bucket <b> [options]

  --identity <file>       the age identity (AGE-SECRET-KEY-…) of one backup recipient, chmod 600; read, never copied
  --weekly-bucket <b>     the israel-backup stack's weekly_bucket (or S3_WEEKLY_BUCKET)
  --quarter-bucket <b>    the israel-backup stack's quarter_bucket (or S3_QUARTER_BUCKET)
  --project <id>          GCP project for the scratch instance (default: config/gcp.json's production project)
  --date YYYY-MM-DD       the export to drill (default: the latest finished one in either bucket)
  --sample <n>            stored objects to decrypt and check against their md5 (default 20)
  --keep                  leave the scratch instance up (delete it with gcloud sql instances delete)
  --yes                   don't ask before creating the scratch instance
  --dry-run               print every command, run nothing
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --identity) IDENTITY="${2:-}"; shift 2 ;;
    --weekly-bucket) WEEKLY_BUCKET="${2:-}"; shift 2 ;;
    --quarter-bucket) QUARTER_BUCKET="${2:-}"; shift 2 ;;
    --project) PROJECT="${2:-}"; shift 2 ;;
    --date) DATE="${2:-}"; shift 2 ;;
    --sample) SAMPLE="${2:-}"; shift 2 ;;
    --keep) KEEP=1; shift ;;
    --yes) YES=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) usage; die "unknown option: $1" ;;
  esac
done

[[ -n "${PROJECT}" ]] || PROJECT="$(gcp_config_value "${GCP_CONFIG}" "${ENVIRONMENT:-production}" project)"
[[ -n "${IDENTITY}" && -n "${WEEKLY_BUCKET}" && -n "${QUARTER_BUCKET}" && -n "${PROJECT}" ]] || { usage; exit 2; }
[[ -z "${DATE}" || "${DATE}" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || die "--date must be YYYY-MM-DD"
[[ "${SAMPLE}" =~ ^[0-9]+$ ]] || die "--sample must be a whole number"
if [[ "${DRY_RUN}" != 1 ]]; then
  [[ -f "${IDENTITY}" ]] || die "no identity file at ${IDENTITY}"
  perms="$(stat -c %a "${IDENTITY}" 2>/dev/null || stat -f %Lp "${IDENTITY}")"
  [[ "${perms}" == 600 || "${perms}" == 400 ]] || die "${IDENTITY} is readable by others (mode ${perms}): chmod 600 it first"
fi
load_deploy_env_identity "${DEPLOY_ENV_FILE}"
use_gcp_identity

need aws "AWS CLI v2, signed in with read access to the backup buckets (aws sso login)"
need age "brew install age"
need gcloud "Google Cloud SDK"
need cloud-sql-proxy "gcloud components install cloud-sql-proxy"
need pg_restore "PostgreSQL 16 client tools"
need psql "PostgreSQL 16 client tools"
need openssl "for the stored objects' md5"

SCRATCH="mutaba3a-pg-ildrill-$(date -u +%Y%m%dt%H%M%S)"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/israel-drill-XXXXXX")"
chmod 700 "${WORK}"
CREATED=0
DB_PROXY_PID=""

assert_scratch() {
  [[ "$1" =~ ${SCRATCH_RE} ]] || die "refusing: $1 is not a drill scratch instance (mutaba3a-pg-ildrill-<yyyymmdd>t<hhmmss>)"
}

teardown() {
  local rc=$?
  [[ -n "${DB_PROXY_PID}" ]] && kill "${DB_PROXY_PID}" 2>/dev/null || true
  if [[ "${CREATED}" == 1 && "${KEEP}" != 1 ]]; then
    assert_scratch "${SCRATCH}"
    run gcloud sql instances delete "${SCRATCH}" --project="${PROJECT}" --quiet \
      || warn "could not delete ${SCRATCH}: delete it by hand (gcloud sql instances delete ${SCRATCH} --project=${PROJECT})"
  elif [[ "${CREATED}" == 1 ]]; then
    warn "--keep: ${SCRATCH} is still up and billing; gcloud sql instances delete ${SCRATCH} --project=${PROJECT}"
  fi
  rm -rf "${WORK}"
  exit "${rc}"
}
trap teardown EXIT

# --- 1. which export ---------------------------------------------------------------------------------------------------

has_manifest() { aws s3api head-object --bucket "$1" --key "$2/manifest.age" >/dev/null 2>&1; }

# dates_in <bucket>: the export dates in it, one per line.
dates_in() {
  aws s3 ls "s3://$1/" | awk '$1 == "PRE" { sub(/\/$/, "", $2); print $2 }' | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' || true
}

find_export() {
  if [[ "${DRY_RUN}" == 1 ]]; then
    printf '+ aws s3 ls s3://%s/ ; aws s3 ls s3://%s/   (the latest date with a manifest.age)\n' "${WEEKLY_BUCKET}" "${QUARTER_BUCKET}"
    DATE="${DATE:-<date>}"; BUCKET="<bucket>"; KIND="<kind>"
    return 0
  fi
  local b d best_date="" best_bucket=""
  for b in "${QUARTER_BUCKET}" "${WEEKLY_BUCKET}"; do
    if [[ -n "${DATE}" ]]; then
      has_manifest "${b}" "${DATE}" && { best_date="${DATE}"; best_bucket="${b}"; break; }
      continue
    fi
    for d in $(dates_in "${b}" | sort -r); do
      [[ -n "${best_date}" && ! "${d}" > "${best_date}" ]] && break
      if has_manifest "${b}" "${d}"; then best_date="${d}"; best_bucket="${b}"; break; fi
    done
  done
  [[ -n "${best_date}" ]] || die "no finished export${DATE:+ for ${DATE}} (with its manifest.age) in s3://${QUARTER_BUCKET} or s3://${WEEKLY_BUCKET}"
  DATE="${best_date}"; BUCKET="${best_bucket}"
  if [[ "${BUCKET}" == "${QUARTER_BUCKET}" ]]; then KIND="quarter"; else KIND="weekly"; fi
}

read_manifest() {
  printf '+ aws s3 cp s3://%s/%s/manifest.age - | age -d -i %s > (temp)\n' "${BUCKET}" "${DATE}" "${IDENTITY}"
  [[ "${DRY_RUN}" == 1 ]] && return 0
  aws s3 cp "s3://${BUCKET}/${DATE}/manifest.age" - | age -d -i "${IDENTITY}" >"${WORK}/manifest" \
    || die "could not decrypt s3://${BUCKET}/${DATE}/manifest.age with ${IDENTITY} (the wrong key?)"
  grep -q '^mtb3a-israel-backup|1$' "${WORK}/manifest" || die "s3://${BUCKET}/${DATE}/manifest.age is not a backup manifest"
}

# --- 2. scratch instance and restore -----------------------------------------------------------------------------------

create_scratch() {
  assert_scratch "${SCRATCH}"
  confirm "Create Cloud SQL instance ${SCRATCH} in ${PROJECT} (${REGION}, db-f1-micro, about \$0.02/hour until it is deleted)?" \
    || die "stopped before creating anything"
  CREATED=1
  run gcloud sql instances create "${SCRATCH}" --project="${PROJECT}" --region="${REGION}" \
    --database-version=POSTGRES_16 --tier=db-f1-micro --edition=ENTERPRISE --storage-size=10 \
    --no-backup --no-deletion-protection --labels=purpose=israel-backup-drill --quiet
  # A throwaway password for the scratch instance's postgres user, never printed.
  DRILL_PASSWORD="$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 32 || true)"
  printf '+ gcloud sql users set-password postgres --instance=%s --project=%s --password=<throwaway>\n' "${SCRATCH}" "${PROJECT}"
  [[ "${DRY_RUN}" == 1 ]] || gcloud sql users set-password postgres --instance="${SCRATCH}" --project="${PROJECT}" \
    --password="${DRILL_PASSWORD}" --quiet
  run gcloud sql databases create "${DB_NAME}" --instance="${SCRATCH}" --project="${PROJECT}" --quiet
}

open_scratch() {
  printf '+ cloud-sql-proxy %s:%s:%s --port %s\n' "${PROJECT}" "${REGION}" "${SCRATCH}" "${PORT}"
  [[ "${DRY_RUN}" == 1 ]] && return 0
  db_start_proxy "${PROJECT}:${REGION}:${SCRATCH}" "${PORT}"
  export PGHOST=127.0.0.1 PGPORT="${PORT}" PGUSER=postgres PGPASSWORD="${DRILL_PASSWORD}" PGDATABASE="${DB_NAME}"
}

restore_dump() {
  printf '+ aws s3 cp s3://%s/%s/db/%s.dump.age - | age -d -i %s | pg_restore --no-owner --no-acl --exit-on-error -d %s\n' \
    "${BUCKET}" "${DATE}" "${DB_NAME}" "${IDENTITY}" "${DB_NAME}"
  [[ "${DRY_RUN}" == 1 ]] && return 0
  aws s3 cp "s3://${BUCKET}/${DATE}/db/${DB_NAME}.dump.age" - | age -d -i "${IDENTITY}" \
    | pg_restore --no-owner --no-acl --exit-on-error -d "${DB_NAME}" \
    || die "the restore failed (above)"
}

# --- 3. compare --------------------------------------------------------------------------------------------------------

TABLES_OK=0; TABLES_ALL=0; OBJECTS_FOUND=0; OBJECTS_ALL=0; SAMPLED_OK=0; SAMPLED_ALL=0; MISMATCHES=""

compare_tables() {
  printf "+ psql (scratch): every table's row count and checksum, against the manifest\n"
  [[ "${DRY_RUN}" == 1 ]] && return 0
  db_table_sums "${WORK}/restored.sums" || die "could not read the restored database"
  sed -n 's/^table|//p' "${WORK}/manifest" | sort >"${WORK}/expected.sums"
  sort "${WORK}/restored.sums" >"${WORK}/restored.sorted"
  TABLES_ALL="$(wc -l <"${WORK}/expected.sums" | tr -d ' ')"
  TABLES_OK="$(comm -12 "${WORK}/expected.sums" "${WORK}/restored.sorted" | wc -l | tr -d ' ')"
  MISMATCHES="$(comm -3 "${WORK}/expected.sums" "${WORK}/restored.sorted" | cut -d'|' -f1 | tr -d '\t' | sort -u | tr '\n' ' ')"
  [[ -z "${MISMATCHES}" ]] || warn "tables that differ from the manifest: ${MISMATCHES}"
}

compare_objects() {
  printf '+ aws s3 ls s3://%s/%s/files/<bucket>/ --recursive (count), then %s sampled objects | age -d | md5\n' "${BUCKET}" "${DATE}" "${SAMPLE}"
  [[ "${DRY_RUN}" == 1 ]] && return 0
  local gb count found name md5 got
  while IFS='|' read -r _ gb count _; do
    [[ -n "${gb}" ]] || continue
    found="$(aws s3 ls "s3://${BUCKET}/${DATE}/files/${gb}/" --recursive | grep -c '\.age$' || true)"
    OBJECTS_ALL=$((OBJECTS_ALL + count))
    OBJECTS_FOUND=$((OBJECTS_FOUND + (found < count ? found : count)))
    (( found >= count )) || warn "gs://${gb}: ${count} objects in the manifest, ${found} in the export"
  done < <(grep '^bucket|' "${WORK}/manifest")
  grep '^object|' "${WORK}/manifest" | awk 'BEGIN { srand() } { print rand() "\t" $0 }' | sort | head -n "${SAMPLE}" | cut -f2- \
    >"${WORK}/sample"
  while IFS='|' read -r _ gb name _ md5 <&4; do
    SAMPLED_ALL=$((SAMPLED_ALL + 1))
    got="$(aws s3 cp "s3://${BUCKET}/${DATE}/files/${gb}/${name}.age" - 2>/dev/null | age -d -i "${IDENTITY}" | openssl dgst -md5 -binary | base64)" || got=""
    if [[ -n "${got}" && "${got}" == "${md5}" ]]; then SAMPLED_OK=$((SAMPLED_OK + 1)); else warn "gs://${gb}/${name}: doesn't decrypt to its md5"; fi
  done 4<"${WORK}/sample"
}

# --- run ---------------------------------------------------------------------------------------------------------------

find_export
info "export ${DATE} (${KIND}) in s3://${BUCKET}/${DATE}/"
timed "Read the manifest" read_manifest
timed "Create the scratch instance (${REGION})" create_scratch
timed "Open it" open_scratch
timed "Restore the dump" restore_dump
timed "Compare tables" compare_tables
timed "Compare stored objects" compare_objects

RESULT="pass"
if [[ "${DRY_RUN}" != 1 ]]; then
  (( TABLES_ALL > 0 && TABLES_OK == TABLES_ALL && OBJECTS_FOUND == OBJECTS_ALL && SAMPLED_OK == SAMPLED_ALL )) || RESULT="fail"
fi

printf '\nINFRA.md, "Israeli backup drills" (drilled %s from %s):\n\n' "$(date -u +%Y-%m-%d)" "${PROJECT}"
printf '| Export | Kind | Tables | Objects | Sample | Result |\n|---|---|---|---|---|---|\n'
printf '| %s | %s | %s/%s tables match | %s/%s objects | %s/%s sampled match | %s |\n\n' "${DATE}" "${KIND}" \
  "${TABLES_OK}" "${TABLES_ALL}" "${OBJECTS_FOUND}" "${OBJECTS_ALL}" "${SAMPLED_OK}" "${SAMPLED_ALL}" "${RESULT}"
printf '| Step | Seconds |\n|---|---|\n'
for i in "${!STEP_NAMES[@]}"; do printf '| %s | %s |\n' "${STEP_NAMES[$i]}" "${STEP_SECONDS[$i]}"; done
[[ "${RESULT}" == "pass" ]] || die "the drill failed${MISMATCHES:+: ${MISMATCHES}}"
