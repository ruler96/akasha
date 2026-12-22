#!/usr/bin/env bash
repository_root="$(cd "$(dirname "$0")/.." && pwd)"
git -C "$repository_root" rev-parse --git-dir >/dev/null 2>&1 || exit 0
git -C "$repository_root" config core.hooksPath .githooks
