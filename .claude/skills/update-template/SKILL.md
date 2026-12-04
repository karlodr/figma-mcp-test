---
name: update-template
description: Pull tooling updates (scripts, Figma plugin, skills, hooks, configs, dependencies) from the design-system starter template into this client copy. Use when the user asks to update from the template, get the latest starter fixes, or sync with the original/source repository.
argument-hint: "[--ref <branch>]"
---

# Update from the template

`package.json` → `"template": { repo, ref, commit }` links this copy to the template repository. Only the paths in `scripts/template/managed.json` (scripts, plugin, skills, hooks, configs, `CLAUDE.md`…) and the managed `package.json` keys (scripts, dependencies…) are updated. Tokens, components, the app, `design/` and the README are never touched.

## 1. Preview
The working tree must be clean, so commit or stash first.
```bash
pnpm template:update
```
Show the user the summary:
- the template commits since the last sync
- the file actions: `+` add, `~` update, `-` delete, `M` merged with local edits, `!` conflict, `=` kept local edit
- the package.json changes

## 2. Apply
```bash
pnpm template:update --apply
```
```bash
pnpm install
```
- **Conflicts (`!`):** open each file, resolve the `<<<<<<< this copy` / `>>>>>>> template` markers by keeping the client's intent and the template's fix. For `package.json` conflicts, decide each listed entry with the user.
- **`=` kept local edits:** the client changed a template file. Mention them. If the change is a fix every client needs, suggest the user upstreams it to the template.

## 3. Verify
If any `scripts/tokens/` file changed, the generator changed: regenerate the CSS first, or `tokens:check` fails.
```bash
pnpm tokens:build && pnpm fonts:sync
```
```bash
pnpm check
```
Commit the regenerated `src/styles/tokens.css` / `fonts.css` together with the update.
New hooks or skills need a new Claude Code session to load. Review `git diff`, then commit with a message like `chore: update from template <short sha>`. Don't push unless the user asks.
