import { readdir, access, stat } from "node:fs/promises";
import { join } from "node:path";

export interface DiscoveredSkill {
  /** Directory name, used as the skill identifier in output paths */
  name: string;
  /** Absolute path to the skill directory */
  directory: string;
}

export interface DiscoveryResult {
  skills: DiscoveredSkill[];
  /** Input directories that contained no skills */
  emptyDirs: string[];
}

/**
 * Discover skills by finding `*\/SKILL.md` in each input directory.
 * Each subdirectory containing a SKILL.md is treated as one skill.
 * Results are sorted by name for deterministic output.
 */
export async function discoverSkills(inputDirs: string[]): Promise<DiscoveryResult> {
  const skills: DiscoveredSkill[] = [];
  const emptyDirs: string[] = [];

  for (const dir of inputDirs) {
    let found = 0;
    const entries = await readdir(dir, { withFileTypes: true });

    for (const entry of entries) {
      // Support both real directories and symlinks to directories
      let isDir = entry.isDirectory();
      if (!isDir && entry.isSymbolicLink()) {
        try {
          const target = await stat(join(dir, entry.name));
          isDir = target.isDirectory();
        } catch {
          // Broken symlink — skip like a non-directory entry
        }
      }
      if (!isDir) continue;

      const skillMdPath = join(dir, entry.name, "SKILL.md");
      try {
        await access(skillMdPath);
        skills.push({ name: entry.name, directory: join(dir, entry.name) });
        found++;
      } catch {
        // Subdirectory does not contain SKILL.md — skip
      }
    }

    if (found === 0) {
      emptyDirs.push(dir);
    }
  }

  // Codepoint-based sort for determinism across locales
  skills.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { skills, emptyDirs };
}
