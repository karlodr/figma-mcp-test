# Sourced by the hook scripts: cd to the project and use its Node version (.nvmrc) when nvm is installed.
cd "${CLAUDE_PROJECT_DIR:-$(dirname "$0")/../..}" || exit 0
NVM_SH="${NVM_DIR:-$HOME/.nvm}/nvm.sh"
if [ -s "$NVM_SH" ]; then
  # shellcheck disable=SC1090
  . "$NVM_SH" --no-use
  nvm use --silent >/dev/null 2>&1 || true
fi
