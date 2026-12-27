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
├── shared/                    # Shared TypeScript utilities
├── docs/                      # Docusaurus documentation site
├── examples/                  # Example CALM documents — source of truth for the CALM Hub seed scripts
├── experimental/              # Experimental features
├── template-bundles/          # Reusable Handlebars template bundles
├── conferences/               # Conference/workshop material
├── brand/                     # Logo and brand assets
└── scripts/                   # Repo maintenance scripts (e.g. lockfile validation)
```

## Technology Stack

- **TypeScript/Node.js** — every package except the Java modules below. Built with tsup (esbuild),
  tested with vitest, managed as npm workspaces off a single root lockfile
  (see [Lockfile Regeneration](#lockfile-regeneration)).
- **Java/Maven** — the root `pom.xml` is a reactor over six modules. Two carry Java code: `calm-hub`
  (Quarkus LTS releases only, MongoDB/NitriteDB, TestContainers) and `calm-models` (a plain jar). `cli`, `calm`,
  `docs` and `shared` are POM-only placeholders. Note that `calm-models` is built by both toolchains
  — it is an npm workspace *and* a Maven module.
- **Documentation** — Docusaurus, for the main site.

## Node Version Requirements

**Canonical Node version: 26.** `.nvmrc` pins `26.15.1`, CI reads it via
`node-version-file: '.nvmrc'`, and `engine-strict=true` in `.npmrc` blocks installs on anything
older. Node 26 is the only version builds and tests are validated against.

```bash
node --version   # MUST show v26.x.x
nvm use          # if not — reads .nvmrc → 26.15.1
```

Packages that touch `localStorage` or `sessionStorage` document their own stubbing pattern — see
[calm-hub-ui/AGENTS.md](calm-hub-ui/AGENTS.md).

### Lockfile Regeneration

**CRITICAL**: never run `npm install` to regenerate the lockfile over an existing `node_modules`. It
removes the packages for other platforms. Delete both first:

```bash
rm -rf node_modules package-lock.json && npm install
```

Read [DEPENDENCIES.md](DEPENDENCIES.md) before you add, update or override a dependency, or change
`renovate.json`.

## CALM Schema Updates

The tools get the CALM schema from the `@finos/calm-schema` npm package. The root `package.json`
pins the latest release as `@finos/calm-schema`, and each release by a `calm-schema-<major.minor>`
alias (see [cli/AGENTS.md](cli/AGENTS.md#schema-handling)). Renovate raises `@finos/calm-schema`
updates in their own PR. That PR must also pin the alias of that release to the same version.

`.github/workflows/calm-schema-compatibility.yml` tests each tool against a new release. Read its
header comment before you change it or `scripts/calm-schema-compat.mjs`.

A test in `scripts/calm-schema-compat.test.mjs` fails when an npm workspace is not in the
`workspaces` of a tool and not in `EXCLUDED_WORKSPACES`. Add a new workspace to one of them.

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
                             ↳ calm-hub-ui
  calm-models → calm-widgets → shared → docs
  calm-models → calm-hub-extensions/c4 (bundled into its dist)
```

Always build dependencies before dependent packages. The Maven reactor works this out for itself:
`./mvnw clean install`.

`calm-lab` consumes the compiled `@finos/calm-shared/browser` entry, so `shared` must be built
first — `npm run build:calm-lab` chains the whole order for you.

The `docs` build and `npm start` also build the CALM Canvas demos from the source in
`calm-plugins/vscode`, so build `calm-diagram` and `shared` first. The docs screenshots run the built
extension in VS Code: build `calm-plugins/vscode`, then run `npm run screenshots --workspace docs`.
Without this, the pages show the alt text. `npm run check:canvas-demo --workspace docs` plays each
demo after a docs build, and needs `playwright install chromium`.

The root `npm run build` builds the workspaces in the order of the `workspaces` list in
`package.json`, not in dependency order. Keep `calm-diagram`, then `calm-docusaurus-plugin`, before
`calm-plugins/vscode` and `docs`, because these load the build output of the packages before them.

On a pull request, each `build-*.yml` workflow runs only when a path in its `paths` list changes.
A push to `main` runs every build except `build-calm-diagram.yml` and `build-calm-lab.yml`, which
filter pushes too. When a package starts to read a file outside its folder, or
gets a new dependency, add the path to the list of each build that it changes. The
`validate-build-paths.yml` check runs `scripts/build-workflow-paths.test.mjs` on every pull request.
The test finds package.json dependencies and literal `../` paths. Add any other read, such as a path
that code puts together or a Java path relative to the module, to `inputs` in the test.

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

Maven Central limits the request rate of the GitHub runners (HTTP 429). Before you change
`.mvn/maven.config` or a Maven cache in a workflow:

- `.mvn/maven.config` sets the retry limit under two property names, for Maven 3.10 and for older
  releases. Keep both.
- Each workflow that runs Maven sets `MAVEN_ARGS: -gs .../.mvn/ci-settings.xml`. The file mirrors
  Central to Google's Central mirror. It applies to CI only: local builds, with or without a corporate
  mirror, use their own settings. A new workflow that runs Maven, directly or through a script, needs
  the same `env` entry. A mirror does not fall back to Central: an artifact that the mirror lacks fails
  the build. `-gs` replaces Maven's global settings, so the file repeats the default HTTP blocker. Keep
  it. `scripts/osv-scan.sh` passes the same mirror to osv-scanner (`OSV_MAVEN_MIRROR` overrides it).
- Read the comments on the `Cache Maven Dependencies` steps. Do not give each Maven build its own
  cache: the repository has a 10 GB limit for all caches.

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
does the same for its own scopes. `calm-hub/release.config.mjs` releases on `calm-hub`, `calm-hub-ui`,
`calm-diagram` and `deps`, but only for the commits that changed what goes into the image, which
includes the layout and the node packs in `calm-diagram/src/layout` and `calm-diagram/src/packs`. The VS Code extension releases on the changes that touched
`calm-plugins/vscode` or `calm-diagram/src/packs`, whatever their scope (see
[calm-plugins/vscode/AGENTS.md](calm-plugins/vscode/AGENTS.md#releasing)). Check these files before
assuming a commit is release-neutral. A
merged PR with a conventional title is released on its title alone, so give the PR the type and scope
of its most significant change. A plain `git revert` does not release. GitHub merges a security
advisory's private fork as one commit titled "Merge commit from fork", which you cannot change. The
release tools read each commit that it holds, so give those commits conventional messages.

## Pre-Commit Checklist

Before considering any code change ready, run the tests and the build for each package that you
changed and each package that depends on it. A change to `shared` or to a root build file needs all
of them. A change to only Markdown files outside `docs/` needs none.

- [ ] **Tests pass with coverage**: `npm test --workspace <name> -- --coverage`, and for Java
  `cd calm-hub && ../mvnw verify`
- [ ] **All new code has tests** (unit and/or integration tests)
- [ ] **Linting passes**: `npm run lint` (0 errors)
- [ ] **Code builds successfully**: `npm run build --workspace <name>`, and for Java
  `./mvnw clean install`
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
