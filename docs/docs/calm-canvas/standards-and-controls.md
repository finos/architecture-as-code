---
id: standards-and-controls
title: Standards and controls
sidebar_label: Standards and controls
---

# Standards and controls

## Reusable nodes

A node [Standard](../core-concepts/standards.md) is a node definition that you can use again: a JSON Schema whose `default` holds the node, with a `node-type`. The canvas also reads the older form, a CALM architecture file with one node. **Create Node** writes a node Standard.

The **Components** pane lists them:

| List | Source |
| --- | --- |
| **Nodes** (`WS`) | `standards/` and `standard-nodes/` in your workspace, or in the shared folder |
| **Hub** | Namespaces in [CALM Hub](calm-hub.md) |

Other Standards are not in the list. The name of a workspace entry comes from the node, and its file name without the extension identifies it. Give each file a different name. If two have the same name, the canvas uses one and marks the entry with ⚠. Your project wins over the shared folder. In one folder tree, `standards/` wins over `standard-nodes/`, and then the first path in alphabetical order wins.

Double-click a node that came from a file to open that file.

Drag one onto the canvas. The new node gets a copy of all the properties of the node in the file, and you can edit it. An interface gets a new `unique-id` if the architecture already uses its ID. The node records its source in `definition-id` (see [Reference](reference.md#metadata-keys-that-the-canvas-writes)).

To make one, select **⋮ → Create Node**, fill in the form, and select **Save Standard Node**. The file goes into `standards/`. Its schema requires the node type and each control that you attach. It has no `$id`: add one when you publish the file. To add other properties, edit `default` in a text editor.

## Controls

A [control](../core-concepts/controls.md) records a requirement and how you meet it.

1. Select a node. To add a control to the whole architecture, select the background.
2. Open **Controls** in the **Properties** panel.
3. Browse the available controls and attach one.
4. Fill in its fields. They come from the requirement.

A control that takes its values from a `config-url` file is read-only on the canvas.

## Create a control requirement

Select **⋮ → Create Control**. Give a domain, a name and the properties. The canvas saves a requirement schema in `controls/`.

## Share assets between projects

Set `calm.externalAssetsPath` to a folder that holds `standards/`, `standard-nodes/`, `patterns/` and `controls/`.
