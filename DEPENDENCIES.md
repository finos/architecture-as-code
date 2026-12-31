# Dependency Rules

## Lockfile Regeneration

**CRITICAL**: `npm install` over an existing `node_modules` removes the packages for other platforms
([npm/cli#4828](https://github.com/npm/cli/issues/4828)), and CI then fails.

**Full regeneration:** delete both `node_modules` and the lockfile first:

```bash
rm -rf node_modules package-lock.json && npm install
```

The `validate-lockfile`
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
- The `domutils` override breaks `cheerio`, which only the Docusaurus blog plugin uses, to make its
  feeds. `docs` sets `blog: false`, so no build loads it. With a published post and the default feeds,
  the build fails with `adapter.isTag is not a function`. Remove this override and the `css-select`
  override under `renderkid` when Docusaurus, `svgo` and `renderkid` accept `domutils` 4.1.
- The `html-minifier-terser` override puts `docs/html-minifier-passthrough` in its place, because no
  release fixes its advisories. The HTML of the docs site is then not minified, which adds about 2%
  after compression. When the docs move to Docusaurus 4, which does not use that package, remove the
  override, the root `devDependencies` entry and the folder.
- The `@types/node` override is `$@types/node`, which refers to the root `devDependencies` entry.
  npm refuses an override that differs from a direct dependency of the root package.
- `postUpdateOptions: ["npmDedupe"]` in `renovate.json` is intentional. Do not remove it to fix a
  Renovate lockfile failure.

`renovate.json` turns off the Renovate updates of these root `package.json` entries, security fixes
included, because the npm command that Renovate runs for them fails. Lock file maintenance and
`npm update` can still move their locked versions. Change the entries by hand:

| Root `package.json` entry | How to change it |
|---|---|
| `overrides` | Change the override, then use the `npm update` method above |
| `@typescript-eslint/eslint-plugin`, `@typescript-eslint/parser` | `npm update` the two and `typescript-eslint` together |
| `packageManager` | Renovate raises `.nvmrc` updates in their own PR. Set `packageManager` in that PR to the npm of the new Node version |

To check a change to `renovate.json`, use the latest Renovate image, as the
`Validate Renovate Configuration` workflow does:

```bash
docker run --rm --pull=always --volume "$PWD:/usr/src/app:ro" ghcr.io/renovatebot/renovate:latest renovate-config-validator
```

## Node Types

`@types/node` is pinned to `^26` by the root `package.json`
(the `devDependencies` entry, and an override that refers to it) and by a Renovate
`allowedVersions` rule, because transitive deps with loose constraints will otherwise hoist an
older major to the root and mask API differences.
