import matter from "gray-matter";

export interface SkillFrontmatter {
  name: string;
  description: string;
}

/**
 * Parse YAML frontmatter from SKILL.md content.
 * Requires `name` and `description` fields.
 */
export function parseFrontmatter(content: string, filePath: string): SkillFrontmatter {
  let parsed;
  try {
    parsed = matter(content);
  } catch (error) {
    throw new Error(
      `Malformed YAML frontmatter in ${filePath}: ${error instanceof Error ? error.message : error}`,
      { cause: error },
    );
  }

  const { data } = parsed;

  if (!data.name || typeof data.name !== "string") {
    throw new Error(`Missing or invalid 'name' in frontmatter: ${filePath}`);
  }
  if (!data.description || typeof data.description !== "string") {
    throw new Error(`Missing or invalid 'description' in frontmatter: ${filePath}`);
  }

  return { name: data.name, description: data.description };
}
