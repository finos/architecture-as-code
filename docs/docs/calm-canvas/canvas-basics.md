---
id: canvas-basics
title: Work on the canvas
sidebar_label: Canvas basics
---

# Work on the canvas

## Parts of the window

| Part | Use |
| --- | --- |
| Toolbar | Layout, patterns, import, export, and the `⋮` menu |
| Model pane (left, top) | Search the nodes, relationships and flows of the file |
| **Components** pane (left) | Drag nodes onto the canvas |
| Canvas | The diagram, with zoom controls and a minimap |
| **Properties** panel (right) | Edit the selected node or line |

You can change the size of the panes, and collapse the **Properties** panel. The canvas uses your VS Code colour theme.

## Which files open

The canvas opens a `.json` file when:

- its path matches `calm.files.globs` (by default `*.calm.json` and `*.architecture.json`), or
- its content is a CALM architecture.

The Explorer context menu cannot read file content. It offers only files that match the setting, or that are open.

## Missing or duplicate IDs

Each node, interface, relationship and flow needs its own `unique-id`. Nodes, interfaces and
relationships cannot share one. If the file breaks this rule, the canvas opens it read-only and tells
you why.

| Problem | What to do |
|---|---|
| Items with no `unique-id` | Select **Add IDs**. You can undo it. |
| Duplicate `unique-id`s | Change them in the text editor. |

## Change an ID

Select a node or a relationship and type in **ID** or **Edge ID**. For an interface, open it and type
in **unique-id**. The canvas also changes the references to it in the file, such as relationships and
flows. An ID that is in use is refused, and so is a change to a node or relationship that a decision
(an `options` relationship) names. Container relationships have no line, so change their ID in
the text editor.

The names of controls, metadata fields and interface properties can be changed in the same way. The
canvas refuses a name that is in use, or one that it uses itself, and says why.

## Move and arrange

- Drag the background to move the view. Use the wheel or the controls to zoom.
- Hold `Shift` and drag to select more than one item.
- **↓ Layout** arranges the diagram from top to bottom. **→ Layout** arranges it from left to right. The view then fits the diagram. It also fits when you open a file or a detailed architecture, apply a pattern or import an SVG.

## Edit

| Action | How |
| --- | --- |
| Undo | `Ctrl+Z` / `Cmd+Z` |
| Redo | `Ctrl+Shift+Z` or `Ctrl+Y` / `Cmd+Shift+Z` |
| Copy and paste a node | `Ctrl+C`, `Ctrl+V` / `Cmd+C`, `Cmd+V` |
| Delete the selection | `Delete` or `Backspace` |
| Remove everything | **Clear** in the toolbar, then confirm. You can undo it. |

A pasted node has the properties of its source. It gets a new `unique-id`, new interface IDs and
`(copy)` after its name. It has no relationships and is not in a container.

The delete keys work on the canvas, not while the focus is in the Properties panel.

A value keeps its type when you edit it: a number stays a number, and you choose `true` or `false`
from a list. The canvas shows `[list]`, `[object]` or `null` for a value that you can only change in
the text editor. When you add a metadata field or an interface property, first choose its type:
text, number or true/false.

## Delete

A delete also removes the references to what it deletes, and one Undo brings everything back. A line
that used a deleted interface stays. If a flow step uses a node or relationship that you delete, the
canvas first names the flows, and you choose **Delete** or **Cancel**. **Delete** removes those steps,
and a flow with no step left. The canvas does not delete what a decision (an `options` relationship)
names.

## Save

A canvas change updates the file in the editor. In a single-line field, `Enter` applies the value. To write it to disk, save as usual. `Ctrl+S` also works when the canvas has the focus.

## Layout and styles in the file

The canvas keeps node positions and sizes in `metadata._layout`, and colours and line styles in `_style` metadata. These keys do not change what your architecture means. See [Reference](reference.md#metadata-keys-that-the-canvas-writes).
