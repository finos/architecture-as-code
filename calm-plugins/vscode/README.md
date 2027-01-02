# CALM Canvas for Visual Studio Code

CALM Canvas is a visual editor for CALM architecture models. Edit nodes and
relationships on a ReactFlow canvas alongside the JSON document.

## Open a model

Use VS Code 1.88 or newer and the
[FINOS CALM extension](https://marketplace.visualstudio.com/items?itemName=FINOS.calm-vscode-plugin).

1. Open a CALM architecture: a `.json` file that `calm.files.globs` matches, or one
   with CALM content. The Explorer context menu cannot read content, so it offers
   only matching and open files. In a project with no `*.calm.json` or
   `*.architecture.json` file, the extension starts when you open a JSON file.
2. Run **CALM: View in CALM Canvas** from the Command Palette, or use the editor
   title, editor context, or Explorer context menu.
3. You can also use **Ctrl+Shift+K** on Windows/Linux or **Cmd+Shift+K** on macOS,
   or the **View in CALM Canvas** CodeLens in a model document.

The canvas opens beside the JSON editor. With one editor group, it takes 70% of the width. Its editor group is locked, so that the files you open go to another group. If you close the JSON editor, the files that the canvas opens go beside it. Canvas changes update the editor
document; save it in VS Code to persist those changes to disk. A canvas change
edits only the parts of the file that it applies to. Changes that you make in the
editor show in the canvas, also before you save.

## Features

Hover over a `unique-id`, or a reference to one, to see the CALM id.

The core canvas is always available. Optional features are discovered from the
bundled feature folders and enabled by default. Set
`calm.canvas.enabledFeatures` in workspace or user settings to enable only the
listed feature IDs; set it to `[]` to disable all optional features. The setting
does not control palette pack visibility.

For example, if your build bundles a feature with ID `example-feature`:

```json
{
  "calm.canvas.enabledFeatures": ["example-feature"]
}
```

Feature IDs are build-specific and are not listed in the extension manifest.

- **Model pane:** search the nodes, relationships and flows of the document.
  Click a row to show it on the canvas. A canvas selection marks its row, and highlights the element
  in a visible editor. A flow, or a relationship with no line of its own, is highlighted and not selected. Moving the editor cursor into an element selects it. Drag the line below the
  pane to resize it.
- **Visual editing:** add nodes from the **Components** pane of the sidebar, connect them, and edit node
  and relationship properties.
- **Navigation:** pan, zoom, inspect selected elements, and drill into referenced
  standard nodes with breadcrumb navigation.
- **Layout:** choose top-to-bottom or left-to-right automatic layout from the
  canvas toolbar.
- **Schema safety:** the canvas does not make a change that would cause a valid
  document to fail its CALM schema, and says why. It does not block changes to a
  document that already fails.
- **Containers:** drop a node on another node to make that node a container, and drag a member out to
  take it out. A container can hold another. While you drag, the node
  under the pointer is outlined, and the cursor shows how the dropped node will join it: a box with an
  arrow for deployed in, a tile of parts for part of (`composed-of`). It takes the type that the
  container's members have. Hold **Shift** to get the other type. An actor is never made a container.
  Select a node in a container to change its type later. The canvas marks each node that is
  part of its container.
- **Protocol:** a relationship offers the protocols of the document's release. A
  release with no protocol on a relationship (1.4) offers none, and keeps and
  shows an existing value.
- **Validation:** errors and warnings show in the **Problems** panel as you edit,
  with or without the canvas open. Each one underlines the value, property or
  reference at fault. The canvas shows the counts on each node and in total. Type
  `@source:CALM` in the panel's filter to see only CALM problems. The total on
  the canvas shows **✓ Valid** when there are none, and opens the panel when you
  click it. The checks are the
  semantic rules and the CALM schema release that the `$schema` of the file
  declares. When `$schema` names a pattern, the release comes from the pattern's `$schema`; the extension reads the
  pattern from the workspace, the configured CALM Hub or `calm.finos.org`, and
  does not check the pattern's constraints. A document with no `$schema`, or with
  no bundled release to use, is checked against the latest release.
- **Reusable assets:** load standard nodes, patterns, and controls
  from the workspace, an external assets folder, or CALM Hub.
- **Generate Spec:** generate an architecture specification from the current
  model.
- **Patterns:** export and apply reusable architecture patterns with their
  controls and standard-node metadata.
- **SVG export:** click **Export SVG** in the canvas toolbar and choose a file
  in the VS Code save dialog.

### 📦 Bundle Export and Import
Package a CALM architecture with all its dependencies into a portable ZIP archive, or import an existing bundle.

**Export CALM Bundle:**
- **Command Palette**: Run **CALM: Export CALM Bundle** from any CALM JSON file or `index.md`
- **CALM Canvas**: Click the **Export Bundle** button in the toolbar

Creates a ZIP containing:
- The architecture JSON file
- Associated OKF documentation
- Referenced standard nodes and patterns
- A manifest with SHA-256 checksums for integrity

The extension exports the selected document's directory. If the directory has an `index.md`, the bundle contains that index and the files it references. If not, the extension adds a generated OKF `index.md` to the ZIP only (the source directory is not changed) and bundles all regular files in the directory. An export never contains a Git repository (`.git`, or a file with the name `HEAD`). The open document is saved before export; save any other edited files first. The ZIP must be saved outside the source directory, so the save dialog suggests the parent folder.

**Import CALM Bundle:**
- **Command Palette**: Run **CALM: Import CALM Bundle**
- **CALM Canvas**: Click the **Import Bundle** button in the toolbar

The extension prompts for a ZIP file, verifies its manifest file list, sizes, and SHA-256 hashes before extraction, preserves the file structure, and optionally opens the architecture in CALM Canvas. If the bundle has more than one architecture, you select the one to open. These checks detect corruption, not the identity of the bundle's publisher. The extension refuses a bundle that contains a Git repository, because Git can run commands from its configuration. If an earlier version of the extension made the bundle, export it again. A bundle can hold at most 200 MB of extracted files, in 10,000 entries.

The import always makes a new folder, with the name of the ZIP file without `.zip`. If that folder already exists, the extension asks for another name and does not change the folder.

Both features run inside the extension. You do not need to install the CALM CLI.

## Adding node icons and mapping them

The node packs are in the `calm-diagram` package. The extension reads them through
`@finos/calm-diagram/packs`. A new node type has two parts:

1. Add the node type, with its SVG icon, to a pack in `calm-diagram`.
2. Optionally set its card size and colours in the extension.

### 1) Add the node type to a pack

Pack definitions are in `calm-diagram/src/packs/definitions/`. Each node entry holds its own
icon. Its border colour is also the colour of the card in CALM Hub and in the docs diagrams. The core types, in `core.ts`, define the SVG inline. Larger packs, such as AWS, keep their
SVGs in `calm-diagram/src/packs/icons/`.

```ts
export const corePack: PackDefinition = {
  id: 'core',
  // ...
  nodes: [
    {
      typeId: 'data-asset',
      label: 'Data Asset',
      icon: `<svg ...>...</svg>`,
      color: { bg: '#f0fdfa', border: '#14b8a6', stroke: '#14b8a6' },
      description: 'A named data asset',
    },
  ],
};
```

### 2) Map the visual card style

The extension sets the card size and colours in `src/webview/canvas/nodes/nodeVisuals.ts`.

```ts
export const DETAIL_NODE_VISUALS: Record<string, DetailNodeVisual> = {
  actor: {
    defaultBackground: '#f8fafc',
    defaultBorder: '#333333',
    defaultIconColor: '#333333',
    iconSize: 48,
    width: 200,
    height: 80,
  },
  system: DEFAULT_DETAIL_NODE_VISUAL,
};
```

- Add a new type key here if you want custom sizing or colors.
- Leave it out if you want the shared default detail-card style.
- `getDetailNodeVisual(type)` falls back to `DEFAULT_DETAIL_NODE_VISUAL`.

### 3) Rendering note

`src/webview/canvas/nodes/CanvasNodeIcon.tsx` resolves the icon from the packs. The card size
comes from `getDetailNodeVisual`, which `src/webview/canvas/node-drop.ts` and
`src/webview/transforms/calm-parser.ts` call.

## Configuration

These settings are declared in the extension manifest and can be set in
workspace or user settings, unless the table says otherwise:

| Setting | Purpose | Default |
| --- | --- | --- |
| `calm.files.globs` | `.json` files to treat as CALM architectures. | `**/*.calm.json`, `**/*.architecture.json` |
| `calm.externalAssetsPath` | Absolute path to an additional shared assets folder. Only your user settings can set it, not a project. | `""` |
| `calm.schemas.additionalFolders` | Folders with CALM schemas to validate against. A schema replaces the bundled one with the same `$id`, or adds a release or draft. Read again when a JSON file or a setting changes. Only your user settings can set it, not a project. A relative folder must be in the workspace folder; use an absolute path for other folders. | `[]` |
| `calm.packs.enabled` | Palette pack IDs to show; an empty list shows all packs. | `[]` |
| `calm.packs.excludeNodes` | Node IDs to hide, in `packId:nodeType` format. | `[]` |
| `calm.canvas.enabledFeatures` | Optional feature IDs to enable. IDs are discovered from bundled feature folders and are not listed in the manifest. | All bundled features |

For example:

```json
{
  "calm.packs.enabled": ["core", "aws"],
  "calm.packs.excludeNodes": ["core:ldap"]
}
```

Set `calm.canvas.enabledFeatures` to an array of feature IDs to enable only those
features, or to `[]` to disable all optional features. The extension manifest
does not enumerate feature IDs.

Clear Canvas remains available in editable mode when optional features are
disabled. It asks for confirmation, clears the whole document, and supports Undo.

## Development and contributions

See [AGENTS.md](./AGENTS.md) for the current source layout and workspace commands,
and the [contribution guide](../../CONTRIBUTING.md) before opening a PR.

Have an idea or feedback? [Raise an issue](https://github.com/finos/architecture-as-code/issues/new/choose).
