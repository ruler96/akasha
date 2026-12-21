#!/usr/bin/env bash
set -u
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
platform=${DOCTOR_UNAME:-$(uname -s)}
lookup_path=${DOCTOR_PATH:-$PATH}
home=${DOCTOR_HOME:-$HOME}
skipped=" ${DOCTOR_SKIP:-} "
nvmrc_file=${DOCTOR_NVMRC:-$root/.nvmrc}
wanted_node=$(sed -nE '1s/^v?([0-9]+).*/\1/p' "$nvmrc_file")
wanted_pnpm=$(sed -nE 's/.*"packageManager": *"pnpm@([0-9]+\.[0-9]+\.[0-9]+)".*/\1/p' "$root/package.json")

have() { PATH=$lookup_path command -v "$1" >/dev/null 2>&1; }
run() { PATH=$lookup_path "$@"; }

package_manager() {
  local candidate
  for candidate in brew apt-get dnf apk pacman; do
    have "$candidate" && { echo "$candidate"; return; }
  done
  echo none
}
manager=$(package_manager)

install_with() {
  case "$manager" in
    brew) echo "brew install $1" ;;
    apt-get) echo "sudo apt-get install -y $1" ;;
    dnf) echo "sudo dnf install -y $1" ;;
    apk) echo "sudo apk add $1" ;;
    pacman) echo "sudo pacman -S --noconfirm $1" ;;
    *) echo "$2" ;;
  esac
}

gh_install() {
  [[ "$manager" == apk ]] && { echo "sudo apk add github-cli"; return; }
  [[ "$manager" == pacman ]] && { echo "sudo pacman -S --noconfirm github-cli"; return; }
  install_with gh "https://github.com/cli/cli#installation"
}

readonly MINIMUM_GH_VERSION="2.99.0"

fix_for() {
  case "$1" in
    git) install_with git "https://git-scm.com/downloads" ;;
    node) echo "nvm install (reads .nvmrc), or https://nodejs.org/en/download" ;;
    pnpm) echo "corepack enable && corepack prepare pnpm@$wanted_pnpm --activate" ;;
    jq) install_with jq "https://jqlang.github.io/jq/download/" ;;
    gh) gh_install ;;
    gh-upgrade) [[ "$manager" == brew ]] && echo "brew upgrade gh" || echo "https://github.com/cli/cli#installation (gh $MINIMUM_GH_VERSION or newer)" ;;
    gh-auth) echo "gh auth login (run it yourself; the agent cannot)" ;;
    skills) echo "ln -sfn ../.agents/skills .claude/skills" ;;
    gitleaks) install_with gitleaks "https://github.com/gitleaks/gitleaks#installing" ;;
    docker) echo "update Docker to 23 or newer, or run: docker buildx install" ;;
  esac
}

lost_for() {
  case "$1" in
    node|pnpm) echo "everything" ;;
    git) echo "branches, commits and the local gate" ;;
    jq) echo "the four hooks; the two guards block" ;;
    gh) echo "/open-pr and every pull request command" ;;
    skills) echo "every Claude Code skill (ADR 0001)" ;;
    gitleaks) echo "the secret scan; pnpm verify fails without it" ;;
    docker) echo "the deploy and the real e2e (docker build --load)" ;;
  esac
}

node_major() { run node -v 2>/dev/null | sed -nE '1s/^v([0-9]+).*/\1/p'; }

check_node() { local installed_major; have node && installed_major=$(node_major) && [[ "$installed_major" =~ ^[0-9]+$ ]] && [[ "$installed_major" -ge "$wanted_node" ]]; }
check_pnpm() { have pnpm && [[ "$(COREPACK_ENABLE_NETWORK=0 run pnpm -v 2>/dev/null)" == "$wanted_pnpm" ]]; }
check_git() { have git; }
check_jq() { have jq; }
gh_version_is_enough() {
  local installed
  installed=$(run gh --version 2>/dev/null | sed -nE '1s/^gh version ([0-9]+\.[0-9]+\.[0-9]+).*/\1/p')
  [[ -n "$installed" && "$(printf '%s\n%s\n' "$MINIMUM_GH_VERSION" "$installed" | sort -V | head -1)" == "$MINIMUM_GH_VERSION" ]]
}
check_gh() { have gh && gh_version_is_enough && run gh auth token >/dev/null 2>&1; }
check_skills() { [[ "$(cd "$root/.claude/skills" 2>/dev/null && pwd -P)" == "$(cd "$root/.agents/skills" && pwd -P)" ]]; }
check_gitleaks() { have gitleaks; }
check_docker() { have docker && run docker build --help 2>/dev/null | grep -q -- --load; }

fix_name_for() {
  [[ "$1" == gh ]] && have gh && ! gh_version_is_enough && { echo gh-upgrade; return; }
  [[ "$1" == gh ]] && have gh && { echo gh-auth; return; }
  echo "$1"
}

if [[ "${1:-}" == --fix ]]; then
  fix_for "$(fix_name_for "${2:-}")"
  exit 0
fi

[[ "$wanted_node" =~ ^[0-9]+$ ]] || { echo "doctor: .nvmrc is not a version"; exit 1; }
[[ -n "$wanted_pnpm" ]] || { echo "doctor: packageManager is not pnpm@x.y.z"; exit 1; }

missing_required=0
missing_optional=0

report() {
  local tool=$1 requirement=$2 state
  state=missing
  [[ "$skipped" == *" $tool "* ]] && state=skipped
  [[ "$state" == missing ]] && "check_$tool" && state=ok
  printf '%s | %s | %s | lost: %s | fix: %s\n' "$tool" "$state" "$requirement" "$(lost_for "$tool")" "$(fix_for "$(fix_name_for "$tool")")"
  [[ "$state" == missing ]] || return 0
  [[ "$requirement" == required ]] && missing_required=$((missing_required + 1)) && return 0
  missing_optional=$((missing_optional + 1))
}

report node required
report pnpm required
report git required
report jq required
report gh required
report skills required
report gitleaks optional
report docker optional
echo "doctor: $missing_required missing required, $missing_optional missing optional"
[[ "$missing_required" == 0 ]]
