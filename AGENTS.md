# FINOS CALM Monorepo - AI Assistant Guide

## Notes for supporting documentation

- All documentation should be as concise as possible and should avoid explaining *everything*. Focus on the most significant details for a human reader.
- When writing PR descriptions, do not describe every technical detail of the PR and don't include much, if any, code. Just explain any important decisions, technical gotchas that may not be obvious, and the overall intent of the PR. Link issues if possible.
- When writing issues, follow the same guidelines: do not write lots of code examples and thoroughly lay out the entire proposed implementation plan. Prefer tables over lists of options, but don't put too much in each table cell.
- When writing inline comments, do not explain exactly what the code does. Be concise, focusing on intent and any non-obvious gotchas.
- Don't add comments to code that doesn't need them. Code should ideally be self-documenting.
- When replying to review feedback, give the conclusion and the change only — "Confirmed, fixed in abc1234" is a complete reply. Do not repeat evidence the reviewer can read for themselves, do not explain how the mistake happened, and do not volunteer follow-up work nobody asked for. If you disagree, give the reason in a sentence or two and stop.
- Write all the above in Simplified Technical English (ASD-STE100) where possible.

## Sandbox Folder for Working Files

**IMPORTANT:** Use the `/sandbox/` folder for all temporary working files, test outputs, notes, and drafts.

- The `sandbox/` folder is in `.gitignore` and will not be committed
- Store test plans, results, TODO lists, and exploration notes here
- Do NOT create working files in other directories (they may accidentally be committed)
- Clean up the sandbox when work is complete if appropriate

---

## Project Overview

This is the **FINOS Architecture as Code** monorepo. It holds the tools for the Common Architecture Language Model (CALM). The CALM schema lives in finos/calm-schema and the governance documents in finos/calm-governance (see [Project Repositories](#project-repositories)).

**CALM** is a declarative, JSON-based modeling language for describing complex software architectures, particularly in regulated environments like financial services.

## Project Repositories

| Repository | Owns | Send here |
|---|---|---|
| [architecture-as-code](https://github.com/finos/architecture-as-code) | This repository: the tools, the docs site and CALM Lab. The tools get the schema from the `@finos/calm-schema` npm package (see [CALM Schema Updates](#calm-schema-updates)) | Tool changes, the documentation site, examples that the tools use |
| [calm-schema](https://github.com/finos/calm-schema) | The CALM Meta Schema, its tests and `CHANGELOG.md`, the interface definitions. Published to npm and to `calm.finos.org` | Schema changes, schema releases, interface definitions. Do not change a schema here: `calm/` holds only CALM's own architecture and the 2026-03 draft, which [#3533](https://github.com/finos/architecture-as-code/issues/3533) deletes |
| [calm-governance](https://github.com/finos/calm-governance) | Project-wide governance, the Maintainer roster, contribution guidelines, the Code of Conduct. No code except the monthly maintainer activity check. `.github/workflows/office-hours-agenda.yml` here adds its removal notices to the Office Hours agenda | Governance and roster changes |

Clone the three repositories side by side, with the same parent directory. Start the agent here and
add the other two as additional directories. Each repository has its own `AGENTS.md`; read the one
for the repository you change. Target commands at the correct repository: `git -C ../calm-schema ...`
and `gh ... --repo finos/calm-schema`. Each repository is a fork clone: `origin` is the contributor's
fork and `upstream` is the FINOS repository. Branch from `upstream/main` and open pull requests
against `finos/<repo>`.

## Monorepo Structure

```
architecture-as-code/
├── calm/                      # CALM's own architecture and the 2026-03 schema draft
├── cli/                       # TypeScript CLI (@finos/calm-cli)
├── calm-hub/                  # Java/Quarkus REST API backend
├── calm-hub-ui/               # React frontend for CALM Hub
├── calm-hub-extensions/       # The CALM Hub extensions we own, one folder per manifest id (see its README)
├── calm-lab/                  # Standalone learning lab app (lab.calm.finos.org)
├── calm-server/               # TypeScript server (@finos/calm-server)
├── calm-plugins/vscode/       # VSCode extension
├── calm-models/               # TypeScript data models
├── calm-diagram/              # CALM to SVG renderer and node packs (@finos/calm-diagram)
├── calm-docusaurus-plugin/    # Docs diagram embed, <CalmDiagram> (@finos/calm-docusaurus-plugin)
├── calm-widgets/              # React visualization components
├── calm-ai/                   # AI agent tools & prompts
├── calm-guard/                # Next.js continuous-compliance platform (CALMGuard)
├── shared/                    # Shared TypeScript utilities
├── docs/                      # Docusaurus documentation site
├── examples/                  # Example CALM documents — source of truth for the CALM Hub seed scripts
├── experimental/              # Experimental features
├── template-bundles/          # Reusable Handlebars template bundles
├── conferences/               # Conference/workshop material
├── brand/                     # Logo and brand assets
└── scripts/                   # Repo maintenance scripts (e.g. lockfile validation)
```

### Nested workspaces

`calm-guard/` is a product with its own internal structure: a Next.js (App Router)
continuous-compliance platform (`calmguard`), plus its Docusaurus docs (`calmguard-docs`). Both are
wired directly into the **root** npm workspaces. Run all npm commands from the repo root, never from
inside this folder.

## Technology Stack

- **TypeScript/Node.js** — every package except the Java modules below. Built with tsup (esbuild),
  tested with vitest, managed as npm workspaces off a single root lockfile
  (see [Lockfile Regeneration](#lockfile-regeneration)).
- **Java/Maven** — the root `pom.xml` is a reactor over six modules. Two carry Java code: `calm-hub`
  (Quarkus LTS releases only, MongoDB/NitriteDB, TestContainers) and `calm-models` (a plain jar). `cli`, `calm`,
  `docs` and `shared` are POM-only placeholders. Note that `calm-models` is built by both toolchains
  — it is an npm workspace *and* a Maven module.
- **Documentation** — Docusaurus, both for the main site and CALMGuard's `calmguard-docs`.

## Node Version Requirements

**Canonical Node version: 26.** `.nvmrc` pins `26.3.1`, CI reads it via
`node-version-file: '.nvmrc'`, and `engine-strict=true` in `.npmrc` blocks installs on anything
older. Node 26 is the only version builds and tests are validated against.

```bash
node --version   # MUST show v26.x.x
nvm use          # if not — reads .nvmrc → 26.3.1
```

Running on another major version breaks in ways that are slow to diagnose: native bindings
(`@swc/core`, `@tailwindcss/oxide`) resolve for the wrong ABI, and Node 26's global Web Storage API
shadows jsdom's `localStorage` in tests. `@types/node` is pinned to `^26` by the root `package.json`
(the `devDependencies` entry, and an override that refers to it) and by a Renovate
`allowedVersions` rule, because transitive deps with loose constraints will otherwise hoist an
older major to the root and mask API differences.

Packages that touch `localStorage` or `sessionStorage` document their own stubbing pattern — see
[calm-hub-ui/AGENTS.md](calm-hub-ui/AGENTS.md).

### Lockfile Regeneration

**CRITICAL**: npm has a known bug ([npm/cli#4828](https://github.com/npm/cli/issues/4828)) where
running `npm install` with an existing `node_modules` directory prunes optional platform-specific
dependencies (e.g. `@tailwindcss/oxide`, `@swc/core`, `@esbuild`) for platforms other than the
current machine. This causes CI failures on Linux runners when the lockfile was regenerated on macOS.

**Correct method** — always delete both `node_modules` and the lockfile:

```bash
rm -rf node_modules package-lock.json && npm install
```

**Never** regenerate the lockfile without deleting `node_modules` first. The `validate-lockfile`
CI workflow checks that all expected platform variants are present in `package-lock.json`.

To change only a few packages, for example in a security fix, run
`npm update <pkg>... --package-lock-only`, then `npm ci`, then `npm ls <pkg>` to check the result.
This does not read `node_modules`, so it keeps the platform variants, and it does not move
unrelated packages. A full regeneration can move many unrelated packages. It also applies each
scoped override strictly, which can show a break that `main` does not. After a full regeneration,
also run `npm run package --workspace calm-plugins/vscode`.

Rules for `overrides` in the root `package.json`:

- Write each value as a caret range (`^X.Y.Z`), not `>=X.Y.Z`. Copilot Autofix changes open ranges
  in `package.json` only, so the lockfile goes out of sync. An open range can also move across a
  major version at the next regeneration.
- If the tree holds a package at more than one major version, use a version-scoped key, for
  example `"brace-expansion@^1.0.0": "^1.1.16"`. A plain key forces all copies to one major.
- The `@types/node` override is `$@types/node`, which refers to the root `devDependencies` entry.
  npm refuses an override that differs from a direct dependency of the root package.
- `postUpdateOptions: ["npmDedupe"]` in `renovate.json` is intentional. Do not remove it to fix a
  Renovate lockfile failure.

`renovate.json` turns off the Renovate updates of these root `package.json` entries, security fixes
included, because the npm command that Renovate runs for them fails. Lock file maintenance and
`npm update` can still move their locked versions. Change the entries by hand:

| Root `package.json` entry | Why the Renovate update fails | How to change it |
|---|---|---|
| `overrides` | npm refuses `npm install <package>@<version>` for an overridden package (`EOVERRIDE`) | Change the override, then use the `npm update` method above |
| `@typescript-eslint/eslint-plugin`, `@typescript-eslint/parser` | `typescript-eslint` in the workspaces pins them to its own version (`ERESOLVE`) | `npm update` the two and `typescript-eslint` together |
| `packageManager` | Renovate writes the lockfile with this npm, and CI runs `npm ci` with the npm that Node bundles | Renovate raises `.nvmrc` updates in their own PR. Set `packageManager` in that PR to the npm of the new Node version |

To check a change to `renovate.json`, use the latest Renovate image, as the
`Validate Renovate Configuration` workflow does. `npm install -g renovate` installs an old release
and gives no error when the Node version is too old for the latest release:

```bash
docker run --rm --pull=always --volume "$PWD:/usr/src/app:ro" ghcr.io/renovatebot/renovate:latest renovate-config-validator
```

## CALM Schema Updates

The tools get the CALM schema from the `@finos/calm-schema` npm package. The root `package.json`
pins the latest release as `@finos/calm-schema`, and each release by a `calm-schema-<major.minor>`
alias (see [cli/AGENTS.md](cli/AGENTS.md#schema-handling)). Renovate raises `@finos/calm-schema`
updates in their own PR. That PR must also pin the alias of that release to the same version.

`.github/workflows/calm-schema-compatibility.yml` builds and tests each tool against a new release,
with the commands of its `build-*.yml` workflow (listed in `scripts/calm-schema-compat.mjs`). It
stops before the tests if the version is not on npm. If a tool fails, the workflow opens one issue
for that release (label `calm-schema-compatibility`), or comments on the open issue. The issue asks
for `Closes #<issue>` in the PR that moves `@finos/calm-schema` to the release, so that the merge
closes it. A run on the default branch in which all tools pass also closes it. A manual run on
another branch only comments on the open issue: it never opens or closes one. The workflow does
not reopen a closed issue: a new failure gets a new issue. `cli-hub-smoke.yml` is not in the
matrix: it tests the CLI against a CALM Hub image, and the cli and calm-hub jobs already test the
schema.

| Trigger | Version | Notes |
|---|---|---|
| `repository_dispatch` | `client_payload.version` | From the finos/calm-schema publish workflow: `event_type: calm-schema-published`, `client_payload: {"version": "x.y.z"}`. Waits up to about five minutes for the version on npm |
| Daily schedule | npm `latest` | Skips the pinned version, a version with any issue (open or closed), and a version that passed |
| Manual run | `version` input, or npm `latest` | Always runs. Run it on a fix branch to test the fix |

calm-hub fails for each new `major.minor` release until its schema index files list the release
(see [calm-hub/AGENTS.md](calm-hub/AGENTS.md)).

The calm-models types (`calm-models/src/types/`) and canonical model (`toCanonicalSchema()`)
follow the schema. Do not add a field to them until a calm-schema release adds it. Nodes allow
additional properties, so a tool can carry an extra key without a model change.

To test a tool locally, run `node scripts/calm-schema-compat.mjs use <version>`, then
`node scripts/calm-schema-compat.mjs test <tool>`. The `use` command changes `package.json` and
`package-lock.json` as the update PR must, with `npm install --package-lock-only`, then runs
`npm ci`. It never installs over an existing `node_modules`, because that can prune other
platforms' packages from the lockfile. If your PR does not update the schema, restore both files
(`git checkout -- package.json package-lock.json`) and run `npm ci` when you are done.

## Package-Specific Guides

Read the guide for a package before working on its code, tests, or build.

- **[cli/AGENTS.md](cli/AGENTS.md)** - CLI commands, build pipeline, Commander.js patterns
- **[calm-hub/AGENTS.md](calm-hub/AGENTS.md)** - Java/Quarkus backend, storage modes, security
- **[calm-hub-ui/AGENTS.md](calm-hub-ui/AGENTS.md)** - React frontend, service patterns, component conventions
- **[calm-lab/AGENTS.md](calm-lab/AGENTS.md)** - In-browser learning lab, browser-engine contract, deploy
- **[calm-server/AGENTS.md](calm-server/AGENTS.md)** - TypeScript CALM server
- **[calm-plugins/vscode/AGENTS.md](calm-plugins/vscode/AGENTS.md)** - VSCode extension, MVVM architecture
- **[calm-widgets/AGENTS.md](calm-widgets/AGENTS.md)** - Widget system, Handlebars templates, common pitfalls
- **[shared/AGENTS.md](shared/AGENTS.md)** - Shared TypeScript utilities consumed across packages
- **[calm-guard/AGENTS.md](calm-guard/AGENTS.md)** - CALMGuard compliance platform, agents/skills

## Key Commands

**IMPORTANT**: Always run npm commands from the **repository root** using workspaces, not from within
individual package directories. Any script below can be narrowed to one package with
`--workspace <name>`, e.g. `npm test --workspace cli`.

```bash
# npm workspaces (from the repository root)
npm run build              # Build all TypeScript workspaces
npm test                   # Test all TypeScript workspaces
npm run lint               # Lint all workspaces
npm run lint-fix           # Fix auto-fixable lint issues
npm run build:cli          # Build CLI and its dependencies
npm run build:shared       # Build shared packages
npm run link:cli           # Link the CLI globally for manual testing
npm run watch --workspace <name>   # Watch mode

# Maven reactor (from the repository root)
./mvnw clean install       # Build all Maven modules (mainly calm-hub)
./mvnw test                # Test all Maven modules
```

Package-specific development loops — CLI, VSCode extension, CALM Hub — live in that package's
AGENTS.md.

## Build Order Dependencies

```
TypeScript packages (npm workspaces) build in order:
  calm-models → calm-widgets → shared → cli → calm-plugins/vscode
                                     ↳ calm-lab
  calm-models → calm-diagram → calm-docusaurus-plugin → docs
                             ↳ calm-plugins/vscode
  calm-models → calm-hub-extensions/c4 (bundled into its dist)
```

Always build dependencies before dependent packages. The Maven reactor works this out for itself:
`./mvnw clean install`.

`calm-lab` consumes the compiled `@finos/calm-shared/browser` entry, so `shared` must be built
first — `npm run build:calm-lab` chains the whole order for you.

The root `npm run build` builds the workspaces in the order of the `workspaces` list in
`package.json`, not in dependency order. Keep `calm-diagram`, then `calm-docusaurus-plugin`, before
`calm-plugins/vscode` and `docs`, because these load the build output of the packages before them.

## Testing

**IMPORTANT**: All workspaces use `vitest run` for the test script, which runs tests once and exits.
Do NOT use `vitest` without `run` as it enters watch mode and will hang indefinitely.

**IMPORTANT FOR SHARED PACKAGE**:
If you modify the `shared` package, you **MUST** run tests for **ALL** workspaces (`npm run test`) because `shared` is a dependency for CLI, VSCode extension, and other packages. Changes in `shared` can break downstream consumers.

```bash
npm test -- --coverage         # TypeScript packages, with coverage
cd calm-hub && ../mvnw verify  # Java tests with coverage (JaCoCo on by default)

# One file — you must be at or below that package's directory so vitest.config.ts resolves
npx vitest run ${TEST_FILE}

# Java integration tests (requires Docker)
cd calm-hub && ../mvnw -P integration verify
```

All new code needs tests covering both success and error cases. Aim for >80% coverage on new code,
100% on critical paths.

A test must not need the internet, because a slow or failed request fails PRs that did not cause it.
Mock the HTTP layer (`calmSite()` in `shared`) or serve the data from a local server. A check that must
read a registry goes in its own workflow, with a `paths` filter and a schedule, as
`validate-docify-template-deps.yml` does. Do not wait for a set time or send a set quantity of data
to let another thread finish. Wait for the condition.

### Maven downloads in CI

Maven Central limits the request rate of the GitHub runners (HTTP 429). Two settings keep the
builds away from that limit:

- `.mvn/maven.config` raises the number of times Maven tries a download again after a 429 or 503.
  Maven reads it for each `mvn` and `./mvnw` command in the repository. It sets the limit under
  two names, because Maven 3.10 renamed the property and some workflows use the `mvn` of the
  runner, not the wrapper. Keep both.
- A build that saves a `~/.m2` cache must resolve all that the builds that restore it resolve.
  `actions/cache` does not save again after an exact hit, so if a build that resolves less saves
  first, the others download their missing artifacts in each run. `build-calm-hub.yml` and
  `calm-schema-compatibility.yml` run the same integration build and save the
  `calm-hub-integration` cache. The coverage build and the two JVM image builds only restore it
  (`actions/cache/restore`), and use the `mvn` of the runner as the integration build does: the
  cache does not hold the Maven that `./mvnw` downloads. The native image builds save one cache
  for each architecture. Do not give each Maven build its own cache: the repository has a 10 GB
  limit for all caches, and GitHub then removes the caches that were not used for the longest time.

## Commit Messages

**Conventional Commits**, enforced by commitlint via husky — invalid messages are rejected at commit
time. Format is `<type>(<scope>): <subject>`, subject with no trailing period.

- **type** (required, lowercase): `feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`,
  `perf`, `ci`, `build`, `revert`
- **scope** (optional but preferred): `cli`, `shared`, `calm-models`, `calm-ai`, `calm-widgets`,
  `calm-server`, `calm-diagram`, `calm-hub`, `calm-hub-ui`, `docs`, `vscode`, `deps`, `ci`, `release`

Run `npm run commit` for an interactive prompt. Stage your changes first.

Type and scope drive the automated release, so neither is cosmetic: `cli/release.config.mjs` releases
on the `cli`, `shared`, `calm-models`, `calm-ai` and `calm-widgets` scopes, and its fallback rule
also releases any *unscoped* `feat`, `fix`, `perf` or `revert`. `calm-server/release.config.mjs`
does the same for its own scopes. `calm-hub/release.config.mjs` releases on `calm-hub`, `calm-hub-ui`
and `deps`, but only for the commits that changed what goes into the image. The VS Code extension releases on the changes that touched
`calm-plugins/vscode` or `calm-diagram/src/packs`, whatever their scope (see
[calm-plugins/vscode/AGENTS.md](calm-plugins/vscode/AGENTS.md#releasing)). Check these files before
assuming a commit is release-neutral. A
merged PR with a conventional title is released on its title alone, so give the PR the type and scope
of its most significant change. A plain `git revert` does not release. GitHub merges a security
advisory's private fork as one commit titled "Merge commit from fork", which you cannot change. The
release tools read each commit that it holds, so give those commits conventional messages.

## Pre-Commit Checklist

Before considering any code change ready:

- [ ] **All tests pass with coverage**: `npm test -- --coverage` AND `cd calm-hub && ../mvnw verify`
- [ ] **All new code has tests** (unit and/or integration tests)
- [ ] **Linting passes**: `npm run lint` (0 errors)
- [ ] **Code builds successfully**: `npm run build` AND `./mvnw clean install`
- [ ] **Docs match the change**: when a change alters behaviour, a command, a config option, an
  API or a workflow, update every doc that describes it in the same PR: the docs site
  (`docs/docs/`), the package README, and the AGENTS.md that covers it. Search the repo for the
  old name or behaviour to find them.
- [ ] **Test coverage meets requirements** (>80% for new code)
- [ ] **Commit message follows Conventional Commits** (enforced by husky)

## Contributing

**CRITICAL:** Always create a feature branch for your changes and submit a pull request. Never commit directly to the main branch—direct commits will be rejected.

**CRITICAL:** Always use the repository PR template in `.github/pull_request_template.md` when creating or updating a pull request. Do not submit ad-hoc PR descriptions when a template exists; populate each section with accurate status.

When a PR changes `security-insights.yml`, set `header.last-updated` to the current date. Change
`header.last-reviewed` only in a security review.

Branch names are descriptive and conventional-commit-flavoured (`feat/add-caching`,
`fix/mongodb-timeout`). Work through the pre-commit checklist above before pushing, follow the
package-specific guide for whatever you touched, and make sure CI is green on the PR.

## Getting Help

- User docs: https://calm.finos.org (calm-hub also serves generated Swagger)
- Issues: https://github.com/finos/architecture-as-code/issues
- Discussions: https://github.com/finos/architecture-as-code/discussions
