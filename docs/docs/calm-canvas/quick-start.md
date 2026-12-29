---
id: quick-start
title: Create your first architecture
sidebar_label: Quick start
---

# Create your first architecture

import Screenshot from '@site/src/components/Screenshot';
import CanvasDemo from '@site/src/components/CanvasDemo';

Make a small architecture: a user who calls a service.

<CanvasDemo name="first-nodes" title="Demo: add and connect two nodes" />

## Create the file

1. Open a folder in VS Code.
2. Make a file with the name `shop.architecture.json` and this content:

```json
{
  "$schema": "https://calm.finos.org/release/1.4/meta/calm.json",
  "nodes": [],
  "relationships": []
}
```

`$schema` tells the tools which CALM release the file uses.

## Open the canvas

<Screenshot name="open-canvas" alt="The View in CALM Canvas link above an architecture file" />

Select **View in CALM Canvas** at the top of the file. You can also use `Ctrl+Shift+K` (`Cmd+Shift+K` on macOS), the editor title button, or a context menu.

The canvas opens beside the file.

## Add two nodes

1. In the **Components** pane, open **CALM Core**.
2. Drag **Actor** onto the canvas.
3. Drag **Service** onto the canvas.

## Connect them

Drag from a connection point on the actor to a connection point on the service. The canvas adds a `connects` relationship. To make it an `interacts` relationship, select the line and change **Relationship Type**.

## Set properties

Select a node. In the **Properties** panel, type a name and a description. Watch the file change.

## Save

Press `Ctrl+S` (`Cmd+S` on macOS). The **Problems** panel lists anything that is wrong or missing.

## Next

- [Put nodes in containers](nodes-and-containers.md)
- [Add controls](standards-and-controls.md)
- [Start from a pattern](patterns.md)
