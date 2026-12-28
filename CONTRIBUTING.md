# Contributing to az2aws

Thank you for your interest in contributing to az2aws! This document provides guidelines and instructions for contributing.

## Table of Contents

- [Code of Conduct](#code-of-conduct)
- [Getting Started](#getting-started)
- [Development Workflow](#development-workflow)
- [Pull Request Process](#pull-request-process)
- [Coding Standards](#coding-standards)
- [Commit Message Guidelines](#commit-message-guidelines)
- [Release Process](#release-process)
- [GitHub Actions dependencies](#github-actions-dependencies)
- [Reporting Issues](#reporting-issues)

## Code of Conduct

Please be respectful and constructive in all interactions. We are committed to providing a welcoming and inclusive environment for everyone.

## Getting Started

This project is written in TypeScript and uses Prettier and ESLint for code formatting.
Use Node.js 24.22.1 or later within 24.x, or 26.12.1 or later within 26.x.
These minimum versions include the eMudhra intermediate CA compromise fix.

### Prerequisites

1. Install [mise](https://mise.jdx.dev/) (runtime version manager):

```sh
curl https://mise.run | sh
```

2. Activate mise in your shell. Add the following to your shell configuration file:

```sh
echo 'eval "$(~/.local/bin/mise activate zsh)"' >> ~/.zshrc
```

Then restart your shell or run `source ~/.zshrc` (or the appropriate config file for your shell, such as `~/.bashrc`).

3. Install the minimum supported Node.js 24 release:

```sh
mise use --global node@24.22.1
```

4. Verify Node.js version (should return v24.22.1 for the command above):

```sh
node -v
```

### Setup

1. Fork and clone the repository:

```sh
git clone git@github.com:<YOUR_GITHUB_USERNAME>/az2aws.git
cd az2aws
```

2. Install the pnpm version declared in `package.json`, then install dependencies.
   Node.js 26 does not bundle Corepack:

```sh
npm install --global "$(node -p "require('./package.json').packageManager")"
pnpm install
```

Keep TypeScript on 6.x until `typescript-eslint` supports the newer compiler API.
Dependabot excludes TypeScript major updates in `.github/dependabot.yml`; remove
that exclusion when the lint toolchain is compatible and CI passes.

3. Build and run the CLI:

```sh
pnpm start
```

`pnpm start` compiles the TypeScript sources and runs the CLI once. Pass CLI
arguments directly, for example `pnpm start --profile dev`.

For incremental compilation while editing, run this in a separate terminal:

```sh
pnpm watch
```

After compilation completes, run `node ./lib/index.js` with the desired arguments.
The watcher recompiles changes; it does not restart the CLI automatically.

### Available Scripts

| Script | Description |
|--------|-------------|
| `pnpm start` | Build and run the CLI once |
| `pnpm build` | Compile the CLI and bundle Puppeteer for npm |
| `pnpm watch` | Recompile TypeScript sources when files change |
| `pnpm test` | Run unit tests |
| `pnpm test:coverage` | Run unit tests with coverage |
| `pnpm test:e2e` | Run the live Azure→AWS browser smoke test |
| `pnpm lint` | Run ESLint and formatting checks |
| `pnpm eslint` | Run ESLint |
| `pnpm prettier:check` | Check code formatting |
| `pnpm prettier:write` | Auto-fix code formatting |

### E2E Smoke Test

`pnpm test:e2e` launches a real Puppeteer/Chrome session, signs in through
Azure AD, and verifies that az2aws can retrieve AWS credentials via
`credential_process` without persisting them to the shared credentials file.

Copy `.env.example` to `.env` and fill in the values. See
[`vitest.e2e.config.ts`](vitest.e2e.config.ts) for the Vitest settings used by
this suite.

To troubleshoot a failing run, rerun with `AZ2AWS_E2E_MODE=debug` (visible
browser, auto-fill) or `AZ2AWS_E2E_MODE=gui` (fully manual).

> **Note:** Passkey-first Microsoft accounts are not supported — use a dedicated
> account with standard username/password/MFA.

To run the live test in GitHub Actions, open the **Main** workflow and select
**Run workflow** (`workflow_dispatch`).

## Development Workflow

1. Create a new branch from `main`:

```sh
git switch -c feature/your-feature-name
# or
git checkout -b fix/your-bug-fix
```

2. Make your changes and ensure tests pass:

```sh
pnpm test
```

3. Commit your changes following our [commit message guidelines](#commit-message-guidelines).

4. Push your branch and create a Pull Request.

## Pull Request Process

When a PR changes only Markdown files (`*.md`) or files under `docs/`, the
Main workflow skips lint, tests, and builds. Any other changed file triggers
the full PR checks.

### Before Submitting

- [ ] Run `pnpm test` and ensure all checks pass
- [ ] Run `pnpm build` to verify the build succeeds
- [ ] Update documentation if you changed any user-facing behavior
- [ ] Add tests for new functionality

### PR Title Format

Use a descriptive title that summarizes the change:

```
feat: add support for credential_process
fix: resolve proxy configuration conflict
docs: update installation instructions
chore: update dependencies
```

### PR Description

Please include:

1. **Summary**: What does this PR do?
2. **Motivation**: Why is this change needed?
3. **Testing**: How did you test this change?
4. **Related Issues**: Link any related issues (e.g., `Closes #123`)

### Review Process

1. A maintainer will review your PR
2. Address any feedback or requested changes
3. Once approved, a maintainer will merge your PR

## Coding Standards

### TypeScript

- Use TypeScript for all new code
- Avoid `any` type when possible; use proper typing
- Use `interface` for object types
- Export types that are used across modules

### Code Style

This project uses ESLint and Prettier. Your code will be automatically checked.

```sh
# Check formatting
pnpm prettier:check

# Auto-fix formatting
pnpm prettier:write

# Run linter
pnpm eslint
```

### File Organization

```
src/
├── index.ts           # CLI entry point
├── login.ts           # Core login logic
├── awsConfig.ts       # AWS configuration handling
├── configureProfileAsync.ts  # Profile configuration
├── paths.ts           # Path utilities
└── CLIError.ts        # Custom error class
```

### Best Practices

- Keep functions small and focused
- Add debug logging for troubleshooting: `debug("message")`
- Handle errors gracefully with meaningful error messages
- Avoid breaking changes to CLI options

## Commit Message Guidelines

This project uses [Conventional Commits](https://www.conventionalcommits.org/) for commit messages. The commit message format is used by [release-please](https://github.com/googleapis/release-please) to automatically generate changelogs and determine version bumps.

### Commit Message Format

```
<type>(<scope>): <description>

[optional body]

[optional footer(s)]
```

### Commit Types and Their Effects

| Type | CHANGELOG Section | Release Trigger | Version Bump |
|------|-------------------|-----------------|--------------|
| `feat` | Features | Yes | MINOR (1.x.0) |
| `fix` | Bug Fixes | Yes | PATCH (1.0.x) |
| `docs` | Not included | No | - |
| `chore` | Not included | No | - |
| `refactor` | Not included | No | - |
| `test` | Not included | No | - |
| `style` | Not included | No | - |
| `perf` | Performance Improvements | Yes | PATCH (1.0.x) |

### Breaking Changes

For breaking changes, add `!` after the type or include `BREAKING CHANGE:` in the footer:

```
feat!: remove deprecated --legacy flag

BREAKING CHANGE: The --legacy flag has been removed. Use --mode instead.
```

Breaking changes trigger a MAJOR version bump (x.0.0).

### Examples

```sh
# New feature (triggers MINOR release, appears in CHANGELOG)
feat: add support for credential_process

# Bug fix (triggers PATCH release, appears in CHANGELOG)
fix: resolve proxy configuration conflict

# Documentation only (no release, not in CHANGELOG)
docs: update installation instructions

# If you want documentation changes to appear in CHANGELOG, use feat:
feat(docs): add mise installation guide

# Maintenance (no release, not in CHANGELOG)
chore: update dependencies
```

### Important Notes

- **PR titles matter**: When a PR is squash-merged, the PR title becomes the commit message. Ensure your PR title follows this format.
- **Use `feat(docs):`** if you want documentation changes to appear in the changelog and trigger a release.
- Commit messages can be generated using an LLM model, but ensure they follow the Conventional Commits format.

## GitHub Actions dependencies

All workflows use `.github/workflows/actions.lock` to pin direct and
transitive action dependencies. Workflow `uses:` entries contain release tags;
the generated lockfile records their commit SHAs and repository identities.

Use the official [github/gh-actions-lock](https://github.com/github/gh-actions-lock)
tool (this lockfile was generated with v0.5.1). When available as a GitHub CLI
extension, regenerate and verify with:

```sh
gh actions-lock
gh actions-lock --verify
```

If managed by mise, invoke the installed release binary with the same flags.

The `Actions Lock` workflow (`.github/workflows/actions-lock.yml`) runs
`gh actions-lock --verify` on every pull request and push to `main`. It fails
when the lockfile is out of sync with the workflows or a locked pin no longer
matches its upstream repository. The CLI version used in CI follows the
`github/gh-actions-lock@verify/vX.Y.Z` tag, which Dependabot updates.

Regenerate the lockfile whenever workflows or their `uses:` references change,
and commit the workflow edits and lockfile together. Review both direct and
transitive dependency changes, including Dependabot PRs. Use `--relock` only
when intentionally updating a moving branch or partial-version reference.
Do not edit the generated lockfile manually. The tool and format are in preview;
upgrade the generator deliberately and verify the resulting lockfile.

## Release Process

This project uses [release-please](https://github.com/googleapis/release-please) for automated releases.

### Release descriptions

Use the `package.json` description for GitHub About and the Docker Hub short
description. Keep it within Docker Hub's 100-character limit. The
[Docker guide](docs/docker.md) doubles as the Docker Hub overview.
The release workflow pushes image tags. It leaves the overview unchanged.

When publishing, check the pinned image in `docs/docker.md` and the version
notes in `docs/installation.md`, `docs/migration.md` and `docs/credentials.md`.
Compare `az2aws --version` with the npm version, Docker image tag and GitHub
release before updating the listings. npm displays the README included in
the published package. Use absolute GitHub links from the README and Docker
overview to the guides.

### npm package contents

The `files` allowlist includes `lib/*.js`, `lib/THIRD_PARTY_NOTICES.txt`, and
`CHANGELOG.md`. npm also includes `package.json`, `README.md`, and `LICENSE`
automatically. Keep runtime assets in this allowlist; local screenshots,
credentials, package-manager caches, and development files must not be published.

`pnpm build` compiles the CLI and replaces `lib/puppeteer.js` with an esbuild
bundle of `puppeteer-core` and its dependencies. Puppeteer is a development
dependency; the other runtime dependencies remain in `dependencies` and are
installed normally by consumers. Keep the `lib/*.js` modules available.
`pnpm watch` uses the source adapter and the locally installed Puppeteer, so
run `pnpm build` before packing or publishing.

`scripts/bundle.mjs` shares bundle settings and license collection with the
SEA build. npm includes notices for the Puppeteer bundle; SEA archives include
notices for all bundled packages and Node.js, plus the az2aws license. Missing
license files fail the build; reviewed repository copies live in
`scripts/licenses`. Preserve upstream notices when updating those copies.

After building, inspect the package contents with `npm pack --dry-run --ignore-scripts`.
The packaging regression test checks the allowlist against synthetic local artifacts
and loads the Puppeteer bundle outside `node_modules`. The local browser E2E
tests also use this bundle.

### Dependency trust review

`pnpm-workspace.yaml` enables `trustPolicy: no-downgrade`. The one exception is
`chromium-bidi@157.0.8090-0`: the project moved from GitHub to Chromium publishing,
the official Puppeteer 25.19.0 release depends on it, and its npmjs.org and mirror
tarball SHA-512 digests were compared. The release lacks the trusted-publisher
evidence carried by earlier releases. Do not widen this exception automatically.

Review trust changes when updating dependencies, including Dependabot PRs.
Frozen-lockfile installs trust existing resolutions; they do not repeat the
publish-metadata review. Perform a fresh resolution in a temporary directory
with copies of `package.json` and `pnpm-workspace.yaml` (no lockfile), using the
repository’s pnpm version and `pnpm install --lockfile-only --ignore-scripts`.
Review any exception against the upstream release, publisher, source and tarball.
The bundled Puppeteer dependencies are updated for users only when az2aws is
released; their trust review and vulnerability updates belong to maintainers.

### How It Works

1. When PRs are merged to `main`, release-please analyzes commit messages
2. If releasable commits exist (`feat`, `fix`, `perf`, or breaking changes), release-please creates/updates a Release PR
3. The Release PR contains:
   - Version bump in `package.json`
   - Updated `CHANGELOG.md` with all changes since the last release
4. When the Release PR is merged, a new GitHub release is created with the appropriate tag

### What Triggers a Release

| Commit Type | Triggers Release? | Example |
|-------------|-------------------|---------|
| `feat:` | Yes (MINOR) | `feat: add SSO support` |
| `fix:` | Yes (PATCH) | `fix: handle timeout error` |
| `perf:` | Yes (PATCH) | `perf: optimize credential caching` |
| `feat!:` / `BREAKING CHANGE` | Yes (MAJOR) | `feat!: change config format` |
| `docs:` | No | `docs: update README` |
| `chore:` | No | `chore: update deps` |

### Tips for Contributors

- If your change should appear in the release notes, use `feat:` or `fix:`
- For documentation improvements that benefit users, consider using `feat(docs):` to include them in the release
- Multiple commits of the same type are grouped together in the CHANGELOG

## Reporting Issues

### Bug Reports

When reporting a bug, please include:

1. **Environment**:
   - OS and version
   - Node.js version (`node -v`)
   - az2aws version (`az2aws --version`)

2. **Steps to Reproduce**: Clear steps to reproduce the issue

3. **Expected Behavior**: What you expected to happen

4. **Actual Behavior**: What actually happened

5. **Debug Output**: Run with debug enabled and include the output:
   ```sh
   DEBUG=az2aws az2aws [your options]
   ```

   **Security note**: Debug logs may contain sensitive information (for example, SAML assertions such as SAMLResponse, SAML XML, role details, or other credentials/tokens). Do not share unredacted debug output in public issues or forums. If you attach logs to a bug report, carefully review and redact any secrets or identifiers before posting.

### Feature Requests

When requesting a feature, please include:

1. **Use Case**: Why do you need this feature?
2. **Proposed Solution**: How do you think it should work?
3. **Alternatives Considered**: Other approaches you've thought about

### Good First Issues

Look for issues labeled `good first issue` if you're new to the project. These are typically smaller, well-defined tasks that are good for getting started.

## Questions?

If you have questions, feel free to:

- Open a [GitHub Discussion](https://github.com/kuma0128/az2aws/discussions)
- Open an issue with the `question` label

Thank you for contributing!
