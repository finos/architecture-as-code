# CALM Canvas - AI Assistant Guide

Read the [root AGENTS.md](../../AGENTS.md) and
[CONTRIBUTING.md](../../CONTRIBUTING.md) first. Keep changes focused and use the
repository PR template.

## Architecture

CALM Canvas has a TypeScript VS Code extension host and a React webview.
ReactFlow renders the canvas, Zustand holds its state, and the two sides exchange
typed messages. This replaces the old Tree View and Model/Docify/Template preview.

```text
src/
├── extension/
│   ├── extension.ts              # Activation, calm.openCanvas, CodeLens
│   ├── webview/
│   │   ├── canvas-panel.ts       # Panel lifecycle and message dispatch
│   │   └── html-provider.ts      # Webview HTML and bundled assets
│   ├── services/                 # Workspace assets, sync, export, CodeLens
│   └── types/messages.ts         # Extension/webview message contracts
├── webview/
│   ├── main.tsx                  # React entry point
│   ├── App.tsx                   # Core canvas and feature composition
│   ├── features/                 # Optional canvas capabilities and toolbar contributions
│   ├── stores/                   # Zustand canvas state and sync bridge
│   ├── transforms/               # CALM parsing and editor transformations
│   ├── canvas/                   # ReactFlow node and edge components
│   ├── panels/                   # Palette, properties, assets, controls
│   └── utils/                    # Webview validation and helpers
├── core/                         # CALM types, helpers, bundled schemas
└── test/__mocks__/vscode.ts       # VS Code API mock for unit tests
```

## Commands and settings

`package.json` is the source of truth for the public surface:

- Command: `calm.openCanvas` (**CALM: View in CALM Canvas**).
- Command: `calm.saveDocument` (Ctrl+S or Cmd+S in the canvas). It saves the file that the canvas shows.
- CALM documents: files that `calm.files.globs` matches, and other JSON files that
  `src/extension/services/calm-document.ts` identifies from their content.
- Settings: `calm.files.globs`, `calm.externalAssetsPath`, `calm.packs.enabled`,
  `calm.packs.excludeNodes`, `calm.canvas.enabledFeatures`,
  `calm.schemas.additionalFolders`.

The editor title, context menus, keybinding, and CodeLens open the same canvas.

## Data flow

- `CanvasPanel` loads the current document and workspace assets, then sends them
  to the webview using the contracts in `src/extension/types/messages.ts`.
- Canvas edits return as `canvasChanged` messages and are applied with
  `vscode.WorkspaceEdit`. They update the document; they do not save it to disk.
- The canvas does not write the document that it builds. `applyCanvasEdit`
  (`src/webview/transforms/document-edit.ts`) puts the difference between that
  document before and after the edit into the file text, and keeps its formatting.
  Change `baseline` in `App.tsx` for each change that is not a user edit.
- A field changes the canvas at once. The exceptions are those where a half-typed value would be
  wrong: a name, an ID or a number changes it when the field is left. Do not delay an edit in a panel
  otherwise. The only delay is the write to the file (`src/webview/utils/pending-write.ts`). Run each
  action that reads or replaces the document through `afterWrite`, and in the host after `canvasWrite`.
- The canvas edits only a document in which each item has its own `unique-id` (`src/core/ids.ts`),
  so code that writes does not handle missing ones. `acceptEdit` refuses a write that breaks this.
  A new ID uses only `a-z`, `0-9` and `-`, and differs from each ID of the file.
- `src/webview/stores/canvas-document.ts` holds the text of the document and the undo steps.
  Replace the document with `changeDocument`, so that it is one undo step.
- What the canvas writes must pass the schema. A containment relationship needs a
  member, so `metadata._layout` records a container that has none. `metadata` can be an object
  or a list: read and write tool keys with `src/webview/transforms/metadata-key.ts`. A container
  that an edit empties stays a container: only the **Container** checkbox makes it a plain node.
  Add each new canvas action to `src/webview/transforms/canvas-output-schema.test.ts`.
- `acceptEdit` (`src/webview/stores/schema-guard.ts`) refuses a canvas write that
  would make a valid document fail the schema. Call it for each new write path.
  It never blocks a document that already fails, or a VS Code save.
- `SyncCoordinator` suppresses the echo of a canvas write to prevent a sync loop.
  File watchers, save events and unsaved editor changes send the file back to the
  canvas. The host does not write over text that is not valid JSON.
- `WorkspaceAssetService` scans workspace roots and `calm.externalAssetsPath`
  for standard nodes, patterns, and controls.
- `calm.canvas.enabledFeatures` selects statically bundled optional canvas
  features. Feature definitions in `src/webview/features/*/feature.ts` are
  discovered at build time. If unset, all discovered features are enabled; an
  empty list disables all optional features. Disabled features must not remove
  their data when an architecture is edited or serialized.
- `ValidationDiagnostics` (`src/extension/services/validation-diagnostics.ts`)
  validates the file text and fills the Problems panel. Give each new issue a
  `path` (a JSON pointer) that it can underline. The canvas does not validate: it
  gets `canvasProblems` for its badges and totals. The checks run in another thread
  (`validation-runner.ts`), because a project's schema can take hours: do not run them, or any
  other schema that comes from a project, in the extension host.
  Never validate the canvas's rebuilt document, which can drop errors.
- The extension host also bundles `src/core/calm-schemas.ts`.
  `esbuild-calm-schemas.mjs` replaces its Vite glob there.
- The checks are in `src/webview/utils/validation.ts` (control requirements) and
  `src/core/validation.ts` (schema and semantic rules).
- When a document's `$schema` names a pattern, the host reads the pattern's
  `$schema` (`src/extension/services/pattern-schema.ts`). The reference comes from
  the document, so keep its folder and host limits.
- SVG export is implemented in
  `src/webview/features/import-export/useSvgExport.ts` and saved by
  `DiagramExportService`.

When adding an optional canvas feature, add its definition at
`src/webview/features/<feature-id>/feature.ts`. The build automatically
registers feature definitions from these folders. The generic
`calm.canvas.enabledFeatures` setting accepts IDs without enumerating them in the
extension manifest. Feature code is compiled into the extension; configuration
enables or disables registered IDs and does not load code dynamically. Keep VS
Code API access in the extension host, use the typed message contract for host
requests, and preserve the file/canvas synchronization guards.

## Editing rules

Keep these when you add or change a field or an edit. Prefer one rule in one place to a fix for each
field. If a change needs special cases, look again at the cause.

**What the user sees**

- A field shows what the file has, not a display name from elsewhere. To leave it unchanged writes
  nothing.
- A field writes back the type of the value. A list, an object or `null` that has no fields of its
  own is read-only, with a placeholder.
- In a single-line field, Enter does what Ctrl+S does: it applies the value and the cursor stays.
  Use `SyncedInput`, which also ignores Enter while an input method composes text.
- Do not drop or change a value without telling the user. Refuse an edit that cannot be made: the
  field goes back, and `refuseEdit` says why.

**Renames**

- A rename changes the name and the references to it, and nothing else. The entry keeps its place and
  its text, and one undo reverts the whole rename.
- A new `unique-id` goes through `renameId` (`src/webview/transforms/rename-id.ts`), which edits the
  text of the file. The canvas is then drawn from the file. When the schema gets a new reference to a
  node, interface or relationship, add it to `pathsOf`. Never write an ID that only the canvas uses,
  such as that of a drawing or a line.
- Refuse a name that is empty, in use, or one that the canvas uses itself (`nameRefusal`).
- Refuse to rename what a decision (an `options` relationship) names: a decision records a choice
  from a pattern, which fixes those names (`decisionNaming`).

**Deletes**

- A delete removes what the user picked and each reference to it, and nothing else. One undo reverts it.
- Put the IDs that the user deletes in `pendingRemoval`: the write then removes the references to those
  that leave the file (`src/webview/transforms/remove-references.ts`). Do not remove references for an
  ID that leaves for another reason.
- Ask before a delete removes what the canvas does not show, such as flow steps. Refuse to delete what
  a decision names.

**Drag and drop**

- A canvas drag and a palette drop use one rule (`planDrop` in `src/webview/utils/drag-drop.ts`). The
  outlines show the plan, and the drop applies it. Do not add a second rule for one kind of drag.
- A drop changes a membership only as the outlines show. A node that a drop puts in a container is
  wholly inside it, and the containers that hold it grow.

**Focus and timing**

- Delete and Backspace remove the selection, except from a text field or an element with the class
  `nokey`, such as the Properties panel (`deletePicked` in `App.tsx`).
- The canvas keys do nothing while a dialog is open. Give each dialog `role="dialog"` or
  `role="alertdialog"`, which `dialogOpen` in `App.tsx` looks for.
- An edit must not build again a field that has the focus or can get it next: the focus would leave
  the panel, and the next Delete or Backspace would delete the element. Do not key a field or a row by
  a name or an ID that the user can change: use `useRows`, or `panelKey` in `App.tsx`.
- A change that waits for a write must not reach another document: use `changeAfterWrite`.
- jsdom does not show each focus or timing fault. Check such a change in the built webview in a real
  browser: make the edit, go on to type and press Backspace, then read the file.

## Development commands

Use Node 26 as specified by the root `.nvmrc`. Run npm commands from the
repository root, with workspace selectors:

```bash
npm ci
npm run build --workspace calm-models
npm run build --workspace calm-plugins/vscode
npm run watch --workspace calm-plugins/vscode
npm test --workspace calm-plugins/vscode
npm run lint --workspace calm-plugins/vscode
# After `npm run build:shared` and `npm run build --workspace calm-diagram`
npm run typecheck --workspace calm-plugins/vscode
npm run package --workspace calm-plugins/vscode
```

The root also provides `npm run test:vscode` and `npm run package:vscode`, which
run `build:shared` before the extension command. Watch mode builds the extension
host; rebuild the webview after changes to React components.

The extension also starts for any JSON file, so that a single open CALM file is
validated. Do not add work to `activate()` that a non-CALM file must not start.

`esbuild.mjs` bundles `src/extension/extension.ts` into `dist/extension.js`, and the validation
thread into `dist/validation-worker.js`. The thread cannot use the VS Code API.
`vite.webview.config.mts` bundles `src/webview/main.tsx` into `dist/webview/`.
Tests use `vitest.config.ts`, discover `*.test.ts` and `*.test.tsx`, and mock
the VS Code API. Add focused tests beside the affected source file.

To test the packaged extension, install the generated VSIX in a VS Code test
profile and open a synthetic CALM model. Use **Developer: Open Webview Developer
Tools** to inspect the React webview and the **CALM Canvas** output channel for
extension-host logs.

## Releasing

The **VS Code Extension - Automated Release** workflow releases the extension, as the CLI and CALM
Server workflows do. Do not change the version or `CHANGELOG.md` by hand.

1. Each Thursday, or when run by hand, the workflow finds the changes since the last `vscode-v*`
   tag (`scripts/vscode-release-version.mjs`). If one releases the extension, it opens a
   `ci(vscode): release version <x.y.z>` PR that sets the version and writes the changelog.
2. When that PR merges, the workflow tags the merge commit `vscode-v<x.y.z>`, creates a GitHub
   release with the `.vsix`, and publishes to the VS Code Marketplace.

Odd minor versions (e.g. 0.9.x) are published as pre-releases, so an automatic bump does not change
the parity of the minor. A preview gets a patch for each release. A stable `feat` skips the odd minor
(1.2.x → 1.4.0). To start a new line, run the workflow with `force-release` and a `release-type`:
`preview` (next odd minor), `stable` (next even minor), `major` or `patch`.

A change releases the extension when it touched `calm-plugins/vscode` and is a `feat`, `fix`,
`perf` or `revert`, or has a breaking-change note. A PR for another package that changes the
extension counts too. Dependency updates do not. The changelog lists the same changes, plus scoped
`docs` and `refactor` changes. `npm run changelog --workspace calm-plugins/vscode` writes the whole
file again from the tags.

## Bundled Schemas

`src/core/calm-schemas.ts` inlines every released CALM meta-schema from the root
`calm-schema-<major.minor>` aliases, and selects one by the `$schema` of a document.
A new release comes in through the PR that adds its alias and updates
`@finos/calm-schema`. Documents that the extension writes take the
release in their `$schema` and `$ref` URLs from `src/core/calm-schema-release.ts`, which reads the
version of that package. Do not write a release number into these URLs.

## Common pitfalls

- Keep command IDs and configuration keys consistent with `package.json`.
- Do not bypass `SyncCoordinator` when changing synchronization.
- Respect read-only navigation when drilling into referenced assets.
- Keep the webview and extension message types aligned.
- Keep each feature definition ID aligned with its folder name and the
  `package.json` setting enum.
- Feature enablement controls UI and actions only; it must not discard CALM data.
- Use the current build and test configuration files.
