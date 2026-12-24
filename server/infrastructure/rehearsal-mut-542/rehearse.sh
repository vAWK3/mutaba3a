#!/usr/bin/env bash
# MUT-542: the Cloud Run rehearsal (Jira MUT-542, comment 21369 steps 1-10), as one script.
#
#   rehearse.sh --target fake   [--run-dir D] [--fake-mode k=v]… [--fault NAME] [--stop-after N] [--resume] [--dry-run]
#   rehearse.sh --target google --project-id P --billing-account B [--run-dir D] [--stop-after N] [--resume] [--dry-run]
#   rehearse.sh --cleanup --run-dir D          clean up what a run left (after a kill -9, or --stop-after)
#
# Each step runs its commands, saves every output under the run dir (NN-step-what.out), then checks what it must have
# done; a failed check stops the run and cleans up. The run dir keeps state.env (the step reached and what it learned:
# revision names, the project), so --resume goes on after the last finished step and --cleanup knows what to remove.
# Every exit path cleans up (terraform destroy; on google, then the project, only after checking it is the one this
# run made today and holds nothing else) unless --stop-after stopped it on purpose.
#
# --target fake: the local fake Cloud Run API (fake/cloudrun-fake.mjs) and the real terraform, provider and gcloud,
# pointed at it with no network to Google (HTTPS goes to a dead proxy; gcloud's plain-HTTP calls go to the fake).
# Step 1 has no project to make there; step 10 deletes none.
# --target google: a throwaway project in its own gcloud configuration (rehearsal-mut-542); the active configuration
# is never used or changed, and every gcloud call names the project. Stops and cleans up after 90 minutes.
#
# Real code under test, not copies: mini-crm's lib/release-gate.sh (gate_read_serving, gate_rc_target) and
# lib/rollback.sh (rollback_pinned_revision, rollback_deployed_tag, rollback_deployed_label, rollback_traffic_only),
# sourced from this checkout; the release gate CLI (~/Work/tools/release-gate, or RELEASE_GATE_DIR) for the switch and
# post_deploy phases, `rollback --fast` (step 8) and the reconcile dry run.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER_DIR="$(cd "${HERE}/../.." && pwd)"
GATE_DIR="${RELEASE_GATE_DIR:-${HOME}/Work/tools/release-gate}"
TARGET="" PROJECT="" BILLING="" RUN_DIR="" FAULT="" STOP_AFTER="" RESUME=0 DRY=0 CLEANUP_ONLY=0
REGION="${REGION:-europe-west1}" SERVICE="rehearsal" FAKE_PORT="${FAKE_PORT:-8765}" LIMIT_MIN=90
FAKE_MODES=()
REAL_GCLOUD="$(command -v gcloud || true)"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --target) TARGET="$2"; shift 2 ;;
    --project-id) PROJECT="$2"; shift 2 ;;
    --billing-account) BILLING="$2"; shift 2 ;;
    --run-dir) RUN_DIR="$2"; shift 2 ;;
    --fake-mode) FAKE_MODES+=(--mode "$2"); shift 2 ;;
    --fault) FAULT="$2"; shift 2 ;;
    --stop-after) STOP_AFTER="$2"; shift 2 ;;
    --resume) RESUME=1; shift ;;
    --dry-run) DRY=1; shift ;;
    --cleanup) CLEANUP_ONLY=1; shift ;;
    *) echo "unknown argument $1" >&2; exit 2 ;;
  esac
done

RUN_DIR="${RUN_DIR:-${HERE}/runs/$(date +%Y%m%d-%H%M%S)-${TARGET:-x}}"
mkdir -p "${RUN_DIR}"
RUN_DIR="$(cd "${RUN_DIR}" && pwd)"
STATE="${RUN_DIR}/state.env"
RESULTS="${RUN_DIR}/results.md"
# What a run learned survives a stop: TARGET, PROJECT, BILLING, R1, R2, R3, STEP_DONE, STARTED, FAULT.
STEP_DONE=0 STARTED="" R1="" R2="" R3="" REVS3="" REVS6="" CLEANED=0
# shellcheck disable=SC1090
[[ -f "${STATE}" ]] && source "${STATE}"
[[ "${RESUME}" == 1 || "${CLEANUP_ONLY}" == 1 ]] || [[ "${STEP_DONE}" == 0 ]] || { echo "run dir ${RUN_DIR} has a run at step ${STEP_DONE}: pass --resume or --cleanup" >&2; exit 2; }
[[ -n "${TARGET}" ]] || { echo "--target fake|google" >&2; exit 2; }
if [[ "${TARGET}" == google ]]; then
  [[ -n "${PROJECT}" && -n "${BILLING}" ]] || { echo "--target google needs --project-id and --billing-account" >&2; exit 2; }
  case "${PROJECT}" in mtb3a-production | *forwarder* | malafat-*) echo "refusing ${PROJECT}: only a new throwaway project" >&2; exit 2 ;; esac
  [[ "${PROJECT}" =~ ^mut542-rehearsal-[a-z0-9-]+$ ]] || { echo "the project id must start with mut542-rehearsal- (a project this run creates)" >&2; exit 2; }
else
  PROJECT="${PROJECT:-rehearsal-local}"
fi
STARTED="${STARTED:-$(date +%s)}"

save_state() {
  {
    for v in TARGET PROJECT BILLING R1 R2 R3 REVS3 REVS6 STEP_DONE STARTED FAULT CLEANED; do printf '%s=%q\n' "${v}" "${!v}"; done
  } >"${STATE}"
}
save_state

say() { printf '%s\n' "$*" | tee -a "${RUN_DIR}/transcript.log"; }
note() { printf '%s\n' "$*" >>"${RESULTS}"; }
[[ -f "${RESULTS}" ]] || note "# MUT-542 rehearsal: ${TARGET} (${PROJECT}, ${REGION})${FAULT:+, fault ${FAULT}}${FAKE_MODES[*]:+, fake ${FAKE_MODES[*]}}"

# ------------------------------------------------------------------ tools, pointed at the target
BIN="${RUN_DIR}/bin"
mkdir -p "${BIN}" "${RUN_DIR}/gcloud-config"
if [[ "${TARGET}" == fake ]]; then
  echo fake-token >"${RUN_DIR}/gcloud-config/token"
  cat >"${BIN}/gcloud" <<EOF
#!/bin/bash
# The real gcloud, against the fake only: its own config dir, a dummy token, run's API through the fake (plain HTTP,
# proxied), and HTTPS (anything Google) into a dead proxy.
export CLOUDSDK_CONFIG="${RUN_DIR}/gcloud-config" CLOUDSDK_AUTH_ACCESS_TOKEN_FILE="${RUN_DIR}/gcloud-config/token"
export CLOUDSDK_API_ENDPOINT_OVERRIDES_RUN=http://run.fake.invalid/ CLOUDSDK_CORE_DISABLE_USAGE_REPORTING=1
export CLOUDSDK_COMPONENT_MANAGER_DISABLE_UPDATE_CHECK=1 CLOUDSDK_CORE_DISABLE_PROMPTS=1
export HTTP_PROXY=http://127.0.0.1:${FAKE_PORT} HTTPS_PROXY=http://127.0.0.1:9 NO_PROXY= http_proxy=http://127.0.0.1:${FAKE_PORT} https_proxy=http://127.0.0.1:9 no_proxy=
exec "${REAL_GCLOUD}" "\$@"
EOF
  export HTTPS_PROXY=http://127.0.0.1:9 https_proxy=http://127.0.0.1:9 NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost
  export TF_VAR_cloud_run_v2_endpoint="http://127.0.0.1:${FAKE_PORT}/v2/" TF_VAR_access_token=fake-token
else
  cat >"${BIN}/gcloud" <<EOF
#!/bin/bash
# The real gcloud in its own configuration (rehearsal-mut-542): the active one is never read or changed.
export CLOUDSDK_ACTIVE_CONFIG_NAME=rehearsal-mut-542 CLOUDSDK_CORE_DISABLE_PROMPTS=1
exec "${REAL_GCLOUD}" "\$@"
EOF
fi
chmod +x "${BIN}/gcloud"
export PATH="${BIN}:${PATH}"
export TF_DATA_DIR="${RUN_DIR}/tf-data" TF_IN_AUTOMATION=1 TF_INPUT=0
export TF_VAR_project_id="${PROJECT}" TF_VAR_region="${REGION}"
export RELEASE_GATE_STATE="${RUN_DIR}/gate-state" RELEASE_GATE_RECORDS="${RUN_DIR}/gate-records" RELEASE_GATE_TEST_KEY="${RUN_DIR}/gate-key.pem" RELEASE_GATE_NO_HEAVY=1
TF=(terraform -chdir="${HERE}/tf")
TFSTATE=(-state="${RUN_DIR}/terraform.tfstate")
GATE=(node "${GATE_DIR}/bin/release-gate.mjs")
APP="${RUN_DIR}/app"

# ------------------------------------------------------------------ running and checking
CUR="" N=0
# run <what> <cmd…>: prints it, saves stdout+stderr to NN-<step>-<what>.out, returns its status. Dry run: prints only.
run() {
  local what="$1"; shift
  N=$((N + 1))
  local out
  out="${RUN_DIR}/$(printf '%02d' "${CUR}")-$(printf '%02d' "${N}")-${what}.out"
  say "  \$ $*"
  [[ "${DRY}" == 1 ]] && return 0
  if [[ "${TARGET}" == google && "$1" == terraform ]]; then export TF_VAR_access_token; TF_VAR_access_token="$("${BIN}/gcloud" auth print-access-token 2>/dev/null)"; fi
  "$@" >"${out}" 2>&1
  local rc=$?
  [[ -s "${out}" && -n "$(tail -c1 "${out}")" ]] && echo >>"${out}"
  echo "# exit ${rc}" >>"${out}"
  return "${rc}"
}
# out <what>: the last output saved under that name in this step.
out() { ls -t "${RUN_DIR}/$(printf '%02d' "${CUR}")"-*-"$1".out 2>/dev/null | head -1 | xargs cat 2>/dev/null | sed '$d'; }
FAILED=""
check() {
  local label="$1"; shift
  [[ "${DRY}" == 1 ]] && { say "  check: ${label}"; return 0; }
  if "$@"; then say "  PASS ${label}"; note "- step ${CUR} PASS ${label}"; else say "  FAIL ${label}"; note "- step ${CUR} **FAIL** ${label}"; FAILED="${FAILED}${FAILED:+; }step ${CUR}: ${label}"; return 1; fi
}
observe() { say "  observed: $*"; note "- step ${CUR} observed: $*"; }

# Reading the service with the real gcloud (v1 format, what the gate and deploy.sh read).
svc_json() { gcloud run services describe "${SERVICE}" --region="${REGION}" --project="${PROJECT}" --format=json 2>/dev/null; }
jq_node() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);const f=$1;process.stdout.write(String(f(j)??''))})"; }
traffic() { svc_json | jq_node '(j)=>(j.status?.traffic??[]).map(t=>`${t.latestRevision?"LATEST:":""}${t.revisionName}=${t.percent??0}${t.tag?":"+t.tag:""}`).join(" ")'; }
serving_rev() { svc_json | jq_node '(j)=>(j.status?.traffic??[]).filter(t=>t.percent>0).sort((a,b)=>b.percent-a.percent)[0]?.revisionName'; }
rc_tag_url() { svc_json | jq_node '(j)=>(j.status?.traffic??[]).find(t=>t.tag==="candidate")?.url'; }
latest_serves() { svc_json | jq_node '(j)=>(j.status?.traffic??[]).some(t=>t.latestRevision&&t.percent>0)'; }
rev_count() { gcloud run revisions list --service="${SERVICE}" --region="${REGION}" --project="${PROJECT}" --format='value(metadata.name)' 2>/dev/null | grep -c .; }
rev_label() { gcloud run revisions describe "$1" --region="${REGION}" --project="${PROJECT}" --format=json 2>/dev/null | jq_node '(j)=>j.metadata?.labels?.["release-gate"]'; }
rev_version() { gcloud run revisions describe "$1" --region="${REGION}" --project="${PROJECT}" --format=json 2>/dev/null | jq_node '(j)=>(j.spec?.containers?.[0]?.env??[]).find(e=>e.name==="SERVICE_VERSION")?.value'; }
http_ok() { local code; code="$(curl -s -o "${RUN_DIR}/curl-body.txt" -w '%{http_code}' --max-time 30 "$1")"; observe "GET $1 → ${code}: $(tr -d '\n' <"${RUN_DIR}/curl-body.txt" | head -c 160)"; [[ "${code}" == 200 ]]; }
tf_output() { "${TF[@]}" output "${TFSTATE[@]}" -raw "$1" 2>/dev/null; }

# Checks run in `bash -c`: they need the readers.
export -f svc_json jq_node latest_serves rev_version rev_label rev_count traffic rc_tag_url serving_rev
export SERVICE REGION PROJECT

# deploy_fn '<shell>': runs it where mini-crm's own deploy.sh libraries are sourced (a subshell: they die on failure).
deploy_fn() {
  (
    info() { echo "INFO $*" >&2; }; die() { echo "DIE $*" >&2; exit 1; }; warn() { echo "WARN $*" >&2; }
    # shellcheck disable=SC2034 # read by the sourced libraries
    SERVICE_NAME="${SERVICE}"; GCP_REGION="${REGION}"; GCP_PROJECT_ID="${PROJECT}"; ENVIRONMENT=production; REPO_ROOT="${SERVER_DIR}/.."
    # shellcheck source=../../scripts/lib/release-gate.sh
    source "${SERVER_DIR}/scripts/lib/release-gate.sh"
    # shellcheck source=../../scripts/lib/rollback.sh
    source "${SERVER_DIR}/scripts/lib/rollback.sh"
    eval "$1"
  )
}

elapsed_min() { echo $((($(date +%s) - STARTED) / 60)); }

# ------------------------------------------------------------------ the fake
fake_up() {
  [[ "${TARGET}" == fake ]] || return 0
  if curl -s "http://127.0.0.1:${FAKE_PORT}/__fake/state" >/dev/null 2>&1; then return 0; fi
  say "  \$ node fake/cloudrun-fake.mjs --port ${FAKE_PORT} --state ${RUN_DIR}/fake-state.json ${FAKE_MODES[*]}"
  [[ "${DRY}" == 1 ]] && return 0
  node "${HERE}/fake/cloudrun-fake.mjs" --port "${FAKE_PORT}" --state "${RUN_DIR}/fake-state.json" "${FAKE_MODES[@]}" >>"${RUN_DIR}/fake.log" 2>&1 &
  echo $! >"${RUN_DIR}/fake.pid"
  for _ in 1 2 3 4 5 6 7 8 9 10; do curl -s "http://127.0.0.1:${FAKE_PORT}/__fake/state" >/dev/null 2>&1 && return 0; sleep 0.3; done
  echo "the fake did not start (${RUN_DIR}/fake.log)" >&2; return 1
}
fake_down() { [[ -f "${RUN_DIR}/fake.pid" ]] && kill "$(cat "${RUN_DIR}/fake.pid")" 2>/dev/null; rm -f "${RUN_DIR}/fake.pid"; }
arm() { [[ "${TARGET}" == fake && "${DRY}" == 0 ]] && curl -s -XPOST "http://127.0.0.1:${FAKE_PORT}/__fake/fault" -d "$1" >/dev/null; }

# ------------------------------------------------------------------ clean-up (every exit path)
cleanup() {
  local why="$1"
  [[ "${CLEANED}" == 1 ]] && return 0
  [[ "${DRY}" == 1 ]] && { say "clean-up (${why}): terraform destroy; on google, then the project after its checks"; return 0; }
  CUR=10; N=0
  say "clean-up (${why})"
  note "- clean-up: ${why}"
  fake_up >/dev/null 2>&1 || true
  if [[ -d "${TF_DATA_DIR}" ]]; then
    run destroy "${TF[@]}" destroy -auto-approve -input=false -no-color "${TFSTATE[@]}" -var image_tag=cleanup || run destroy-again "${TF[@]}" destroy -auto-approve -input=false -no-color -lock=false "${TFSTATE[@]}" -var image_tag=cleanup
    check "terraform destroy leaves no service" bash -c "! gcloud run services describe ${SERVICE} --region=${REGION} --project=${PROJECT} --format=json >/dev/null 2>&1"
  fi
  if [[ "${TARGET}" == google && -n "${PROJECT}" ]]; then
    local created today services
    created="$(gcloud projects describe "${PROJECT}" --format='value(createTime)' 2>/dev/null)"
    today="$(date -u +%Y-%m-%d)"
    services="$(gcloud run services list --project="${PROJECT}" --region="${REGION}" --format='value(metadata.name)' 2>/dev/null)"
    observe "project ${PROJECT}: created ${created:-?}, Cloud Run services left: ${services:-none}"
    if [[ -z "${created}" ]]; then
      observe "project ${PROJECT} does not exist (never made, or already gone): nothing to delete"
    elif [[ "${created}" == "${today}"* && -z "${services}" ]]; then
      run delete-project gcloud projects delete "${PROJECT}" --quiet
      check "project ${PROJECT} is pending deletion" bash -c "[[ \$(gcloud projects describe ${PROJECT} --format='value(lifecycleState)' 2>/dev/null) == DELETE_REQUESTED ]]"
    else
      say "  NOT deleting ${PROJECT}: created ${created} (today is ${today}) or still holds ${services}. Check it by hand."
      note "- step 10 **project not deleted**: created ${created}, services: ${services:-none}"
    fi
  fi
  if [[ "${TARGET}" == google ]]; then
    run config-delete "${REAL_GCLOUD}" config configurations delete rehearsal-mut-542 --quiet
    observe "gcloud configurations now: $("${REAL_GCLOUD}" config configurations list --format='value(name,is_active)' 2>/dev/null | tr '\n' ' ')"
  fi
  fake_down
  CLEANED=1
  save_state
}
on_exit() {
  local rc=$?
  if [[ "${PAUSED:-0}" == 1 ]]; then say "stopped after step ${STEP_DONE} (--stop-after); resume with --resume, or --cleanup"; exit 0; fi
  cleanup "exit ${rc}${FAILED:+: ${FAILED}}"
  say "results: ${RESULTS}"
}
trap on_exit EXIT
trap 'FAILED="${FAILED}${FAILED:+; }interrupted"; exit 130' INT TERM HUP

if [[ "${CLEANUP_ONLY}" == 1 ]]; then CLEANED=0; exit 0; fi

# step <n> <title>: skips a step a resumed run already finished; enforces the time limit.
step() {
  CUR="$1"; N=0
  if [[ "${CUR}" -le "${STEP_DONE}" ]]; then say "step ${CUR}: done before (resume)"; return 1; fi
  if [[ "${TARGET}" == google && "$(elapsed_min)" -ge "${LIMIT_MIN}" ]]; then FAILED="over ${LIMIT_MIN} minutes"; say "over ${LIMIT_MIN} minutes: stopping"; exit 1; fi
  say ""
  say "step ${CUR}: $2"
  note ""
  note "## Step ${CUR}: $2"
  return 0
}
done_step() {
  [[ -z "${FAILED}" ]] || exit 1
  STEP_DONE="${CUR}"
  save_state
  if [[ -n "${STOP_AFTER}" && "${CUR}" == "${STOP_AFTER}" ]]; then PAUSED=1; exit 0; fi
}
stop_if_failed() { [[ -z "${FAILED}" ]] || exit 1; }

# The fault this run injects (fake only): what it should do, and how the script should end.
case "${FAULT}" in
  "" | rc-apply | smoke | switch-apply | update-traffic | iam | kill) ;;
  *) echo "--fault rc-apply|smoke|switch-apply|update-traffic|iam|kill" >&2; exit 2 ;;
esac
[[ -z "${FAULT}" || "${TARGET}" == fake ]] || { echo "--fault is for --target fake" >&2; exit 2; }

# ================================================================== 1. the project
if step 1 "the project (google) or the fake"; then
  if [[ "${TARGET}" == google ]]; then
    run config-create "${REAL_GCLOUD}" config configurations create rehearsal-mut-542 --no-activate
    run config-account gcloud config set account "$("${REAL_GCLOUD}" config get-value account 2>/dev/null)"
    run config-project gcloud config set project "${PROJECT}"
    run project-create gcloud projects create "${PROJECT}" --name="MUT-542 rehearsal" --labels=purpose=mut-542-rehearsal || { FAILED="project create"; exit 1; }
    run billing-link gcloud billing projects link "${PROJECT}" --billing-account="${BILLING}" || { FAILED="billing link"; exit 1; }
    run enable-run gcloud services enable run.googleapis.com --project="${PROJECT}" || { FAILED="enable run.googleapis.com"; exit 1; }
    check "project ${PROJECT} is ACTIVE" bash -c "[[ \$(gcloud projects describe ${PROJECT} --format='value(lifecycleState)') == ACTIVE ]]"
    check "billing is enabled" bash -c "[[ \$(gcloud billing projects describe ${PROJECT} --format='value(billingEnabled)') == True ]]"
    check "run.googleapis.com is enabled" bash -c "gcloud services list --enabled --project=${PROJECT} --format='value(config.name)' | grep -qx run.googleapis.com"
    observe "parent: $(gcloud projects describe "${PROJECT}" --format='value(parent.type,parent.id)' 2>/dev/null || echo none)"
  else
    fake_up || { FAILED="fake"; exit 1; }
    check "the fake answers" bash -c "curl -s http://127.0.0.1:${FAKE_PORT}/__fake/state >/dev/null"
  fi
  done_step
fi
fake_up || { FAILED="fake"; exit 1; }
[[ "${FAULT}" == iam ]] && [[ "${DRY}" == 0 ]] && curl -s -XPOST "http://127.0.0.1:${FAKE_PORT}/__fake/mode" -d '{"org_policy_denies_all_users":"yes"}' >/dev/null

# ================================================================== 2. terraform init, and the copy still matches
pieces_match() {
  node - "${HERE}/tf/main.tf" "${SERVER_DIR}/infrastructure/terraform" <<'EOF'
const fs = require('fs');
const [scratch, src] = process.argv.slice(2);
const s = fs.readFileSync(scratch, 'utf8');
const main = fs.readFileSync(`${src}/main.tf`, 'utf8'), vars = fs.readFileSync(`${src}/variables.tf`, 'utf8'), outs = fs.readFileSync(`${src}/outputs.tf`, 'utf8');
const block = (text, start) => { const i = text.indexOf(start); if (i < 0) return null; let d = 0; for (let j = text.indexOf('{', i); j < text.length; j++) { if (text[j] === '{') d++; if (text[j] === '}' && --d === 0) return text.slice(i, j + 1); } return null; };
const norm = (x) => (x ?? '').replace(/[ \t]+/g, ' ').trim();
const pieces = [
  ['labels', 'labels = var.release_gate_run == null ? null : { "release-gate" = var.release_gate_run }', main],
  ['dynamic traffic', block(main, 'dynamic "traffic" {'), null],
  ['LATEST traffic', block(main.slice(main.indexOf('dynamic "traffic" {') + 10), 'traffic {'), null],
  ['var serving_revision', block(vars, 'variable "serving_revision" {'), null],
  ['var release_gate_run', block(vars, 'variable "release_gate_run" {'), null],
  ['var image_tag', block(vars, 'variable "image_tag" {'), null],
  ['output rc_url', block(outs, 'output "rc_url" {'), null],
];
let bad = 0;
for (const [name, text, also] of pieces) {
  const ok = text && norm(s).includes(norm(text)) && (!also || also.includes(text));
  console.log(`${ok ? 'same' : 'DIFFERS'}: ${name}`);
  if (!ok) bad++;
}
process.exit(bad ? 1 : 0);
EOF
}
if step 2 "terraform init (google 5.45.2, as mini-crm's lock file) and the four copied pieces"; then
  run pieces pieces_match
  check "the copied pieces match mini-crm's main.tf, variables.tf and outputs.tf" pieces_match
  plugin=()
  [[ -d "${HOME}/.terraform.d/plugin-cache/registry.terraform.io/hashicorp/google/5.45.2" ]] && plugin=(-plugin-dir="${HOME}/.terraform.d/plugin-cache")
  run init "${TF[@]}" init -backend=false -input=false -no-color ${plugin[@]+"${plugin[@]}"}
  run validate "${TF[@]}" validate -no-color
  check "terraform validate" bash -c "grep -q 'The configuration is valid' <<<\"\$(cat '${RUN_DIR}'/02-*-validate.out)\""
  run providers "${TF[@]}" version -json
  check "provider google is 5.45.2 (mini-crm's lock file)" bash -c "grep -q '\"registry.terraform.io/hashicorp/google\": \"5.45.2\"' '${RUN_DIR}'/02-*-providers.out"
  done_step
fi

APPLY=("${TF[@]}" apply -auto-approve -input=false -no-color "${TFSTATE[@]}")
PLAN=("${TF[@]}" plan -input=false -no-color "${TFSTATE[@]}")

# ================================================================== 3. a first deploy
if step 3 "a first deploy: terraform apply -var image_tag=v1"; then
  if run apply-v1 "${APPLY[@]}" -var image_tag=v1; then :; else
    check "the first apply" false
    stop_if_failed
  fi
  [[ "${DRY}" == 1 ]] || { R1="$(serving_rev)"; REVS3="$(rev_count)"; save_state; }
  observe "traffic: $(traffic)"
  check "one revision (R1=${R1:-<R1>}) with LATEST at 100%" bash -c "[[ '${REVS3}' == 1 && \$(latest_serves) == true ]]"
  check "R1 runs SERVICE_VERSION v1" bash -c "[[ \$(rev_version '${R1}') == v1 ]]"
  check "the service URL answers" http_ok "$(tf_output service_url)"
  done_step
fi

# ================================================================== 4. the rc apply
if step 4 "the rc apply: R1 keeps 100%, the new revision at 0% under the tag candidate"; then
  [[ "${FAULT}" == rc-apply ]] && arm '{"when":"v2.patch","status":400,"message":"rehearsal fault: the rc apply fails"}'
  if ! run apply-rc "${APPLY[@]}" -var image_tag=v2 -var release_gate_run=run2aaaa -var serving_revision="${R1:-<R1>}"; then
    observe "the rc apply failed: traffic now $(traffic)"
    check "after a failed rc apply R1 still serves 100% (deploy.sh: nothing changed for users)" bash -c "[[ \$(serving_rev) == '${R1}' ]]"
    FAILED="${FAILED}${FAILED:+; }rc apply failed (fault ${FAULT:-none})"
    exit 1
  fi
  observe "traffic: $(traffic)"
  [[ "${DRY}" == 1 ]] || { R2="$(svc_json | jq_node '(j)=>(j.status?.traffic??[]).find(t=>t.tag==="candidate")?.revisionName')"; save_state; }
  check "R1 at 100% and a new revision (R2=${R2:-<R2>}) at 0% under candidate" bash -c "[[ \$(serving_rev) == '${R1}' && -n '${R2}' && '${R2}' != '${R1}' ]]"
  check "R2 carries release-gate=run2aaaa and runs v2" bash -c "[[ \$(rev_label '${R2}') == run2aaaa && \$(rev_version '${R2}') == v2 ]]"
  run gate-rc-target deploy_fn 'gate_rc_target; echo "RC_REVISION=${RC_REVISION} RC_URL=${RC_URL}"'
  check "deploy.sh's gate_rc_target reads R2 and the rc URL from the service" bash -c "grep -q 'RC_REVISION=${R2} RC_URL=http' '${RUN_DIR}'/04-*-gate-rc-target.out"
  run output-rc-url "${TF[@]}" output "${TFSTATE[@]}" -raw rc_url
  observe "terraform output rc_url: $(out output-rc-url); the service's rc URL: $(rc_tag_url)"
  [[ "${TARGET}" == google ]] && check "terraform output rc_url is the service's rc URL (https://candidate---<service host>)" bash -c "[[ \"\$(rc_tag_url)\" == \"$(out output-rc-url)\" ]]"
  [[ "${FAULT}" == smoke ]] && arm '{"when":"run.rc","times":1}'
  check "the rc URL answers (the rc smoke)" http_ok "$(rc_tag_url)"
  if [[ -n "${FAILED}" && "${FAULT}" == smoke ]]; then
    run half-rolled deploy_fn rollback_pinned_revision
    check "a stopped release is pinned by name (rollback_pinned_revision names R1 v1)" bash -c "grep -q '^${R1} v1$' '${RUN_DIR}'/04-*-half-rolled.out"
    exit 1
  fi
  run pinned deploy_fn rollback_pinned_revision
  check "rollback.sh sees traffic pinned to R1 (v1)" bash -c "grep -q '^${R1} v1$' '${RUN_DIR}'/04-*-pinned.out"
  done_step
fi

# ================================================================== 5. half-rolled drift
if step 5 "half-rolled: the plan with serving_revision is clean"; then
  run plan "${PLAN[@]}" -detailed-exitcode -var image_tag=v2 -var release_gate_run=run2aaaa -var serving_revision="${R1:-<R1>}"
  check "terraform plan -detailed-exitcode exits 0" bash -c "tail -1 '$(ls -t "${RUN_DIR}"/05-*-plan.out 2>/dev/null | head -1)' | grep -q '^# exit 0$'"
  done_step
fi

# ================================================================== 6. the switch apply (with the gate's phases)
gate_app() {
  [[ -d "${APP}/.git" ]] && return 0
  mkdir -p "${APP}/release"
  local host smoke
  host="$(tf_output service_url | sed -E 's#^https?://##; s#/.*##')"
  # On the fake the service is plain HTTP on 127.0.0.1, which the gate's https smoke can't reach: no smoke list there.
  smoke="[{ path: '/', status: 200 }]"; [[ "${TARGET}" == fake ]] && smoke='[]'
  cat >"${APP}/release/gate.config.mjs" <<EOF
export default { app: 'rehearsal', org: 'rehearsal', platforms: [], web: { surfaces: {
  api: { kind: 'api', host: 'cloudrun', site: 'projects/${PROJECT}/locations/${REGION}/services/${SERVICE}', domain: '${host}', wrappers: ['deploy.sh'],
    rollback: ['true', 'SHA={version}'],
    fastRollback: ['gcloud', 'run', 'services', 'update-traffic', '${SERVICE}', '--to-revisions={revision}=100', '--project=${PROJECT}', '--region=${REGION}'],
    operator: { rollback: 'make rollback-server SHA={version}', fast: 'make rollback-server-fast REVISION={revision}' },
    smoke: ${smoke} },
} } };
EOF
  printf '{"name":"rehearsal","version":"0.0.0"}\n' >"${APP}/package.json"
  printf '#!/bin/sh\n' >"${APP}/deploy.sh"
  git -C "${APP}" init -q -b main && git -C "${APP}" add -A && git -C "${APP}" -c user.email=r@r -c user.name=r commit -qm rehearsal
  "${GATE[@]}" init >"${RUN_DIR}/gate-init.out" 2>&1
}
if step 6 "the switch apply: LATEST at 100%, no new revision (gate switch and post_deploy around it)"; then
  [[ "${DRY}" == 1 ]] || gate_app
  run facts bash -c "printf '{\"previous\":{\"id\":\"%s\",\"version\":\"v1\"},\"current\":{\"id\":\"%s\",\"version\":\"v2\"}}' '${R1}' '${R2}' > '${RUN_DIR}/switch-facts.json'"
  run gate-switch "${GATE[@]}" web phase rehearsal api switch --run run2aaaa --facts "${RUN_DIR}/switch-facts.json" --dir "${APP}"
  check "the gate's switch phase passes and saves R1 for rollback" bash -c "grep -q '# exit 0' '$(ls -t "${RUN_DIR}"/06-*-gate-switch.out 2>/dev/null | head -1)' && grep -q '\"previous\": \"${R1}\"' '${RELEASE_GATE_STATE}/web/rehearsal/rehearsal/api/last-prod.json'"
  [[ "${FAULT}" == switch-apply ]] && arm '{"when":"v2.patch","status":400,"message":"rehearsal fault: the switch apply fails"}'
  if ! run apply-switch "${APPLY[@]}" -var image_tag=v2 -var release_gate_run=run2aaaa; then
    observe "the switch apply failed: traffic now $(traffic)"
    check "after a failed switch apply R1 still serves (half-rolled, deploy.sh's message)" bash -c "[[ \$(serving_rev) == '${R1}' ]]"
    run gate-dry "${GATE[@]}" rollback rehearsal api --dry-run --dir "${APP}"
    check "the gate names the stopped release and the make line for what serves" bash -c "grep -q 'half-rolled' '$(ls -t "${RUN_DIR}"/06-*-gate-dry.out | head -1)' && grep -q 'make rollback-server SHA=v1' '$(ls -t "${RUN_DIR}"/06-*-gate-dry.out | head -1)'"
    FAILED="${FAILED}${FAILED:+; }switch apply failed (fault ${FAULT:-none})"
    exit 1
  fi
  [[ "${DRY}" == 1 ]] || { REVS6="$(rev_count)"; save_state; }
  observe "traffic: $(traffic); revisions: ${REVS6}"
  check "LATEST serves 100% and it is R2" bash -c "[[ \$(latest_serves) == true && \$(serving_rev) == '${R2}' ]]"
  check "no new revision (2 before, ${REVS6:-?} now)" bash -c "[[ '${REVS6}' == 2 ]]"
  run output-rc-url "${TF[@]}" output "${TFSTATE[@]}" -json rc_url
  check "terraform output rc_url is null after the switch" bash -c "f='$(ls -t "${RUN_DIR}"/06-*-output-rc-url.out 2>/dev/null | head -1)'; grep -qx 'null' \"\$f\" || grep -q 'Output \"rc_url\" not found' \"\$f\""
  run gate-post "${GATE[@]}" web phase rehearsal api post_deploy --run run2aaaa --dir "${APP}"
  check "the gate's post_deploy passes (WD-1 reads run2aaaa on R2)" bash -c "grep -q '# exit 0' '$(ls -t "${RUN_DIR}"/06-*-gate-post.out 2>/dev/null | head -1)'"
  check "the service URL answers" http_ok "$(tf_output service_url)"
  done_step
fi

# ================================================================== 7. after a release
if step 7 "after the release: the plan is clean; without release_gate_run it removes the label"; then
  run plan "${PLAN[@]}" -detailed-exitcode -var image_tag=v2 -var release_gate_run=run2aaaa
  check "terraform plan -detailed-exitcode exits 0" bash -c "tail -1 '$(ls -t "${RUN_DIR}"/07-*-plan.out 2>/dev/null | head -1)' | grep -q '^# exit 0$'"
  run plan-no-label "${PLAN[@]}" -detailed-exitcode -var image_tag=v2
  check "without release_gate_run the plan removes the label (the tftest message)" bash -c "f='$(ls -t "${RUN_DIR}"/07-*-plan-no-label.out 2>/dev/null | head -1)'; tail -1 \"\$f\" | grep -q '^# exit 2$' && grep -q 'release-gate' \"\$f\""
  done_step
fi

# ================================================================== 8. the fast path
if step 8 "the fast path: release-gate rollback --fast (gcloud update-traffic to R1), then the reconcile plan"; then
  [[ "${DRY}" == 1 ]] || gate_app
  run gate-fast-dry "${GATE[@]}" rollback rehearsal api --fast --dry-run --dir "${APP}"
  check "the gate's --fast dry run targets R1 by name" bash -c "grep -q -- '--to-revisions=${R1}=100' '$(ls -t "${RUN_DIR}"/08-*-gate-fast-dry.out 2>/dev/null | head -1)'"
  [[ "${FAULT}" == update-traffic ]] && arm '{"when":"v1.replace","status":403,"code":"PERMISSION_DENIED","message":"Permission run.services.update denied (rehearsal fault)"}'
  run gate-fast "${GATE[@]}" rollback rehearsal api --fast --dir "${APP}"
  observe "traffic: $(traffic)"
  if [[ "${FAULT}" == update-traffic ]]; then
    check "a refused update-traffic leaves R2 serving, and the gate says so after reading it" bash -c "[[ \$(serving_rev) == '${R2}' ]] && grep -q 'traffic did not move' '$(ls -t "${RUN_DIR}"/08-*-gate-fast.out | head -1)'"
    FAILED="${FAILED}${FAILED:+; }update-traffic refused (fault)"
    exit 1
  fi
  check "R1 serves 100% by name; LATEST takes none" bash -c "[[ \$(serving_rev) == '${R1}' && \$(latest_serves) == false ]]"
  check "the gate recorded the fast rollback (reconcile v1)" bash -c "grep -q '\"reconcile\": \"v1\"' '${RELEASE_GATE_STATE}/web/rehearsal/rehearsal/api/last-prod.json'"
  run plan "${PLAN[@]}" -out="${RUN_DIR}/fast.tfplan" -var image_tag=v2 -var release_gate_run=run2aaaa -var serving_revision="${R1:-<R1>}"
  run show-json bash -c "terraform -chdir='${HERE}/tf' show -json '${RUN_DIR}/fast.tfplan' > '${RUN_DIR}/plan.json'"
  run plan-text bash -c "terraform -chdir='${HERE}/tf' show -no-color '${RUN_DIR}/fast.tfplan'"
  run traffic-only deploy_fn "cd '${HERE}/tf' && rollback_traffic_only '${RUN_DIR}/fast.tfplan'"
  check "rollback.sh's rollback_traffic_only accepts the real plan (only the api service's traffic changes)" bash -c "tail -1 '$(ls -t "${RUN_DIR}"/08-*-traffic-only.out 2>/dev/null | head -1)' | grep -q '^# exit 0$'"
  run deployed deploy_fn 'echo "tag=$(rollback_deployed_tag) label=$(rollback_deployed_label) pinned=$(rollback_pinned_revision)"'
  check "rollback.sh reads the template (v2, run2aaaa) and the pin (R1 v1)" bash -c "grep -q 'tag=v2 label=run2aaaa pinned=${R1} v1' '$(ls -t "${RUN_DIR}"/08-*-deployed.out | head -1)'"
  run gate-reconcile-dry "${GATE[@]}" rollback rehearsal api --dry-run --dir "${APP}"
  check "a plain rollback is now the reconcile to v1" bash -c "grep -q 'reconciles Terraform to v1' '$(ls -t "${RUN_DIR}"/08-*-gate-reconcile-dry.out | head -1)'"
  run gate-fast-again "${GATE[@]}" rollback rehearsal api --fast --dry-run --dir "${APP}"
  check "a second --fast refuses (it would send users back to R2)" bash -c "grep -q 'already rolled back by --fast' '$(ls -t "${RUN_DIR}"/08-*-gate-fast-again.out | head -1)'"
  done_step
fi

# ================================================================== 9. the reconcile (deploy.sh's rollback: two applies)
if step 9 "the reconcile: apply image_tag=v1 with serving_revision=R1, then without"; then
  run apply-rc "${APPLY[@]}" -var image_tag=v1 -var release_gate_run=rb3aaaaa -var serving_revision="${R1:-<R1>}" || check "the reconcile's rc apply" false
  stop_if_failed
  observe "traffic: $(traffic)"
  [[ "${DRY}" == 1 ]] || { R3="$(svc_json | jq_node '(j)=>(j.status?.traffic??[]).find(t=>t.tag==="candidate")?.revisionName')"; save_state; }
  check "R1 still 100%, a new v1 revision (R3=${R3:-<R3>}) at 0% under candidate" bash -c "[[ \$(serving_rev) == '${R1}' && -n '${R3}' && \$(rev_version '${R3}') == v1 ]]"
  check "the rc URL answers" http_ok "$(rc_tag_url)"
  run apply-switch "${APPLY[@]}" -var image_tag=v1 -var release_gate_run=rb3aaaaa || check "the reconcile's switch apply" false
  stop_if_failed
  observe "traffic: $(traffic)"
  check "R3 (v1) serves 100% through LATEST" bash -c "[[ \$(serving_rev) == '${R3}' && \$(latest_serves) == true ]]"
  run plan "${PLAN[@]}" -detailed-exitcode -var image_tag=v1 -var release_gate_run=rb3aaaaa
  check "the plan is clean after the reconcile" bash -c "tail -1 '$(ls -t "${RUN_DIR}"/09-*-plan.out 2>/dev/null | head -1)' | grep -q '^# exit 0$'"
  done_step
fi

# ================================================================== 10. clean-up (the EXIT trap does it)
CUR=10
say ""
say "steps 1-9 passed; step 10: clean-up"
note ""
note "## Step 10: clean-up"
exit 0
