import { describe, it, expect, afterEach } from "vitest";
import { join } from "node:path";
import { mkdtemp, rm, mkdir, writeFile, symlink, lstat, readlink } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { matchesExclude, listSkillFiles, createTarGz, createZip } from "../src/archive.js";
import { computeFileDigest } from "../src/digest.js";

const execFileAsync = promisify(execFile);
const fixturesDir = join(import.meta.dirname, "..", "__fixtures__", "skills");
const simpleSkillDir = join(fixturesDir, "simple-skill");
const complexSkillDir = join(fixturesDir, "complex-skill");

const tempDirs: string[] = [];
async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "archive-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of tempDirs) {
    await rm(dir, { recursive: true, force: true });
  }
  tempDirs.length = 0;
});

describe("matchesExclude", () => {
  it("matches exact basename patterns", () => {
    expect(matchesExclude(".git", ".git", [".git"])).toBe(true);
    expect(matchesExclude(".gitignore", ".gitignore", [".gitignore"])).toBe(true);
  });

  it("does not match partial names", () => {
    expect(matchesExclude(".gitignore", ".gitignore", [".git"])).toBe(false);
    expect(matchesExclude(".gitt", ".gitt", [".git"])).toBe(false);
  });

  it("matches * wildcard patterns against basenames", () => {
    expect(matchesExclude("file.swp", "file.swp", ["*.swp"])).toBe(true);
    expect(matchesExclude("backup~", "backup~", ["*~"])).toBe(true);
    // Standard glob: * does not match leading dots
    expect(matchesExclude(".test.swp", ".test.swp", ["*.swp"])).toBe(false);
    expect(matchesExclude(".test.swp", ".test.swp", [".*.swp"])).toBe(true);
  });

  it("does not match non-matching wildcards", () => {
    expect(matchesExclude("file.txt", "file.txt", ["*.swp"])).toBe(false);
    expect(matchesExclude("file.swp.bak", "file.swp.bak", ["*.swp"])).toBe(false);
  });

  it("matches against multiple patterns", () => {
    const patterns = [".git", ".DS_Store", "*.swp"];
    expect(matchesExclude(".git", ".git", patterns)).toBe(true);
    expect(matchesExclude(".DS_Store", ".DS_Store", patterns)).toBe(true);
    expect(matchesExclude("x.swp", "x.swp", patterns)).toBe(true);
    expect(matchesExclude("SKILL.md", "SKILL.md", patterns)).toBe(false);
  });

  it("returns false for empty pattern list", () => {
    expect(matchesExclude("anything", "anything", [])).toBe(false);
  });

  it("handles patterns with dots correctly", () => {
    expect(matchesExclude("xDS_Store", "xDS_Store", [".DS_Store"])).toBe(false);
  });

  it("supports ? as a single-character glob wildcard", () => {
    expect(matchesExclude("a", "a", ["?"])).toBe(true);
    expect(matchesExclude("ab", "ab", ["?"])).toBe(false);
  });

  it("supports [abc] character classes", () => {
    expect(matchesExclude("a", "a", ["[abc]"])).toBe(true);
    expect(matchesExclude("d", "d", ["[abc]"])).toBe(false);
  });

  it("matches path patterns against relative path (not basename)", () => {
    // Pattern with "/" uses the relative path
    expect(matchesExclude("deploy.sh", "scripts/deploy.sh", ["scripts/*.sh"])).toBe(true);
    expect(matchesExclude("deploy.sh", "other/deploy.sh", ["scripts/*.sh"])).toBe(false);
  });

  it("matches basename patterns at any depth", () => {
    // Pattern without "/" uses the basename regardless of depth
    expect(matchesExclude(".git", ".git", [".git"])).toBe(true);
    expect(matchesExclude(".git", "subdir/.git", [".git"])).toBe(true);
  });
});

describe("listSkillFiles", () => {
  it("lists all files in a simple skill", async () => {
    const result = await listSkillFiles(simpleSkillDir, []);
    expect(result.files).toEqual(["SKILL.md"]);
    expect(result.isSingleFile).toBe(true);
  });

  it("lists all files in a complex skill", async () => {
    const result = await listSkillFiles(complexSkillDir, []);
    expect(result.files).toContain("SKILL.md");
    expect(result.files).toContain("scripts/deploy.sh");
    expect(result.files).toContain("references/COMMANDS.md");
    expect(result.isSingleFile).toBe(false);
  });

  it("returns files in sorted order", async () => {
    const result = await listSkillFiles(complexSkillDir, []);
    expect(result.files).toEqual([...result.files].sort());
  });

  it("excludes files matching patterns", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "SKILL.md"), "content");
    await writeFile(join(dir, ".gitignore"), "ignored");
    await writeFile(join(dir, "backup.swp"), "swap");
    await writeFile(join(dir, "notes~"), "tilde");

    const result = await listSkillFiles(dir, [".gitignore", "*.swp", "*~"]);
    expect(result.files).toEqual(["SKILL.md"]);
    expect(result.isSingleFile).toBe(true);
  });

  it("excludes files by path pattern (with /)", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "SKILL.md"), "content");
    await mkdir(join(dir, "scripts"), { recursive: true });
    await writeFile(join(dir, "scripts", "deploy.sh"), "script");
    await mkdir(join(dir, "docs"), { recursive: true });
    await writeFile(join(dir, "docs", "notes.sh"), "notes");

    // Pattern with / matches against relative path
    const result = await listSkillFiles(dir, ["scripts/*.sh"]);
    expect(result.files).toContain("SKILL.md");
    expect(result.files).not.toContain("scripts/deploy.sh");
    // docs/notes.sh should NOT be excluded (different path)
    expect(result.files).toContain("docs/notes.sh");
  });

  it("excludes directories matching patterns", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "SKILL.md"), "content");
    await mkdir(join(dir, ".git"), { recursive: true });
    await writeFile(join(dir, ".git", "config"), "git config");
    await mkdir(join(dir, "scripts"), { recursive: true });
    await writeFile(join(dir, "scripts", "run.sh"), "script");

    const result = await listSkillFiles(dir, [".git"]);
    expect(result.files).toEqual(["SKILL.md", "scripts/run.sh"]);
    expect(result.isSingleFile).toBe(false);
  });

  it("includes symlinks in file listing", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "SKILL.md"), "content");
    await writeFile(join(dir, "target.txt"), "target content");
    await symlink("target.txt", join(dir, "link.txt"));

    const result = await listSkillFiles(dir, []);
    expect(result.files).toContain("SKILL.md");
    expect(result.files).toContain("target.txt");
    expect(result.files).toContain("link.txt");
    expect(result.isSingleFile).toBe(false);
  });

  it("does not recurse into symlinked directories", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "SKILL.md"), "content");
    await mkdir(join(dir, "real-dir"), { recursive: true });
    await writeFile(join(dir, "real-dir", "file.txt"), "content");
    await symlink("real-dir", join(dir, "link-dir"));

    const result = await listSkillFiles(dir, []);
    expect(result.files).toContain("SKILL.md");
    expect(result.files).toContain("real-dir/file.txt");
    // Symlinked directory included as a leaf entry, not recursed
    expect(result.files).toContain("link-dir");
    expect(result.files).not.toContain("link-dir/file.txt");
  });

  it("never excludes SKILL.md regardless of patterns", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "SKILL.md"), "content");
    await writeFile(join(dir, "other.md"), "other");

    // Even with a pattern that matches SKILL.md, it should be preserved
    const result = await listSkillFiles(dir, ["*.md"]);
    expect(result.files).toContain("SKILL.md");
    expect(result.files).not.toContain("other.md");
  });

  it("identifies multi-file skill as not single-file", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "SKILL.md"), "content");
    await writeFile(join(dir, "extra.txt"), "extra");

    const result = await listSkillFiles(dir, []);
    expect(result.isSingleFile).toBe(false);
  });
});

describe("createTarGz", () => {
  it("creates a valid tar.gz archive", async () => {
    const outDir = await makeTempDir();
    const outputPath = join(outDir, "test.tar.gz");

    await createTarGz(
      complexSkillDir,
      ["SKILL.md", "references/COMMANDS.md", "scripts/deploy.sh"],
      outputPath,
    );

    // Verify archive contents
    const { stdout } = await execFileAsync("tar", ["-tzf", outputPath]);
    const entries = stdout
      .trim()
      .split("\n")
      .map((e) => e.replace(/\/$/, ""))
      .sort();

    expect(entries).toContain("SKILL.md");
    expect(entries).toContain("scripts/deploy.sh");
    expect(entries).toContain("references/COMMANDS.md");
  });

  it("does not include a wrapper directory", async () => {
    const outDir = await makeTempDir();
    const outputPath = join(outDir, "test.tar.gz");

    await createTarGz(complexSkillDir, ["SKILL.md"], outputPath);

    const { stdout } = await execFileAsync("tar", ["-tzf", outputPath]);
    const entries = stdout.trim().split("\n");

    // No entry should start with the skill directory name
    for (const entry of entries) {
      expect(entry.startsWith("complex-skill/")).toBe(false);
    }
  });

  it("produces deterministic archives", async () => {
    const outDir1 = await makeTempDir();
    const outDir2 = await makeTempDir();
    const output1 = join(outDir1, "test.tar.gz");
    const output2 = join(outDir2, "test.tar.gz");

    const files = ["SKILL.md", "references/COMMANDS.md", "scripts/deploy.sh"];
    await createTarGz(complexSkillDir, files, output1);
    await createTarGz(complexSkillDir, files, output2);

    const digest1 = await computeFileDigest(output1);
    const digest2 = await computeFileDigest(output2);
    expect(digest1).toBe(digest2);
  });

  it("preserves symlinks in tar.gz archives", async () => {
    const srcDir = await makeTempDir();
    await writeFile(join(srcDir, "SKILL.md"), "content");
    await writeFile(join(srcDir, "target.txt"), "target content");
    await symlink("target.txt", join(srcDir, "link.txt"));

    const outDir = await makeTempDir();
    const outputPath = join(outDir, "test.tar.gz");

    await createTarGz(srcDir, ["SKILL.md", "link.txt", "target.txt"], outputPath);

    // tar -tvzf shows symlinks with " -> "
    const { stdout } = await execFileAsync("tar", ["-tvzf", outputPath]);
    expect(stdout).toContain("link.txt");
    expect(stdout).toContain("-> target.txt");
  });
});

describe("createZip", () => {
  it("creates a valid zip archive", async () => {
    const outDir = await makeTempDir();
    const outputPath = join(outDir, "test.zip");

    await createZip(
      complexSkillDir,
      ["SKILL.md", "references/COMMANDS.md", "scripts/deploy.sh"],
      outputPath,
    );

    // Verify archive contents
    const { stdout } = await execFileAsync("unzip", ["-l", outputPath]);
    expect(stdout).toContain("SKILL.md");
    expect(stdout).toContain("scripts/deploy.sh");
    expect(stdout).toContain("references/COMMANDS.md");
  });

  it("produces deterministic archives", async () => {
    const outDir1 = await makeTempDir();
    const outDir2 = await makeTempDir();
    const output1 = join(outDir1, "test.zip");
    const output2 = join(outDir2, "test.zip");

    const files = ["SKILL.md", "references/COMMANDS.md", "scripts/deploy.sh"];
    await createZip(complexSkillDir, files, output1);
    await createZip(complexSkillDir, files, output2);

    const digest1 = await computeFileDigest(output1);
    const digest2 = await computeFileDigest(output2);
    expect(digest1).toBe(digest2);
  });

  it("preserves symlinks in zip archives", async () => {
    const srcDir = await makeTempDir();
    await writeFile(join(srcDir, "SKILL.md"), "content");
    await writeFile(join(srcDir, "target.txt"), "target content");
    await symlink("target.txt", join(srcDir, "link.txt"));

    const outDir = await makeTempDir();
    const outputPath = join(outDir, "test.zip");

    await createZip(srcDir, ["SKILL.md", "link.txt", "target.txt"], outputPath);

    // Extract and verify the symlink is preserved
    const extractDir = await makeTempDir();
    await execFileAsync("unzip", [outputPath, "-d", extractDir]);

    const linkStat = await lstat(join(extractDir, "link.txt"));
    expect(linkStat.isSymbolicLink()).toBe(true);
    const linkTarget = await readlink(join(extractDir, "link.txt"));
    expect(linkTarget).toBe("target.txt");
  });

  it("does not modify source files", async () => {
    const srcDir = await makeTempDir();
    await writeFile(join(srcDir, "SKILL.md"), "content");
    await writeFile(join(srcDir, "extra.txt"), "extra");

    const outDir = await makeTempDir();
    const outputPath = join(outDir, "test.zip");

    const { mtimeMs: beforeMs } = await import("node:fs").then((fs) =>
      fs.statSync(join(srcDir, "SKILL.md")),
    );

    await createZip(srcDir, ["SKILL.md", "extra.txt"], outputPath);

    const { mtimeMs: afterMs } = await import("node:fs").then((fs) =>
      fs.statSync(join(srcDir, "SKILL.md")),
    );

    expect(afterMs).toBe(beforeMs);
  });
});
