import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const MIRROR_ALGORITHM = "sha256" as const;
export const MIRROR_MANIFEST_PATH = "contract/mirror.sha256.json";
export const FIXTURES_DIR = "contract/fixtures";

export const FIXED_CONTRACT_FILES = [
  "desktop/ui/src/contract/generated.ts",
  "desktop/ui/src/contract/dispatch.test.ts",
  "desktop/ui/src/contract/fixtures.test.ts",
] as const;

export type MirrorAlgorithm = typeof MIRROR_ALGORITHM;

export interface MirrorManifest {
  algorithm: MirrorAlgorithm;
  files: Record<string, string>;
}

export interface MirrorManifestParseResult {
  manifest: MirrorManifest | null;
  errors: string[];
}

export interface MirrorVerifyResult {
  ok: boolean;
  errors: string[];
  checked: number;
}

const SHA256_HEX = /^[0-9a-f]{64}$/;

function comparePosixPaths(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function listFilesRecursive(root: string, dir = root): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFilesRecursive(root, fullPath)));
    } else if (entry.isFile()) {
      files.push(relative(root, fullPath).replaceAll("\\", "/"));
    }
  }
  return files;
}

/**
 * Returns every tracked contract mirror file as a repo-relative POSIX path,
 * sorted lexicographically.
 */
export async function collectMirrorFiles(repoRoot: string): Promise<string[]> {
  const fixtureFiles = await listFilesRecursive(resolve(repoRoot, FIXTURES_DIR));
  const tracked = [
    ...FIXED_CONTRACT_FILES,
    ...fixtureFiles.map((relPath) => `${FIXTURES_DIR}/${relPath}`),
  ];
  return [...new Set(tracked)].sort(comparePosixPaths);
}

export async function buildMirrorManifest(
  repoRoot: string,
  files?: readonly string[],
): Promise<MirrorManifest> {
  const trackedFiles = files
    ? [...new Set(files)].sort(comparePosixPaths)
    : await collectMirrorFiles(repoRoot);

  const hashes: Record<string, string> = {};
  for (const relPath of trackedFiles) {
    let bytes: Buffer;
    try {
      bytes = await readFile(resolve(repoRoot, relPath));
    } catch (error) {
      throw new Error(
        `missing tracked file: ${relPath} (${errorMessage(error)})`,
      );
    }
    hashes[relPath] = sha256Hex(bytes);
  }

  return {
    algorithm: MIRROR_ALGORITHM,
    files: hashes,
  };
}

export function serializeMirrorManifest(manifest: MirrorManifest): string {
  const sortedFiles: Record<string, string> = {};
  for (const relPath of Object.keys(manifest.files).sort(comparePosixPaths)) {
    sortedFiles[relPath] = manifest.files[relPath]!;
  }
  return `${JSON.stringify(
    { algorithm: manifest.algorithm, files: sortedFiles },
    null,
    2,
  )}\n`;
}

function validateMirrorManifest(value: unknown): MirrorManifestParseResult {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {
      manifest: null,
      errors: ["manifest: expected a JSON object"],
    };
  }

  const record = value as Record<string, unknown>;
  const errors: string[] = [];

  if (record.algorithm !== MIRROR_ALGORITHM) {
    errors.push(
      `manifest: unsupported algorithm ${JSON.stringify(record.algorithm)} (expected "${MIRROR_ALGORITHM}")`,
    );
  }

  const filesValue = record.files;
  if (
    typeof filesValue !== "object" ||
    filesValue === null ||
    Array.isArray(filesValue)
  ) {
    errors.push("manifest: files must be an object mapping paths to hashes");
    return { manifest: null, errors };
  }

  const files: Record<string, string> = {};
  for (const [relPath, hash] of Object.entries(
    filesValue as Record<string, unknown>,
  )) {
    if (typeof hash !== "string" || !SHA256_HEX.test(hash)) {
      errors.push(
        `manifest: invalid sha256 hash for ${relPath}: ${JSON.stringify(hash)}`,
      );
      continue;
    }
    files[relPath] = hash;
  }

  if (errors.length > 0) {
    return { manifest: null, errors };
  }

  return {
    manifest: {
      algorithm: MIRROR_ALGORITHM,
      files,
    },
    errors: [],
  };
}

export function parseMirrorManifest(raw: string): MirrorManifestParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return {
      manifest: null,
      errors: [`manifest: invalid JSON (${errorMessage(error)})`],
    };
  }
  return validateMirrorManifest(parsed);
}

/**
 * Compares the manifest computed from current tracked files against the
 * manifest read from disk (raw JSON text or an already parsed value).
 */
export function verifyMirrorManifest(
  actual: MirrorManifest,
  expected: string | unknown,
): MirrorVerifyResult {
  const parsed =
    typeof expected === "string"
      ? parseMirrorManifest(expected)
      : validateMirrorManifest(expected);
  const errors = [...parsed.errors];

  if (parsed.manifest === null) {
    return { ok: false, errors, checked: 0 };
  }

  if (actual.algorithm !== parsed.manifest.algorithm) {
    errors.push(
      `manifest: algorithm mismatch (manifest ${parsed.manifest.algorithm}, expected ${actual.algorithm})`,
    );
  }

  const actualFiles = actual.files;
  const expectedFiles = parsed.manifest.files;
  const actualPaths = Object.keys(actualFiles).sort(comparePosixPaths);
  const expectedPaths = Object.keys(expectedFiles).sort(comparePosixPaths);
  const actualSet = new Set(actualPaths);
  const expectedSet = new Set(expectedPaths);

  for (const relPath of actualPaths) {
    if (!expectedSet.has(relPath)) {
      errors.push(`manifest: missing entry for tracked file: ${relPath}`);
    }
  }

  for (const relPath of expectedPaths) {
    if (!actualSet.has(relPath)) {
      errors.push(`manifest: extra entry for untracked file: ${relPath}`);
    }
  }

  for (const relPath of actualPaths) {
    if (!expectedSet.has(relPath)) {
      continue;
    }
    const actualHash = actualFiles[relPath]!;
    const expectedHash = expectedFiles[relPath]!;
    if (actualHash !== expectedHash) {
      errors.push(
        `manifest: hash mismatch for ${relPath} (manifest ${expectedHash}, actual ${actualHash})`,
      );
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    checked: actualPaths.length,
  };
}

async function main(argv: readonly string[]): Promise<number> {
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const repoRoot = resolve(scriptDir, "../../..");
  const args = argv.slice(2);
  const unknownArgs = args.filter((arg) => arg !== "--write");
  if (unknownArgs.length > 0) {
    console.error(
      `contract:mirror:check failed: unknown argument(s): ${unknownArgs.join(", ")}`,
    );
    return 1;
  }

  const writeMode = args.includes("--write");
  const manifestPath = resolve(repoRoot, MIRROR_MANIFEST_PATH);

  try {
    if (writeMode) {
      const manifest = await buildMirrorManifest(repoRoot);
      await mkdir(dirname(manifestPath), { recursive: true });
      await writeFile(manifestPath, serializeMirrorManifest(manifest), "utf8");
      console.log(
        `contract:mirror:write ok (${Object.keys(manifest.files).length} files)`,
      );
      return 0;
    }

    const actual = await buildMirrorManifest(repoRoot);
    let raw: string;
    try {
      raw = await readFile(manifestPath, "utf8");
    } catch (error) {
      console.error(
        `contract:mirror:check failed: unable to read manifest ${MIRROR_MANIFEST_PATH} (${errorMessage(error)})`,
      );
      return 1;
    }

    const result = verifyMirrorManifest(actual, raw);
    if (!result.ok) {
      console.error("contract:mirror:check failed:");
      for (const error of result.errors) {
        console.error(`  - ${error}`);
      }
      return 1;
    }

    console.log(`contract:mirror:check ok (${result.checked} files)`);
    return 0;
  } catch (error) {
    console.error(
      `contract:mirror:${writeMode ? "write" : "check"} failed: ${errorMessage(error)}`,
    );
    return 1;
  }
}

if (import.meta.main) {
  process.exit(await main(process.argv));
}
