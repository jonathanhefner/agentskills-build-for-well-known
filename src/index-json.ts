const SCHEMA_URI = "https://schemas.agentskills.io/discovery/0.2.0/schema.json";

export interface SkillEntry {
  name: string;
  type: "skill-md" | "archive";
  description: string;
  url: string;
  digest: string;
}

export interface IndexJson {
  $schema: string;
  skills: SkillEntry[];
}

/** Build the index.json content string from an array of skill entries. */
export function buildIndexJson(skills: SkillEntry[]): string {
  const index: IndexJson = {
    $schema: SCHEMA_URI,
    skills,
  };
  return JSON.stringify(index, null, 2) + "\n";
}
