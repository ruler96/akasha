#!/usr/bin/env bash
source "$(dirname "$0")/touched-files.sh"
readonly DEV_ZERO_PATTERN='<[[:space:]]*/dev/zero'
readonly LOOP_PATTERN='(^|[;&|(]|[[:space:]])(while|until)[[:space:]][^;&|]*[;[:space:]]+do([[:space:]]|$)'
readonly BLOCKING_WAIT_PATTERN='--watch|(^|[;&|(]|[[:space:]])(wait|inotifywait|fswatch)([[:space:];&|)]|$)|tail[[:space:]]+-[[:alpha:]]*f'
readonly BLOCKED_MESSAGE="Blocked: a busy-wait burns the CPU and froze the machine before. Wait with a blocking command instead: gh pr checks --watch, gh run watch, or run_in_background and wait for its completion notice. Never read from /dev/zero."

command=$(jq -r '.tool_input.command // ""' <<<"$hook_input")

is_polling_loop() {
  [[ "$command" =~ $LOOP_PATTERN ]] && ! [[ "$command" =~ $BLOCKING_WAIT_PATTERN ]]
}

if [[ "$command" =~ $DEV_ZERO_PATTERN ]]; then
  echo "$BLOCKED_MESSAGE" >&2
  exit 2
fi
if is_polling_loop; then
  echo "$BLOCKED_MESSAGE" >&2
  exit 2
fi
exit 0
