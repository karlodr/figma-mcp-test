#!/usr/bin/env bash
# PostToolUse (Edit|Write|MultiEdit): rebuild tokens / audit components. Cheap pre-filter first.
input="$(cat)"
printf '%s' "$input" | grep -Eq '"file_path"[[:space:]]*:[[:space:]]*"[^"]*(/tokens/[^"]*\.json|/src/components/[^"]*\.tsx?)"' || exit 0
. "$(dirname "$0")/node-env.sh"
printf '%s' "$input" | exec node_modules/.bin/tsx scripts/hooks/claude-hook.ts post-edit
