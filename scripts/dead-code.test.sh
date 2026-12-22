#!/usr/bin/env bash
set -u
here="$(cd "$(dirname "$0")" && pwd)"
source_root="$(cd "$here/.." && pwd)"
fixture="$here/fixtures/dead-code"

output=$("$source_root/node_modules/.bin/knip" --directory "$fixture" 2>&1)
status=$?
if [[ $status -eq 0 ]] || [[ $output != *unusedHelper* ]]; then
  echo "dead-code: the gate did not report the planted unused export"
  echo "$output"
  exit 1
fi
echo "dead-code: the gate reports the planted unused export"
