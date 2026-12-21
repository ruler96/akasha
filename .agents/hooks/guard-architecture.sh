#!/usr/bin/env bash
hook_input=$(cat)
repository_root="$(cd "$(dirname "$0")/../.." && pwd)"
readonly COMMIT_PATTERN='(^|[;&|[:space:]])git([[:space:]]+[^[:space:];&|]+)*[[:space:]]+commit([[:space:]]|$)'

command=$(jq -r '.tool_input.command // ""' <<<"$hook_input")

if [[ ! "$command" =~ $COMMIT_PATTERN ]]; then
  exit 0
fi

architecture_output=$(cd "$repository_root" && pnpm --filter @akasha/architecture test 2>&1)
if [[ $? -ne 0 ]]; then
  echo "$architecture_output" | tail -n 40 >&2
  echo "Blocked: the architecture gate failed. Fix the import direction or the forbidden API before committing." >&2
  exit 2
fi
exit 0
