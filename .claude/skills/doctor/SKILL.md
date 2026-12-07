---
name: doctor
description: Diagnose and fix setup problems in this project. Use when something is broken or fails: pnpm check or a hook fails, "it doesn't work", "hooks don't run", "command not found", wrong Node version, missing dependencies, ds:visual can't launch the browser, or after cloning on a new machine.
---

# Doctor

## 1. Run the checks
```bash
pnpm ds:doctor
```
If pnpm itself refuses to run ("Unsupported environment", "Your Node version is incompatible"), the Node version is the problem: run the script directly to see the rest:
```bash
node_modules/.bin/tsx scripts/ds/doctor.ts
```
And if that fails too, tell the user to run `nvm install 24 && nvm alias default 24` and restart the terminal and Claude Code.

## 2. Fix what's safe, ask about the rest
- **Safe, do it:** `pnpm ds:doctor --fix` (makes hook scripts executable, regenerates stale `tokens.css` / `fonts.css`). `pnpm install` when dependencies are missing or stale. `pnpm exec playwright install chromium` when the user needs `ds:visual`.
- **Ask first:** anything that changes the user's machine outside the project (Node versions, corepack, global installs) — give them the exact command instead. Template updates (`/update-template`). Downloading fonts.
- **Never:** hand-edit `src/styles/tokens.css` or `fonts.css`, disable hooks, or skip `pnpm check`.

## 3. If the problem is something else
The checks cover the machine and project setup. For a failing `pnpm check`, run it and read the first failure:
```bash
pnpm check
```
| Failure | Usual cause → fix |
|---|---|
| `tokens.css is out of date` | Token JSON changed without a rebuild → `pnpm tokens:build` |
| `fonts.css is out of date` | Font files or font tokens changed → `pnpm fonts:sync` |
| `could not be found` / broken reference | A token aliases a collection that wasn't exported or registered → `/sync-tokens` step 2 |
| `both map to --x` | Two collections produce the same variable → give one a `prefix` in `tokens/tokens.config.json` |
| `unknown-class` in ds:audit | A component uses a token that was renamed or removed → `pnpm tokens:diff` shows which; switch to the new name |
| type or lint errors | Read the file and line, fix the code |
| `Could not find 'scripts/**/*.test.ts'` | Node older than 21 → the Node fix above |

Hooks that don't run at all: new or changed hooks load only in a new Claude Code session. Check `.claude/settings.json` exists and `scripts/hooks/*.sh` are executable.

## 4. Report
Say what was wrong, what you fixed, and what the user still has to do (with the exact command). Re-run `pnpm ds:doctor` at the end to confirm.
