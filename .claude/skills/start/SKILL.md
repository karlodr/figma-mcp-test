---
name: start
description: Start or continue the design-system workflow from wherever this project is. Use when the user says "let's start", "let's begin", "continue", "what's next", "next step", "keep going", "where were we", "pick up where we left off", or opens a session without a specific task.
---

# Start / continue

Work out where the project is, then do the next step. Don't explain the whole workflow (that's /guide); move the project forward.

## 1. Find the stage
```bash
pnpm ds:status --json
```
`stage` is one of `setup → tokens → register → fonts → plan → build → update → fix → visual → done`. `next` says what to do: `run` is for you, `user` is what the user has to do first. Ignore any part of the output that conflicts with what the user just asked for; their request wins.

If the command itself fails (wrong Node, missing dependencies), run `/doctor` first.

## 2. Say where things are, in two lines
For example: "Acme is at step 5 of 10: tokens and fonts are in, no components are planned yet. Next: list the components to build."

## 3. Do the next step
| Stage | What to do |
|---|---|
| `setup` | Ask for the client name and the Figma design-system file URL, then follow `/setup-client`. |
| `tokens` | The user exports from Figma (give them `next.user` word for word, plus the plugin install from `/figma-handoff` if it's their first time). When they say it's done, follow `/figma-handoff`, then `/sync-tokens`. |
| `register` | Follow `/sync-tokens` from step 2. |
| `fonts` | Ask: Google Fonts or licensed files? Only with a yes, run `pnpm fonts:sync --google`. For licensed fonts, say which `public/fonts/<slug>/` folders to fill, then run `pnpm fonts:sync`. |
| `plan` | Ask the user for the components: a name plus a Figma "Copy link to selection" URL each. Write them into `design-system.components` (format in the file's comment), then re-run `pnpm ds:components` to validate. |
| `build` | Specs exported: `/component <Name>` for one, `/build-all` for several (ask which). No specs: give the export steps from `next.user`, then `/figma-handoff`. |
| `update` | The designer changed a component in Figma since it was built. Show what changed (`git diff design/components/<Name>.figma.json`), then `/component <Name>` as an update. |
| `fix` | Follow `/audit`, then offer to fix the "Must fix" items. |
| `visual` | Run the command in `next.run` and follow `/component` step 5 for the differences. |
| `done` | Offer `/handoff`, more components, or `/update-template`. |

Mention `notes` from the status output once, briefly, when they're relevant. Open design questions (from `design/decisions.md`) are worth raising: the user may have the answer now, or `pnpm ds:figma-report` can go to the designer.

## 4. Stop at human steps
When the next step needs the user (a Figma export, a decision, files only they have), stop and say exactly what to do and what to tell you when it's done ("say *exported* when the files are downloaded"). Don't guess client names, Figma links or font licences.

After each completed step, run `pnpm ds:status` again and offer the next one in one line.
