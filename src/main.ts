import * as core from "@actions/core";
import { resolve, join } from "node:path";
import { readFile, mkdir, copyFile, stat, writeFile } from "node:fs/promises";

import { discoverSkills } from "./discover.js";
import { parseFrontmatter } from "./frontmatter.js";
import { listSkillFiles, createTarGz, createZip, type ArchiveFormat } from "./archive.js";
import { computeFileDigest } from "./digest.js";
import { buildIndexJson, type SkillEntry } from "./index-json.js";

export interface ActionConfig {
  skillDirs: string[];
  outputDir: string;
  archiveFormat: ArchiveFormat;
  excludePatterns: string[];
}

export interface ActionResult {
  outputDir: string;
  skillCount: number;
  skills: SkillEntry[];
}

/** Entry point called from index.ts. Reads inputs, runs build, sets outputs. */
export async function run(): Promise<void> {
  try {
    const skillDirs = core
      .getInput("skills", { required: true })
      .split("\n")
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .map((s) => resolve(s));

    const outputDir = resolve(core.getInput("output") || ".well-known/agent-skills");

    const archiveFormat = core.getInput("archive-format") || "tar.gz";
    if (archiveFormat !== "tar.gz" && archiveFormat !== "zip") {
      throw new Error(`Invalid archive-format: "${archiveFormat}". Must be "tar.gz" or "zip".`);
    }

    const excludePatterns = core
      .getInput("archive-exclude")
      .split("\n")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    const result = await build({
      skillDirs,
      outputDir,
      archiveFormat,
      excludePatterns,
    });

    core.setOutput("output-directory", result.outputDir);
  } catch (error) {
    core.setFailed(error instanceof Error ? error.message : String(error));
  }
}

/**
 * Core build logic. Exported separately so tests can call it directly
 * without mocking @actions/core input/output handling.
 *
 * Uses core.info/warning/startGroup/endGroup for logging only —
 * these write to stdout and are harmless in test environments.
 */
export async function build(config: ActionConfig): Promise<ActionResult> {
  const { skills: discovered, emptyDirs } = await discoverSkills(config.skillDirs);

  for (const dir of emptyDirs) {
    core.warning(`No skills found in: ${dir}`);
  }

  if (discovered.length === 0) {
    throw new Error("No SKILL.md files found in any input directory");
  }

  // Check for duplicate skill directory names across input directories
  const seen = new Set<string>();
  for (const skill of discovered) {
    if (seen.has(skill.name)) {
      throw new Error(
        `Duplicate skill directory name "${skill.name}" found across input directories. ` +
          `Each skill directory name must be unique.`,
      );
    }
    seen.add(skill.name);
  }

  await mkdir(config.outputDir, { recursive: true });

  const entries: SkillEntry[] = [];

  for (const skill of discovered) {
    core.startGroup(skill.name);

    // Parse frontmatter
    const skillMdPath = join(skill.directory, "SKILL.md");
    const skillMdContent = await readFile(skillMdPath, "utf-8");
    const frontmatter = parseFrontmatter(skillMdContent, skillMdPath);

    // List files (applying exclude patterns)
    const { files, isSingleFile } = await listSkillFiles(skill.directory, config.excludePatterns);

    let artifactPath: string;
    let url: string;
    let type: "skill-md" | "archive";

    if (isSingleFile) {
      // Single-file skill: copy SKILL.md
      type = "skill-md";
      const destDir = join(config.outputDir, skill.name);
      await mkdir(destDir, { recursive: true });
      artifactPath = join(destDir, "SKILL.md");
      await copyFile(skillMdPath, artifactPath);
      url = `${skill.name}/SKILL.md`;
      core.info("Type: skill-md");
    } else {
      // Multi-file skill: create archive
      type = "archive";
      const ext = config.archiveFormat === "zip" ? ".zip" : ".tar.gz";
      artifactPath = join(config.outputDir, `${skill.name}${ext}`);
      url = `${skill.name}${ext}`;

      if (config.archiveFormat === "zip") {
        await createZip(skill.directory, files, artifactPath);
      } else {
        await createTarGz(skill.directory, files, artifactPath);
      }

      core.info(`Type: archive (${files.length} files)`);
    }

    // Compute digest
    const digest = await computeFileDigest(artifactPath);

    // Log artifact details
    const artifactStat = await stat(artifactPath);
    core.info(`Size: ${artifactStat.size} bytes`);
    core.info(`Digest: ${digest}`);

    entries.push({
      name: frontmatter.name,
      type,
      description: frontmatter.description,
      url,
      digest,
    });

    core.endGroup();
  }

  // Write index.json
  const indexJsonContent = buildIndexJson(entries);
  await writeFile(join(config.outputDir, "index.json"), indexJsonContent);

  const resolvedOutput = resolve(config.outputDir);
  core.info(`Generated index.json with ${entries.length} skills`);

  return {
    outputDir: resolvedOutput,
    skillCount: entries.length,
    skills: entries,
  };
}
