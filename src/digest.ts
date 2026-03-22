import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

/** Compute SHA-256 digest of a buffer, formatted as `sha256:{hex}`. */
export function computeDigest(data: Buffer): string {
  const hash = createHash("sha256").update(data).digest("hex");
  return `sha256:${hash}`;
}

/** Compute SHA-256 digest of a file, formatted as `sha256:{hex}`. */
export async function computeFileDigest(filePath: string): Promise<string> {
  const data = await readFile(filePath);
  return computeDigest(data);
}
