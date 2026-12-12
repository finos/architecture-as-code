# Developing the CALM CLI

## One-time environment set-up

### [Flox](https://flox.dev) users

1. Clone the git repo and `cd` into the directory.
1. Run `flox activate`. The first time you do this, it will locally install all the dependencies and Node packages, and configure the environment ready for you to develop and test.

### Everyone else

1. Install Node v22.11.0 (use `nvm` to manage Node versions if needed).
1. Make sure `libuuid.so` is installed (`ldconfig -p | grep libuuid`) and install it if not (instructions will depend on your OS).
1. Clone the git repo and `cd` into the directory
1. Run the following:

```shell
   npm install
   npm run build
   npx link cli
```

## Coding for the CLI

The CLI module has its logic split into two modules, `cli` and `shared`. Both are managed by [npm workspaces](https://docs.npmjs.com/cli/v8/using-npm/workspaces).

- `cli` module is for anything pertaining to the calling of the core logic, the CLI wrapper
- `shared` module is where the logic being delegated to actually sits, so that it can be re-used for other use-cases if required.

### Getting Started

Ensure you've cloned the repository - then go to the root of the repository and execute;

```shell
# Step 1: Install all necessary dependencies for the workspace
npm install

# Step 2: Build the workspace (compiles source code for all workspaces)
npm run build

# Step 3: Link the workspace locally for testing
npm run link:cli

# Step 4 : Run `watch` to check for changes automatically and re-bundle. This watching is via `chokidar` and isn't instant - give it a second or two to propagate changes.
npm run watch
```

### CLI Tests

There are currently two types of tests;

- `cli` tests - these are end-to-end and involve linking the package as part of the test so that we can assert on actual `calm X` invocations.
- `shared` tests - these are where the core logic tests live, like how validation behaves etc.

### Local verification of new CLI version

```shell
$ cd cli

# create local distribution package in /tmp directory
$ npm pack --pack-destination /tmp

# install from the local distribution package.
# Note: this will replace an existing calm cli install in the global area
$ npm install -g /tmp/finos-calm-cli-<version-identifier>.tgz

# run manual verification of the new version, e.g,.
#   calm --help
#   calm init-ai --help
```

## Releasing the CLI

The CLI uses **semantic-release** for automated releases. Version management follows these principles:

### Version Management

- **Git tags** are the source of truth for version numbers
- **package.json version** remains as a baseline/fallback but doesn't need manual updates
- **Semantic-release** automatically determines the next version based on commit messages
- **Releases are triggered** automatically when commits are merged to `main`

The version field in [`package.json`](package.json) should be left as-is and not manually updated. Semantic-release will use git tags to determine the correct version during publishing, while the package.json version serves as a baseline for tooling compatibility.

### Automated Release Process

Releases are fully automated via semantic-release when commits are merged to `main`:

1. **Commit analysis** - Semantic-release analyzes commit messages since the last release
2. **Version calculation** - Determines next version based on conventional commit types
3. **Git tag creation** - Creates a new version tag (e.g., `cli-v1.2.0`)
4. **NPM publishing** - Publishes to npm using the git tag version
5. **GitHub release** - Creates a GitHub release with auto-generated changelog

### Manual Release (Legacy Information)

> **Note**: The information below describes the legacy manual release process. The CLI now uses automated releases via semantic-release, but this is kept for reference.

Before performing this process, one must update the [package.json](package.json) to represent the new version and tag that will be created.

```json
{
  "name": "@finos/calm-cli",
  "version": "0.6.0",
  "description": "A set of tools for interacting with the Common Architecture Language Model (CALM)"
}
```

Once this is done, publishing of the CLI to NPM is controlled via [this action](https://github.com/finos/architecture-as-code/blob/main/.github/workflows/publish-cli-to-npm.yml) - this action is triggered whenever a GitHub release is created. To create a github release you can do one of the following;

### Through the Github UI

- Go to your repository on GitHub.
- Click on the Releases tab (under "Code").
- Click the Draft a new release button.
- Fill in:
  - Tag version: Enter the version number (e.g., v1.0.0).
  - Release title: Name the release to be the same as the tag version
  - Description: Add details about what’s included in the release.
  - Target: Leave as main (or your default branch).
- Click Publish release to create the release and trigger the workflow.

### Through the GitHub CLI (`gh`)

```shell
# Step 1: Authenticate with GitHub if you haven't already
gh auth login

# Step 2: Create the release.
gh release create <version> --title "<release_title>" --notes "<release_description>"
```

## Dependency vulnerability scanning

[OSV Scanner](https://google.github.io/osv-scanner/) runs on every pull request and on `main` (`.github/workflows/osv-scanner.yml`). To run the same scan locally, install `osv-scanner` and `jq`, and run this from the repository root:

```bash
OSV_SCANNER=osv-scanner bash scripts/osv-scan.sh /tmp/osv-results.json
bash scripts/osv-threshold.sh /tmp/osv-results.json 5
```

The first command scans the root npm lockfile and the Maven projects. The second applies the CVSS threshold of the check.

Suppressions go in `osv-scanner.toml`, with a justification. See `SECURITY.md`.


## Smoke test suite

A smoke test suite is available under `cli/smoke`. 
This test suite will:
- Build a local CalmHub image
- Build the CLI
- Run a set of happy-path flows through, validating at each step.

Tests run include common features such as `calm generate/validate`, `calm hub *`, and `calm workspace`.

To run these smoke tests locally, run:
- `scripts/build-hub-smoke-image.sh`
- `npm run test:smoke --workspace cli`

The image script does not run the CalmHub tests, because the Build Calm Hub workflow runs them. Set `MVN=mvn` to use your installed Maven instead of the wrapper.