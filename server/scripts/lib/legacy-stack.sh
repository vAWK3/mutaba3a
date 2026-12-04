# shellcheck shell=bash
# MUT-487 (ADR-232): until the cutover, every server release acts on MTB3A's old project on its own, so nobody has to
# remember the flag between merging the move and running it. config/gcp.json's `<environment>.cutover` is "pending"
# until the move's C3 step sets it to "done"; then releases go to `project` and the old projects are acted on only
# with their own flag.
# MUT-1119 (ADR-433): `legacy` is a list of the other projects MTB3A still runs, each `{project, region, role}`:
#   * role "forwarder": the old run.app forwarder (malafat-production until MUT-521). LEGACY_STACK=1, legacy.tfvars.
#   * role "previous":  the project production moved out of, the rollback source of the move (mtb3a-production,
#                        europe-west1, during the me-west1 move, MUT-1212, until MUT-1214). PREVIOUS_STACK=1, previous.tfvars.
# At most one entry per role, and no project twice (gcp_stacks refuses either). A config that still has the MUT-487 keys `legacyProject`/`legacyRegion` reads as one
# "forwarder" entry. While the cutover is pending the move's source is the default: the "previous" entry when there is
# one, else the "forwarder" (MUT-487's shape). An explicit LEGACY_STACK or PREVIOUS_STACK turns that default off.
# Sourced by scripts/deploy.sh, scripts/legacy-tfvars.sh (the Makefile's), scripts/project-move.sh,
# scripts/restore-drill.sh, lib/release-guard.sh and ../../scripts/preflight.sh; the Makefile calls gcp_region_of and
# cutover_source_role too. Tested by src/scripts/__tests__/legacy-stack.test.ts. The caller defines die and info.
# Needs node.

# gcp_stacks <gcp.json> <environment>: one line per project config/gcp.json names, "<role> <project> <region>" (region
# "-" when absent): "live" for `project`, then each `legacy` entry. Fails (non-zero) on a file it can't parse, so a
# guard can refuse; prints nothing for a missing file or environment.
gcp_stacks() {
  [[ -f "$1" ]] || return 0
  node -e '
    try {
      const c = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))[process.argv[2]] || {};
      const legacy = Array.isArray(c.legacy) ? c.legacy
        : c.legacyProject ? [{ project: c.legacyProject, region: c.legacyRegion, role: "forwarder" }] : [];
      const word = (v) => (typeof v === "string" && /^[A-Za-z0-9._-]+$/.test(v) ? v : "-");
      const rows = [];
      if (c.project) rows.push(["live", word(c.project), word(c.region)]);
      for (const e of legacy) {
        if (!e || !["forwarder", "previous"].includes(e.role) || !e.project) continue;
        if (rows.some((r) => r[0] === e.role)) throw new Error(`two legacy entries with role ${e.role}`);
        if (rows.some((r) => r[1] === word(e.project))) throw new Error(`${e.project} is named twice`);
        rows.push([e.role, word(e.project), word(e.region)]);
      }
      process.stdout.write(rows.map((r) => r.join(" ") + "\n").join(""));
    } catch (e) { process.stderr.write(e.message); process.exit(1); }' "$1" "$2"
}

# gcp_config_value <gcp.json> <environment> <key>: one string from config/gcp.json, empty when absent.
gcp_config_value() {
  [[ -f "$1" ]] || return 0
  node -e '
    const c = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))[process.argv[2]] || {};
    const v = c[process.argv[3]];
    process.stdout.write(typeof v === "string" || typeof v === "number" ? String(v) : "");' "$1" "$2" "$3" 2>/dev/null || true
}

# gcp_role_of <gcp.json> <environment> <project>: "live", "forwarder" or "previous"; empty for a project the config
# doesn't name.
gcp_role_of() {
  [[ -n "$3" ]] || return 0
  (gcp_stacks "$1" "$2" 2>/dev/null || true) | awk -v p="$3" '$2 == p { printf "%s", $1; exit }'
}

# gcp_legacy_of <gcp.json> <environment> <role>: the project with that role ("live" for `project`), empty when none.
gcp_legacy_of() {
  (gcp_stacks "$1" "$2" 2>/dev/null || true) | awk -v r="$3" '$1 == r { printf "%s", $2; exit }'
}

# gcp_region_of <gcp.json> <environment> <project>: that project's region (MUT-523), whichever role it has; empty for
# any other project, or when the config names none.
gcp_region_of() {
  [[ -n "$3" ]] || return 0
  (gcp_stacks "$1" "$2" 2>/dev/null || true) | awk -v p="$3" '$2 == p && $3 != "-" { printf "%s", $3; exit }'
}

# cutover_pending <gcp.json> <environment>: true while the move hasn't happened yet.
cutover_pending() {
  [[ "$(gcp_config_value "$1" "$2" cutover)" == "pending" ]]
}

# cutover_source_role <gcp.json> <environment>: the role of the project a pending move leaves: "previous" when the
# config names one, else "forwarder" (MUT-487), else nothing.
cutover_source_role() {
  if [[ -n "$(gcp_legacy_of "$1" "$2" previous)" ]]; then echo previous
  elif [[ -n "$(gcp_legacy_of "$1" "$2" forwarder)" ]]; then echo forwarder
  fi
}

# default_legacy_stack / default_previous_stack <gcp.json> <environment>: 1 while the cutover is pending and the move
# leaves that role's project, else 0.
default_legacy_stack() {
  if cutover_pending "$1" "$2" && [[ "$(cutover_source_role "$1" "$2")" == forwarder ]]; then echo 1; else echo 0; fi
}
default_previous_stack() {
  if cutover_pending "$1" "$2" && [[ "$(cutover_source_role "$1" "$2")" == previous ]]; then echo 1; else echo 0; fi
}

# resolve_stack_flags <gcp.json> <environment>: sets LEGACY_STACK and PREVIOUS_STACK (0 or 1). Neither given: the
# pending cutover's defaults. Either given: the other is 0, so naming one stack never also picks another.
resolve_stack_flags() {
  if [[ -z "${LEGACY_STACK:-}" && -z "${PREVIOUS_STACK:-}" ]]; then
    LEGACY_STACK="$(default_legacy_stack "$1" "$2")"
    PREVIOUS_STACK="$(default_previous_stack "$1" "$2")"
  fi
  LEGACY_STACK="${LEGACY_STACK:-0}"
  PREVIOUS_STACK="${PREVIOUS_STACK:-0}"
}

# stack_tfvars <role> <environment>: the git-ignored tfvars a role's stack is applied with.
stack_tfvars() {
  case "$1" in
    forwarder) printf 'legacy.tfvars' ;;
    previous) printf 'previous.tfvars' ;;
    *) printf '%s.tfvars' "$2" ;;
  esac
}

# ensure_stack_tfvars <terraform dir> <environment> <gcp.json> <forwarder|previous>: makes that role's tfvars
# (git-ignored; legacy.tfvars or previous.tfvars) from <environment>.tfvars the first time, and only while
# <environment>.tfvars still names that role's project, which is what the move's C1 does by hand before pointing
# <environment>.tfvars at the new project. After that a missing file can't be guessed, so it stops. An existing file
# is never touched. The forwarder's gets legacy_stack = true (MUT-487 AM5); the previous project's is copied with
# previous_stack = true (MUT-1212: it still serves the API until the cutover; that only adds the forwarder's account). MUT-523: Terraform's `region` has no default, so a copy whose source set
# none gets config/gcp.json's region for that project.
ensure_stack_tfvars() {
  local tf_dir="$1" env="$2" config="$3" role="$4" file project old region
  file="$(stack_tfvars "${role}" "${env}")"
  local target="${tf_dir}/${file}" source="${tf_dir}/${env}.tfvars"
  [[ -f "${target}" ]] && return 0
  [[ -f "${source}" ]] || die "${target} is missing and so is ${source}; make ${file} by hand (DEPLOYMENT.md §6d C1, §6i C1)"
  project="$(sed -n 's/^project_id[[:space:]]*=[[:space:]]*"\([^"]*\)".*/\1/p' "${source}" | head -1)"
  old="$(gcp_legacy_of "${config}" "${env}" "${role}")"
  [[ -n "${old}" && "${project}" == "${old}" ]] \
    || die "${target} is missing and ${source} names ${project:-no project}, not the ${role} project ${old:-(none in ${config})}; make ${file} by hand (DEPLOYMENT.md §6d C1, §6i C1)"
  (
    umask 077
    {
      printf '# MUT-487/MUT-1119: made from %s.tfvars by scripts/lib/legacy-stack.sh on %s: until the cutover,\n' "${env}" "$(date -u +%Y-%m-%d)"
      printf '# releases act on the %s project %s. Edit it as %s.example says from C1 on.\n' "${role}" "${old}" "${file}"
      if [[ "${role}" == forwarder ]]; then
        grep -v '^[[:space:]]*legacy_stack[[:space:]]*=' "${source}"
        printf '\nlegacy_stack = true\n'
      else
        # MUT-1212: still the full stack, plus the forwarder's account its forward step needs (previous_stack).
        grep -v '^[[:space:]]*previous_stack[[:space:]]*=' "${source}"
        printf '\nprevious_stack = true\n'
      fi
      if ! grep -q '^[[:space:]]*region[[:space:]]*=' "${source}"; then
        region="$(gcp_region_of "${config}" "${env}" "${old}")"
        if [[ -n "${region}" ]]; then printf 'region = "%s"\n' "${region}"; fi
      fi
    } >"${target}"
  )
  info "made ${target} from ${source}: releases act on ${old} until the cutover"
}

# ensure_legacy_tfvars <terraform dir> <environment> <gcp.json>: MUT-487's name for the forwarder's.
ensure_legacy_tfvars() { ensure_stack_tfvars "$1" "$2" "$3" forwarder; }
