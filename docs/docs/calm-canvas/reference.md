---
id: canvas-reference
title: Reference
sidebar_label: Settings and commands
---

# Reference

## Commands

| Command | Action |
| --- | --- |
| **CALM: View in CALM Canvas** | Open the canvas |
| **CALM: Connect to Hub** | Connect to CALM Hub |
| **CALM: Disconnect from Hub** | Sign out of CALM Hub |
| **CALM: Refresh from Hub** | Get Hub assets again |
| **CALM: Import SVG as CALM Architecture** | Make an architecture from an SVG file |
| **CALM: Export CALM Bundle** | Make a bundle |
| **CALM: Import CALM Bundle** | Open a bundle |

## Keyboard shortcuts

| Action | Windows and Linux | macOS |
| --- | --- | --- |
| Open the canvas | `Ctrl+Shift+K` | `Cmd+Shift+K` |
| Save | `Ctrl+S` | `Cmd+S` |
| Undo | `Ctrl+Z` | `Cmd+Z` |
| Redo | `Ctrl+Shift+Z` or `Ctrl+Y` | `Cmd+Shift+Z` |
| Copy, paste | `Ctrl+C`, `Ctrl+V` | `Cmd+C`, `Cmd+V` |
| Remove from container | `Ctrl+Shift+U` | `Cmd+Shift+U` |
| Delete | `Delete`, `Backspace` | `Delete`, `Backspace` |
| Select more than one | `Shift` and drag | `Shift` and drag |

## Settings

| Setting | Purpose | Default |
| --- | --- | --- |
| `calm.files.globs` | `.json` files to treat as architectures | `**/*.calm.json`, `**/*.architecture.json` |
| `calm.externalAssetsPath` | Absolute path to a folder of shared assets. Only your user settings can set it, not a project | empty |
| `calm.schemas.additionalFolders` | Folders with CALM schemas to check against. Only your user settings can set it, not a project | `[]` |
| `calm.packs.enabled` | Packs to show. Empty shows all. | `[]` |
| `calm.packs.excludeNodes` | Node types to hide, as `pack:type` | `[]` |
| `calm.canvas.enabledFeatures` | Optional canvas features to turn on. Not set turns on all. | not set |
| `calm.hub.url` | CALM Hub address. Only your user settings can set it, not a project | empty |
| `calm.hub.autoConnect` | Connect when the project has a CALM file. Only your user settings can set it, not a project | `true` |
| `calm.hub.selectedNamespaces` | Namespaces to show. Empty shows all. | not set |

The feature ids are `appearance`, `export-pattern`, `generate-spec`, `import-export`, `patterns` and `standards-controls`.

## Folders that the extension reads

These are in the workspace, or in `calm.externalAssetsPath`.

| Folder | Content |
| --- | --- |
| `standards/` | `*.json` node Standards |
| `standard-nodes/` | `*.json` node definitions in the older form |
| `patterns/` | `*.pattern.json` patterns |
| `controls/` | Control requirement schemas |

## Metadata keys that the canvas writes

| Key | Content |
| --- | --- |
| `_layout` | Node positions and sizes. A layout that you save in CALM Hub wins over it. |
| `_style` | Colours, line style, routing and connection points |
| `patterns` | The patterns that you applied |

If `metadata` is a list, the canvas keeps it a list.

The canvas also writes `definition-id` on a node that comes from a node definition. This property is not in the CALM schema ([#3540](https://github.com/finos/architecture-as-code/issues/3540)).

| `definition-id` | Refers to |
| --- | --- |
| `payments` | The workspace file of that name, without its extension. Never a CALM Hub Standard |
| `namespace:standards:name@version` | A CALM Hub Standard |
| `namespace:standards:name@version?path=team&variant=dev` | A CALM Hub Standard in a folder or with a variant, such as `standards/team/name.dev.json`. `path` is the folder below `standards/`. Each part appears only if the file has it. In a value that you write, `path=` means the root folder and `variant=` means no variant. When you leave both out and several files have the name, the canvas takes the one with no folder and no variant, as CALM Hub does |
| `https://hub.example.com/calm/namespaces/acme/standards/api/versions/1.0.0` | The same, by URL. It must end in a version, and is not the address in the browser's address bar. The canvas reads it only from the connected CALM Hub. An `/api/calm/` URL takes the storage ID in place of the name |

The canvas still reads the older metadata key `source-standard-node`. `definition-id` wins over it. The canvas also reads the older key `hub-identity`, which held the folder and variant. The query wins over it.
