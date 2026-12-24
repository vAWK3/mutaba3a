#!/usr/bin/env bash
# MUT-542 rehearsal: rehearse.sh against the fake with every fault and every undocumented behaviour answered the other
# way. Each line says what the run must end with; the clean-up must leave no service in every case.
#   fault-runs.sh <out dir>
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT="${1:?out dir}"
mkdir -p "${OUT}"
OUT="$(cd "${OUT}" && pwd)"
PORT="${FAKE_PORT:-8765}"
summary="${OUT}/summary.md"
echo "| run | expected | exit | checks failed | clean | verdict |" >"${summary}"
echo "| --- | --- | --- | --- | --- | --- |" >>"${summary}"

no_service() { ! curl -s "http://127.0.0.1:${PORT}/v2/projects/rehearsal-local/locations/europe-west1/services/rehearsal" | grep -q '"name"'; }
fake_running() { curl -s "http://127.0.0.1:${PORT}/__fake/state" >/dev/null 2>&1; }

# one <name> <expected exit: 0|1> <expected failed check (regex, or - for none)> <rehearse.sh args…>
one() {
  local name="$1" want_exit="$2" want_fail="$3"; shift 3
  local dir="${OUT}/${name}" rc failed clean verdict=ok
  "${HERE}/rehearse.sh" --target fake --run-dir "${dir}" "$@" >"${dir}.log" 2>&1
  rc=$?
  # The failed checks, and the reason the run stopped (a step that stops on purpose records it there).
  failed="$( (grep -o 'FAIL .*' "${dir}.log" | sed 's/^FAIL //'; grep -o '^clean-up (exit [0-9]*: .*)' "${dir}.log" | sed -E 's/^clean-up \(exit [0-9]+: //; s/\)$//') | grep -v '^$' | paste -sd ';' -)"
  if grep -q 'PASS terraform destroy leaves no service' "${dir}.log"; then clean=yes; else clean=no; fi
  [[ "${rc}" == "${want_exit}" ]] || verdict=WRONG
  if [[ "${want_fail}" == - ]]; then [[ -z "${failed}" ]] || verdict=WRONG; else grep -Eq "${want_fail}" <<<"${failed}" || verdict=WRONG; fi
  [[ "${clean}" == yes ]] || verdict=WRONG
  fake_running && verdict="${verdict} (fake left running)"
  echo "| ${name} | exit ${want_exit}, ${want_fail} | ${rc} | ${failed:-none} | ${clean} | ${verdict} |" >>"${summary}"
  echo "${name}: ${verdict} (exit ${rc}; failed: ${failed:-none})"
}

# The documentation's answer (the default fake), and each undocumented behaviour answered both ways.
one baseline 0 -
one op-polls-3 0 - --fake-mode op_polls=3
one tag-status-empty 0 - --fake-mode tag_status_revision=empty
one traffic-only-makes-a-revision 1 'no new revision' --fake-mode traffic_only_revision=yes
one latest-zero-tag-rejected 1 'the first apply|R1 still serves|rc apply' --fake-mode latest_zero_tag=reject
one update-traffic-changes-template 1 'rollback_traffic_only accepts' --fake-mode v1_template_drift=yes
# Faults.
one fault-rc-apply 1 'rc apply' --fault rc-apply
one fault-smoke 1 'the rc URL answers' --fault smoke
one fault-switch-apply 1 'switch apply' --fault switch-apply
one fault-update-traffic 1 'update-traffic' --fault update-traffic
one fault-iam-org-policy 1 'the first apply' --fault iam

# Stop and resume.
d="${OUT}/stop-resume"
"${HERE}/rehearse.sh" --target fake --run-dir "${d}" --stop-after 5 >"${d}.1.log" 2>&1
held=$(no_service && echo no || echo yes)
"${HERE}/rehearse.sh" --target fake --run-dir "${d}" >"${d}.again.log" 2>&1; refused=$?
"${HERE}/rehearse.sh" --target fake --run-dir "${d}" --resume >"${d}.2.log" 2>&1; rc=$?
v=ok; [[ "${held}" == yes && "${refused}" == 2 && "${rc}" == 0 ]] && grep -q 'step 4: done before (resume)' "${d}.2.log" && grep -q 'PASS terraform destroy leaves no service' "${d}.2.log" || v=WRONG
echo "| stop after 5, rerun without --resume, then --resume | held, refused (2), resumed to the end | ${rc} | $(grep -c ' FAIL ' "${d}.2.log") | $(no_service && echo yes || echo no) | ${v} |" >>"${summary}"
echo "stop-resume: ${v}"

# A second run while the first holds the service: it must fail on its own and never remove the first one's service.
d1="${OUT}/second-run-first" d2="${OUT}/second-run-second"
"${HERE}/rehearse.sh" --target fake --run-dir "${d1}" --stop-after 4 >"${d1}.log" 2>&1
"${HERE}/rehearse.sh" --target fake --run-dir "${d2}" >"${d2}.log" 2>&1; rc2=$?
kept=$(no_service && echo no || echo yes)
"${HERE}/rehearse.sh" --target fake --run-dir "${d1}" --resume >"${d1}.resume.log" 2>&1; rc1=$?
v=ok; [[ "${rc2}" != 0 && "${kept}" == yes && "${rc1}" == 0 ]] && no_service || v=WRONG
echo "| a second run while the first holds the service | the second fails, the first's service kept, the first resumes and cleans | second ${rc2}, first ${rc1} | $(grep -o 'FAIL .*' "${d2}.log" | paste -sd ';' -) | $(no_service && echo yes || echo no) | ${v} |" >>"${summary}"
echo "second-run: ${v}"

# Killed in the middle: SIGTERM runs the clean-up itself; after SIGKILL, --cleanup does.
for sig in TERM KILL; do
  d="${OUT}/kill-${sig}"
  "${HERE}/rehearse.sh" --target fake --run-dir "${d}" >"${d}.log" 2>&1 &
  pid=$!
  for _ in $(seq 1 600); do grep -q '^step 6' "${d}.log" 2>/dev/null && break; sleep 0.2; done
  sleep 1
  pkill -"${sig}" -P "${pid}" 2>/dev/null; kill -"${sig}" "${pid}" 2>/dev/null
  wait "${pid}" 2>/dev/null
  if [[ "${sig}" == KILL ]]; then
    [[ -f "${d}/fake.pid" ]] && kill "$(cat "${d}/fake.pid")" 2>/dev/null
    "${HERE}/rehearse.sh" --cleanup --target fake --run-dir "${d}" >"${d}.cleanup.log" 2>&1
  fi
  v=ok; no_service && ! fake_running || v=WRONG
  echo "| killed (${sig}) during step 6 | no service left$([[ ${sig} == KILL ]] && echo ' after --cleanup') | - | - | $(no_service && echo yes || echo no) | ${v} |" >>"${summary}"
  echo "kill-${sig}: ${v}"
done
cat "${summary}"
