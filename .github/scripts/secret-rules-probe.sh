#!/usr/bin/env bash
set -euo pipefail

gitleaks_binary="${1:?usage: secret-rules-probe.sh <gitleaks binary>}"
repository_root="$(cd "$(dirname "$0")/../.." && pwd)"
probe_directory="$(mktemp -d)"
github_lookalike_suffix="zuuqcRO1Je0lCr4ktYmgNBLoGoPVGhPIaT35"
trap 'rm -rf "$probe_directory"' EXIT

scan() {
  "$gitleaks_binary" dir --no-banner --redact --exit-code 1 -c "$repository_root/.gitleaks.toml" "$probe_directory" >/dev/null 2>&1
}

printf 'token = "ghp_%s"\n' "$github_lookalike_suffix" > "$probe_directory/near-miss.txt"
if scan; then
  echo "secret rules: a fresh token was NOT reported" >&2
  exit 1
fi

rm "$probe_directory/near-miss.txt"
printf 'note = "nothing secret here"\n' > "$probe_directory/clean.txt"
if ! scan; then
  echo "secret rules: a clean file was reported, or gitleaks failed" >&2
  exit 1
fi
echo "secret rules: near miss reported, clean file silent"
