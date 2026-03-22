import { describe, it, expect } from "vitest";
import { join } from "node:path";
import { computeDigest, computeFileDigest } from "../src/digest.js";

const fixturesDir = join(import.meta.dirname, "..", "__fixtures__", "skills");

describe("computeDigest", () => {
  it("computes correct SHA-256 for known input", () => {
    const data = Buffer.from("hello world");
    const digest = computeDigest(data);
    expect(digest).toBe("sha256:b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9");
  });

  it("returns the sha256:{hex} format", () => {
    const digest = computeDigest(Buffer.from("test"));
    expect(digest).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("returns different digests for different inputs", () => {
    const d1 = computeDigest(Buffer.from("a"));
    const d2 = computeDigest(Buffer.from("b"));
    expect(d1).not.toBe(d2);
  });

  it("returns the same digest for the same input", () => {
    const d1 = computeDigest(Buffer.from("deterministic"));
    const d2 = computeDigest(Buffer.from("deterministic"));
    expect(d1).toBe(d2);
  });

  it("handles empty buffer", () => {
    const digest = computeDigest(Buffer.alloc(0));
    expect(digest).toMatch(/^sha256:[0-9a-f]{64}$/);
    // SHA-256 of empty string is well-known
    expect(digest).toBe("sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });
});

describe("computeFileDigest", () => {
  it("computes digest of a fixture file", async () => {
    const filePath = join(fixturesDir, "simple-skill", "SKILL.md");
    const digest = await computeFileDigest(filePath);
    expect(digest).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("returns consistent results for the same file", async () => {
    const filePath = join(fixturesDir, "simple-skill", "SKILL.md");
    const d1 = await computeFileDigest(filePath);
    const d2 = await computeFileDigest(filePath);
    expect(d1).toBe(d2);
  });

  it("throws for non-existent file", async () => {
    await expect(computeFileDigest("/nonexistent/file")).rejects.toThrow();
  });
});
