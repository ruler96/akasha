#!/usr/bin/env bash
repository_root="$(cd "$(dirname "$0")/.." && pwd)"
git -C "$repository_root" rev-parse --git-dir >/dev/null 2>&1 || exit 0
if [[ -f "$repository_root/.githooks/pre-commit" ]]; then
  git -C "$repository_root" config core.hooksPath .githooks
fi
