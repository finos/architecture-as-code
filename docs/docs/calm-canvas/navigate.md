---
id: navigate
title: Find and navigate
sidebar_label: Find and navigate
---

# Find and navigate

import CanvasDemo from '@site/src/components/CanvasDemo';

## Model pane

The model pane lists the nodes, relationships and flows of the file, and has a search box.

- Select a row to show the item on the canvas.
- Select an item on the canvas to mark its row. A visible JSON editor highlights it.
- Move the editor cursor into an item to select it on the canvas.

The canvas shows and highlights [flows](../core-concepts/flows.md). It does not edit them.

## Open a detailed architecture

<CanvasDemo name="navigate" title="Demo: search and open a detailed architecture" />

A node can name a file that describes it in more detail, in `details.detailed-architecture`. Double-click the node to open that file, which must have CALM content, or a name that ends in `.calm.json` or `.architecture.json`. Use the breadcrumbs to go back.

The canvas opens relative paths. It does not open URLs yet ([#3672](https://github.com/finos/architecture-as-code/issues/3672)).

Double-click a node that you made from a workspace [node Standard](standards-and-controls.md#reusable-nodes) to open its file. A node Standard opens in the text editor. A file in the older form opens on the canvas, read-only. The node in your architecture stays editable. For a node from CALM Hub, double-click opens its Standard, at the version that the node records, in a read-only editor. This needs a connection to that CALM Hub. A node with `details.detailed-architecture` opens that file instead.

## In the JSON editor

- Hover over a `unique-id`, or a reference to one, to see the CALM id.
- Select **View in CALM Canvas** above a node to open the canvas.
