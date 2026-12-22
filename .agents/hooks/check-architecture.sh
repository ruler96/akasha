#!/usr/bin/env bash
repository_root="$(git rev-parse --show-toplevel)" || exit 2
cd "$repository_root" || exit 1
readonly ARCHITECTURE_PATH_PATTERN='^(libs|apps|tools|docs/adr)/|^(package\.json|pnpm-lock\.yaml)$'
readonly GREEN_STATE_FILE="$(git rev-parse --git-path harness-architecture-green)"

architecture_paths() {
  { git -c core.quotePath=false diff --name-only HEAD; git -c core.quotePath=false ls-files --others --exclude-standard; } | sort -u | grep -E "$ARCHITECTURE_PATH_PATTERN"
}

changed_paths=$(architecture_paths)
if [[ -z "$changed_paths" ]]; then
  exit 0
fi

state=$({ git rev-parse HEAD; printf '%s\n' "$changed_paths" | while IFS= read -r path; do
  [[ -f "$path" ]] && shasum -a 256 "$path"
  echo "$path"
done; } | shasum -a 256 | cut -d' ' -f1)

if [[ -f "$GREEN_STATE_FILE" ]] && [[ "$(cat "$GREEN_STATE_FILE")" == "$state" ]]; then
  exit 0
fi

if ! architecture_output=$(pnpm --filter @akasha/architecture test 2>&1); then
  echo "$architecture_output" | tail -n 40 >&2
  echo "Blocked: the architecture gate failed. Fix the import direction or the forbidden API." >&2
  exit 2
fi
echo "$state" > "$GREEN_STATE_FILE"
exit 0
