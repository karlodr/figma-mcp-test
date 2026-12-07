---
name: guide
description: Explain how to use this design-system starter, tailored to where the project is. Use when the user asks "how do I use this", "what is this", "what can you do", "how does this work", "help", "explain the workflow", "what are the steps", or is new to the project.
---

# How to use this project

Answer the question the user asked, at the length they asked for. Don't run steps; offer `/start` at the end.

## 1. Read the current state
```bash
pnpm ds:status
```
Use it to make the explanation concrete ("you're at step 2: tokens") instead of generic.

## 2. Explain in this shape (trim to what they asked)

**What it is.** A starter for one client's design system: Figma variables become Tailwind tokens (`src/styles/tokens.css`), Figma components become tested, accessible React components in Storybook. You drive it by talking to Claude Code; scripts do the work deterministically, and hooks check every change.

**The workflow** (mark the current step):
1. **Set up** the copy for a client: name and Figma file (`/setup-client`).
2. **Tokens:** export variables and styles with the Figma plugin, then sync (`/figma-handoff`, `/sync-tokens`).
3. **Fonts:** download Google Fonts or add licensed files (`pnpm fonts:sync`).
4. **Plan** the components: a name plus a Figma link each, in `design-system.components`.
5. **Build:** export each component from Figma, then `/component <Name>` (or `/build-all`).
6. **Check:** `/audit` for health, `pnpm ds:visual <Name>` to compare with Figma pixel by pixel. When the designer changes a built component, `pnpm ds:status` notices and suggests the update.
7. **Hand off:** `/handoff` builds a demo Storybook and a summary.

**What the user does vs what Claude does.** The user works in Figma (plugin exports, copying links) and makes decisions (client name, fonts, API trade-offs). Claude runs everything else and says when it needs them.

**Things to say any time:**
| Say | Gets you |
|---|---|
| "let's start" / "what's next" | `/start`: does the next step |
| "where are we" | `pnpm ds:status`: progress and next step |
| "I exported from Figma" | `/figma-handoff`: picks the files up from Downloads |
| "what would this Figma change break?" | `pnpm tokens:diff`: preview before syncing |
| "build Button" / "build everything" | `/component Button` / `/build-all` |
| "check everything" | `/audit` |
| "what should the designer fix?" | `pnpm ds:figma-report`: hard-coded values, missing exports, open questions |
| "what did we decide about X?" | `design/decisions.md`: every design decision, so nothing is asked twice |
| "something's broken" | `/doctor` |
| "get the latest template fixes" | `/update-template` |
| "prepare a demo for the client" | `/handoff` |

**Limits worth knowing.** The Figma account is on the Starter plan: designs come in through the free plugin, and Claude asks before using one of the roughly 20 Figma MCP calls a month. Generated files (`tokens.css`, `fonts.css`) are never edited by hand. Before Claude ends a turn, `pnpm check` must pass.

## 3. Specific questions
Answer from the source instead of guessing:
- a command: CLAUDE.md §3, or the script's header comment in `scripts/`
- tokens config: `tokens/README.md`
- the Figma plugin: `figma-plugin/README.md`
- component rules: CLAUDE.md §5 and `.claude/skills/component/SKILL.md`

End with one line offering the next step from the status, e.g. "Say *let's start* and I'll set it up for your client."
