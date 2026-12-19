import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const FIXED_FILES = [
  "desktop/ui/src/contract/generated.ts",
  "desktop/ui/src/contract/dispatch.test.ts",
  "desktop/ui/src/contract/fixtures.test.ts",
];

const FIXTURES_DIR = "contract/fixtures";

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function listFiles(root: string, dir = root): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFiles(root, fullPath)));
    } else if (entry.isFile()) {
      files.push(relative(root, fullPath).replaceAll("\\", "/"));
    }
  }
  return files;
}

async function main(): Promise<void> {
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const repoRoot = resolve(scriptDir, "../../..");
  const sourceRoot = process.env.TESSIK_REPO
    ? resolve(process.env.TESSIK_REPO)
    : resolve(repoRoot, "..", "tessik");

  if (!(await exists(sourceRoot))) {
    console.error(
      `contract:check failed: source repo not found at ${sourceRoot} (set TESSIK_REPO to the Tessik repo path)`,
    );
    process.exit(1);
  }

  const errors: string[] = [];
  let compared = 0;

  const comparePath = async (relPath: string): Promise<void> => {
    const sourcePath = resolve(sourceRoot, relPath);
    const localPath = resolve(repoRoot, relPath);
    const [sourceExists, localExists] = await Promise.all([
      exists(sourcePath),
      exists(localPath),
    ]);
    if (!sourceExists && !localExists) {
      errors.push(`missing source and local: ${relPath}`);
      return;
    }
    if (!sourceExists) {
      errors.push(`missing source: ${relPath} (${sourcePath})`);
      return;
    }
    if (!localExists) {
      errors.push(`missing local: ${relPath} (${localPath})`);
      return;
    }
    try {
      const [sourceBytes, localBytes] = await Promise.all([
        readFile(sourcePath),
        readFile(localPath),
      ]);
      if (!sourceBytes.equals(localBytes)) {
        errors.push(`content mismatch: ${relPath}`);
      } else {
        compared += 1;
      }
    } catch (error) {
      errors.push(
        `unreadable: ${relPath} (${error instanceof Error ? error.message : String(error)})`,
      );
    }
  };

  for (const relPath of FIXED_FILES) {
    await comparePath(relPath);
  }

  const sourceFixtures = resolve(sourceRoot, FIXTURES_DIR);
  const localFixtures = resolve(repoRoot, FIXTURES_DIR);
  const sourceHasFixtures = await exists(sourceFixtures);
  const localHasFixtures = await exists(localFixtures);

  if (!sourceHasFixtures && !localHasFixtures) {
    errors.push(`missing source and local: ${FIXTURES_DIR}`);
  } else if (!sourceHasFixtures) {
    errors.push(`missing source: ${FIXTURES_DIR} (${sourceFixtures})`);
  } else if (!localHasFixtures) {
    errors.push(`missing local: ${FIXTURES_DIR} (${localFixtures})`);
  } else {
    let sourceFiles: string[] = [];
    let localFiles: string[] = [];
    try {
      sourceFiles = await listFiles(sourceFixtures);
    } catch (error) {
      errors.push(
        `unreadable source: ${FIXTURES_DIR} (${error instanceof Error ? error.message : String(error)})`,
      );
    }
    try {
      localFiles = await listFiles(localFixtures);
    } catch (error) {
      errors.push(
        `unreadable local: ${FIXTURES_DIR} (${error instanceof Error ? error.message : String(error)})`,
      );
    }

    const sourceSet = new Set(sourceFiles);
    const localSet = new Set(localFiles);
    for (const rel of [...sourceSet].sort()) {
      if (!localSet.has(rel)) {
        errors.push(`missing local: ${FIXTURES_DIR}/${rel}`);
      }
    }
    for (const rel of [...localSet].sort()) {
      if (!sourceSet.has(rel)) {
        errors.push(`extra local: ${FIXTURES_DIR}/${rel}`);
      }
    }
    for (const rel of [...sourceSet].sort()) {
      if (localSet.has(rel)) {
        await comparePath(`${FIXTURES_DIR}/${rel}`);
      }
    }
  }

  if (errors.length > 0) {
    for (const message of errors) {
      console.error(`contract:check failed: ${message}`);
    }
    process.exit(1);
  }

  console.log(`contract:check ok (${compared} files)`);
}

if (import.meta.main) {
  await main();
}
