---
name: setup-client
description: Set up a fresh copy of the design-system starter for a new client (name, Figma file, example cleanup), then guide the first token sync. Use when the user says they started a new client project, created a repo from the template, or asks to "set up", "initialise" or "rename" the project for a client.
argument-hint: "<Client name> [figma-file-url]"
---

# Set up the starter for a new client

## 1. Gather inputs (ask only for what's missing)
- **Client name** (required), e.g. `Acme Corp`. The package name is slugged from it; pass `--slug` to override.
- **Figma file URL** (recommended): any link into the client's design-system file. Only the file key is kept.

## 2. Preview, then apply
```bash
pnpm setup:client --name "<Client>" --figma "<url>" --dry-run
```
Show the user the planned changes, then run the same command without `--dry-run`. It's safe to re-run; it prints "Already set up" when nothing changes.

It writes:
- `package.json`: `name` and `designSystem.{client, figmaFile}`
- the app title and heading
- the README title
- `.env.local`: `FIGMA_FILE_KEY`
- `design-system.components`: reset if it lists another file's nodes

It never touches tokens.

## 3. First token sync (no MCP calls)
Tell the user to export the variables and styles with the plugin (`figma-plugin/README.md`), then run `/sync-tokens <paths>`. The template has no tokens until then: the app and Storybook build, and *Foundations / Variables* says "No tokens yet".

## 4. Link the template version
Commit the setup, then record which template commit this copy came from, so later `/update-template` runs can merge precisely:
```bash
pnpm template:update --apply
```
On a fresh copy this changes nothing except `package.json` → `template.commit`. Commit that too.

## 5. Verify and report
```bash
pnpm check
```
Then say what changed, and list what's next:
- the token sync
- filling `design-system.components`
- `/component <Name>` for each entry
- `pnpm ds:status` (or "what's next" → `/start`) to track progress
