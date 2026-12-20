import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { buildBridgeText } from "./build-bridge";
import {
  FRAME_BRIDGE_SHA256,
  FRAME_BRIDGE_SCRIPT,
} from "../src/frames/bridgeScript";

const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
const COMMITTED_BRIDGE_URL = new URL(
  "../../../resources/bridge/bridge.js",
  import.meta.url,
);

export function computeBridgeSha256(): string {
  return createHash("sha256").update(FRAME_BRIDGE_SCRIPT, "utf8").digest("hex");
}

export function assertBridgeHashPinned(): void {
  const computed = computeBridgeSha256();
  const pinned = FRAME_BRIDGE_SHA256;
  if (!SHA256_HEX_PATTERN.test(pinned)) {
    throw new Error(
      `bridge sha256 pin is not 64 lowercase hex characters: pinned=${pinned} computed=${computed}`,
    );
  }
  if (pinned !== computed) {
    throw new Error(
      `bridge sha256 pin mismatch: pinned=${pinned} computed=${computed}`,
    );
  }
}

export async function assertBridgeBundlePinned(): Promise<void> {
  const built = await buildBridgeText();
  const committedBytes = await readFile(COMMITTED_BRIDGE_URL);
  const committed = committedBytes.toString("utf8");

  if (built !== committed) {
    throw new Error(
      "bridge bundle mismatch: built bundle text differs from committed resources/bridge/bridge.js",
    );
  }
  if (committed !== FRAME_BRIDGE_SCRIPT) {
    throw new Error(
      "bridge generated script mismatch: committed resources/bridge/bridge.js differs from generated FRAME_BRIDGE_SCRIPT",
    );
  }
  const committedSha256 = createHash("sha256")
    .update(committedBytes)
    .digest("hex");
  if (committedSha256 !== FRAME_BRIDGE_SHA256) {
    throw new Error(
      `bridge bundle sha256 mismatch: committed=${committedSha256} generated=${FRAME_BRIDGE_SHA256}`,
    );
  }
}

if (import.meta.main) {
  try {
    await assertBridgeBundlePinned();
    assertBridgeHashPinned();
    console.log(`bridge:check ok (${FRAME_BRIDGE_SHA256})`);
  } catch (error) {
    console.error(
      `bridge:check failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
}
