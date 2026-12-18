# commit-quality-check

A Git hook tool that checks staged changes before a commit and validates the commit message. It runs the project's own lint, format, typecheck, test, and build scripts, scans for secrets and debug artifacts, audits dependencies, scores the staged diff, and can suggest a conventional commit header.

## What it does

- Pre-commit and commit-msg hooks managed by `cq enable`; Husky is optional.
- Fast profile by default. The full profile adds build, package dry-run, and end-to-end tests.
- Risk analysis reads the staged diff, so removing tests inside a hunk raises the score.
- Commit messages follow Conventional Commits or Gitmoji shortcodes.
- Reports in CLI, JSON, SARIF, and Markdown; JSON payloads for CI.

## Requirements

Node.js 20 or later. Works with npm, pnpm, yarn, and bun.

## Install

```bash
npm install --save-dev commit-quality-check
npx cq enable
```

With pnpm:

```bash
pnpm add -D commit-quality-check && pnpm exec cq enable
```

`cq enable` writes the hooks and sets `core.hooksPath`. Bypass a run with `git commit --no-verify`.

## Usage

| Command | Purpose |
|---|---|
| `npx cq` | Interactive menu |
| `npx cq enable` / `disable` | Manage hooks |
| `npx cq status` | Hook state, enabled checks, score |
| `npx cq staged` | Fast check on staged files |
| `npx cq check` | Full check: build, pack, end-to-end tests |
| `npx cq suggest` | Suggest a commit header from staged changes |
| `npx cq commit` | Create the suggested commit, editable in a terminal |
| `npx cq config` | Toggle individual checkers |
| `npx cq json-check` | JSON on stdout, optional report files |
| `npx cq report` | Generate report files |
| `npx cq commit-msg <file>` | Validate a commit message file |

Quality scripts are detected from `package.json`: `lint`, `typecheck`, `test`, `build`, and their variants. Missing tools are reported with the install command for the active package manager.

## Configuration

```json
{
  "gitQuality": {
    "skip": ["Dependencies Vulnerabilities"],
    "ignore": ["dist/", "src/generated/", "*.snap"],
    "autoPush": false,
    "risk": { "failOn": "HIGH" },
    "staged": { "prettier": true, "eslint": true }
  }
}
```

`skip` disables checkers, `ignore` excludes files from staged checks, `autoPush` adds a post-commit hook that runs full checks and pushes, and `risk.failOn` sets the failure threshold. Rules and scoring weights live in `commit-quality-check.yml`; see CONFIGURATION.md.

A warning can be silenced on one line with `// cq-disable secret` or `// cq-disable debug`. AI suggestions are off by default and require `CQ_AI_PROVIDER` and `CQ_AI_KEY`.

## CI

```yaml
- uses: monority/commit-quality-check@v3
```

GitLab and Azure templates are in `templates/`. A failed run writes `quality-report.md` with the result and fix for each check.

## Uninstall

```bash
npx cq disable
npm uninstall commit-quality-check
```

Also remove the `gitQuality` key from `package.json`, `commit-quality-check.yml`, generated reports, and the hook files created by `cq` if they are no longer needed.

## License

MIT. See LICENSE.
