import type { CSSProperties, ReactNode } from "react";

import tokensCss from "@/styles/tokens.css?raw";
import {
  groupPrimitiveColorScales,
  isColorSection,
  isColorValue,
  isFontFamilyValue,
  isPrimitiveColorSection,
  isTypeSection,
  parseTokensCss,
  pickTypeTokenValue,
  sortSpacingTokens,
  tailwindHint,
  toCssLength,
  type ColorScale,
  type DesignToken,
  type TokenSection,
} from "@/utils/parse-tokens-css";

export type DesignTokensProps = {
  className?: string;
};

const page: CSSProperties = {
  fontFamily: "var(--font-family-secondary, Inter, sans-serif)",
  background: "var(--surface-page, #fff)",
  color: "var(--content-primary, #1a1a1a)",
  minHeight: "100vh",
  padding: "40px 24px 80px",
};

const container: CSSProperties = {
  maxWidth: 1120,
  margin: "0 auto",
  display: "flex",
  flexDirection: "column",
  gap: 48,
};

const sectionTitle: CSSProperties = {
  fontFamily: "var(--font-family-primary, Montserrat, sans-serif)",
  fontSize: 22,
  fontWeight: 600,
  margin: 0,
  letterSpacing: "-0.02em",
};

const mono: CSSProperties = {
  fontFamily: "var(--font-family-mono, monospace)",
  fontSize: 12,
};

function resolveColor(value: string): string {
  if (isColorValue(value)) return value;
  if (typeof document === "undefined") return "#cccccc";

  const probe = document.createElement("div");
  probe.style.setProperty("background-color", value);
  document.body.appendChild(probe);
  const resolved = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return resolved || value;
}

function shortName(name: string): string {
  return name.replace(/^--/, "");
}

function ColorScaleRow({ scale }: { scale: ColorScale }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <p
        style={{
          margin: 0,
          fontSize: 13,
          fontWeight: 600,
          textTransform: "capitalize",
          color: "var(--content-secondary)",
        }}
      >
        {scale.family}
      </p>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${scale.tokens.length}, minmax(0, 1fr))`,
          borderRadius: 12,
          overflow: "hidden",
          border: "1px solid var(--border-tertiary, #ccc)",
          boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
        }}
      >
        {scale.tokens.map((token) => {
          const bg = resolveColor(token.value);
          const shade = token.name.split("-").pop() ?? "";
          const needsDarkText =
            shade === "100" ||
            shade === "200" ||
            shade === "50" ||
            token.name.includes("white");

          return (
            <div
              key={token.name}
              title={`${token.name}\n${token.value}`}
              style={{
                background: bg,
                minHeight: 88,
                display: "flex",
                flexDirection: "column",
                justifyContent: "flex-end",
                padding: "8px 6px",
                color: needsDarkText ? "#1a1a1a" : "#fff",
              }}
            >
              <span style={{ ...mono, fontSize: 11, opacity: 0.9 }}>{shade}</span>
              <span style={{ ...mono, fontSize: 10, opacity: 0.75 }}>{token.value}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SemanticColorCard({ token }: { token: DesignToken }) {
  const bg = resolveColor(token.value);
  const isLight =
    token.name.includes("inverse") ||
    token.name.includes("surface") ||
    token.name.includes("page") ||
    token.name.includes("subtle") ||
    token.name.includes("hover");

  return (
    <div
      style={{
        borderRadius: 12,
        overflow: "hidden",
        border: "1px solid var(--border-tertiary, #ccc)",
        background: "var(--surface-page, #fff)",
        boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
      }}
    >
      <div
        style={{
          height: 72,
          background: bg,
          borderBottom: "1px solid var(--border-tertiary, #ccc)",
        }}
      />
      <div style={{ padding: "12px 14px", display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ ...mono, color: "var(--content-primary)" }}>{shortName(token.name)}</span>
        <span style={{ ...mono, color: "var(--content-tertiary)" }}>{token.value}</span>
        {isLight ? (
          <span
            style={{
              marginTop: 4,
              padding: "4px 8px",
              borderRadius: 6,
              background: bg,
              color: "var(--content-primary)",
              fontSize: 13,
              width: "fit-content",
              border: "1px solid var(--border-tertiary)",
            }}
          >
            Sample text
          </span>
        ) : null}
      </div>
    </div>
  );
}

function AliasCard({ token }: { token: DesignToken }) {
  const isColorAlias =
    token.name !== "--radius" &&
    (token.name.includes("background") ||
      token.name.includes("foreground") ||
      token.name.includes("card") ||
      token.name.includes("border") ||
      token.name.includes("ring") ||
      token.name.includes("primary") ||
      token.name.includes("accent") ||
      token.name.includes("muted") ||
      token.name.includes("destructive") ||
      token.name.includes("chart") ||
      token.name.includes("sidebar"));

  return (
    <div
      style={{
        borderRadius: 12,
        border: "1px solid var(--border-tertiary, #ccc)",
        background: "var(--surface-page, #fff)",
        overflow: "hidden",
      }}
    >
      {isColorAlias ? (
        <div
          style={{
            height: 56,
            background: `var(${token.name})`,
            borderBottom: "1px solid var(--border-tertiary, #ccc)",
          }}
        />
      ) : null}
      <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ ...mono, color: "var(--content-primary)" }}>{shortName(token.name)}</span>
        <span style={{ ...mono, color: "var(--content-tertiary)" }}>{token.value}</span>
      </div>
    </div>
  );
}

function SpacingRow({ token }: { token: DesignToken }) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "120px 1fr 80px",
        alignItems: "center",
        gap: 16,
        padding: "10px 0",
        borderBottom: "1px solid var(--border-tertiary, #eee)",
      }}
    >
      <span style={{ ...mono, color: "var(--content-primary)" }}>{shortName(token.name)}</span>
      <div style={{ background: "var(--surface-l1, #f3f3f3)", borderRadius: 6, padding: 8 }}>
        <div
          style={{
            height: 24,
            width: token.value,
            maxWidth: "100%",
            borderRadius: 4,
            background: "var(--primitive-green-500, #4EA32D)",
          }}
        />
      </div>
      <span style={{ ...mono, color: "var(--content-tertiary)", textAlign: "right" }}>
        {token.value}
      </span>
    </div>
  );
}

function RadiusRow({ token }: { token: DesignToken }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 10,
        padding: 16,
        borderRadius: 12,
        border: "1px solid var(--border-tertiary, #ccc)",
        background: "var(--surface-page, #fff)",
      }}
    >
      <div
        style={{
          width: 72,
          height: 72,
          border: "2px solid var(--primitive-green-500, #4EA32D)",
          background: "var(--surface-l1, #f3f3f3)",
          borderRadius: token.value,
        }}
      />
      <span style={{ ...mono, fontSize: 11, color: "var(--content-primary)" }}>
        {shortName(token.name)}
      </span>
      <span style={{ ...mono, fontSize: 11, color: "var(--content-tertiary)" }}>{token.value}</span>
    </div>
  );
}

function typeStyleFromTokens(tokens: DesignToken[], mobile = false): CSSProperties {
  return {
    fontSize: toCssLength(pickTypeTokenValue(tokens, "-size", mobile)),
    lineHeight: toCssLength(pickTypeTokenValue(tokens, "-line-height", mobile)),
    letterSpacing: toCssLength(pickTypeTokenValue(tokens, "-letter-spacing", mobile)),
    fontWeight: pickTypeTokenValue(tokens, "-weight", mobile) ?? "400",
    margin: 0,
  };
}

function TypeSpecimen({ tokens }: { tokens: DesignToken[] }) {
  const sizeToken = tokens.find((t) => t.name.endsWith("-size") && !t.name.includes("mobile"));
  if (!sizeToken) return null;

  const label = sizeToken.name
    .replace(/^--type-/, "")
    .replace(/-size$/, "")
    .replace(/-/g, " ");

  const isHeadingOrLabel = label.includes("heading") || label.includes("label");
  const fontFamily = isHeadingOrLabel
    ? "var(--font-family-primary)"
    : "var(--font-family-secondary)";

  const desktopStyle: CSSProperties = {
    ...typeStyleFromTokens(tokens, false),
    fontFamily,
    color: "var(--content-primary)",
  };

  const hasMobile = Boolean(pickTypeTokenValue(tokens, "-size", true));
  const mobileStyle: CSSProperties | null = hasMobile
    ? { ...typeStyleFromTokens(tokens, true), fontFamily, color: "var(--content-primary)" }
    : null;

  const meta = [
    toCssLength(pickTypeTokenValue(tokens, "-size")),
    `lh ${toCssLength(pickTypeTokenValue(tokens, "-line-height")) ?? "—"}`,
    mobileStyle
      ? `mobile ${toCssLength(pickTypeTokenValue(tokens, "-size", true))}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div
      style={{
        padding: "16px 20px",
        borderRadius: 12,
        border: "1px solid var(--border-tertiary, #ccc)",
        background: "var(--surface-page, #fff)",
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <p
        style={{
          margin: 0,
          fontSize: 12,
          fontWeight: 600,
          color: "var(--content-tertiary)",
          textTransform: "capitalize",
        }}
      >
        {label}
      </p>
      <p style={desktopStyle}>The quick brown fox jumps over the lazy dog</p>
      {mobileStyle ? (
        <>
          <p style={{ margin: 0, fontSize: 11, color: "var(--content-tertiary)" }}>Mobile</p>
          <p style={mobileStyle}>The quick brown fox jumps over the lazy dog</p>
        </>
      ) : null}
      <p style={{ ...mono, color: "var(--content-tertiary)", margin: 0 }}>{meta}</p>
    </div>
  );
}

function groupTypeTokens(tokens: DesignToken[]): DesignToken[][] {
  const groups = new Map<string, DesignToken[]>();

  for (const token of tokens) {
    const match = token.name.match(/^(--type-(?:heading|body|label)-[\w]+)(?:-mobile)?-/);
    const key = match?.[1] ?? token.name;
    const existing = groups.get(key) ?? [];
    existing.push(token);
    groups.set(key, existing);
  }

  const tierOrder = (key: string) => {
    if (key.includes("heading")) return 0;
    if (key.includes("body")) return 1;
    if (key.includes("label")) return 2;
    return 3;
  };

  return [...groups.entries()]
    .sort(([a], [b]) => tierOrder(a) - tierOrder(b) || a.localeCompare(b))
    .map(([, groupTokens]) => groupTokens);
}

function consolidateSections(sections: TokenSection[]): TokenSection[] {
  const output: TokenSection[] = [];
  let semanticTypeTokens: DesignToken[] = [];

  const flushTypography = () => {
    if (semanticTypeTokens.length === 0) return;
    output.push({
      id: "typography",
      title: "Typography",
      tokens: semanticTypeTokens,
    });
    semanticTypeTokens = [];
  };

  for (const section of sections) {
    if (section.title.toLowerCase().includes("semantic: type")) {
      semanticTypeTokens.push(...section.tokens);
      continue;
    }

    flushTypography();
    output.push(section);
  }

  flushTypography();
  return output;
}

function SectionShell({
  id,
  title,
  count,
  children,
}: {
  id: string;
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section id={id} style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: 16,
          borderBottom: "2px solid var(--border-tertiary, #eee)",
          paddingBottom: 12,
        }}
      >
        <h2 style={sectionTitle}>{title}</h2>
        <span style={{ fontSize: 13, color: "var(--content-tertiary)" }}>{count} variables</span>
      </div>
      {children}
    </section>
  );
}

function ColorSection({ section }: { section: TokenSection }) {
  if (isPrimitiveColorSection(section.title)) {
    const scales = groupPrimitiveColorScales(section.tokens);
    return (
      <SectionShell id={section.id} title={section.title} count={section.tokens.length}>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          {scales.map((scale) => (
            <ColorScaleRow key={scale.family} scale={scale} />
          ))}
        </div>
      </SectionShell>
    );
  }

  return (
    <SectionShell id={section.id} title={section.title} count={section.tokens.length}>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
          gap: 16,
        }}
      >
        {section.tokens.map((token) => (
          <SemanticColorCard key={token.name} token={token} />
        ))}
      </div>
    </SectionShell>
  );
}

function GenericSection({ section }: { section: TokenSection }) {
  const title = section.title.toLowerCase();

  if (title.includes("spacing")) {
    const tokens = sortSpacingTokens(section.tokens);
    return (
      <SectionShell id={section.id} title={section.title} count={tokens.length}>
        <div>{tokens.map((token) => <SpacingRow key={token.name} token={token} />)}</div>
      </SectionShell>
    );
  }

  if (title.includes("border") && section.tokens.some((t) => t.name.includes("radius"))) {
    const radiusTokens = section.tokens.filter((t) => t.name.includes("radius"));
    const otherTokens = section.tokens.filter((t) => !t.name.includes("radius"));
    return (
      <SectionShell id={section.id} title={section.title} count={section.tokens.length}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))",
            gap: 16,
            marginBottom: otherTokens.length > 0 ? 24 : 0,
          }}
        >
          {radiusTokens.map((token) => (
            <RadiusRow key={token.name} token={token} />
          ))}
        </div>
        {otherTokens.length > 0 ? (
          <div style={{ display: "flex", flexDirection: "column" }}>
            {otherTokens.map((token) => (
              <TokenRow key={token.name} token={token} />
            ))}
          </div>
        ) : null}
      </SectionShell>
    );
  }

  if (isTypeSection(title) || title === "typography") {
    const typeGroups = groupTypeTokens(section.tokens);
    const fontTokens = section.tokens.filter((t) => isFontFamilyValue(t.name, t.value));

    return (
      <SectionShell id={section.id} title={section.title} count={section.tokens.length}>
        {fontTokens.length > 0 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 24 }}>
            {fontTokens.map((token) => (
              <div
                key={token.name}
                style={{
                  padding: 20,
                  borderRadius: 12,
                  border: "1px solid var(--border-tertiary)",
                  fontFamily: token.value,
                  fontSize: 28,
                }}
              >
                {token.value}
                <div style={{ ...mono, fontSize: 12, marginTop: 8, color: "var(--content-tertiary)" }}>
                  {shortName(token.name)}
                </div>
              </div>
            ))}
          </div>
        ) : null}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {typeGroups.map((group) => (
            <TypeSpecimen key={group[0]?.name ?? "type"} tokens={group} />
          ))}
        </div>
      </SectionShell>
    );
  }

  return (
    <SectionShell id={section.id} title={section.title} count={section.tokens.length}>
      <div style={{ display: "flex", flexDirection: "column" }}>
        {section.tokens.map((token) => (
          <TokenRow key={token.name} token={token} />
        ))}
      </div>
    </SectionShell>
  );
}

function TokenRow({ token }: { token: DesignToken }) {
  const hint = tailwindHint(token.name);

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "1fr auto",
        gap: 16,
        padding: "12px 0",
        borderBottom: "1px solid var(--border-tertiary, #eee)",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ ...mono, color: "var(--content-primary)" }}>{token.name}</span>
        {hint ? <span style={{ fontSize: 12, color: "var(--content-link)" }}>{hint}</span> : null}
      </div>
      <span style={{ ...mono, color: "var(--content-tertiary)" }}>{token.value}</span>
    </div>
  );
}

function UtilityRow({ token }: { token: DesignToken }) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "180px 1fr",
        gap: 16,
        padding: "14px 0",
        borderBottom: "1px solid var(--border-tertiary, #eee)",
        alignItems: "center",
      }}
    >
      <span style={{ ...mono, color: "var(--content-primary)" }}>{token.name}</span>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span className={token.name} style={{ color: "var(--content-primary)" }}>
          The quick brown fox jumps over the lazy dog
        </span>
        <span style={{ ...mono, color: "var(--content-tertiary)" }}>{token.value}</span>
      </div>
    </div>
  );
}

function ModePreview({ modes }: { modes: string[] }) {
  const displayModes = modes.length > 0 ? modes : ["single mode only"];

  return (
    <SectionShell id="theme-modes" title="Modes and themes" count={displayModes.length}>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
          gap: 16,
        }}
      >
        {displayModes.map((modeName) => (
          <div
            key={modeName}
            style={{
              borderRadius: 12,
              border: "1px solid var(--border-tertiary, #ccc)",
              background: "var(--background, var(--surface-page, #fff))",
              color: "var(--foreground, var(--content-primary, #1a1a1a))",
              padding: 16,
              minHeight: 96,
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
            }}
          >
            <span style={{ fontSize: 13, fontWeight: 600, textTransform: "capitalize" }}>{modeName}</span>
            <span style={{ ...mono, color: "var(--muted-foreground, var(--content-tertiary))" }}>
              {modes.length > 0 ? "Detected in tokens.css" : "No dark/theme selector found"}
            </span>
          </div>
        ))}
      </div>
    </SectionShell>
  );
}

export function DesignTokens({ className }: DesignTokensProps) {
  const parsed = parseTokensCss(tokensCss);
  const sections = consolidateSections(parsed.sections);
  const totalVariables =
    parsed.sections.reduce((sum, section) => sum + section.tokens.length, 0) +
    parsed.baseTokens.length +
    parsed.themeMappings.length +
    parsed.typographyUtilities.length;

  return (
    <div style={page} className={className}>
      <div style={container}>
        <header style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <span
            style={{
              fontSize: 12,
              fontWeight: 600,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "var(--content-link, #129BD1)",
            }}
          >
            Foundations
          </span>
          <h1
            style={{
              margin: 0,
              fontFamily: "var(--font-family-primary, Montserrat, sans-serif)",
              fontSize: 36,
              fontWeight: 600,
              letterSpacing: "-0.03em",
            }}
          >
            Design tokens from Figma
          </h1>
          <p style={{ margin: 0, maxWidth: 640, lineHeight: 1.6, color: "var(--content-secondary)" }}>
            Visual catalog of all variables synced to{" "}
            <code style={{ ...mono, background: "var(--surface-l1)", padding: "2px 6px", borderRadius: 4 }}>
              src/styles/tokens.css
            </code>
            . Re-sync from Figma to refresh this page.
          </p>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              gap: 16,
              padding: 16,
              borderRadius: 12,
              background: "var(--surface-l1, #f3f3f3)",
              border: "1px solid var(--border-tertiary, #ddd)",
            }}
          >
            <div>
              <p style={{ margin: "0 0 4px", fontSize: 12, color: "var(--content-tertiary)" }}>Total</p>
              <p style={{ margin: 0, fontSize: 24, fontWeight: 600 }}>{totalVariables}</p>
            </div>
            <div>
              <p style={{ margin: "0 0 4px", fontSize: 12, color: "var(--content-tertiary)" }}>Collections</p>
              <p style={{ margin: 0, fontSize: 24, fontWeight: 600 }}>{parsed.sections.length}</p>
            </div>
            <div style={{ gridColumn: "1 / -1" }}>
              <p style={{ margin: "0 0 4px", fontSize: 12, color: "var(--content-tertiary)" }}>Figma source</p>
              <p style={{ margin: 0, ...mono, fontSize: 11, wordBreak: "break-all" }}>
                {parsed.sourceComment ?? "Not synced yet"}
              </p>
            </div>
          </div>
        </header>

        {sections.map((section) =>
          isColorSection(section.title) ? (
            <ColorSection key={section.id} section={section} />
          ) : (
            <GenericSection key={section.id} section={section} />
          ),
        )}

        {parsed.baseTokens.length > 0 ? (
          <SectionShell id="shadcn-aliases" title="Shadcn aliases" count={parsed.baseTokens.length}>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))",
                gap: 16,
              }}
            >
              {parsed.baseTokens.map((token) => (
                <AliasCard key={token.name} token={token} />
              ))}
            </div>
          </SectionShell>
        ) : null}

        {parsed.themeMappings.length > 0 ? (
          <SectionShell
            id="theme-mappings"
            title="Tailwind @theme mappings"
            count={parsed.themeMappings.length}
          >
            <div
              style={{
                borderRadius: 12,
                border: "1px solid var(--border-tertiary)",
                overflow: "hidden",
              }}
            >
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ background: "var(--surface-l1)", textAlign: "left" }}>
                    <th style={{ padding: "12px 16px", fontWeight: 600 }}>Theme token</th>
                    <th style={{ padding: "12px 16px", fontWeight: 600 }}>Maps to</th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.themeMappings.map((mapping) => (
                    <tr key={mapping.name} style={{ borderTop: "1px solid var(--border-tertiary)" }}>
                      <td style={{ ...mono, padding: "10px 16px" }}>{mapping.name}</td>
                      <td style={{ ...mono, padding: "10px 16px", color: "var(--content-tertiary)" }}>
                        {mapping.value}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionShell>
        ) : null}

        {parsed.typographyUtilities.length > 0 ? (
          <SectionShell
            id="typography-utilities"
            title="Typography utilities"
            count={parsed.typographyUtilities.length}
          >
            <div style={{ display: "flex", flexDirection: "column" }}>
              {parsed.typographyUtilities.map((utility) => (
                <UtilityRow key={utility.name} token={utility} />
              ))}
            </div>
          </SectionShell>
        ) : null}

        <ModePreview modes={parsed.modes} />
      </div>
    </div>
  );
}
