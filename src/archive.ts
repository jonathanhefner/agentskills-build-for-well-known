import {
  readdir,
  copyFile,
  mkdir,
  mkdtemp,
  utimes,
  lutimes,
  rm,
  lstat,
  readlink,
  symlink,
} from "node:fs/promises";
import { join, resolve, dirname, matchesGlob } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";

const execFileAsync = promisify(execFile);

export type ArchiveFormat = "tar.gz" | "zip";

export interface SkillFiles {
  /** Relative paths of all included files, sorted */
  files: string[];
  /** True when the skill directory contains only SKILL.md (after exclusions) */
  isSingleFile: boolean;
}

/**
 * Recursively list files in a skill directory, excluding entries
 * matching the given patterns. Patterns without "/" match basenames
 * at any depth; patterns with "/" match relative paths (like .gitignore).
 */
export async function listSkillFiles(
  skillDir: string,
  excludePatterns: string[],
): Promise<SkillFiles> {
  const files: string[] = [];

  async function walk(dir: string, prefix: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      // Never exclude SKILL.md — the spec requires it in every archive
      if (entry.name !== "SKILL.md" && matchesExclude(entry.name, relPath, excludePatterns))
        continue;
      if (entry.isSymbolicLink()) {
        // Include symlinks as leaf entries — tar/zip preserve them as-is.
        // Do not recurse into symlinked directories.
        files.push(relPath);
      } else if (entry.isDirectory()) {
        await walk(join(dir, entry.name), relPath);
      } else if (entry.isFile()) {
        files.push(relPath);
      }
    }
  }

  await walk(skillDir, "");
  files.sort();

  return {
    files,
    isSingleFile: files.length === 1 && files[0] === "SKILL.md",
  };
}

/**
 * Test whether an entry matches any of the exclude patterns.
 * Patterns without "/" match against the basename (at any depth).
 * Patterns with "/" match against the full relative path.
 * This follows the .gitignore convention.
 */
export function matchesExclude(basename: string, relPath: string, patterns: string[]): boolean {
  for (const pattern of patterns) {
    const target = pattern.includes("/") ? relPath : basename;
    if (matchesGlob(target, pattern)) return true;
  }
  return false;
}

/**
 * Collect all file paths and their parent directory paths, sorted.
 * Needed for `tar --no-recursion` which requires explicit directory entries.
 */
function collectEntriesWithDirs(files: string[]): string[] {
  const entries = new Set<string>(files);
  for (const file of files) {
    const parts = file.split("/");
    for (let i = 1; i < parts.length; i++) {
      entries.add(parts.slice(0, i).join("/"));
    }
  }
  return [...entries].sort();
}

/**
 * Create a deterministic .tar.gz archive from a skill directory.
 *
 * Determinism is achieved by:
 * - Passing entries in sorted order with `--no-recursion`
 * - Setting all timestamps to epoch (`--mtime`)
 * - Normalizing owner/group to 0
 * - Using `gzip -n` to omit the gzip header timestamp
 */
export async function createTarGz(
  skillDir: string,
  files: string[],
  outputPath: string,
): Promise<void> {
  const entries = collectEntriesWithDirs(files);
  const absOutputPath = resolve(outputPath);

  if (!absOutputPath.endsWith(".tar.gz")) {
    throw new Error(`Output path must end with .tar.gz: ${outputPath}`);
  }

  // Two-step: create uncompressed tar, then compress with gzip -n.
  // This ensures the gzip header has a zero timestamp (reproducible).
  const tarPath = absOutputPath.slice(0, -3); // strip .gz

  try {
    await execFileAsync("tar", [
      "--mtime=@0",
      "--owner=0",
      "--group=0",
      "--numeric-owner",
      "--no-recursion",
      "-cf",
      tarPath,
      "-C",
      skillDir,
      ...entries,
    ]);

    // gzip -n: omit original name and timestamp from header
    // gzip -f: force overwrite, replaces tarPath with tarPath.gz
    await execFileAsync("gzip", ["-nf", tarPath]);
  } catch (error) {
    // Clean up intermediate .tar file on failure
    await rm(tarPath, { force: true }).catch(() => {});
    throw error;
  }
}

/**
 * Create a deterministic .zip archive from a skill directory.
 *
 * Determinism is achieved by copying files to a temp directory,
 * normalizing all timestamps to epoch, and using `zip -X` to
 * exclude extra file attributes.
 */
export async function createZip(
  skillDir: string,
  files: string[],
  outputPath: string,
): Promise<void> {
  const tempDir = await mkdtemp(join(tmpdir(), "agentskills-zip-"));

  try {
    // Copy included files to temp directory, preserving symlinks
    for (const file of files) {
      const srcPath = join(skillDir, file);
      const destPath = join(tempDir, file);
      await mkdir(dirname(destPath), { recursive: true });

      const srcStat = await lstat(srcPath);
      if (srcStat.isSymbolicLink()) {
        const target = await readlink(srcPath);
        await symlink(target, destPath);
      } else {
        await copyFile(srcPath, destPath);
      }
    }

    // Normalize all timestamps to epoch for determinism
    await normalizeTimestamps(tempDir);

    // -X: exclude extra file attributes; -y: store symlinks as symlinks
    // Remove any pre-existing zip to prevent zip's default append behavior
    const absOutputPath = resolve(outputPath);
    await rm(absOutputPath, { force: true });
    await execFileAsync("zip", ["-Xy", absOutputPath, ...files], {
      cwd: tempDir,
    });
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

/** Recursively set all file and directory timestamps to epoch. */
async function normalizeTimestamps(dir: string): Promise<void> {
  const epoch = new Date(0);
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      // lutimes sets the symlink's own timestamp without following it
      await lutimes(fullPath, epoch, epoch);
    } else if (entry.isDirectory()) {
      await normalizeTimestamps(fullPath);
      await utimes(fullPath, epoch, epoch);
    } else {
      await utimes(fullPath, epoch, epoch);
    }
  }
  await utimes(dir, epoch, epoch);
}
