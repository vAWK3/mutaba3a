#!/usr/bin/env bash
# MTB3A API: the config commits of the me-west1 move (MUT-1212, ADR-433, server/DEPLOYMENT.md §6i). Each stage
# rewrites config/gcp.json (and, at c3 and rollback, config/hosts.json's front-door upstream) to exactly the shape the
# runbook's table names, and refuses a file that isn't at the stage before. Prints the result; --write saves it.
# Nothing else: the commit goes through the merge lock and `mac-main push` like any merge, and only Basel runs it.
#
#   scripts/move-config.sh c0                         project → mtb3a-production-il (me-west1), cutover pending,
#                                                      legacy: forwarder malafat-production, previous mtb3a-production
#   scripts/move-config.sh c3 --upstream <run.app>    cutover done; hosts.json legacy.portalUpstream → the Tel Aviv
#                                                      service (the frontdoor apply then moves app.<apex>)
#   scripts/move-config.sh rollback --upstream <run.app>
#                                                      after a rollback: mtb3a-production is the project again,
#                                                      mtb3a-production-il the previous one; the upstream back
#   scripts/move-config.sh cleanup                    MUT-1214: the previous entry dropped
#
# GCP_CONFIG / HOSTS_CONFIG point at other files (tests). Bash 3.2 compatible.
set -euo pipefail

SERVER_DIR="$(cd "$(dirname "$0")/.." && pwd)"
GCP_CONFIG="${GCP_CONFIG:-${SERVER_DIR}/../config/gcp.json}"
HOSTS_CONFIG="${HOSTS_CONFIG:-${SERVER_DIR}/../config/hosts.json}"

die() { printf '\033[0;31m[move-config] %s\033[0m\n' "$*" >&2; exit 1; }

STAGE="${1:-}"
[[ $# -gt 0 ]] && shift
UPSTREAM=""
WRITE=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --upstream) UPSTREAM="${2:-}"; shift 2 ;;
    --write) WRITE=1; shift ;;
    *) die "unknown option: $1" ;;
  esac
done
case "${STAGE}" in
  c0|c3|rollback|cleanup) ;;
  *) die "usage: scripts/move-config.sh c0 | c3 --upstream <https://…a.run.app> | rollback --upstream <https://…a.run.app> | cleanup [--write]" ;;
esac
[[ -f "${GCP_CONFIG}" ]] || die "missing ${GCP_CONFIG}"
[[ -f "${HOSTS_CONFIG}" ]] || die "missing ${HOSTS_CONFIG}"

node - "${STAGE}" "${UPSTREAM}" "${WRITE}" "${GCP_CONFIG}" "${HOSTS_CONFIG}" <<'NODE'
const fs = require('fs');
const [stage, upstream, write, gcpFile, hostsFile] = process.argv.slice(2);
const OLD = { project: 'mtb3a-production', region: 'europe-west1' };
const IL = { project: 'mtb3a-production-il', region: 'me-west1' };
const FORWARDER = { project: 'malafat-production', region: 'me-west1', role: 'forwarder' };
const fail = (m) => { process.stderr.write(`[move-config] ${m}\n`); process.exit(1); };

const gcp = JSON.parse(fs.readFileSync(gcpFile, 'utf8'));
const hosts = JSON.parse(fs.readFileSync(hostsFile, 'utf8'));
const p = gcp.production || fail(`${gcpFile} has no production entry`);
const legacy = Array.isArray(p.legacy) ? p.legacy : [];
const role = (r) => legacy.find((e) => e && e.role === r);
const is = (want) => p.project === want.project && p.region === want.region;
const runApp = /^https:\/\/[a-z0-9-]+\.a\.run\.app$/;
let hostsChanged = false;

const upstreamTo = (url, why) => {
  if (!runApp.test(url || '')) fail(`${stage} needs --upstream <https://<service>-<hash>-<region>.a.run.app>, ${why}`);
  const l = (hosts.production && hosts.production.legacy) || fail(`${hostsFile} has no production.legacy`);
  if (l.portalUpstream !== url) { l.portalUpstream = url; hostsChanged = true; }
};

if (stage === 'c0') {
  if (!is(OLD) || p.cutover === 'pending') fail(`c0 starts from ${OLD.project} (${OLD.region}) with the cutover done; ${gcpFile} names ${p.project} (${p.cutover || 'no cutover'})`);
  if (!role('forwarder')) fail(`c0 keeps the forwarder entry (${FORWARDER.project}); ${gcpFile} has none`);
  gcp.production = { ...p, project: IL.project, region: IL.region, cutover: 'pending', legacy: [role('forwarder'), { ...OLD, role: 'previous' }] };
} else if (stage === 'c3') {
  if (!is(IL) || p.cutover !== 'pending' || !(role('previous') || {}).project) fail(`c3 follows c0: ${IL.project} with the cutover pending and a previous entry; ${gcpFile} names ${p.project} (${p.cutover || 'no cutover'})`);
  upstreamTo(upstream, `the Tel Aviv service's URL (project-move.sh open prints it)`);
  gcp.production = { ...p, cutover: 'done' };
} else if (stage === 'rollback') {
  if (!is(IL) || !(role('previous') || {}).project) fail(`rollback undoes c0/c3: ${IL.project} with a previous entry; ${gcpFile} names ${p.project}`);
  upstreamTo(upstream, `the europe-west1 service's URL again`);
  gcp.production = { ...p, project: OLD.project, region: OLD.region, cutover: 'done', legacy: legacy.map((e) => (e.role === 'previous' ? { ...IL, role: 'previous' } : e)) };
} else if (stage === 'cleanup') {
  if (p.cutover !== 'done' || !role('previous')) fail(`cleanup (MUT-1214) drops the previous entry after the cutover; ${gcpFile} has ${role('previous') ? 'the cutover ' + p.cutover : 'none'}`);
  gcp.production = { ...p, legacy: legacy.filter((e) => e.role !== 'previous') };
}

// Two-space JSON, each legacy entry on one line, as the file is written by hand.
const show = (o) => JSON.stringify(o, null, 2).replace(/\{\n\s+("project": [^{}]*?)\n\s+\}/g, (_, body) => `{ ${body.replace(/,\n\s+/g, ', ')} }`) + '\n';
const out = [[gcpFile, show(gcp)]];
if (hostsChanged) out.push([hostsFile, show(hosts)]);
for (const [file, text] of out) {
  if (write === '1') fs.writeFileSync(file, text);
  process.stdout.write(`${write === '1' ? 'wrote' : 'would write'} ${file}:\n${text}`);
}
if (write !== '1') process.stdout.write('Nothing written: add --write, then commit through the merge lock (DEPLOYMENT.md §6i).\n');
NODE
