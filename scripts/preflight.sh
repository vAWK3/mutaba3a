#!/usr/bin/env bash
#
# Release preflight — everything that must be true before a deploy.
#
#   scripts/preflight.sh web      # Netlify frontend (push to main)
#   scripts/preflight.sh server   # Cloud Run API + hosted portal
#
# Every check prints a line; nothing is silently skipped. The script exits 1
# if any check FAILs, 0 if the worst is a WARN. It changes nothing on disk and
# touches the network only to `git fetch`, to ask gcloud who you are, and (server)
# to read the public site's terms manifest.
#
# Escape hatches (set to 1 to downgrade a FAIL to a WARN without asking), for
# the cases where you know better than the check. Left unset, each of these
# asks interactively whether to continue or stop instead of hard-failing:
#   ALLOW_DIRTY        uncommitted changes in the working tree (web only: the server
#                      release always fails on them, because deploy.sh refuses them)
#   ALLOW_UNMERGED     local branches not merged into the release branch
#   ALLOW_WORKTREES    extra git worktrees still checked out
#   ALLOW_NODE_MAJOR   a node major other than the supported one
#   SKIP_REMOTE        do not contact origin (offline)
#   SKIP_TERMS_CHECK   server: do not check the terms are live (an emergency fix that keeps the version)
#   SKIP_STRIPE_GUARD  server: 1 skips deploy.sh's MUT-360 guard (a release that would switch Stripe off)
#
# Other knobs:
#   RELEASE_BRANCH     branch a release must come from (default: main)
#   ENVIRONMENT        server terraform environment   (default: production)

set -uo pipefail

MODE="${1:-}"
case "$MODE" in
  web|server) ;;
  *) echo "usage: $0 <web|server>" >&2; exit 2 ;;
esac

RELEASE_BRANCH="${RELEASE_BRANCH:-main}"
ENVIRONMENT="${ENVIRONMENT:-production}"
NODE_MAJOR_REQUIRED="${NODE_MAJOR_REQUIRED:-22}"

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

RED=$'\033[0;31m'; GREEN=$'\033[0;32m'; YELLOW=$'\033[1;33m'
CYAN=$'\033[0;36m'; DIM=$'\033[2m'; BOLD=$'\033[1m'; NC=$'\033[0m'

FAILS=0
WARNS=0

ok()   { printf '  %s✓%s %s\n' "$GREEN" "$NC" "$1"; }
warn() { printf '  %s!%s %s\n' "$YELLOW" "$NC" "$1"; WARNS=$((WARNS + 1)); }
bad()  { printf '  %s✗%s %s\n' "$RED" "$NC" "$1"; FAILS=$((FAILS + 1)); }
hint() { printf '      %s%s%s\n' "$DIM" "$1" "$NC"; }
head_() { printf '\n%s%s%s\n' "$BOLD" "$1" "$NC"; }

# fail_or_warn <override-var-name> <message> — FAIL unless the override is set.
fail_or_warn() {
  local var="$1" msg="$2"
  if [[ "$(eval "echo \${$var:-0}")" == "1" ]]; then
    warn "$msg ${DIM}($var=1)${NC}"
  else
    bad "$msg"
  fi
}

# fail_or_confirm <override-var-name> <question> <warn-msg> <fail-msg> — WARN
# if the override is set; otherwise ask interactively whether to continue,
# and FAIL if the answer is no (or there is no terminal to ask).
fail_or_confirm() {
  local var="$1" question="$2" warn_msg="$3" fail_msg="$4"
  if [[ "$(eval "echo \${$var:-0}")" == "1" ]]; then
    warn "$warn_msg ${DIM}($var=1)${NC}"
  elif "$REPO_ROOT/scripts/confirm.sh" "$question"; then
    warn "$warn_msg (confirmed to continue)"
  else
    bad "$fail_msg"
  fi
}

have() { command -v "$1" >/dev/null 2>&1; }

printf '%s%s preflight %s%s\n' "$BOLD" "$CYAN" "$MODE" "$NC"

# ---------------------------------------------------------------------------
# Toolchain
# ---------------------------------------------------------------------------
head_ "Toolchain"

if have node; then
  NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
  if [[ "$NODE_MAJOR" == "$NODE_MAJOR_REQUIRED" ]]; then
    ok "node $(node -v)"
  else
    fail_or_warn ALLOW_NODE_MAJOR "node $(node -v) — this repo builds and tests on node ${NODE_MAJOR_REQUIRED}"
    hint "nvm use ${NODE_MAJOR_REQUIRED}   (a newer major breaks the jsdom/localStorage suites — TD-054)"
  fi
else
  bad "node is not installed"
fi

have npm && ok "npm $(npm -v)" || bad "npm is not installed"
have git && ok "git $(git --version | awk '{print $3}')" || bad "git is not installed"

# Installed dependencies vs the lockfile. npm stamps node_modules/.package-lock.json
# on every install, so a lockfile newer than the stamp means node_modules is
# stale — which surfaces later as a missing binary halfway through the gates.
check_deps() {
  local dir="$1" label="$2"
  if [[ ! -d "$dir/node_modules" ]]; then
    bad "$label dependencies are not installed"
    hint "(cd $dir && npm ci)"
  elif [[ ! -f "$dir/node_modules/.package-lock.json" ]]; then
    warn "$label node_modules has no install stamp — cannot tell if it is current"
  elif [[ "$dir/package-lock.json" -nt "$dir/node_modules/.package-lock.json" ]]; then
    bad "$label dependencies are stale (package-lock.json is newer than node_modules)"
    hint "(cd $dir && npm ci)"
  else
    ok "$label dependencies in sync with package-lock.json"
  fi
}
check_deps "." "root"
if [[ "$MODE" == "server" ]]; then check_deps "server" "server"; fi

# ---------------------------------------------------------------------------
# Git hygiene — the same for both deploy targets
# ---------------------------------------------------------------------------
head_ "Repository"

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  bad "not a git work tree"
else
  # A half-finished merge/rebase would ship conflict markers.
  GIT_DIR_ABS="$(git rev-parse --git-dir)"
  IN_PROGRESS=""
  [[ -e "$GIT_DIR_ABS/MERGE_HEAD"       ]] && IN_PROGRESS="merge"
  [[ -d "$GIT_DIR_ABS/rebase-merge"     ]] && IN_PROGRESS="rebase"
  [[ -d "$GIT_DIR_ABS/rebase-apply"     ]] && IN_PROGRESS="rebase"
  [[ -e "$GIT_DIR_ABS/CHERRY_PICK_HEAD" ]] && IN_PROGRESS="cherry-pick"
  [[ -e "$GIT_DIR_ABS/BISECT_LOG"       ]] && IN_PROGRESS="bisect"
  if [[ -n "$IN_PROGRESS" ]]; then
    bad "a $IN_PROGRESS is in progress — finish or abort it first"
    hint "git $IN_PROGRESS --abort"
  else
    ok "no merge/rebase in progress"
  fi

  # Unresolved conflicts, even without MERGE_HEAD.
  CONFLICTS="$(git diff --name-only --diff-filter=U)"
  if [[ -n "$CONFLICTS" ]]; then
    bad "unresolved conflicts in $(printf '%s\n' "$CONFLICTS" | wc -l | tr -d ' ') file(s)"
    printf '%s\n' "$CONFLICTS" | sed 's/^/        /' | head -10
  else
    ok "no conflicted files"
  fi

  BRANCH="$(git rev-parse --abbrev-ref HEAD)"
  if [[ "$BRANCH" == "$RELEASE_BRANCH" ]]; then
    ok "on $RELEASE_BRANCH"
  else
    bad "on '$BRANCH' — releases are cut from '$RELEASE_BRANCH'"
    hint "git switch $RELEASE_BRANCH    (or RELEASE_BRANCH=$BRANCH to override)"
  fi

  DIRTY="$(git status --porcelain)"
  if [[ -z "$DIRTY" ]]; then
    ok "working tree clean"
  else
    DIRTY_COUNT="$(printf '%s\n' "$DIRTY" | wc -l | tr -d ' ')"
    printf '%s\n' "$DIRTY" | sed 's/^/        /' | head -10
    [[ "$(printf '%s\n' "$DIRTY" | wc -l)" -gt 10 ]] && hint "… and more; run: git status --short"
    hint "the image tag / release commit must name exactly what you deploy"
    if [[ "$MODE" == "server" ]]; then
      # deploy.sh refuses a dirty tree outright (the image tag must name what
      # ships), and it runs after the version commit and push. Asking here
      # would only let a pushed version commit deploy nothing (2026-10-20).
      bad "working tree has $DIRTY_COUNT uncommitted change(s) — deploy.sh refuses a dirty tree"
      hint "commit or stash them first; ALLOW_DIRTY does not apply to the server release"
    else
      fail_or_confirm ALLOW_DIRTY \
        "Continue the release with $DIRTY_COUNT uncommitted change(s) in the working tree?" \
        "working tree has $DIRTY_COUNT uncommitted change(s)" \
        "working tree has $DIRTY_COUNT uncommitted change(s)"
    fi
  fi

  # Unmerged work: branches whose commits are not in the release branch.
  UNMERGED="$(git branch --no-merged "$RELEASE_BRANCH" --format='%(refname:short)' 2>/dev/null | grep -v "^$RELEASE_BRANCH\$" || true)"
  if [[ -z "$UNMERGED" ]]; then
    ok "every local branch is merged into $RELEASE_BRANCH"
  else
    printf '  %s!%s %s\n' "$YELLOW" "$NC" "local branch(es) not merged into $RELEASE_BRANCH:"
    printf '%s\n' "$UNMERGED" | sed 's/^/        /'
    hint "land them, or delete them, or set ALLOW_UNMERGED=1 if they are deliberately parked"
    fail_or_confirm ALLOW_UNMERGED \
      "Continue the release with these branch(es) unmerged?" \
      "local branch(es) not merged into $RELEASE_BRANCH" \
      "local branch(es) not merged into $RELEASE_BRANCH"
  fi

  # Extra worktrees usually mean an epic is mid-flight (one worktree per epic).
  WT_COUNT="$(git worktree list --porcelain | grep -c '^worktree ' || true)"
  if [[ "$WT_COUNT" -le 1 ]]; then
    ok "no extra worktrees"
  else
    printf '  %s!%s %s\n' "$YELLOW" "$NC" "$((WT_COUNT - 1)) extra worktree(s) still checked out:"
    git worktree list | tail -n +2 | sed 's/^/        /'
    hint "git worktree remove <path>   (work parked there is not in this release)"
    fail_or_confirm ALLOW_WORKTREES \
      "Continue the release with these worktree(s) still checked out?" \
      "$((WT_COUNT - 1)) extra worktree(s) still checked out" \
      "$((WT_COUNT - 1)) extra worktree(s) still checked out"
  fi

  # origin: the release commit has to be reachable by everyone else.
  if [[ "${SKIP_REMOTE:-0}" == "1" ]]; then
    warn "origin not checked (SKIP_REMOTE=1)"
  elif ! git remote get-url origin >/dev/null 2>&1; then
    bad "no git remote 'origin'"
  elif ! git fetch --quiet origin "$RELEASE_BRANCH" 2>/dev/null; then
    bad "cannot reach origin — check your network and credentials"
  else
    BEHIND="$(git rev-list --count "HEAD..origin/$RELEASE_BRANCH" 2>/dev/null || echo 0)"
    AHEAD="$(git rev-list --count "origin/$RELEASE_BRANCH..HEAD" 2>/dev/null || echo 0)"
    if [[ "$BEHIND" -gt 0 ]]; then
      bad "$BEHIND commit(s) behind origin/$RELEASE_BRANCH"
      hint "git pull --ff-only origin $RELEASE_BRANCH"
    elif [[ "$AHEAD" -gt 0 ]]; then
      ok "$AHEAD local commit(s) ahead of origin/$RELEASE_BRANCH (they will be pushed)"
    else
      ok "in sync with origin/$RELEASE_BRANCH"
    fi
  fi
fi

# ---------------------------------------------------------------------------
# Target-specific: configuration and secrets
# ---------------------------------------------------------------------------
if [[ "$MODE" == "web" ]]; then
  head_ "Web deploy (netlify deploy from this checkout)"

  if [[ -f netlify.toml ]]; then
    if grep -q 'publish *= *"dist-web"' netlify.toml && grep -q 'command *= *"npm run build:web[" ]' netlify.toml; then
      ok "netlify.toml publishes dist-web via npm run build:web"
    else
      bad "netlify.toml does not build dist-web with npm run build:web"
    fi
  else
    bad "netlify.toml is missing — Netlify would not know what to build"
  fi

  # The browser bundle takes no secrets; that is a deliberate decision, so
  # assert it rather than leaving it unsaid.
  if [[ -f .env ]] && grep -qE '^[[:space:]]*VITE_' .env 2>/dev/null; then
    warn ".env defines VITE_* vars — those are baked into the public bundle"
    hint "the web build is documented as needing no env vars (.env.example)"
  else
    ok "no frontend secrets required (download config is fetched at runtime)"
  fi

  # The legal pages rewrite (2026-11-25): a legal text that still carries a [TODO(...)] note for the lawyer is a
  # draft and never reaches the public site. No override: the notes come out once Basel and the lawyer approve.
  if LEGAL_TODOS="$(grep -l '\[TODO' src/content/legal/terms/*.json src/lib/i18n/translations/*/landing.json 2>/dev/null)"; then
    bad "the privacy policy or the terms still carry [TODO] notes for the lawyer: ${LEGAL_TODOS//$'\n'/, }"
    hint "a draft belongs in docs/legal/drafts/ (not scanned); a published text carries no [TODO] (docs/operations/before-release.md)"
  else
    ok "no draft notes in the privacy policy or the terms"
  fi

  if [[ "${SKIP_REMOTE:-0}" != "1" ]]; then
    if git ls-remote --exit-code origin HEAD >/dev/null 2>&1; then
      ok "push credentials for origin work"
    else
      bad "cannot authenticate against origin — a web release pushes to $RELEASE_BRANCH"
    fi
  fi

  # Netlify's Git builds are stopped for this site: scripts/netlify-deploy.sh is the
  # only way the web app reaches production, so the CLI must be installed and signed in.
  if have netlify; then
    if [[ "${SKIP_REMOTE:-0}" == "1" ]]; then
      warn "SKIP_REMOTE=1 — Netlify access not checked"
    elif SITE_JSON="$(netlify api getSite --data "{\"site_id\":\"${NETLIFY_SITE:-}\"}" 2>/dev/null)"; then
      STOP_BUILDS="$(printf '%s' "$SITE_JSON" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const s=JSON.parse(d);console.log(s.name+" "+Boolean((s.build_settings||{}).stop_builds))})' 2>/dev/null || true)"
      ok "netlify CLI can deploy to ${STOP_BUILDS%% *}"
      if [[ "${STOP_BUILDS##* }" != "true" ]]; then
        warn "Netlify Git builds are on again — every push to $RELEASE_BRANCH deploys (and spends credits) besides this release"
        hint "Netlify > Site configuration > Build & deploy > Continuous deployment > Stop builds"
      fi
    else
      bad "netlify CLI cannot reach site ${NETLIFY_SITE:-<unset>}"
      hint "netlify login   (an account on the Barmajiyat team)"
    fi
  else
    bad "netlify CLI is not installed — the web deploy runs it"
    hint "npm i -g netlify-cli && netlify login"
  fi
fi

if [[ "$MODE" == "server" ]]; then
  head_ "Server deploy (Cloud Run, $ENVIRONMENT)"

  have gcloud          && ok "gcloud $(gcloud version 2>/dev/null | awk '/Google Cloud SDK/{print $4}')" \
                       || { bad "gcloud is not installed"; hint "https://cloud.google.com/sdk/docs/install"; }
  have terraform       && ok "terraform $(terraform version -json 2>/dev/null | sed -n 's/.*"terraform_version": *"\([^"]*\)".*/\1/p')" \
                       || { bad "terraform is not installed"; hint "brew install terraform"; }
  have cloud-sql-proxy && ok "cloud-sql-proxy" \
                       || { bad "cloud-sql-proxy is not installed"; hint "brew install cloud-sql-proxy"; }

  if have docker; then
    if docker info >/dev/null 2>&1; then
      ok "docker daemon running"
    else
      bad "docker is installed but the daemon is not running"
      hint "open -a Docker"
    fi
  else
    bad "docker is not installed"
  fi

  head_ "Credentials"
  # MUT-523: deploy.env's GCP_ACCOUNT / GCP_ADC_FILE for this run only, as the Makefile and deploy.sh map them; the
  # Identity section below checks the pair and the file.
  if [[ -n "${GCP_ACCOUNT:-}" && -n "${GCP_ADC_FILE:-}" ]]; then
    export CLOUDSDK_CORE_ACCOUNT="${GCP_ACCOUNT}" GOOGLE_APPLICATION_CREDENTIALS="${GCP_ADC_FILE/#\~/$HOME}"
  fi
  if have gcloud; then
    ACCOUNT="$(gcloud auth list --filter=status:ACTIVE --format='value(account)' 2>/dev/null | head -1)"
    if [[ -n "$ACCOUNT" ]]; then
      ok "gcloud authenticated as $ACCOUNT"
    else
      bad "no active gcloud account"
      hint "gcloud auth login"
    fi
    # terraform and the proxy both read Application Default Credentials.
    if gcloud auth application-default print-access-token >/dev/null 2>&1; then
      ok "application default credentials present"
    else
      bad "no application default credentials (terraform and cloud-sql-proxy need them)"
      hint "gcloud auth application-default login"
    fi
  fi

  head_ "Configuration"

  TF_DIR="server/infrastructure/terraform"
  # MUT-487 (AM5, AM8): the old project runs from legacy.tfvars with LEGACY_STACK=1, MUT-1119 the previous one from
  # previous.tfvars with PREVIOUS_STACK=1; each project has its own data dir.
  TFVARS="${TF_DIR}/${ENVIRONMENT}.tfvars"
  # Until the cutover (config/gcp.json "cutover": "pending") the move's source is the default, as in deploy.sh.
  if [[ -z "${LEGACY_STACK:-}" && -z "${PREVIOUS_STACK:-}" ]]; then
    LEGACY_STACK="$( (source server/scripts/lib/legacy-stack.sh && default_legacy_stack config/gcp.json "$ENVIRONMENT") 2>/dev/null || echo 0)"
    PREVIOUS_STACK="$( (source server/scripts/lib/legacy-stack.sh && default_previous_stack config/gcp.json "$ENVIRONMENT") 2>/dev/null || echo 0)"
  fi
  export LEGACY_STACK="${LEGACY_STACK:-0}" PREVIOUS_STACK="${PREVIOUS_STACK:-0}"
  [[ "${LEGACY_STACK}" == "1" ]] && TFVARS="${TF_DIR}/legacy.tfvars"
  [[ "${PREVIOUS_STACK}" == "1" ]] && TFVARS="${TF_DIR}/previous.tfvars"
  if [[ -f "$TFVARS" ]]; then
    ok "$TFVARS present"
  else
    bad "$TFVARS is missing"
    hint "cp ${TFVARS}.example $TFVARS"
  fi

  for var in GCP_PROJECT_ID TF_STATE_BUCKET; do
    if [[ -n "$(eval "echo \${$var:-}")" ]]; then
      ok "$var=$(eval "echo \$$var")"
    else
      bad "$var is not set and could not be derived"
      hint "cp deploy.env.example deploy.env and fill it in (the Makefile includes it)"
    fi
  done

  # The project you are deploying to and the project terraform manages must be
  # the same one. A mismatch here would build and push into one project while
  # applying infrastructure in another.
  if [[ -f "$TFVARS" && -n "${GCP_PROJECT_ID:-}" ]]; then
    TFVARS_PROJECT="$(sed -n 's/^project_id[[:space:]]*=[[:space:]]*"\([^"]*\)".*/\1/p' "$TFVARS" | head -1)"
    if [[ -z "$TFVARS_PROJECT" ]]; then
      warn "$TFVARS does not set project_id"
    elif [[ "$TFVARS_PROJECT" == "$GCP_PROJECT_ID" ]]; then
      ok "GCP_PROJECT_ID matches project_id in $TFVARS"
    else
      bad "GCP_PROJECT_ID ($GCP_PROJECT_ID) != project_id in $TFVARS ($TFVARS_PROJECT)"
      hint "the image would be pushed to one project and the infrastructure applied in another"
    fi
  fi

  # Terraform records the backend it was last initialised against. Pointing at
  # a different bucket means a different state file — a fresh apply that does
  # not know the service, the database or the secrets already exist.
  TFSTATE="${TF_DIR}/.terraform-${GCP_PROJECT_ID:-unset}/terraform.tfstate"
  # Releases to the old project before the move initialised .terraform, the data dir every release used before it.
  [[ "${LEGACY_STACK:-0}" == "1" && ! -f "$TFSTATE" ]] && TFSTATE="${TF_DIR}/.terraform/terraform.tfstate"
  if [[ -f "$TFSTATE" && -n "${TF_STATE_BUCKET:-}" ]]; then
    LAST_BUCKET="$(sed -n 's/.*"bucket"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$TFSTATE" | head -1)"
    if [[ -z "$LAST_BUCKET" || "$LAST_BUCKET" == "$TF_STATE_BUCKET" ]]; then
      ok "state bucket matches the last terraform init"
    else
      warn "TF_STATE_BUCKET ($TF_STATE_BUCKET) differs from the last init ($LAST_BUCKET)"
      hint "intentional only if you are deliberately moving state; otherwise this re-creates everything"
    fi
  fi

  if [[ -n "${TF_STATE_BUCKET:-}" ]] && have gcloud && [[ "${SKIP_REMOTE:-0}" != "1" ]]; then
    if gcloud storage ls "gs://${TF_STATE_BUCKET}" >/dev/null 2>&1; then
      ok "terraform state bucket gs://${TF_STATE_BUCKET} is readable"
    else
      bad "cannot read gs://${TF_STATE_BUCKET} — wrong bucket, wrong project, or no access"
    fi
  fi

  # Runtime secrets live in Secret Manager, generated by terraform. A local
  # server/.env is a development convenience and must never be the source.
  if [[ -f server/.env ]]; then
    ok "server/.env exists (development only — production reads Secret Manager)"
  else
    ok "no server/.env (production secrets come from Secret Manager)"
  fi

  # MUT-324 (D11): web first. The server asks people to accept CURRENT_TERMS, so the public
  # site must already list that exact text. Checked here, before the version bump and push,
  # so a refusal leaves nothing behind (review fix 3). The script prints what is wrong.
  # SKIP_REMOTE doesn't skip it: it reads the public site, not origin or GCP (review pass 2).
  head_ "Terms of service"
  if [[ "${SKIP_TERMS_CHECK:-0}" == "1" ]]; then
    warn "terms not checked ${DIM}(SKIP_TERMS_CHECK=1)${NC}"
  elif TERMS_OUT="$(MUTABA3A_ENVIRONMENT="$ENVIRONMENT" npm --prefix server run --silent terms:check-live 2>&1)"; then
    ok "${TERMS_OUT#\[terms\] }"
  else
    bad "${TERMS_OUT#\[terms\] }"
    hint "if the version isn't listed yet: make release web, wait for Netlify, then release the server"
  fi

  # MUT-487 (ADR-232, AM5): which stack this release acts on, before anything is built or applied. deploy.sh
  # refuses any project but config/gcp.json's, the forwarder unless LEGACY_STACK=1 and the previous project unless
  # PREVIOUS_STACK=1 (lib/release-guard.sh).
  head_ "Project"
  printf '  stack: project=%s bucket=%s LEGACY_STACK=%s PREVIOUS_STACK=%s tfvars=%s\n' "${GCP_PROJECT_ID:-unset}" "${TF_STATE_BUCKET:-unset}" "${LEGACY_STACK:-0}" "${PREVIOUS_STACK:-0}" "$TFVARS"
  # shellcheck disable=SC2329,SC2034,SC1091 # die/warn/SERVER_DIR are read by the sourced guard
  if [[ -n "${GCP_PROJECT_ID:-}" ]] && GUARD_OUT="$( (die() { echo "$*"; exit 1; }; warn() { echo "$*"; }; SERVER_DIR=server; source server/scripts/lib/release-guard.sh && guard_project_release "$GCP_PROJECT_ID") 2>&1)"; then
    ok "GCP_PROJECT_ID=${GCP_PROJECT_ID} is allowed${GUARD_OUT:+ ${DIM}(${GUARD_OUT})${NC}}"
  else
    bad "${GUARD_OUT:-GCP_PROJECT_ID is not set}"
    hint "config/gcp.json names the project; the forwarder only with LEGACY_STACK=1, the previous project only with PREVIOUS_STACK=1 (server/DEPLOYMENT.md §6d, §6i)"
  fi
  # MUT-523: each project's own region (config/gcp.json), in GCP_REGION and in the tfvars, as deploy.sh checks it.
  if [[ -z "${GCP_REGION:-}" && -n "${GCP_PROJECT_ID:-}" ]]; then
    GCP_REGION="$( (source server/scripts/lib/legacy-stack.sh && gcp_region_of config/gcp.json "$ENVIRONMENT" "$GCP_PROJECT_ID") 2>/dev/null || true)"
  fi
  # shellcheck disable=SC2329,SC2034,SC1091 # die/warn/SERVER_DIR are read by the sourced guard
  if [[ -n "${GCP_PROJECT_ID:-}" ]] && GUARD_OUT="$( (die() { echo "$*"; exit 1; }; warn() { echo "$*"; }; SERVER_DIR=server; source server/scripts/lib/release-guard.sh && guard_region_release "$GCP_PROJECT_ID" "${GCP_REGION:-}" "$TFVARS") 2>&1)"; then
    ok "region ${GCP_REGION} for ${GCP_PROJECT_ID}, in GCP_REGION and $TFVARS"
  else
    bad "${GUARD_OUT:-GCP_PROJECT_ID is not set, so the region is unknown}"
    hint "config/gcp.json names each project's region (its own and each legacy entry's); the tfvars must set the same region (MUT-523)"
  fi

  # MUT-523: who this release acts as. deploy.env's GCP_ACCOUNT / GCP_ADC_FILE, for this checkout's runs only.
  head_ "Identity"
  # shellcheck disable=SC1091
  if ID_OUT="$( (die() { echo "$*"; exit 1; }; source server/scripts/lib/gcp-identity.sh && use_gcp_identity && gcp_identity_summary) 2>&1)"; then
    ok "acting as ${ID_OUT}"
    if [[ -n "${GCP_ACCOUNT:-}" && "${SKIP_REMOTE:-0}" != "1" ]] && have gcloud; then
      # shellcheck disable=SC1091
      if ID_PROBLEM="$( (die() { echo "$*"; exit 1; }; source server/scripts/lib/gcp-identity.sh && use_gcp_identity && gcp_identity_problems) 2>&1)"; then
        ok "the credentials file signs in as ${GCP_ACCOUNT}"
      else
        bad "${ID_PROBLEM}"
        hint "make it again: server/DEPLOYMENT.md §6d C0 (application-default login into a temporary CLOUDSDK_CONFIG)"
      fi
    fi
  else
    bad "${ID_OUT}"
    hint "deploy.env: set GCP_ACCOUNT and GCP_ADC_FILE together, and make the file (server/DEPLOYMENT.md §6d C0)"
  fi

  head_ "Ingress release guard"
  if [[ "${SKIP_INGRESS_GUARD:-0}" == "1" ]]; then
    warn "skipped (SKIP_INGRESS_GUARD=1): this release may reopen a service a restore or a project move holds closed"
  else
    ok "on ${DIM}(a release never reopens a closed service; SKIP_INGRESS_GUARD=1 skips it)${NC}"
  fi

  # MUT-360: deploy.sh refuses a release that would switch Stripe off (this checkout's production.tfvars
  # without stripe_enabled = true while production runs it). On by default (lib/release-guard.sh).
  head_ "Stripe release guard"
  if [[ "${SKIP_STRIPE_GUARD:-0}" == "1" ]]; then
    warn "skipped (SKIP_STRIPE_GUARD=1): this release may switch Stripe off"
  else
    ok "on ${DIM}(SKIP_STRIPE_GUARD=1 skips it, only to switch Stripe off on purpose)${NC}"
  fi

  # MUT-359 (D21, D22): when this checkout sends mail, its domain must publish Resend's records (DNS only, no key).
  # The Resend API check (tracking off, eu-west-1, verified) runs too when RESEND_CHECK_API_KEY is in the
  # environment or the Keychain (release-kit / barmajiyat/RESEND_CHECK_API_KEY); without it, a warning says so.
  head_ "Mail"
  MAILER_SETTING="noop"
  if [[ -f "$TFVARS" ]] && grep -Eq '^[[:space:]]*mailer[[:space:]]*=[[:space:]]*"resend"' "$TFVARS"; then MAILER_SETTING="resend"; fi
  if [[ "$MAILER_SETTING" != "resend" ]]; then
    ok "mailer is noop in $TFVARS: no mail is sent ${DIM}(the mail release guard refuses this if production already sends)${NC}"
  elif [[ "${SKIP_EMAIL_CHECK:-0}" == "1" ]]; then
    warn "mail domain not checked ${DIM}(SKIP_EMAIL_CHECK=1)${NC}"
  else
    CHECK_KEY="${RESEND_CHECK_API_KEY:-$(security find-generic-password -s release-kit -a barmajiyat/RESEND_CHECK_API_KEY -w 2>/dev/null || true)}"
    if [[ -n "$CHECK_KEY" ]]; then
      EMAIL_ARGS=(-- --api)
    else
      EMAIL_ARGS=()
      warn "Resend API check skipped: no RESEND_CHECK_API_KEY ${DIM}(tracking and region are checked by npm --prefix server run email:check -- --api)${NC}"
    fi
    if EMAIL_OUT="$(MUTABA3A_ENVIRONMENT="$ENVIRONMENT" RESEND_CHECK_API_KEY="$CHECK_KEY" npm --prefix server run --silent email:check "${EMAIL_ARGS[@]+"${EMAIL_ARGS[@]}"}" 2>&1)"; then
      ok "${EMAIL_OUT#\[email\] }"
    else
      bad "mail domain: ${EMAIL_OUT//\[email\] /}"
      hint "server/DEPLOYMENT.md §6f: Resend's DNS records live in server/infrastructure/frontdoor (resend_dkim_value)"
    fi
    unset CHECK_KEY
  fi
  # MUT-368 (D6): with mail on, the portal's /signup and /recover need the production Turnstile site key, checked
  # here (before bump-version) as well as by deploy.sh, so a missing key never leaves a pushed release commit behind.
  if [[ "$MAILER_SETTING" == "resend" ]]; then
    if [[ -z "${MUTABA3A_TURNSTILE_SITE_KEY:-}" || "${MUTABA3A_TURNSTILE_SITE_KEY}" =~ ^[123]x ]]; then
      bad "MUTABA3A_TURNSTILE_SITE_KEY is ${MUTABA3A_TURNSTILE_SITE_KEY:-unset}${MUTABA3A_TURNSTILE_SITE_KEY:+ (a Cloudflare test key)}: with mail on, the portal needs the production widget's site key"
      hint "put it in deploy.env (server/DEPLOYMENT.md §6f \"Signup and recovery\")"
    else
      ok "Turnstile site key set for the portal build"
    fi
  fi
  if [[ "${SKIP_MAILER_GUARD:-0}" == "1" ]]; then
    warn "mail release guard skipped (SKIP_MAILER_GUARD=1): this release may switch mail off"
  else
    ok "mail release guard on ${DIM}(SKIP_MAILER_GUARD=1 skips it, only to switch mail off on purpose)${NC}"
  fi
fi

# ---------------------------------------------------------------------------
head_ "Result"
if [[ "$FAILS" -gt 0 ]]; then
  printf '  %s%d check(s) failed%s, %d warning(s). Nothing was deployed.\n\n' "$RED" "$FAILS" "$NC" "$WARNS"
  exit 1
fi
printf '  %sready to release%s (%d warning(s))\n\n' "$GREEN" "$NC" "$WARNS"
exit 0
