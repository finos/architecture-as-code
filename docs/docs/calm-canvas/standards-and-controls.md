---
id: standards-and-controls
title: Standards and controls
sidebar_label: Standards and controls
---

# Standards and controls

## Reusable nodes

A standard node is a node definition that you can use again. It is a CALM architecture file with one node, or a node [Standard](../core-concepts/standards.md): a JSON Schema whose `default` holds the node. **Create Node** writes the first form ([#3541](https://github.com/finos/architecture-as-code/issues/3541)).

The **Components** pane lists them:

| List | Source |
| --- | --- |
| **Nodes** (`WS`) | `standard-nodes/` in your workspace, or in the shared folder |
| **Hub** | Namespaces in [CALM Hub](calm-hub.md) |

Drag one onto the canvas. The new node gets a copy of all the properties of the node in the file, and you can edit it. An interface gets a new `unique-id` if the architecture already uses its ID.

To make one, select **⋮ → Create Node**, fill in the form, and select **Save Standard Node**. The file goes into `standard-nodes/`.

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

Set `calm.externalAssetsPath` to a folder that holds `standard-nodes/`, `patterns/` and `controls/`.
