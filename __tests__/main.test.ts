import { describe, it, expect, afterEach } from 'vitest'
import { join } from 'node:path'
import {
  mkdtemp,
  rm,
  readFile,
  stat,
  mkdir,
  writeFile
} from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { tmpdir } from 'node:os'
import { build } from '../src/main.js'

const execFileAsync = promisify(execFile)
const fixturesDir = join(import.meta.dirname, '..', '__fixtures__', 'skills')

const tempDirs: string[] = []
async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'main-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  for (const dir of tempDirs) {
    await rm(dir, { recursive: true, force: true })
  }
  tempDirs.length = 0
})

describe('build', () => {
  it('produces correct output for mixed skill types', async () => {
    const outputDir = await makeTempDir()

    const result = await build({
      skillDirs: [fixturesDir],
      outputDir,
      archiveFormat: 'tar.gz',
      excludePatterns: ['.git', '.gitignore', '.DS_Store']
    })

    expect(result.skillCount).toBe(2)
    expect(result.skills).toHaveLength(2)

    // Verify index.json
    const indexContent = await readFile(
      join(outputDir, 'index.json'),
      'utf-8'
    )
    const index = JSON.parse(indexContent)
    expect(index.$schema).toBe(
      'https://schemas.agentskills.io/discovery/0.2.0/schema.json'
    )
    expect(index.skills).toHaveLength(2)

    // simple-skill should be skill-md type
    const simpleSkill = index.skills.find(
      (s: { name: string }) => s.name === 'simple-skill'
    )
    expect(simpleSkill).toBeDefined()
    expect(simpleSkill.type).toBe('skill-md')
    expect(simpleSkill.url).toBe('simple-skill/SKILL.md')
    expect(simpleSkill.digest).toMatch(/^sha256:[0-9a-f]{64}$/)

    // complex-skill should be archive type
    const complexSkill = index.skills.find(
      (s: { name: string }) => s.name === 'complex-skill'
    )
    expect(complexSkill).toBeDefined()
    expect(complexSkill.type).toBe('archive')
    expect(complexSkill.url).toBe('complex-skill.tar.gz')
    expect(complexSkill.digest).toMatch(/^sha256:[0-9a-f]{64}$/)
  })

  it('creates SKILL.md artifact for single-file skills', async () => {
    const outputDir = await makeTempDir()

    await build({
      skillDirs: [fixturesDir],
      outputDir,
      archiveFormat: 'tar.gz',
      excludePatterns: []
    })

    // The simple-skill SKILL.md should be copied
    const artifactPath = join(outputDir, 'simple-skill', 'SKILL.md')
    const artifactStat = await stat(artifactPath)
    expect(artifactStat.isFile()).toBe(true)

    // Content should match the source
    const source = await readFile(
      join(fixturesDir, 'simple-skill', 'SKILL.md'),
      'utf-8'
    )
    const artifact = await readFile(artifactPath, 'utf-8')
    expect(artifact).toBe(source)
  })

  it('creates tar.gz archive for multi-file skills', async () => {
    const outputDir = await makeTempDir()

    await build({
      skillDirs: [fixturesDir],
      outputDir,
      archiveFormat: 'tar.gz',
      excludePatterns: []
    })

    const archivePath = join(outputDir, 'complex-skill.tar.gz')
    const archiveStat = await stat(archivePath)
    expect(archiveStat.isFile()).toBe(true)

    // Verify archive contents
    const { stdout } = await execFileAsync('tar', ['-tzf', archivePath])
    expect(stdout).toContain('SKILL.md')
    expect(stdout).toContain('scripts/deploy.sh')
    expect(stdout).toContain('references/COMMANDS.md')
  })

  it('creates zip archive when archive-format is zip', async () => {
    const outputDir = await makeTempDir()

    await build({
      skillDirs: [fixturesDir],
      outputDir,
      archiveFormat: 'zip',
      excludePatterns: []
    })

    const archivePath = join(outputDir, 'complex-skill.zip')
    const archiveStat = await stat(archivePath)
    expect(archiveStat.isFile()).toBe(true)

    // Verify archive contents
    const { stdout } = await execFileAsync('unzip', ['-l', archivePath])
    expect(stdout).toContain('SKILL.md')
    expect(stdout).toContain('scripts/deploy.sh')
  })

  it('respects exclude patterns', async () => {
    // Create a skill dir with excludable files
    const skillsDir = await makeTempDir()
    const skillDir = join(skillsDir, 'test-skill')
    await mkdir(skillDir, { recursive: true })
    await writeFile(
      join(skillDir, 'SKILL.md'),
      '---\nname: test\ndescription: test\n---\n'
    )
    await writeFile(join(skillDir, 'code.ts'), 'const x = 1')
    await writeFile(join(skillDir, 'backup.swp'), 'swap file')

    const outputDir = await makeTempDir()

    await build({
      skillDirs: [skillsDir],
      outputDir,
      archiveFormat: 'tar.gz',
      excludePatterns: ['*.swp']
    })

    // Archive should not contain the .swp file
    const archivePath = join(outputDir, 'test-skill.tar.gz')
    const { stdout } = await execFileAsync('tar', ['-tzf', archivePath])
    expect(stdout).toContain('code.ts')
    expect(stdout).not.toContain('backup.swp')
  })

  it('throws when no skills are found', async () => {
    const emptyDir = await makeTempDir()
    const outputDir = await makeTempDir()

    await expect(
      build({
        skillDirs: [emptyDir],
        outputDir,
        archiveFormat: 'tar.gz',
        excludePatterns: []
      })
    ).rejects.toThrow('No SKILL.md files found')
  })

  it('throws on invalid frontmatter', async () => {
    const skillsDir = await makeTempDir()
    const skillDir = join(skillsDir, 'bad-skill')
    await mkdir(skillDir, { recursive: true })
    await writeFile(join(skillDir, 'SKILL.md'), '---\n---\nNo frontmatter\n')

    const outputDir = await makeTempDir()

    await expect(
      build({
        skillDirs: [skillsDir],
        outputDir,
        archiveFormat: 'tar.gz',
        excludePatterns: []
      })
    ).rejects.toThrow("Missing or invalid 'name'")
  })

  it('digests match actual artifact content', async () => {
    const outputDir = await makeTempDir()

    const result = await build({
      skillDirs: [fixturesDir],
      outputDir,
      archiveFormat: 'tar.gz',
      excludePatterns: []
    })

    // Verify each skill's digest matches the artifact
    for (const skill of result.skills) {
      let artifactPath: string
      if (skill.type === 'skill-md') {
        artifactPath = join(outputDir, skill.url)
      } else {
        artifactPath = join(outputDir, skill.url)
      }

      const { computeFileDigest } = await import('../src/digest.js')
      const actualDigest = await computeFileDigest(artifactPath)
      expect(skill.digest).toBe(actualDigest)
    }
  })

  it('produces deterministic output across runs', async () => {
    const outputDir1 = await makeTempDir()
    const outputDir2 = await makeTempDir()

    const config = {
      skillDirs: [fixturesDir],
      archiveFormat: 'tar.gz' as const,
      excludePatterns: ['.git', '.DS_Store']
    }

    const result1 = await build({ ...config, outputDir: outputDir1 })
    const result2 = await build({ ...config, outputDir: outputDir2 })

    // All digests should match between runs
    for (let i = 0; i < result1.skills.length; i++) {
      expect(result1.skills[i].digest).toBe(result2.skills[i].digest)
    }

    // index.json content should be identical
    const index1 = await readFile(join(outputDir1, 'index.json'), 'utf-8')
    const index2 = await readFile(join(outputDir2, 'index.json'), 'utf-8')
    expect(index1).toBe(index2)
  })

  it('handles multiple input directories', async () => {
    const extraSkillsDir = await makeTempDir()
    const skillDir = join(extraSkillsDir, 'extra-skill')
    await mkdir(skillDir, { recursive: true })
    await writeFile(
      join(skillDir, 'SKILL.md'),
      '---\nname: extra\ndescription: An extra skill.\n---\n# Extra\n'
    )

    const outputDir = await makeTempDir()

    const result = await build({
      skillDirs: [fixturesDir, extraSkillsDir],
      outputDir,
      archiveFormat: 'tar.gz',
      excludePatterns: []
    })

    expect(result.skillCount).toBe(3)

    const index = JSON.parse(
      await readFile(join(outputDir, 'index.json'), 'utf-8')
    )
    expect(index.skills).toHaveLength(3)
    expect(index.skills.map((s: { name: string }) => s.name)).toContain(
      'extra'
    )
  })

  it('creates output directory if it does not exist', async () => {
    const baseDir = await makeTempDir()
    const outputDir = join(baseDir, 'nested', 'output', 'dir')

    await build({
      skillDirs: [fixturesDir],
      outputDir,
      archiveFormat: 'tar.gz',
      excludePatterns: []
    })

    const indexStat = await stat(join(outputDir, 'index.json'))
    expect(indexStat.isFile()).toBe(true)
  })
})
