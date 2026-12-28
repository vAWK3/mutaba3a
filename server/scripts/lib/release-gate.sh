# shellcheck shell=bash
# MUT-542: deploy.sh through the release gate (~/Work/tools/release-gate, web standard §4.4 "phase hooks"), and
# WR-1's two-step roll. Sourced by deploy.sh, never run; uses its helpers (info, die, warn) and globals
# (REPO_ROOT, SERVICE_NAME, GCP_REGION, GCP_PROJECT_ID, ENVIRONMENT, LEGACY_STACK, PREVIOUS_STACK, ROLLBACK_TO).
# Bash 3.2 compatible (macOS /bin/bash).
#
# A production release of the normal stack runs, under one gate run id (RELEASE_GATE_RUN):
#   preflight    before anything builds (WD-1 the serving revision's label, WD-2, WD-3)
#   db           before `prisma migrate deploy` (MUT-543): WM-1 an on-demand backup, WM-3 the pending migrations on a
#                throwaway clone that is then deleted, WM-4 contract-after on destructive ones
#   rc           the new revision at 0% under the tag candidate, smoked on its own URL (WS-1, WS-2)
#   switch       the serving revision saved for `release-gate rollback` (WR-2), then traffic to 100%
#   post_deploy  WD-1 and WR-3 on what serves now; a failure prints the rollback, nothing rolls back on its own
# Every revision it makes carries the label release-gate=<run> (Terraform var release_gate_run).
#
# No phases (and one-step traffic, as before) when the gate doesn't own the target: LEGACY_STACK=1 or
# PREVIOUS_STACK=1 (the old projects, not the gated surfaces) and a non-production ENVIRONMENT. A rollback
# (ROLLBACK_TO) runs no phase either: rollbacks are never blocked (WI-2). It still goes rc first, then switch.
# `release-gate rollback mini-crm api` starts it with RELEASE_GATE_RUN set, so its revision carries that record.

RELEASE_GATE="${RELEASE_GATE:-node ${HOME}/Work/tools/release-gate/bin/release-gate.mjs}"
GATE_APP="mini-crm"
GATE_SURFACES="api,portal" # one Cloud Run service serves both (release/gate.config.mjs)
GATE_FACTS_DIR=""
# REUSE_DB_RUN=<run>: go on from that run's passed db phase instead of a second backup and rehearsal (gate_db_phase).
REUSE_DB_RUN="${REUSE_DB_RUN:-}"
RELEASE_GATE_RECORDS="${RELEASE_GATE_RECORDS:-${HOME}/Work/tools/release-gate/records/barmajiyat/mini-crm}"

# gate_new_run: a fresh run id (10 hex characters, as the gate's own).
gate_new_run() { od -An -N5 -tx1 /dev/urandom | tr -d ' \n'; }

# gate_owns_target: 0 when this run deploys a gated surface (the production service of the normal stack).
gate_owns_target() {
  [[ "${ENVIRONMENT}" == "production" && "${LEGACY_STACK:-0}" != "1" && "${PREVIOUS_STACK:-0}" != "1" ]]
}

# gate_init: sets RELEASE_GATE_RUN (kept when the gate's rollback passed one). Call once, before any phase.
gate_init() {
  RELEASE_GATE_RUN="${RELEASE_GATE_RUN:-${REUSE_DB_RUN:-$(gate_new_run)}}"
  if [[ -n "${REUSE_DB_RUN}" ]]; then
    [[ -z "${ROLLBACK_TO:-}" ]] || die "REUSE_DB_RUN is for a release; a rollback has no db phase"
    [[ "${RELEASE_GATE_RUN}" == "${REUSE_DB_RUN}" ]] || die "REUSE_DB_RUN=${REUSE_DB_RUN} and RELEASE_GATE_RUN=${RELEASE_GATE_RUN} are two runs; pass one"
  fi
  [[ "${RELEASE_GATE_RUN}" =~ ^[a-z0-9][a-z0-9-]{3,39}$ ]] || die "RELEASE_GATE_RUN=${RELEASE_GATE_RUN} is not a release-gate run id"
  export RELEASE_GATE_RUN
  if gate_owns_target; then
    # The gate must know `web phase` (release-gate's MUT-542 change); one that doesn't would stop at the preflight
    # with a usage line. Say why, before anything else runs. A rollback needs no phase.
    # Read once, then matched in the shell: piped into `grep -q`, the gate could be cut off mid-print, and under pipefail
    # that read as a gate without the phase and stopped the release at random (MUT-543).
    local usage=""
    [[ -n "${ROLLBACK_TO:-}" ]] || usage="$(${RELEASE_GATE} 2>/dev/null)" || true
    if [[ -z "${ROLLBACK_TO:-}" && "${usage}" != *'web phase <app>'* ]]; then
      die "the release gate at ${RELEASE_GATE} has no 'web phase' yet (~/Work/tools/release-gate, branch feature/mut-542-cloudrun-phases, MUT-542); a server release waits until it is merged there"
    fi
    # MUT-543: an older gate would pass the db phase with no backup and no dry run.
    if [[ -z "${ROLLBACK_TO:-}" && "${usage}" != *'WM-3'* ]]; then
      die "the release gate at ${RELEASE_GATE} takes no backup before a migration yet (MUT-543); update ~/Work/tools/release-gate to a main that has it"
    fi
    info "release gate: run ${RELEASE_GATE_RUN} (${GATE_APP} ${GATE_SURFACES})"
  else
    info "release gate: no phases for this target (ENVIRONMENT=${ENVIRONMENT} LEGACY_STACK=${LEGACY_STACK:-0} PREVIOUS_STACK=${PREVIOUS_STACK:-0}); one-step traffic"
  fi
}

# gate_phase <phase> [<facts json>]: runs `release-gate web phase` for the api and portal surfaces. A blocked phase
# (enforcement on) stops the deploy; in report mode the gate prints "would block" and the deploy goes on. Skipped
# for targets the gate doesn't own, and during a rollback.
gate_phase() {
  local phase="$1" facts="${2:-}" file=() rc=0
  gate_owns_target || return 0
  [[ -z "${ROLLBACK_TO:-}" ]] || return 0
  if [[ -n "${facts}" ]]; then
    [[ -n "${GATE_FACTS_DIR}" ]] || GATE_FACTS_DIR="$(mktemp -d "${TMPDIR:-/tmp}/release-gate-facts-XXXX")"
    printf '%s\n' "${facts}" >"${GATE_FACTS_DIR}/${phase}.json"
    file=(--facts "${GATE_FACTS_DIR}/${phase}.json")
  fi
  info "release gate: phase ${phase}"
  # shellcheck disable=SC2086 # RELEASE_GATE is a command line ("node …/release-gate.mjs"), as in the Makefile
  ${RELEASE_GATE} web phase "${GATE_APP}" "${GATE_SURFACES}" "${phase}" --run "${RELEASE_GATE_RUN}" --dir "${REPO_ROOT}" ${file[@]+"${file[@]}"} || rc=$?
  [[ "${rc}" == "0" ]] && return 0
  case "${phase}" in
    post_deploy) die "the release gate's post-deploy checks failed (above): ${SERVICE_NAME} serves ${SHORT_SHA}. Roll back with make rollback-server (release-gate rollback ${GATE_APP} api), or fix forward" ;;
    rc | switch) die "the release gate blocked phase ${phase} (above): the new revision takes no traffic; what served before still does. $(gate_half_rolled)" ;;
    db) die "the release gate stopped before the migration (above): production's database and the service are unchanged. Next: fix what it names and re-run ./scripts/deploy.sh (the image is reused)" ;;
    *) die "the release gate blocked phase ${phase} (above); nothing was changed by this step" ;;
  esac
}

# gate_db_phase <facts json>: the db phase, or with REUSE_DB_RUN the proof that it already passed for this commit
# (reuse-db-phase.mjs reads the gate's records). For a release that stopped after its db phase: the clone takes half an hour.
gate_db_phase() {
  if [[ -z "${REUSE_DB_RUN}" ]] || ! gate_owns_target; then gate_phase db "$1"; return; fi
  info "release gate: phase db, reusing run ${REUSE_DB_RUN}"
  [[ "${TREE_DIRTY:-false}" != "true" ]] || die "REUSE_DB_RUN needs a clean tree: the rehearsal was of a commit"
  node "${SERVER_DIR}/scripts/lib/reuse-db-phase.mjs" "${RELEASE_GATE_RECORDS}" "${REUSE_DB_RUN}" "${HEAD_SHA}" \
    || die "REUSE_DB_RUN refused (above); nothing was changed. Re-run without it for a new backup and rehearsal"
}

# gate_half_rolled: what to do when a release stops between its two applies (MUT-542 review S2). Terraform's template
# then holds the new, unsmoked image at 0% under the tag candidate while SERVING_REVISION keeps 100%. A plain apply (no
# serving_revision) would send 100% to that image, so none may run until a re-run or the reconcile.
# Review 21378: when the run that stopped was a rollback (ROLLBACK_TO), the next step is that rollback again.
gate_half_rolled() {
  local next
  if [[ -n "${ROLLBACK_TO:-}" ]]; then
    next="Next: fix it and re-run the rollback: make rollback-server SHA=${ROLLBACK_TO} (it starts again from what serves). For traffic first: make rollback-server-fast REVISION=<revision>."
  else
    next="Next: fix it and re-run ./scripts/deploy.sh (it starts again from what serves; REUSE_DB_RUN=${RELEASE_GATE_RUN:-<run>} skips a second backup and rehearsal), or put Terraform back on what serves with make rollback-server SHA=${SERVING_VERSION:-<its version>}."
  fi
  printf '%s is half-rolled: %s still serves 100%%, and the new revision%s sits at 0%% under the tag candidate (the template holds %s). %s Until then run no plain terraform apply in server/infrastructure/terraform: without serving_revision it sends 100%% to the unsmoked revision.' \
    "${SERVICE_NAME}" "${SERVING_REVISION}" "${RC_REVISION:+ ${RC_REVISION}}" "${SHORT_SHA}" "${next}"
}

# gate_rerun: the command that starts this run again (a release, or the rollback it is).
gate_rerun() {
  if [[ -n "${ROLLBACK_TO:-}" ]]; then printf 're-run the rollback: make rollback-server SHA=%s' "${ROLLBACK_TO}"; else printf 're-run ./scripts/deploy.sh'; fi
}

# gate_json_string <s>: s as a JSON string.
gate_json_string() { node -e 'process.stdout.write(JSON.stringify(process.argv[1]))' "$1"; }

# gate_read_serving: sets SERVING_REVISION and SERVING_VERSION (its SERVICE_VERSION) to the revision with the most
# traffic, or both empty when the service doesn't exist yet (a first deploy). Any other failure stops the deploy:
# guessing "no service" would send 100% to an unsmoked revision.
gate_read_serving() {
  local json err rc=0
  SERVING_REVISION=""
  SERVING_VERSION=""
  err="$(mktemp "${TMPDIR:-/tmp}/serving-XXXX")"
  json="$(gcloud run services describe "${SERVICE_NAME}" --region="${GCP_REGION}" --project="${GCP_PROJECT_ID}" --format=json 2>"${err}")" || rc=$?
  if [[ "${rc}" != "0" ]]; then
    if grep -qiE 'could not be found|NOT_FOUND|does not exist' "${err}"; then
      rm -f "${err}"
      info "${SERVICE_NAME} doesn't exist yet: the first deploy takes 100% at once"
      return 0
    fi
    cat "${err}" >&2
    rm -f "${err}"
    die "could not read ${SERVICE_NAME} (above); a release needs to know which revision serves before it rolls"
  fi
  rm -f "${err}"
  SERVING_REVISION="$(printf '%s' "${json}" | node -e 'let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>{const t=(JSON.parse(s).status?.traffic??[]).filter((x)=>x.percent>0).sort((a,b)=>b.percent-a.percent);process.stdout.write(t[0]?.revisionName??"")})')"
  [[ -n "${SERVING_REVISION}" ]] || die "${SERVICE_NAME} exists but no revision takes traffic; fix that on the service before a release"
  json="$(gcloud run revisions describe "${SERVING_REVISION}" --region="${GCP_REGION}" --project="${GCP_PROJECT_ID}" --format=json)" \
    || die "could not read revision ${SERVING_REVISION} (above)"
  SERVING_VERSION="$(printf '%s' "${json}" | node -e 'let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>{const env=JSON.parse(s).spec?.containers?.[0]?.env??[];process.stdout.write(env.find((e)=>e.name==="SERVICE_VERSION")?.value??"")})')"
  info "serving now: ${SERVING_REVISION} (${SERVING_VERSION:-no SERVICE_VERSION})"
}

# gate_rc_target: sets RC_REVISION and RC_URL to the revision under the tag candidate and its URL, read from the service
# (after the rc apply). MUT-542 rehearsal: not from `terraform output rc_url`, which lags one apply with google 5.45.2.
# The traffic tag main.tf puts the new revision under at 0% (google_cloud_run_v2_service.api traffic). Cloud Run refuses
# a tag outside 3-47 characters: the MUT-542 rehearsal on Google got 400 for "rc".
GATE_CANDIDATE_TAG="candidate"
gate_rc_target() {
  local json
  json="$(gcloud run services describe "${SERVICE_NAME}" --region="${GCP_REGION}" --project="${GCP_PROJECT_ID}" --format=json)" || return 1
  RC_REVISION="$(printf '%s' "${json}" | GATE_CANDIDATE_TAG="${GATE_CANDIDATE_TAG}" node -e 'let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>{const t=(JSON.parse(s).status?.traffic??[]).find((x)=>x.tag===process.env.GATE_CANDIDATE_TAG);process.stdout.write(t?.revisionName??"")})')"
  RC_URL="$(printf '%s' "${json}" | GATE_CANDIDATE_TAG="${GATE_CANDIDATE_TAG}" node -e 'let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>{const t=(JSON.parse(s).status?.traffic??[]).find((x)=>x.tag===process.env.GATE_CANDIDATE_TAG);process.stdout.write(t?.url??"")})')"
}

# ---------------------------------------------------------------------------
# Step 4, the roll. Also uses deploy.sh's guard_release, TF_DIR, TF_ARGS, APPROVE, SHORT_SHA, SERVER_DIR, HEAD_SHA and
# EXPECT_ERROR_REPORTING; lib/rollback.sh calls apply_release too.
# ---------------------------------------------------------------------------

# apply_stack [<extra terraform args>…]: one full apply at TF_ARGS. Sets SERVICE_URL and PUBLIC_PORTAL_ORIGIN.
# shellcheck disable=SC2034 # SERVICE_URL and PUBLIC_PORTAL_ORIGIN are read by deploy.sh's smoke
# APPLY_FAILED, when set, is the message for a failed apply (apply_release's two-step: what serves, what to do).
apply_stack() {
  pushd "${TF_DIR}" >/dev/null || die "cannot enter ${TF_DIR}"
  if [[ -n "${APPLY_FAILED:-}" ]]; then
    terraform apply "${TF_ARGS[@]}" "$@" "${APPROVE[@]+"${APPROVE[@]}"}" || die "${APPLY_FAILED}"
  else
    terraform apply "${TF_ARGS[@]}" "$@" "${APPROVE[@]+"${APPROVE[@]}"}"
  fi
  SERVICE_URL="$(terraform output -raw service_url 2>/dev/null || true)"
  # MUT-326: where users reach the portal (the custom domain from config/hosts.json's stage "live" on).
  PUBLIC_PORTAL_ORIGIN="$(terraform output -raw public_portal_origin 2>/dev/null || true)"
  popd >/dev/null || die "cannot leave ${TF_DIR}"
  [[ -n "${SERVICE_URL}" ]] || die "terraform did not create the Cloud Run service (no service_url output); fix the error above and re-run this script — everything already created is kept"
}
# Step 4: roll the service to TF_ARGS's image_tag and reconcile everything else. Sets SERVICE_URL and PUBLIC_PORTAL_ORIGIN.
# MUT-542 (WR-1): once a revision serves, in two applies with the rc smoke and the gate's rc and switch phases
# between them. A failure before the switch leaves what served before at 100%; re-running this script starts over
# from there. The legacy and previous stacks (gate_owns_target) keep the one-step apply.
apply_release() {
  guard_release
  local gate=()
  APPLY_FAILED=""
  SERVING_REVISION=""
  SERVING_VERSION=""
  if gate_owns_target; then
    gate=(-var "release_gate_run=${RELEASE_GATE_RUN}")
    gate_read_serving
  fi
  if [[ -z "${SERVING_REVISION}" ]]; then
    info "applying the full stack at ${SHORT_SHA}"
    apply_stack ${gate[@]+"${gate[@]}"}
    return 0
  fi
  info "applying the full stack at ${SHORT_SHA}; the new revision takes no traffic yet (tag candidate), ${SERVING_REVISION} keeps 100%"
  RC_REVISION=""
  RC_URL=""
  APPLY_FAILED="the rc apply failed (above). ${SERVING_REVISION} should still serve 100% (check: gcloud run services describe ${SERVICE_NAME}); if the apply got as far as the new revision, $(gate_half_rolled) Otherwise fix it and $(gate_rerun), and run no plain terraform apply meanwhile either"
  apply_stack "${gate[@]}" -var "serving_revision=${SERVING_REVISION}"
  gate_rc_target || die "could not read the rc revision of ${SERVICE_NAME} (above). $(gate_half_rolled)"
  [[ -n "${RC_REVISION}" && -n "${RC_URL}" ]] || die "${SERVICE_NAME} has no revision under the tag candidate after the rc apply. $(gate_half_rolled)"
  smoke_url "${RC_URL}" || die "the smoke on the rc revision failed (above). $(gate_half_rolled)"
  if [[ -z "${ROLLBACK_TO}" ]]; then
    # WS-1 (review note): the commit the image was built from. IMAGE_TAG only renames the tag: release-image's deploy-plan
    # builds HEAD, or reuses a tag only when it holds this clean HEAD. A dirty tree's image is not HEAD, so it can't match.
    local image_sha="${HEAD_SHA:-}"
    [[ "${TREE_DIRTY:-false}" == "true" ]] && image_sha="${HEAD_SHA:-}+dirty"
    gate_phase rc "{\"rc\":{\"id\":$(gate_json_string "${RC_REVISION}"),\"url\":$(gate_json_string "${RC_URL}"),\"sha\":$(gate_json_string "${image_sha}"),\"image\":$(gate_json_string "${SHORT_SHA}")}}"
  fi
  gate_phase switch "{\"previous\":{\"id\":$(gate_json_string "${SERVING_REVISION}"),\"version\":$(gate_json_string "${SERVING_VERSION}")},\"current\":{\"id\":$(gate_json_string "${RC_REVISION}"),\"version\":$(gate_json_string "${SHORT_SHA}")}}"
  info "the rc smoke passed: sending 100% to ${RC_REVISION} (was ${SERVING_REVISION}; make rollback-server goes back to it)"
  APPLY_FAILED="the switch apply failed (above). If ${SERVING_REVISION} still serves (gcloud run services describe ${SERVICE_NAME}), $(gate_half_rolled)"
  apply_stack "${gate[@]}"
  APPLY_FAILED=""
  RC_URL=""
}
# smoke_url <url>: server/src/smoke.ts on one URL. An empty EXPECT_ERROR_REPORTING skips that check.
smoke_url() {
  local expect=()
  [[ -n "${EXPECT_ERROR_REPORTING}" ]] && expect=(--expect-error-reporting "${EXPECT_ERROR_REPORTING}")
  info "smoke-testing $1"
  (cd "${SERVER_DIR}" && npm run --silent smoke -- --url "$1" --expect-version "${SHORT_SHA}" "${expect[@]+"${expect[@]}"}")
}
