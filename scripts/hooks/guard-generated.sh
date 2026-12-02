#!/usr/bin/env bash
# PreToolUse (Edit|Write|MultiEdit): block hand edits to generated files.
input="$(cat)"
if printf '%s' "$input" | grep -Eq '"file_path"[[:space:]]*:[[:space:]]*"[^"]*src/styles/tokens\.css"'; then
  printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"src/styles/tokens.css is generated. Edit tokens/*.tokens.json or tokens/tokens.config.json instead; the post-edit hook rebuilds it (or run pnpm tokens:build)."}}'
elif printf '%s' "$input" | grep -Eq '"file_path"[[:space:]]*:[[:space:]]*"[^"]*src/styles/fonts\.css"'; then
  printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"src/styles/fonts.css is generated. Add font files to public/fonts/<family>/ (or run pnpm fonts:sync --google after asking the user), then run pnpm fonts:sync."}}'
fi
exit 0
