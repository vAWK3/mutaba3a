# shellcheck shell=bash
# MUT-347: a real rollback. `ROLLBACK_TO=<sha|api-vX.Y.Z> ./scripts/deploy.sh` (or `make rollback-server SHA=…`)
# rolls the service back to the image that commit already has in Artifact Registry. Sourced by deploy.sh, never
# run; it uses deploy.sh's helpers (info, die, warn, need, guard_release, start_proxy, apply_release,
# smoke_release). Bash 3.2 compatible (macOS /bin/bash).
#
# MUT-542: `make rollback-server` runs `release-gate rollback mini-crm api`, which runs this with the version the
# last release's switch saved and RELEASE_GATE_RUN, so the revision it makes carries that rollback's record. Like a
# release, it rolls in two applies (rc at 0%, smoke, then 100%: deploy.sh apply_release), but runs no gate phase:
# rollbacks are never blocked.
# Step matrix (DEPLOYMENT.md §6 "Roll back the service"):
#   Runs:  clean-tree and IMAGE_TAG refusals; the terms check against the commit's own CURRENT_TERMS; the image
#          lookup (the commit's short-sha tag, its revision and dirty labels); the infra-drift gate; the 4 release
#          guards (project, ingress, stripe, sentry, mailer); the migration gate; terraform apply -var image_tag=<that tag>; smoke.
#   Skips: the docker daemon, npm ci, the portal bundle and its check, the Sentry token checks, the Turnstile site
#          key guard (the portal is the image's own), the image build and push, the terraform bootstrap,
#          prisma migrate and the pre-roll checks (migrations are forward-only: the schema stays ahead), and the
#          post-roll repairs (HEAD's repairs don't belong to the old code). Smoke checks error reporting only for
#          images from MUT-148 on, whose /health reports it.
# The hosted portal rolls back with the image. A phone build that calls an endpoint newer than the commit gets
# 404s until you roll forward.
# MUT-441 (F6): while server_ocr_enabled, the receipt-ocr service rolls back to the commit's own receipt-ocr image;
# a commit without a usable one (older than MUT-441, or built while the flag was off) keeps the running image. The
# sidecar's /v1/read is versioned, so either side rolls alone (lib/receipt-ocr.sh).

# MUT-148's first commit: /health reports errorReporting from here on (smoke --expect-error-reporting).
ROLLBACK_MUT148_COMMIT="21f1d467"

# rollback_resolve <sha|tag>: the full commit sha, after fetching origin's tags. Dies when the clone lacks it.
rollback_resolve() {
  local ref="$1" commit
  git -C "${REPO_ROOT}" fetch --quiet --tags origin 2>/dev/null || warn "could not fetch origin's tags; resolving ${ref} from this clone"
  commit="$(git -C "${REPO_ROOT}" rev-parse --verify --quiet "${ref}^{commit}")" \
    || die "ROLLBACK_TO=${ref} is not a commit in this clone (a sha, or a release tag like api-v0.8.0)"
  printf '%s\n' "${commit}"
}

# rollback_deployed_tag: the image tag the live service runs (its SERVICE_VERSION, which deploy.sh sets to it).
rollback_deployed_tag() {
  local json tag
  json="$(gcloud run services describe "${SERVICE_NAME}" --region="${GCP_REGION}" --project="${GCP_PROJECT_ID}" --format=json)" \
    || die "could not read ${SERVICE_NAME} (above); a rollback needs to know what it serves"
  tag="$(printf '%s' "${json}" | node -e 'let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>{const env=JSON.parse(s).spec?.template?.spec?.containers?.[0]?.env??[];process.stdout.write(env.find((e)=>e.name==="SERVICE_VERSION")?.value??"")})')"
  [[ -n "${tag}" ]] || die "${SERVICE_NAME} has no SERVICE_VERSION; can't tell what it serves"
  printf '%s\n' "${tag}"
}

# rollback_deployed_label: the release-gate label of the live service's template (MUT-542, WD-1), or empty.
rollback_deployed_label() {
  gcloud run services describe "${SERVICE_NAME}" --region="${GCP_REGION}" --project="${GCP_PROJECT_ID}" --format=json \
    | node -e 'let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>{process.stdout.write(JSON.parse(s).spec?.template?.metadata?.labels?.["release-gate"]??"")})'
}

# rollback_pinned_revision: "<revision> <SERVICE_VERSION>" when the service's traffic is on a revision by name and LATEST
# takes none (MUT-542 review S2, S4): a release stopped between its two applies (Terraform's split, the new image at 0%
# under the tag candidate), or the incident fast path moved traffic by name. Empty when LATEST serves, as after every
# finished apply.
rollback_pinned_revision() {
  local json rev ver
  json="$(gcloud run services describe "${SERVICE_NAME}" --region="${GCP_REGION}" --project="${GCP_PROJECT_ID}" --format=json)" \
    || die "could not read ${SERVICE_NAME} (above); a rollback needs to know what it serves"
  rev="$(printf '%s' "${json}" | node -e 'let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>{const t=JSON.parse(s).status?.traffic??[];if(!t.length||t.some((x)=>x.latestRevision&&x.percent>0))return;const top=t.filter((x)=>x.percent>0&&x.revisionName).sort((a,b)=>b.percent-a.percent)[0];process.stdout.write(top?.revisionName??"")})')"
  [[ -n "${rev}" ]] || return 0
  json="$(gcloud run revisions describe "${rev}" --region="${GCP_REGION}" --project="${GCP_PROJECT_ID}" --format=json)" \
    || die "could not read revision ${rev} (above)"
  ver="$(printf '%s' "${json}" | node -e 'let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>{const env=JSON.parse(s).spec?.containers?.[0]?.env??[];process.stdout.write(env.find((e)=>e.name==="SERVICE_VERSION")?.value??"")})')"
  [[ -n "${ver}" ]] || die "${rev} serves ${SERVICE_NAME} by name but has no SERVICE_VERSION; can't tell what serves"
  printf '%s %s\n' "${rev}" "${ver}"
}

# rollback_traffic_only <plan file>: 0 when the saved plan changes nothing but google_cloud_run_v2_service.api's traffic
# (and the attributes Cloud Run computes, which are unknown until apply). Any other attribute, known or not, that
# differs is a change (review 21378: a wholly unknown ingress or template must not pass). A plan it can't read is 1.
rollback_traffic_only() {
  terraform show -json "$1" 2>/dev/null | node -e 'let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>{
    const computed=new Set(["traffic_statuses","etag","uid","generation","observed_generation","reconciling","conditions","terminal_condition","latest_ready_revision","latest_created_revision","create_time","update_time","uri","urls","effective_annotations","effective_labels","terraform_labels"]);
    const changed=(JSON.parse(s).resource_changes??[]).filter((r)=>!r.change.actions.every((a)=>a==="no-op"||a==="read"));
    const same=(r)=>{const b=r.change.before??{},a=r.change.after??{},u=r.change.after_unknown??{};
      return [...new Set([...Object.keys(b),...Object.keys(a)])].every((k)=>k==="traffic"||(computed.has(k)&&u[k]===true)||JSON.stringify(b[k])===JSON.stringify(a[k]));};
    process.exit(changed.length&&changed.every((r)=>r.address==="google_cloud_run_v2_service.api"&&r.change.actions.join()==="update"&&same(r))?0:1);})'
}

# rollback_infra_gate <deployed tag> [<deployed receipt-ocr tag>] [<deployed release-gate label>] [<pinned revision>]: terraform apply
# -var image_tag=<old> also applies this checkout's main.tf and tfvars. Plan them at the tags that serve now: anything
# but "no changes" means this checkout's infrastructure differs from what is deployed, and the rollback would ship
# that difference too. MUT-542: with the serving revision's release-gate label, so the label alone is never drift.
# MUT-542 review S2, S4: when traffic is pinned to a revision by name, planned with serving_revision (Terraform's own
# half-rolled split then plans clean), and a plan whose only change is the api service's traffic passes: the fast
# path's `gcloud run services update-traffic` leaves a shape Terraform doesn't write, and the rollback's two applies
# set the traffic anyway. Run in TF_DIR.
rollback_infra_gate() {
  local deployed="$1" deployed_ocr="${2:-}" deployed_label="${3:-}" pinned="${4:-}" out rc=0 ocr_args=() plan_file=""
  [[ -n "${deployed_ocr}" ]] && ocr_args=(-var "ocr_image_tag=${deployed_ocr}")
  [[ -n "${deployed_label}" ]] && ocr_args+=(-var "release_gate_run=${deployed_label}")
  if [[ -n "${pinned}" ]]; then
    plan_file="$(mktemp "${TMPDIR:-/tmp}/rollback-plan-XXXX")"
    ocr_args+=(-var "serving_revision=${pinned}" "-out=${plan_file}")
  fi
  out="$(mktemp "${TMPDIR:-/tmp}/rollback-plan-XXXX")"
  terraform plan -detailed-exitcode -input=false -no-color -var-file="${TFVARS_FILE:-${ENVIRONMENT}.tfvars}" -var "image_tag=${deployed}" \
    ${ocr_args[@]+"${ocr_args[@]}"} >"${out}" 2>&1 || rc=$?
  if [[ "${rc}" == "2" && -n "${plan_file}" ]] && rollback_traffic_only "${plan_file}"; then
    rc=0
    info "infra-drift gate: only the api service's traffic differs (pinned to ${pinned}); the rollback's two applies set it"
  fi
  [[ -n "${plan_file}" ]] && rm -f "${plan_file}"
  case "${rc}" in
    0) rm -f "${out}"; info "infra-drift gate: this checkout's terraform matches what serves ${deployed}" ;;
    2) grep -E '^  # |^Plan:' "${out}" >&2 || cat "${out}" >&2
       rm -f "${out}"
       if [[ -n "${pinned}" ]]; then
         # Review 21378: after the fast path (or a stopped release) traffic is pinned by name. The way out is a forward
         # release from this checkout: it rolls in two applies from the pinned revision.
         die "this checkout's infrastructure differs from what is deployed (above, planned at ${deployed}) in more than the api service's traffic, and traffic is pinned to ${pinned} by name. A rollback would apply that difference too. Next: release forward with ./scripts/deploy.sh from the checkout you mean to serve: it rolls in two applies from ${pinned}, which keeps 100% until the new revision passes its smoke. Run no plain terraform apply meanwhile"
       fi
       die "this checkout's infrastructure differs from what is deployed (above, planned at ${deployed}); a rollback would apply that too. Check out the commit that deployed ${deployed}, or release the difference first" ;;
    *) cat "${out}" >&2; rm -f "${out}"; die "terraform plan failed (above); refusing to roll back on a guess" ;;
  esac
}

# rollback_migration_gate <commit>: the database keeps every migration (forward-only). rollback:check lists the
# ones the commit doesn't know and refuses when a DEPLOYMENT.md "Roll back past" count is above 0; when it lists
# any, the operator types the commit's short sha to go on. Needs LOCAL_DATABASE_URL (the proxy is up).
rollback_migration_gate() {
  local commit="$1" rc=0 answer
  DATABASE_URL="${LOCAL_DATABASE_URL}" npm --prefix "${SERVER_DIR}" run --silent rollback:check -- --commit "${commit}" || rc=$?
  case "${rc}" in
    0) return 0 ;;
    2) printf 'Roll back past those migrations? The schema stays as it is. Type %s to go on: ' "${commit:0:7}" >&2
       read -r answer || answer=""
       [[ "${answer}" == "${commit:0:7}" ]] || die "not confirmed; nothing was rolled back" ;;
    *) die "the migration gate refused the rollback (above); nothing was rolled back" ;;
  esac
}

# rollback_expects_error_reporting <commit>: true when the commit's /health reports errorReporting (MUT-148 on).
rollback_expects_error_reporting() {
  git -C "${REPO_ROOT}" merge-base --is-ancestor "${ROLLBACK_MUT148_COMMIT}" "$1" 2>/dev/null
}

# The globals it sets (SHORT_SHA, IMAGE, TF_ARGS, APPROVE, EXPECT_ERROR_REPORTING, LOCAL_DATABASE_URL, SQL_CONNECTION)
# are read by deploy.sh's apply_release, smoke_release and start_proxy.
# shellcheck disable=SC2034
rollback_main() {
  local commit tag deployed deployed_commit deployed_ocr="" deployed_label="" ocr_tag pin pinned="" serving
  [[ -z "${IMAGE_TAG:-}" ]] || die "ROLLBACK_TO and IMAGE_TAG are both set: a rollback deploys the commit's existing image, so unset IMAGE_TAG"
  need gcloud "https://cloud.google.com/sdk/docs/install"
  need cloud-sql-proxy "brew install cloud-sql-proxy"
  need terraform "brew install terraform"
  need node "node 22"
  [[ -f "${TF_DIR}/${TFVARS_FILE:-${ENVIRONMENT}.tfvars}" ]] || die "missing ${TF_DIR}/${TFVARS_FILE:-${ENVIRONMENT}.tfvars} (copy ${ENVIRONMENT}.tfvars.example)"
  # The drift gate plans this checkout's terraform, so it must be exactly a commit.
  [[ -z "$(git -C "${REPO_ROOT}" status --porcelain 2>/dev/null)" ]] || die "the repo has uncommitted changes; a rollback plans terraform from this checkout, so commit or stash them first"

  commit="$(rollback_resolve "${ROLLBACK_TO}")"
  [[ "${commit}" != "$(git -C "${REPO_ROOT}" rev-parse HEAD)" ]] || die "ROLLBACK_TO=${ROLLBACK_TO} is HEAD: that is a normal deploy (./scripts/deploy.sh)"

  # MUT-324 (D11), MUT-347: the old revision asks people to accept the terms it names, so those must be live.
  if [[ "${SKIP_TERMS_CHECK:-}" == "1" ]]; then
    info "WARNING: skipping the terms check (SKIP_TERMS_CHECK=1)"
  else
    MUTABA3A_ENVIRONMENT="${ENVIRONMENT}" npm --prefix "${SERVER_DIR}" run --silent terms:check-live -- --commit "${commit}" \
      || die "the terms check failed for ${ROLLBACK_TO} (above)"
  fi

  tag="$(REGISTRY_TOKEN="$(gcloud auth print-access-token)" npm --prefix "${SERVER_DIR}" run --silent release-image -- rollback --repository "${REGISTRY}/mutaba3a-api" --commit "${commit}")" \
    || die "no usable image for ${ROLLBACK_TO} (above); nothing was rolled back"
  SHORT_SHA="${tag}"
  IMAGE="${REGISTRY}/mutaba3a-api:${tag}"
  info "rollback: environment=${ENVIRONMENT} project=${GCP_PROJECT_ID} region=${GCP_REGION} to ${ROLLBACK_TO} (${commit:0:12}), image ${IMAGE}"

  tf_init "${TF_DIR}" "${ENVIRONMENT}"
  deployed="$(rollback_deployed_tag)"
  serving="${deployed}"
  # MUT-542 review S2, S4: traffic pinned to a revision by name (a release stopped between its two applies, or the
  # fast path) means users are on that revision while the template holds another image. Judge "what serves" by the
  # revision users are on; rolling to it is allowed, and puts the template back on it with LATEST at 100%.
  pin="$(rollback_pinned_revision)"
  if [[ -n "${pin}" ]]; then
    pinned="${pin%% *}"
    serving="${pin#* }"
    warn "traffic is pinned to ${pinned} (${serving}) while the template holds ${deployed}: a release stopped before its switch, or the incident fast path. This rollback puts the template on ${tag} and LATEST at 100%"
  elif [[ "${deployed}" == "${tag}" ]]; then
    info "${SERVICE_NAME} already serves ${tag}; nothing to roll back"
    return 0
  fi
  # Only back: a newer commit through this path would skip the migration, pre-roll and post-roll it needs.
  deployed_commit="$(git -C "${REPO_ROOT}" rev-parse --verify --quiet "${serving}^{commit}" || true)"
  if [[ -z "${deployed_commit}" ]]; then
    warn "the deployed tag ${serving} is not a commit in this clone; can't check that ${ROLLBACK_TO} is older than it"
  elif ! git -C "${REPO_ROOT}" merge-base --is-ancestor "${commit}" "${deployed_commit}"; then
    die "${ROLLBACK_TO} is not older than what serves (${serving}); a rollback only goes back. To ship it, deploy it forward (./scripts/deploy.sh from that commit)"
  fi
  TF_ARGS=(-input=false -var-file="${TFVARS_FILE:-${ENVIRONMENT}.tfvars}" -var "image_tag=${tag}")
  APPROVE=(); [[ "${AUTO_APPROVE}" == "1" ]] && APPROVE=(-auto-approve)
  # MUT-441 (F6): pin receipt-ocr too, to the commit's image or, when it has none, the one that serves.
  pushd "${TF_DIR}" >/dev/null || die "cannot enter ${TF_DIR}"
  ocr_read_enabled "${TF_ARGS[@]}"
  popd >/dev/null || die "cannot leave ${TF_DIR}"
  if [[ "${OCR_ENABLED}" == "true" ]]; then
    deployed_ocr="$(ocr_deployed_tag "receipt-ocr${SUFFIX}" "${GCP_REGION}" "${GCP_PROJECT_ID}")"
    ocr_tag="$(ocr_rollback_tag "${commit}" "${deployed_ocr}" "${REGISTRY}/receipt-ocr")"
    TF_ARGS+=(-var "ocr_image_tag=${ocr_tag}")
  fi
  deployed_label="$(rollback_deployed_label)" || die "could not read ${SERVICE_NAME}'s release-gate label (above)"
  (cd "${TF_DIR}" && rollback_infra_gate "${deployed}" "${deployed_ocr}" "${deployed_label}" "${pinned}")
  guard_release
  # guard_release runs in a subshell, so SENTRY_ENABLED never reaches here from it: read it at the top level,
  # as deploy.sh's step 0 does, or smoke would expect error reporting off on a service that has it on.
  pushd "${TF_DIR}" >/dev/null || die "cannot enter ${TF_DIR}"
  guard_sentry_release "${SUFFIX}" "${SERVICE_NAME}" "${GCP_REGION}" "${GCP_PROJECT_ID}" "${TF_ARGS[@]}"
  popd >/dev/null || die "cannot leave ${TF_DIR}"
  EXPECT_ERROR_REPORTING=""
  if rollback_expects_error_reporting "${commit}"; then
    EXPECT_ERROR_REPORTING="off"; [[ "${SENTRY_ENABLED}" == "true" ]] && EXPECT_ERROR_REPORTING="on"
  else
    warn "${ROLLBACK_TO} predates MUT-148: its /health doesn't report error reporting, so smoke won't check it"
  fi
  LOCAL_DATABASE_URL="$(tf_output "${TF_DIR}" local_database_url)" || die "terraform state has no local_database_url"
  SQL_CONNECTION="$(tf_output "${TF_DIR}" cloud_sql_connection_name)" || die "terraform state has no cloud_sql_connection_name"

  start_proxy
  rollback_migration_gate "${commit}"
  stop_proxy

  apply_release # runs the guards again: the gates took a while, and a cutover may have started since
  smoke_release
  info "post-roll repairs skipped: they are HEAD's, not ${ROLLBACK_TO}'s; the next forward deploy runs them"
  info "done: ${SERVICE_NAME} rolled back to ${tag} (${ROLLBACK_TO}) at ${SERVICE_URL}. Roll forward with ./scripts/deploy.sh from main"
}
