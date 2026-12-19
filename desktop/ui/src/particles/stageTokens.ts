import type { ParticleState } from "./types";

export interface ParticleStageTokens {
  canvasColor: string;
  stateColors: Record<ParticleState, string>;
  particleSize: number;
}

const MAX_VAR_RESOLUTION_DEPTH = 16;

const VAR_REFERENCE_PATTERN =
  /^var\(\s*(--[A-Za-z0-9_-]+)\s*(?:,\s*([\s\S]+))?\)$/;

const HEX_COLOR_PATTERN = /^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

const RGB_COLOR_PATTERN = /^rgba?\(\s*([\s\S]*?)\s*\)$/i;

function channelToHex(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, "0");
}

function parseHexColor(value: string): string | null {
  const match = HEX_COLOR_PATTERN.exec(value);
  if (!match) return null;

  const digits = match[1]!.toLowerCase();
  if (digits.length === 3 || digits.length === 4) {
    return `#${digits[0]}${digits[0]}${digits[1]}${digits[1]}${digits[2]}${digits[2]}`;
  }

  return `#${digits.slice(0, 6)}`;
}

function parseRgbChannel(token: string, variableName: string): number {
  const trimmed = token.trim();
  const isPercent = trimmed.endsWith("%");
  const numeric = Number.parseFloat(isPercent ? trimmed.slice(0, -1) : trimmed);

  if (!Number.isFinite(numeric)) {
    throw new Error(
      `Invalid color channel in CSS variable ${variableName}: "${token}"`,
    );
  }

  const value = isPercent ? (numeric / 100) * 255 : numeric;
  if (value < 0 || value > 255) {
    throw new Error(
      `Color channel out of range in CSS variable ${variableName}: "${token}"`,
    );
  }

  return Math.round(value);
}

function validateAlpha(token: string, variableName: string): void {
  const trimmed = token.trim();
  const isPercent = trimmed.endsWith("%");
  const numeric = Number.parseFloat(isPercent ? trimmed.slice(0, -1) : trimmed);

  if (!Number.isFinite(numeric) || numeric < 0 || numeric > (isPercent ? 100 : 1)) {
    throw new Error(
      `Invalid alpha channel in CSS variable ${variableName}: "${token}"`,
    );
  }
}

function parseRgbColor(value: string, variableName: string): string | null {
  const match = RGB_COLOR_PATTERN.exec(value);
  if (!match) return null;

  const body = match[1]!.trim();
  let channels: string[];
  let alpha: string | undefined;

  if (body.includes(",")) {
    const parts = body.split(",").map((part) => part.trim());
    if (parts.length !== 3 && parts.length !== 4) {
      throw new Error(
        `Invalid rgb() color in CSS variable ${variableName}: "${value}"`,
      );
    }
    channels = parts.slice(0, 3);
    alpha = parts[3];
  } else {
    const slashParts = body.split("/");
    if (slashParts.length > 2) {
      throw new Error(
        `Invalid rgb() color in CSS variable ${variableName}: "${value}"`,
      );
    }
    channels = slashParts[0]!.trim().split(/\s+/).filter(Boolean);
    alpha = slashParts[1]?.trim();
    if (channels.length !== 3) {
      throw new Error(
        `Invalid rgb() color in CSS variable ${variableName}: "${value}"`,
      );
    }
  }

  if (alpha !== undefined) {
    validateAlpha(alpha, variableName);
  }

  const [red, green, blue] = channels.map((channel) =>
    parseRgbChannel(channel, variableName),
  );

  return `#${channelToHex(red!)}${channelToHex(green!)}${channelToHex(blue!)}`;
}

function normalizeColor(value: string, variableName: string): string {
  const trimmed = value.trim();
  if (trimmed === "") {
    throw new Error(`Invalid color value for CSS variable ${variableName}`);
  }

  const hex = parseHexColor(trimmed);
  if (hex !== null) return hex;

  const rgb = parseRgbColor(trimmed, variableName);
  if (rgb !== null) return rgb;

  throw new Error(
    `Invalid color value for CSS variable ${variableName}: "${value}"`,
  );
}

function resolveRawValue(
  read: (name: string) => string,
  rawValue: string,
  variableName: string,
  depth: number,
  stack: string[],
): string {
  const trimmed = rawValue.trim();
  const match = VAR_REFERENCE_PATTERN.exec(trimmed);
  if (!match) return trimmed;

  const referencedName = match[1]!;
  const fallback = match[2]?.trim();

  try {
    return resolveVariable(read, referencedName, depth + 1, stack);
  } catch (error) {
    if (fallback !== undefined && fallback !== "") {
      return resolveRawValue(read, fallback, variableName, depth + 1, stack);
    }

    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `CSS variable ${variableName} could not be resolved: ${reason}`,
    );
  }
}

function resolveVariable(
  read: (name: string) => string,
  name: string,
  depth: number,
  stack: string[],
): string {
  if (depth > MAX_VAR_RESOLUTION_DEPTH) {
    throw new Error(
      `CSS variable ${name} exceeded the maximum var() resolution depth`,
    );
  }

  if (stack.includes(name)) {
    throw new Error(`CSS variable ${name} has a cyclic var() reference`);
  }

  const raw = read(name).trim();
  if (raw === "") {
    throw new Error(`Missing CSS variable ${name}`);
  }

  return resolveRawValue(read, raw, name, depth, [...stack, name]);
}

function readRequiredValue(read: (name: string) => string, name: string): string {
  try {
    return resolveVariable(read, name, 0, []);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    if (reason.includes(name)) {
      throw new Error(reason);
    }
    throw new Error(`Invalid CSS variable ${name}: ${reason}`);
  }
}

function readColorToken(read: (name: string) => string, name: string): string {
  const raw = readRequiredValue(read, name);
  return normalizeColor(raw, name);
}

function readParticleSize(read: (name: string) => string): number {
  const name = "--particle-size";
  let raw: string;
  try {
    raw = readRequiredValue(read, name);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(reason.includes(name) ? reason : `Invalid CSS variable ${name}: ${reason}`);
  }

  const size = Number.parseFloat(raw);
  if (!Number.isFinite(size) || size <= 0) {
    throw new Error(
      `Invalid CSS variable ${name}: expected a positive finite number, received "${raw}"`,
    );
  }

  return size;
}

export function parseParticleStageTokens(
  read: (name: string) => string,
): ParticleStageTokens {
  return {
    canvasColor: readColorToken(read, "--surface-canvas"),
    stateColors: {
      idle: readColorToken(read, "--particle-idle-color"),
      listening: readColorToken(read, "--particle-listening-color"),
      thinking: readColorToken(read, "--particle-thinking-color"),
    },
    particleSize: readParticleSize(read),
  };
}

export function readParticleStageTokens(element: Element): ParticleStageTokens {
  const styles =
    typeof getComputedStyle === "function"
      ? getComputedStyle(element)
      : null;

  return parseParticleStageTokens((name) => {
    const value = styles?.getPropertyValue(name) ?? "";
    if (value.trim() !== "") return value;
    if (typeof document !== "undefined") {
      return getComputedStyle(document.documentElement).getPropertyValue(name);
    }
    return value;
  });
}
