import { describe, it, expect, afterEach } from "vitest";
import { join } from "node:path";
import { mkdtemp, rm, mkdir, writeFile, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { discoverSkills } from "../src/discover.js";

const fixturesDir = join(import.meta.dirname, "..", "__fixtures__", "skills");

const tempDirs: string[] = [];
async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "discover-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of tempDirs) {
    await rm(dir, { recursive: true, force: true });
  }
  tempDirs.length = 0;
});

describe("discoverSkills", () => {
  it("discovers skills containing SKILL.md", async () => {
    const result = await discoverSkills([fixturesDir]);
    expect(result.skills).toHaveLength(2);
    expect(result.skills.map((s) => s.name)).toEqual(["complex-skill", "simple-skill"]);
    expect(result.emptyDirs).toHaveLength(0);
  });

  it("returns results sorted by name", async () => {
    const result = await discoverSkills([fixturesDir]);
    const names = result.skills.map((s) => s.name);
    expect(names).toEqual([...names].toSorted());
  });

  it("reports empty directories", async () => {
    const emptyDir = await makeTempDir();
    const result = await discoverSkills([emptyDir]);
    expect(result.skills).toHaveLength(0);
    expect(result.emptyDirs).toContain(emptyDir);
  });

  it("handles multiple input directories", async () => {
    const extraDir = await makeTempDir();
    const skillDir = join(extraDir, "extra-skill");
    await mkdir(skillDir, { recursive: true });
    await writeFile(
      join(skillDir, "SKILL.md"),
      "---\nname: extra\ndescription: Extra skill\n---\n",
    );

    const result = await discoverSkills([fixturesDir, extraDir]);
    expect(result.skills).toHaveLength(3);
    expect(result.skills.map((s) => s.name)).toContain("extra-skill");
    expect(result.emptyDirs).toHaveLength(0);
  });

  it("ignores subdirectories without SKILL.md", async () => {
    const dir = await makeTempDir();
    await mkdir(join(dir, "has-skill"), { recursive: true });
    await writeFile(join(dir, "has-skill", "SKILL.md"), "---\nname: x\ndescription: x\n---\n");
    await mkdir(join(dir, "no-skill"), { recursive: true });
    await writeFile(join(dir, "no-skill", "README.md"), "# Not a skill");

    const result = await discoverSkills([dir]);
    expect(result.skills).toHaveLength(1);
    expect(result.skills[0].name).toBe("has-skill");
  });

  it("discovers symlinked skill directories", async () => {
    const dir = await makeTempDir();
    // Create a real skill directory
    const realDir = join(dir, "real-skill");
    await mkdir(realDir, { recursive: true });
    await writeFile(join(realDir, "SKILL.md"), "---\nname: real\ndescription: real\n---\n");
    // Symlink to it
    await symlink(realDir, join(dir, "linked-skill"));

    const result = await discoverSkills([dir]);
    expect(result.skills).toHaveLength(2);
    expect(result.skills.map((s) => s.name)).toContain("linked-skill");
    expect(result.skills.map((s) => s.name)).toContain("real-skill");
  });

  it("skips broken symlinks gracefully", async () => {
    const dir = await makeTempDir();
    // Create a valid skill
    await mkdir(join(dir, "good-skill"), { recursive: true });
    await writeFile(
      join(dir, "good-skill", "SKILL.md"),
      "---\nname: good\ndescription: good\n---\n",
    );
    // Create a broken symlink (target doesn't exist)
    await symlink("/nonexistent/path", join(dir, "broken-link"));

    const result = await discoverSkills([dir]);
    expect(result.skills).toHaveLength(1);
    expect(result.skills[0].name).toBe("good-skill");
  });

  it("ignores files (non-directories) in the input directory", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "stray-file.txt"), "not a skill");
    await mkdir(join(dir, "real-skill"), { recursive: true });
    await writeFile(
      join(dir, "real-skill", "SKILL.md"),
      "---\nname: real\ndescription: real\n---\n",
    );

    const result = await discoverSkills([dir]);
    expect(result.skills).toHaveLength(1);
    expect(result.skills[0].name).toBe("real-skill");
  });
});
