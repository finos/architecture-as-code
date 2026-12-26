---
id: move-from-calm-tools
title: Move from CALM Tools
sidebar_label: Move from CALM Tools
---

# Move from CALM Tools

CALM Canvas replaces CALM Tools (0.6) under the same Marketplace ID. It is an editor, where CALM Tools was a viewer.

## What changed

| In CALM Tools | In CALM Canvas |
| --- | --- |
| Preview panel | The canvas, which you can edit |
| Model Elements view in the activity bar | The [model pane](navigate.md#model-pane) in the canvas |
| Validation | The [**Problems** panel and the canvas](validation.md) |
| Hover and file globs | [The same](navigate.md#in-the-json-editor), with `calm.files.globs` |
| Local schema folders | `calm.schemas.additionalFolders` |
| `Ctrl+Shift+C` | `Ctrl+Shift+K` |

## Not available yet

| Feature | Instead | Issue |
| --- | --- | --- |
| Timeline navigation | [`calm timeline`](../calm-cli/timeline.md) makes timeline files | [#3669](https://github.com/finos/architecture-as-code/issues/3669) |
| URL mapping for detailed architectures | Use relative paths | [#3672](https://github.com/finos/architecture-as-code/issues/3672) |
| Docify preview and website creation | [`calm docify`](../calm-cli/docify.md) | [#3673](https://github.com/finos/architecture-as-code/issues/3673) |

For all the differences, see [#3668](https://github.com/finos/architecture-as-code/issues/3668).

## Settings that no longer apply

Remove `calm.docify.theme`, `calm.preview.layout`, `calm.template.globs`, `calm.urlMapping` and `calm.cli.path`. The canvas uses your VS Code theme.
