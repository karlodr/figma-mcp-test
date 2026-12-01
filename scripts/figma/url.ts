/**
 * Figma URL helpers: file keys and node ids from "Copy link to selection" links.
 * No network calls (the Starter plan has no Variables REST API; exports go
 * through figma-plugin/).
 */
export type ParsedFigmaUrl = {
  fileKey: string;
  nodeId?: string;
};

export type ComponentNodeUrl = {
  fileKey: string;
  nodeId: string;
  url: string;
};

export function parseFigmaUrl(url: string): ParsedFigmaUrl {
  const trimmed = url.trim();

  const fileKeyMatch = trimmed.match(
    /figma\.com\/(?:design|file|proto|board)\/([a-zA-Z0-9]+)/,
  );
  if (!fileKeyMatch) {
    throw new Error(
      "Invalid Figma URL. Expected format: https://www.figma.com/design/FILE_KEY/...",
    );
  }

  const nodeMatch = trimmed.match(/node-id=([\d-]+)/);
  const nodeId = nodeMatch ? nodeMatch[1].replace(/-/g, ":") : undefined;

  return { fileKey: fileKeyMatch[1], nodeId };
}

export function toFigmaNodeUrl(fileKey: string, nodeId: string): string {
  return `https://www.figma.com/design/${fileKey}?node-id=${nodeId.replace(/:/g, "-")}`;
}

export function assertComponentNodeUrl(
  url: string,
  expectedFileKey: string,
): ComponentNodeUrl {
  const parsed = parseFigmaUrl(url);

  if (!parsed.nodeId) {
    throw new Error(
      "That is the file link. In Figma: select the component → Copy link to selection.",
    );
  }

  if (parsed.fileKey !== expectedFileKey) {
    throw new Error(
      "That link points at another Figma file than package.json designSystem.figmaFile.",
    );
  }

  return {
    fileKey: parsed.fileKey,
    nodeId: parsed.nodeId,
    url: url.trim(),
  };
}

export function validateComponentNodeUrl(
  url: string,
  expectedFileKey: string,
): string | undefined {
  try {
    assertComponentNodeUrl(url, expectedFileKey);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : "Invalid Figma URL";
  }
}
