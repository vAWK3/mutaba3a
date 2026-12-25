#!/usr/bin/env bash
#
# Remembers the commit a release's lint, typecheck and tests last passed on, so a release that stopped later
# doesn't run them again for a change they can't see.
#
#   scripts/gates-passed.sh save web|server    after the gates pass: records HEAD
#   scripts/gates-passed.sh check web|server   exit 0 when nothing the gates read changed since; 1 = run them
#
# Only these changes keep a pass: docs/**/*.md, the target's own version bump and, for the server, migration files
# (the deploy rehearses those on a copy of the production database). Anything else, a dirty tree or a pass older
# than 12 hours runs the gates again. RERUN_GATES=1 always runs them.

set -euo pipefail
ACTION="${1:?usage: $0 save|check web|server}"; TARGET="${2:?usage: $0 save|check web|server}"
case "$TARGET" in
  web) MANIFEST='package'; ;;
  server) MANIFEST='server/package' ;;
  *) echo "usage: $0 save|check web|server" >&2; exit 2 ;;
esac
STAMP="$(git rev-parse --absolute-git-dir)/release-gates-${TARGET}"

if [[ "$ACTION" == save ]]; then
  [[ -z "$(git status --porcelain)" ]] || exit 0
  git rev-parse HEAD > "$STAMP"
  exit 0
fi

[[ "${RERUN_GATES:-}" != 1 && -f "$STAMP" && -z "$(git status --porcelain)" ]] || exit 1
[[ -n "$(find "$STAMP" -mmin -720)" ]] || exit 1
SHA="$(cat "$STAMP")"
git merge-base --is-ancestor "$SHA" HEAD 2>/dev/null || exit 1
while IFS= read -r file; do
  case "$file" in
    '') ;;
    docs/*.md) ;;
    server/prisma/migrations/*/migration.sql) [[ "$TARGET" == server ]] || exit 1 ;;
    "$MANIFEST.json" | "$MANIFEST-lock.json")
      # a version bump and nothing else
      if git diff -U0 "$SHA" HEAD -- "$file" | grep -E '^[-+]' | grep -vE '^(---|\+\+\+) ' | grep -qvE '^[-+] *"version": "[^"]+",?$'; then exit 1; fi ;;
    *) exit 1 ;;
  esac
done < <(git diff --name-only "$SHA" HEAD)
printf '✓ lint, typecheck and tests already passed on %s; nothing they read changed (RERUN_GATES=1 runs them)\n' "${SHA:0:9}"
