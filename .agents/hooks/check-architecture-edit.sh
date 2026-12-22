#!/usr/bin/env bash
source "$(dirname "$0")/touched-files.sh"
repository_root="$(cd "$(dirname "$0")/../.." && pwd)"
readonly ARCHITECTURE_PATH_PATTERN='(^|/)(libs|apps)/|(^|/)tools/architecture/'

if ! touched_files | grep -qE "$ARCHITECTURE_PATH_PATTERN"; then
  exit 0
fi

if ! architecture_output=$(cd "$repository_root" && pnpm --filter @akasha/architecture test 2>&1); then
  echo "$architecture_output" | tail -n 40 >&2
  echo "Blocked: the architecture gate failed after this edit. Fix the import direction or the forbidden API." >&2
  exit 2
fi
exit 0
