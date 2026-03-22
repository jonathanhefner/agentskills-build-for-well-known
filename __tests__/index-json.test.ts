import { describe, it, expect } from "vitest";
import { buildIndexJson, type SkillEntry } from "../src/index-json.js";

describe("buildIndexJson", () => {
  it("includes the correct $schema", () => {
    const json = buildIndexJson([]);
    const parsed = JSON.parse(json);
    expect(parsed.$schema).toBe("https://schemas.agentskills.io/discovery/0.2.0/schema.json");
  });

  it("includes all skill entries", () => {
    const skills: SkillEntry[] = [
      {
        name: "skill-a",
        type: "skill-md",
        description: "Skill A",
        url: "skill-a/SKILL.md",
        digest: "sha256:aaa",
      },
      {
        name: "skill-b",
        type: "archive",
        description: "Skill B",
        url: "skill-b.tar.gz",
        digest: "sha256:bbb",
      },
    ];

    const json = buildIndexJson(skills);
    const parsed = JSON.parse(json);

    expect(parsed.skills).toHaveLength(2);
    expect(parsed.skills[0].name).toBe("skill-a");
    expect(parsed.skills[0].type).toBe("skill-md");
    expect(parsed.skills[1].name).toBe("skill-b");
    expect(parsed.skills[1].type).toBe("archive");
  });

  it("preserves all fields in skill entries", () => {
    const skill: SkillEntry = {
      name: "test-skill",
      type: "skill-md",
      description: "A test skill.",
      url: "test-skill/SKILL.md",
      digest: "sha256:abc123",
    };

    const parsed = JSON.parse(buildIndexJson([skill]));
    const entry = parsed.skills[0];

    expect(entry.name).toBe(skill.name);
    expect(entry.type).toBe(skill.type);
    expect(entry.description).toBe(skill.description);
    expect(entry.url).toBe(skill.url);
    expect(entry.digest).toBe(skill.digest);
  });

  it("handles empty skills array", () => {
    const parsed = JSON.parse(buildIndexJson([]));
    expect(parsed.skills).toEqual([]);
  });

  it("produces pretty-printed JSON with trailing newline", () => {
    const json = buildIndexJson([]);
    expect(json).toContain("\n");
    expect(json.endsWith("\n")).toBe(true);
    // Verify it's indented (pretty-printed)
    expect(json).toContain("  ");
  });

  it("produces valid JSON", () => {
    const skills: SkillEntry[] = [
      {
        name: 'skill-with-"quotes"',
        type: "skill-md",
        description: "Description with special chars: <>&",
        url: "skill/SKILL.md",
        digest: "sha256:abc",
      },
    ];
    expect(() => JSON.parse(buildIndexJson(skills))).not.toThrow();
  });
});
