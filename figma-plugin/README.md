# Design Tokens Export (DTCG): private Figma plugin

Exports every **local variable collection** of the open Figma file as a DTCG token file. It runs on any Figma plan, uses no REST API, and spends no MCP calls.

## Install (once per machine)

1. Open the Figma **desktop app**.
2. Menu → **Plugins → Development → Import plugin from manifest…**
3. Select `figma-plugin/manifest.json` from this repository.

## Use

1. Open the client's design-system file.
2. **Plugins → Development → Design Tokens Export (DTCG)** → **Export variables**.
3. Download each file (or **Download all**) into the project's `tokens/` folder.
4. In `tokens/tokens.config.json`, add each new collection (its file name without `.tokens.json`) under `collections`, with a `prefix` if needed.
5. Run `pnpm tokens:build`.

## What it writes

```jsonc
// semantic-colors.tokens.json
{
  "semantic-colors": {
    "$extensions": { "com.figma": { "file": "Client DS", "defaultMode": "light", "modes": ["light", "dark"] } },
    "background": {
      "brand": {
        "default": {
          "$type": "color",
          "$value": "{primitives.brand.500}",                              // default mode
          "$extensions": { "com.figma": { "modes": { "dark": "{primitives.neutral.0}" } } }
        }
      }
    }
  }
}
```

| Figma | DTCG |
|---|---|
| Collection | Root group, slugged (`Semantic Colors` → `semantic-colors`) |
| Variable name `Background/Brand/Default` | Nested path `background.brand.default` |
| COLOR | `color`, hex (`#RRGGBB`, or `#RRGGBBAA` when transparent) |
| FLOAT | `dimension` in px. `fontWeight` for the FONT_WEIGHT scope or names with "weight". `number` for opacity, columns, z-index… |
| STRING | `fontFamily` for the FONT_FAMILY scope or names with "font" or "family", otherwise `string` |
| BOOLEAN | skipped |
| Alias | `{collection.path}` reference |
| Extra modes | `$extensions["com.figma"].modes` |

`scripts/tokens/build.test.ts` runs this plugin against a mocked Figma API to keep the plugin and the build in sync.
