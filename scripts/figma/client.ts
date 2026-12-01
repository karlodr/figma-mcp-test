import type {
  FigmaFileResponse,
  FigmaLocalVariablesResponse,
  ParsedFigmaUrl,
} from "./types.js";

const FIGMA_API = "https://api.figma.com/v1";

export class FigmaApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body: string,
  ) {
    super(message);
    this.name = "FigmaApiError";
  }
}

export function getFigmaToken(): string {
  const token = process.env.FIGMA_ACCESS_TOKEN;
  if (!token) {
    throw new Error(
      "Missing FIGMA_ACCESS_TOKEN. Copy .env.example to .env.local and add your token.",
    );
  }
  return token;
}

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
      "That link is a different Figma file than the one used for tokens.",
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

async function figmaFetch<T>(path: string): Promise<T> {
  const res = await fetch(`${FIGMA_API}${path}`, {
    headers: {
      "X-Figma-Token": getFigmaToken(),
    },
    signal: AbortSignal.timeout(180_000),
  });

  const body = await res.text();

  if (!res.ok) {
    throw new FigmaApiError(
      `Figma API request failed: ${path}`,
      res.status,
      body,
    );
  }

  return JSON.parse(body) as T;
}

export async function getLocalVariables(
  fileKey: string,
): Promise<FigmaLocalVariablesResponse> {
  return figmaFetch<FigmaLocalVariablesResponse>(
    `/files/${fileKey}/variables/local`,
  );
}

export async function getFile(fileKey: string): Promise<FigmaFileResponse> {
  return figmaFetch<FigmaFileResponse>(`/files/${fileKey}?depth=1`);
}

export async function getFileNodes(
  fileKey: string,
  nodeIds: string[],
): Promise<unknown> {
  const ids = nodeIds.join(",");
  return figmaFetch(`/files/${fileKey}/nodes?ids=${encodeURIComponent(ids)}`);
}

export function isRestTokenAuthError(error: unknown): boolean {
  if (!(error instanceof FigmaApiError) || error.status !== 403) {
    return false;
  }

  const body = error.body.toLowerCase();
  return (
    body.includes("token expired") ||
    body.includes("invalid token") ||
    body.includes("not authorized")
  );
}

export async function validateFigmaToken(token: string): Promise<boolean> {
  try {
    const res = await fetch(`${FIGMA_API}/me`, {
      headers: { "X-Figma-Token": token },
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function formatFigmaApiError(error: unknown): string {
  if (error instanceof FigmaApiError) {
    if (error.status === 403) {
      const body = error.body;
      if (body.includes("Token expired")) {
        return [
          "Figma personal access token has expired.",
          "Generate a new token at https://www.figma.com/settings → Security",
          "Or remove FIGMA_ACCESS_TOKEN from .env.local — Figma MCP works without it.",
          `Response: ${body}`,
        ].join("\n");
      }
      if (body.includes("file_variables:read")) {
        return [
          "Figma Variables API is not available on your plan or token.",
          "Use Figma MCP instead — run ds:init and paste .cache/figma/prompts/SyncTokens.md into Cursor chat.",
          `Response: ${body}`,
        ].join("\n");
      }
      if (body.includes("Invalid token")) {
        return [
          "Figma API returned invalid token.",
          "Update FIGMA_ACCESS_TOKEN in .env.local, or run ds:init and choose MCP-only (no token required).",
          `Response: ${body}`,
        ].join("\n");
      }
      return [
        "Figma API returned 403 Forbidden.",
        "Check token scopes (file_content:read, file_metadata:read) or use Figma MCP instead.",
        `Response: ${body}`,
      ].join("\n");
    }
    if (error.status === 404) {
      return [
        "Figma API returned 404 Not Found.",
        "Verify the file key and that your account can access this file.",
        `Response: ${error.body}`,
      ].join("\n");
    }
    return `Figma API error (${error.status}): ${error.body}`;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

export function isVariablesApiError(error: unknown): boolean {
  if (!(error instanceof FigmaApiError) || error.status !== 403) {
    return false;
  }
  return (
    error.body.includes("file_variables:read") ||
    error.body.includes("variables/local")
  );
}
