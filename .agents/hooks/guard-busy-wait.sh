#!/usr/bin/env bash
source "$(dirname "$0")/touched-files.sh"
readonly DEV_ZERO_PATTERN='/dev/zero'
readonly LOOP_PATTERN='(^|[;&|(]|[[:space:]])(while|until)[[:space:]][^;&|]*[;[:space:]]+do([[:space:]]|$)'
readonly BLOCKING_WAIT_PATTERN='--watch|(^|[;&|(]|[[:space:]])(wait|inotifywait|fswatch)([[:space:];&|)]|$)|tail[[:space:]]+-[[:alpha:]]*f'
readonly PIPED_READ_LOOP_PATTERN='\|[[:space:]]*while[[:space:]]+(IFS=[^[:space:]]*[[:space:]]+)?read[^;]*;[[:space:]]*do[[:space:]][^;]*;[[:space:]]*done'
readonly REDIRECTED_READ_LOOP_PATTERN='while[[:space:]]+(IFS=[^[:space:]]*[[:space:]]+)?read[^;]*;[[:space:]]*do[[:space:]][^;]*;[[:space:]]*done[[:space:]]*<[[:space:]]*[^[:space:];&|<>]+'
readonly BLOCKED_MESSAGE="Blocked: a busy-wait burns the CPU and froze the machine before. Wait with a blocking command instead: gh pr checks --watch, gh run watch, or run_in_background and wait for its completion notice. Never read from /dev/zero."

command=$(jq -r '.tool_input.command // ""' <<<"$hook_input")

without_read_loops() {
  local remaining=$1
  while [[ "$remaining" =~ $PIPED_READ_LOOP_PATTERN || "$remaining" =~ $REDIRECTED_READ_LOOP_PATTERN ]]; do
    remaining=${remaining/"${BASH_REMATCH[0]}"/ }
  done
  printf '%s' "$remaining"
}

is_polling_loop() {
  local remaining
  remaining=$(without_read_loops "$command")
  [[ "$remaining" =~ $LOOP_PATTERN ]] && ! [[ "$remaining" =~ $BLOCKING_WAIT_PATTERN ]]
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
