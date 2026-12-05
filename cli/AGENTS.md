# CALM CLI - AI Assistant Guide

This guide helps AI assistants work efficiently with the CALM CLI codebase.

## Tech Stack

- **Language**: TypeScript 5.8+
- **CLI Framework**: Commander.js 15
- **Build Tool**: tsup (esbuild-based)
- **Test Framework**: Vitest
- **Package Manager**: npm (workspace package)
- **Dependencies**: 
  - `@finos/calm-shared` - Shared utilities
  - `@finos/calm-widgets` - Widget framework for visualizations

## Key Commands

**IMPORTANT**: Always run npm commands from the **repository root** using workspaces, not from within this package directory.

```bash
# Development (from repository root)
npm run build --workspace cli          # Build CLI + copy schemas/templates/widgets/AI tools
npm run watch --workspace cli          # Watch mode with live reload (uses watch.mjs)
npm test --workspace cli               # Run Vitest tests
npm run lint --workspace cli           # ESLint check
npm run lint-fix --workspace cli       # Auto-fix linting issues

# If you want to test just one file run this. Make sure you're in the cli directory or below so it can resolve vitest.config.ts.
npx vitest run ${TEST FILE}

# Local testing (from repository root)
npm run link:cli       # Link CLI globally for testing
calm --help            # Test globally linked CLI

# Build steps (executed by npm run build)
npm run copy-calm-schema         # Copy CALM meta schemas from npm and ../calm/
npm run copy-docify-templates    # Copy docify templates from ../shared/
npm run copy-widgets             # Copy widget files from ../calm-widgets/
npm run copy-ai-tools            # Copy AI agent files from ../calm-ai/
npm run copy-workspace-templates # Copy `workspace new` templates from src/command-helpers/workspace/templates/
```

## Architecture Overview

### Entry Point & Command Structure
- **Entry**: `src/index.ts` - Thin (~13-line) bin bootstrap. Imports Commander's `program`, calls `setupCLI(program)`, then `program.parseAsync(...)`. No command definitions live here.
- **Commands**: `src/cli.ts` - Exports `setupCLI(program)`, which registers every command and its options/actions. This is where all command wiring lives.
- **Pattern**: Each command is registered inline in `setupCLI`; the heavier action logic is dynamically imported from `src/command-helpers/` (see below).

### Key Commands
1. **generate** - Generate architecture from CALM pattern
2. **validate** - Validate a CALM document (architecture, pattern, and/or timeline) against schemas
3. **init-ai** - Install AI Assistant support for CALM
4. **template** - Generate files from Handlebars templates
5. **docify** - Generate documentation websites (supports `--scaffold` for two-stage workflow)
6. **diff** - Compare two CALM documents (architectures or patterns), or adjacent/explicit moments of a CALM timeline, and report what changed. Supports `--exit-code` to gate CI on detected changes.
7. **timeline** - Synthesise an implied CALM timeline from a set of local versioned architecture files (one moment per input).
8. **init-config** - Create or update the CLI configuration file (`~/.calm.json`), e.g. allowed remote hosts and CALM Hub URL.
9. **hub** - Command **group** for interacting with CALM Hub. Subcommands:
   - `hub push <resource> <file>` / `hub pull <resource>` / `hub list <resources>` / `hub create <resource>`
   - `hub extensions list|describe` and `hub ext <id> <command>` — list the extensions that CALM Hub enabled, and run an extension command through the Hub proxy. The commands are fixed, so an extension cannot add or replace a CLI command, and `--help` works with no CALM Hub (ADR 0014).
   - Resources span architectures, patterns, standards, interfaces, flows, control-requirements, control-configurations, namespaces, and domains (which subcommands exist varies per verb).
   - `push/pull/list convention(s) <convention-type>` work on CALM Hub conventions (such as `c4-mapping`). A convention has no `$id`: push finds it by name (default: its `unique-id`) in `--namespace`, and `pull convention` without `--id` reads the inherited namespace default.
   - `hub push` auto-bumps by default (creates a new version off the latest). The `--fail-if-modified` flag (supported on `architecture`, `pattern`, `standard`, `interface`, `flow`, `control-requirement` and `control-configuration`) switches to a strict, non-bumping mode: a brand-new mapping is still created at `1.0.0`, an unchanged document is skipped, and a document that differs from the latest published version fails the push. The local document is normalised the same way Hub stores it (via `updateDocumentMetadata`/`updateControlDocumentMetadata`) before comparing with `canonicalEqual` from `@finos/calm-shared`, so a version-only or defaulted-field difference is not mistaken for a content change. A document whose `$id` is at a `-SNAPSHOT` version is never bumped: it is pushed at that version (overwritten in place, or skipped if unchanged), and `--fail-if-modified` does not apply.
10. **workspace** - Command **group** for a local, git-rooted bundle of CALM documents (`.calm-workspace/`). Subcommands include `init`, `add`, `rm`, `new`, `tree`, `list`, `show`, `switch`, `clean`, and the CalmHub sync trio:
    - `workspace push` — pushes the exact version each document's `$id` declares (no auto-bump). An existing version with unchanged content is skipped; `--fail-if-modified` (or `push.failIfModified: true` in `.calm-workspace/config.json`) fails when a document already published at its declared version has changed on disk, for strict merge-time CI. A changed `-SNAPSHOT` version is overwritten regardless of `--fail-if-modified` — CalmHub treats it as mutable. An unchanged snapshot is skipped.
    - `workspace check` — CI/PR gate: exits non-zero if any tracked document changed on disk relative to CalmHub but wasn't version-bumped, if any architecture/pattern in the workspace fails validation, or if a non-snapshot document references a `-SNAPSHOT` version: a tracked document still at one, or a ref pinned to one of any resource. Also fails if a document's `$id` base URL differs from the CalmHub URL (or `--base-url`), since CalmHub rejects it; `workspace push` refuses to send such a document, and `workspace bump` fails before it changes a file. Prints a pass/fail validation summary alongside the bump check. A modified snapshot document never triggers the bump check.
    - `workspace bump` — prompts interactively for the bump type (MAJOR/MINOR/PATCH) for each directly-changed document (default from config or MINOR). Cascade-bumped dependents are also prompted with the trigger's increment as the default; `--inherit-change-type` suppresses cascade prompts and auto-inherits silently. `--major`/`--minor`/`--patch` skip all prompts. After bumping, repoints all references to the new `$id`s and prints a post-bump validation summary (informational only). Idempotent: re-bumping an already-bumped doc is a no-op until it's pushed.
    - `workspace snapshot [id]` — marks a tracked document as a mutable `-SNAPSHOT` version (bumping it first, from the highest published release, per `--major`/`--minor`/`--patch` or the config default, if the on-disk version is already published on CalmHub). Prompts for the id when omitted. Only namespace resources (`pattern`, `architecture`, `flow`, `standard`, `interface`) support this — it mirrors CalmHub's own `-SNAPSHOT` version support.
    - `workspace release [id]` — strips the `-SNAPSHOT` suffix, turning the document back into an immutable release version. Prompts for the id when omitted. Refuses if the document still references a snapshot (the same rule as `workspace check`), or if the release version is already published in CalmHub (e.g. by someone else).
    - Central config `.calm-workspace/config.json` holds `push.failIfModified` (`true`|`false`) and `bump.defaultIncrement` (`MAJOR`|`MINOR`|`PATCH`).

### Important Directories
```
src/
├── cli.ts                    # setupCLI: registers all commands, options, and actions
├── cli-config.ts             # Configuration helpers (~/.calm.json loading/saving)
├── document-loader-config.ts # Document loader options from CLI options and ~/.calm.json
├── index.ts                  # Thin bin bootstrap (calls setupCLI + parseAsync)
├── command-helpers/          # Action logic for commands (see below)
└── test_helpers/             # Test utilities
```

The `command-helpers/` directory now holds the substantial per-command logic that
`cli.ts` dynamically imports:
- `diff.ts` - document and timeline diffing
- `timeline.ts` - timeline synthesis
- `hub-commands.ts` - CALM Hub push/pull/list/create, `extensions` and `ext` implementations
- `hub-output.ts` - formatting of Hub command output
- `template.ts` - template processing helpers (e.g. URL-to-local-file mapping)
- `validate.ts` - validation option checks and execution
- `generate-options.ts` - interactive/option-choice handling for `generate`
- `ai-tools.ts` - `init-ai` provider setup

### Build Artifacts
After `npm run build`, the `dist/` directory contains:
```
dist/
├── index.js              # Compiled CLI entry point (bin)
├── calm/                 # Copied CALM meta schemas only (release + draft **/meta/* files)
├── calm-ai/              # Copied AI agent files
├── template-bundles/     # Copied docify templates
└── widgets/              # Copied widget files (copy-widgets uses --up 4)
```

Note: `copy-calm-schema` only bundles meta schemas into `dist/calm/` (see Schema Handling).

## Key Concepts

### Schema Handling
- Released CALM schemas come from the `@finos/calm-schema` npm package. The root `package.json` pins each released version by alias (`calm-schema-1.0`, `calm-schema-1.1`, ...) and the latest version as `@finos/calm-schema`
- Drafts live in `../calm/draft/`
- Default schema directory: the bundled `dist/calm` (`CALM_META_SCHEMA_DIRECTORY` in `shared`)
- CLI accepts `-s, --schema-directory` to override
- Schemas are copied during build, not at runtime

### CALM Hub Integration
- CLI can load architectures/patterns from CALM Hub via `-c, --calm-hub-url`
- Supports both file paths and URLs for pattern/architecture files

### Verbose Mode
- Most top-level commands support `-v, --verbose` (generate, validate, template, docify, init-ai, diff, timeline). `init-config` and the `hub` subcommands do not.
- Use for debugging command execution

### Configuration
- `cli-config.ts` handles loading CLI configuration
- Supports reading from multiple locations

## Testing

### Test Organization
- `*.spec.ts` - Unit tests alongside source files
- `*.e2e.spec.ts` - End-to-end CLI tests
- `test_fixtures/` - Test data (patterns, architectures, schemas)

### Running Tests
```bash
# From repository root (preferred)
npm test --workspace cli              # All tests
npm test --workspace cli -- --watch   # Watch mode
npm test --workspace cli -- <file>    # Specific test file
```

### CalmHub Smoke Tests (opt-in, Docker required)

`cli/smoke/*.smoke.spec.ts` drive the packed CLI against a real CalmHub
(Docker + MongoDB, no-auth). They are excluded from the default `npm test`.

```bash
# One-time (per change to calm-hub): build the hub image
bash scripts/build-hub-smoke-image.sh   # -> calm-hub:smoke

# Run the smoke suite (starts/stops the hub via docker compose)
npm run build:cli
npm run test:smoke --workspace cli
```

The image script packages calm-hub without its tests, because Build Calm Hub runs them. It uses
`../mvnw` by default; `MVN=mvn` selects the installed Maven, as CI does, because the wrapper does
not retry its own download of Maven. `installPackedCli` gives npm short request timeouts and retry
waits, so a stalled registry request fails over inside the test hook timeouts.

The suite starts one shared hub via `cli/smoke/global-setup.ts`; each flow uses
its own namespace (`smoke-crud`, `smoke-genval`, `smoke-workspace`, `smoke-workspace-base-url`, `smoke-workspace-documents`, `smoke-flows`).
`generate-validate.smoke.spec.ts` also serves control documents from a second origin,
`http://smoke-controls.test:8090` (`cli/smoke/harness/cross-host-origin.ts`), so that
`DirectUrlDocumentLoader` is tested against a host other than `-c`. Port 8090 must be free. The
loader refuses loopback names, so the CLI resolves this name to 127.0.0.1 with the DNS shim
`cli/smoke/harness/resolve-cross-host.cjs`, through `NODE_OPTIONS`.

### Common Test Patterns
- Use `test_helpers/` for shared test utilities
- Mock external dependencies (file system, HTTP)
- Test both success and error cases

## Common Tasks

### Adding a New Command
1. Add command definition in `src/cli.ts`
2. Implement command function (follow existing patterns)
3. Add tests in `src/cli.spec.ts`
4. Add E2E test in `src/cli.e2e.spec.ts`
5. Update README.md with command documentation

### Modifying Schema Handling
- `scripts/copy-calm-schemas.mjs` copies every `@finos/calm-schema` devDependency in the root `package.json`. The latest version must also have a `calm-schema-<major.minor>` alias, so a schema bump PR must add the new alias; the build fails until it does
- `.github/workflows/calm-schema-compatibility.yml` tests every tool against each new `@finos/calm-schema` release (see the root [AGENTS.md](../AGENTS.md#calm-schema-updates))
- Update copy script in `package.json` if schema structure changes
- Test with `npm run build` to ensure schemas copy correctly

### Working with Widgets
- Widget files come from `../calm-widgets/dist/cli/widgets/`
- Built by calm-widgets package first
- CLI copies pre-built widgets during build

## Dependencies on Other Packages

```
calm-cli depends on:
  ├── calm-models (built first)
  ├── calm-widgets (built first)  
  ├── shared (built first)
  └── calm-ai (copied during build)
```

**Important**: When working across packages, rebuild dependencies:
```bash
# From repository root (always use workspaces)
npm run build:cli    # Builds models, widgets, shared, then CLI
# Or build individual packages:
npm run build --workspace calm-models
npm run build --workspace calm-widgets
npm run build --workspace shared
npm run build --workspace cli
```

## Common Pitfalls

1. **Missing Schemas**: If tests fail due to missing schemas, run `npm run build`
2. **Widget Errors**: Ensure `calm-widgets` is built before building CLI
3. **Watch Mode**: Use `npm run watch` (not `tsc --watch`) - includes file copying
4. **Global Linking**: After changes, run `npm run link:cli` from root to update global install

## Configuration Files

- `tsconfig.json` - TypeScript compiler options
- `tsconfig.build.json` - Production build config
- `tsup.config.ts` - Build configuration (entry points, formats)
- `vitest.config.mts` - Test configuration
- `eslint.config.mjs` - Linting rules
- `release.config.mjs` - Semantic release configuration: the scopes that release the CLI. The rules
  are in `scripts/release-notes.mjs`, which the CALM Server, CALM Hub and VS Code extension changelogs also use

## Release Process

- Uses semantic-release for automated releases
- Versioning follows semantic versioning
- CHANGELOG.md auto-generated
- Published to npm as `@finos/calm-cli`

## Useful Links

- [README.md](./README.md) - User-facing documentation
- [DEVELOPER_GUIDE.md](./DEVELOPER_GUIDE.md) - Detailed development guide
- [Root README](../README.md) - Monorepo overview
