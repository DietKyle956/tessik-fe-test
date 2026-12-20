import { createHash } from "node:crypto";
import {
  FRAME_BRIDGE_SHA256,
  FRAME_BRIDGE_SCRIPT,
} from "../src/frames/bridgeScript";

const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;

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

if (import.meta.main) {
  try {
    assertBridgeHashPinned();
    console.log(`bridge:check ok (${FRAME_BRIDGE_SHA256})`);
  } catch (error) {
    console.error(
      `bridge:check failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
}
