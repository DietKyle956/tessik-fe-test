export const READ_HUB_CONFIG_COMMAND = "read_hub_config";

export interface HubConnectionConfig {
  baseUrl: string;
  token: string;
}

export class HubConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HubConfigError";
  }
}

const INVALID_CONFIG_MESSAGE = "invalid hub configuration";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return (
    normalized === "127.0.0.1" ||
    normalized === "localhost" ||
    normalized === "[::1]" ||
    normalized === "::1"
  );
}

export function parseHubConfig(input: unknown): HubConnectionConfig {
  if (!isPlainObject(input)) {
    throw new HubConfigError(INVALID_CONFIG_MESSAGE);
  }

  const rawBaseUrl = input.baseUrl;
  const rawToken = input.token;

  if (typeof rawBaseUrl !== "string" || rawBaseUrl.trim().length === 0) {
    throw new HubConfigError(INVALID_CONFIG_MESSAGE);
  }
  if (typeof rawToken !== "string" || rawToken.trim().length === 0) {
    throw new HubConfigError(INVALID_CONFIG_MESSAGE);
  }

  const candidate = rawBaseUrl.trim();
  if (candidate.includes("?") || candidate.includes("#")) {
    throw new HubConfigError(INVALID_CONFIG_MESSAGE);
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new HubConfigError(INVALID_CONFIG_MESSAGE);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new HubConfigError(INVALID_CONFIG_MESSAGE);
  }
  if (!isLoopbackHostname(parsed.hostname)) {
    throw new HubConfigError(INVALID_CONFIG_MESSAGE);
  }
  if (
    parsed.username.length > 0 ||
    parsed.password.length > 0 ||
    parsed.search.length > 0 ||
    parsed.hash.length > 0
  ) {
    throw new HubConfigError(INVALID_CONFIG_MESSAGE);
  }
  if (parsed.href.includes("?") || parsed.href.includes("#")) {
    throw new HubConfigError(INVALID_CONFIG_MESSAGE);
  }

  const baseUrl = parsed.href.replace(/\/+$/, "");
  if (baseUrl.length === 0) {
    throw new HubConfigError(INVALID_CONFIG_MESSAGE);
  }

  return {
    baseUrl,
    token: rawToken,
  };
}

export function buildHttpUrl(
  config: HubConnectionConfig,
  path: string,
): string {
  if (typeof path !== "string" || !path.startsWith("/")) {
    throw new HubConfigError("invalid hub path");
  }
  const baseUrl = config.baseUrl.replace(/\/+$/, "");
  return `${baseUrl}${path}`;
}

export function buildWebSocketUrl(config: HubConnectionConfig): string {
  let parsed: URL;
  try {
    parsed = new URL(config.baseUrl);
  } catch {
    throw new HubConfigError(INVALID_CONFIG_MESSAGE);
  }
  parsed.protocol = parsed.protocol === "https:" ? "wss:" : "ws:";
  parsed.pathname = "/ws";
  parsed.search = "";
  parsed.hash = "";
  parsed.username = "";
  parsed.password = "";
  return parsed.href;
}

export function redactSecret(text: string, secret: string): string {
  if (secret.length === 0) {
    return text;
  }
  return text.split(secret).join("[redacted]");
}
