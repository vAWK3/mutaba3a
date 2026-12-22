#!/usr/bin/env bash
# MUT-2233: against a running API, /admin, /jobs and /openapi.json answer 404 to a request that proves it came through
# the front door, and /jobs still reaches its token check for a direct caller. Sends no valid token, so it triggers no job.
#   FRONT_DOOR_TOKEN=… scripts/check-edge-closed.sh https://api.example.test
set -euo pipefail
base="${1:?usage: check-edge-closed.sh <api base url>}"
: "${FRONT_DOOR_TOKEN:?set FRONT_DOOR_TOKEN}"
fail=0
status() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
for path in /admin/v1/organizations /jobs/v1/billing/monthly-summary-mail /openapi.json /ADMIN/v1/x //admin/v1/x; do
  got=$(status -X POST -H "x-mutaba3a-front-door: $FRONT_DOOR_TOKEN" "$base$path")
  if [ "$got" != "404" ]; then echo "FAIL $path through the front door: $got (want 404)"; fail=1; else echo "ok   $path closed ($got)"; fi
done
# The job path stays reachable for a direct caller (Cloud Scheduler): it reaches the token check and answers 401, never 404.
got=$(status -X POST -H "x-job-token: not-the-token" "$base/jobs/v1/billing/monthly-summary-mail")
if [ "$got" != "401" ]; then echo "FAIL /jobs for a direct caller: $got (want 401 from the token check)"; fail=1; else echo "ok   /jobs reaches the token check for a direct caller"; fi
exit $fail
