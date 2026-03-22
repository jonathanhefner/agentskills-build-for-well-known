import { describe, it, expect } from 'vitest'
import { parseFrontmatter } from '../src/frontmatter.js'

describe('parseFrontmatter', () => {
  it('parses valid frontmatter with name and description', () => {
    const content = `---
name: my-skill
description: A test skill that does things.
---

# My Skill
`
    const result = parseFrontmatter(content, 'test.md')
    expect(result.name).toBe('my-skill')
    expect(result.description).toBe('A test skill that does things.')
  })

  it('preserves multi-word names', () => {
    const content = `---
name: "My Complex Skill"
description: "Does complex things."
---
`
    const result = parseFrontmatter(content, 'test.md')
    expect(result.name).toBe('My Complex Skill')
  })

  it('handles extra frontmatter fields without error', () => {
    const content = `---
name: my-skill
description: A test skill.
version: 1.0.0
author: Test Author
---
`
    const result = parseFrontmatter(content, 'test.md')
    expect(result.name).toBe('my-skill')
    expect(result.description).toBe('A test skill.')
  })

  it('throws on missing name', () => {
    const content = `---
description: A test skill.
---
`
    expect(() => parseFrontmatter(content, 'test.md')).toThrow(
      "Missing or invalid 'name'"
    )
  })

  it('throws on missing description', () => {
    const content = `---
name: my-skill
---
`
    expect(() => parseFrontmatter(content, 'test.md')).toThrow(
      "Missing or invalid 'description'"
    )
  })

  it('throws on empty frontmatter', () => {
    const content = `---
---
`
    expect(() => parseFrontmatter(content, 'test.md')).toThrow(
      "Missing or invalid 'name'"
    )
  })

  it('throws when no frontmatter is present', () => {
    const content = '# Just a heading\n\nSome content.\n'
    expect(() => parseFrontmatter(content, 'test.md')).toThrow(
      "Missing or invalid 'name'"
    )
  })

  it('throws on non-string name', () => {
    const content = `---
name: 123
description: A test skill.
---
`
    expect(() => parseFrontmatter(content, 'test.md')).toThrow(
      "Missing or invalid 'name'"
    )
  })

  it('throws on non-string description', () => {
    const content = `---
name: my-skill
description: [not, a, string]
---
`
    expect(() => parseFrontmatter(content, 'test.md')).toThrow(
      "Missing or invalid 'description'"
    )
  })

  it('includes the file path in error messages', () => {
    const content = `---
description: missing name
---
`
    expect(() =>
      parseFrontmatter(content, '/path/to/SKILL.md')
    ).toThrow('/path/to/SKILL.md')
  })
})
