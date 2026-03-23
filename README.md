# Build Agent Skills Index

A GitHub Action that generates a spec-compliant
[`.well-known/agent-skills/`](https://agentskills.io/well-known-uri) directory
from skill source files. It produces an `index.json` discovery index, skill
artifacts (single-file or archive), and SHA-256 digests — ready to deploy to
any static hosting platform.

## How it works

The action scans one or more input directories for skill subdirectories (each
containing a `SKILL.md` with YAML frontmatter). For each skill it finds:

- **Single-file skills** (only `SKILL.md`) are copied as-is and listed as
  `"type": "skill-md"` in the index.
- **Multi-file skills** (with scripts, references, or other supporting files)
  are bundled into a deterministic `.tar.gz` or `.zip` archive and listed as
  `"type": "archive"`. UNIX file permissions and symlinks are preserved.

The output directory contains `index.json` alongside the skill artifacts,
structured for direct deployment as a static site.

## Usage

```yaml
name: Build Agent Skills

on:
  push:
    branches: [main]
    paths: ["skills/**"]

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: agentskills/build-for-well-known@v1
        with:
          skills: ./skills
```

This searches `./skills` for subdirectories containing `SKILL.md` and writes
the output to `.well-known/agent-skills/` (the default).

## Inputs

| Input             | Required | Default                    | Description                                                                         |
| ----------------- | -------- | -------------------------- | ----------------------------------------------------------------------------------- |
| `skills`          | Yes      | —                          | Directories to search for skills (one per line). Each is searched for `*/SKILL.md`. |
| `output`          | No       | `.well-known/agent-skills` | Path to write the output directory.                                                 |
| `archive-format`  | No       | `tar.gz`                   | Archive format for multi-file skills: `tar.gz` or `zip`.                            |
| `archive-exclude` | No       | See below                  | Glob patterns of files to exclude from archives (one per line).                     |

### Default exclude patterns

When `archive-exclude` is not specified, the following patterns are excluded:

```
.git
.gitignore
.gitattributes
.DS_Store
Thumbs.db
.vscode
.idea
*.swp
.*.swp
*~
.*~
```

Specifying `archive-exclude` replaces the entire default list.

Patterns without `/` match against basenames at any depth. Patterns with `/`
match against the relative path from the skill directory root. This follows
the [`.gitignore` convention](https://git-scm.com/docs/gitignore#_pattern_format).

## Outputs

| Output             | Description                                               |
| ------------------ | --------------------------------------------------------- |
| `output-directory` | Resolved absolute path to the generated output directory. |

## Advanced usage

Multiple skill directories, zip archives, and custom exclude patterns:

```yaml
- uses: agentskills/build-for-well-known@v1
  with:
    skills: |
      ./skills
      ./contrib/extra-skills
    output: ./public/.well-known/agent-skills
    archive-format: zip
    archive-exclude: |
      .git
      .gitignore
      .DS_Store
      Thumbs.db
      node_modules
      __tests__
```

## Deploying the output

The build action produces a directory — deployment is a separate step using
your choice of hosting. The `.well-known/agent-skills/` path must be at the
**origin root** for the well-known URI convention to work
([RFC 8615](https://datatracker.ietf.org/doc/html/rfc8615)). The hosting must
serve the output at `https://{host}/.well-known/agent-skills/index.json`, not
under a subpath like `https://{host}/my-repo/.well-known/...`.

### GitHub Pages

```yaml
steps:
  - uses: actions/checkout@v4

  - uses: agentskills/build-for-well-known@v1
    with:
      skills: ./skills
      output: ./public/.well-known/agent-skills

  # Required: Jekyll silently drops directories starting with "."
  - run: touch ./public/.nojekyll

  - uses: peaceiris/actions-gh-pages@v4
    with:
      github_token: ${{ secrets.GITHUB_TOKEN }}
      publish_dir: ./public
      keep_files: true
```

**Important:** GitHub Pages project sites are served at
`https://{user}.github.io/{repo}/`, which places `.well-known/` under a
subpath. This does not work. You need either:

- A **custom domain** pointed at the repo's GitHub Pages, or
- The **user/org site** repo (`{user}.github.io`), which serves at the origin
  root.

This means each GitHub user/org gets **one** `.well-known` URI (on their
`*.github.io` subdomain), shared across all their projects. If you need a
dedicated origin per project, use one of the alternatives below.

### Cloudflare Workers

Each Cloudflare project gets its own subdomain (`{name}.{account}.workers.dev`),
so `.well-known/` is at the origin root. Free tier includes unlimited static
asset requests. No credit card required.

```yaml
steps:
  - uses: actions/checkout@v4

  - uses: agentskills/build-for-well-known@v1
    with:
      skills: ./skills
      output: ./public/.well-known/agent-skills

  # cloudflare/wrangler-action@v3 defaults to wrangler 3.x, but
  # wrangler.jsonc and assets are wrangler 4.x features.
  - run: npm install wrangler@4

  - uses: cloudflare/wrangler-action@v3
    with:
      apiToken: ${{ secrets.CLOUDFLARE_API_TOKEN }}
      accountId: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
      command: deploy
```

Requires a `wrangler.jsonc` at the repo root:

```jsonc
{
  "name": "my-agent-skills",
  "compatibility_date": "2026-03-20",
  "assets": { "directory": "./public" },
}
```

### Other hosting platforms

Any static hosting platform works, as long as it serves the output at the
origin root. Some options:

| Platform                                              | Free subdomain  | No credit card | Commercial use      |
| ----------------------------------------------------- | --------------- | -------------- | ------------------- |
| [Cloudflare Workers](https://workers.cloudflare.com/) | `*.workers.dev` | Yes            | Yes                 |
| [Netlify](https://www.netlify.com/)                   | `*.netlify.app` | Yes            | Yes                 |
| [Vercel](https://vercel.com/)                         | `*.vercel.app`  | Yes            | **No** (hobby plan) |
| [GitHub Pages](https://pages.github.com/)             | `*.github.io`\* | Yes            | Yes                 |

\* GitHub Pages only works with a custom domain or the user/org site repo.
Project sites serve under `/{repo}/`, which breaks `.well-known/`.

## License

[Apache-2.0](LICENSE)
