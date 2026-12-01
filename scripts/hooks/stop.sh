#!/usr/bin/env bash
# Stop: run the full check suite once per set of uncommitted changes.
input="$(cat)"
. "$(dirname "$0")/node-env.sh"
printf '%s' "$input" | exec node_modules/.bin/tsx scripts/hooks/claude-hook.ts stop
