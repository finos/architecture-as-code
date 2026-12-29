---
id: nodes-and-containers
title: Nodes and containers
sidebar_label: Nodes and containers
---

# Nodes and containers

import CanvasDemo from '@site/src/components/CanvasDemo';

## Add a node

Drag a component from the **Components** pane onto the canvas. Use the search box to find one.

**CALM Core** holds the [CALM node types](../core-concepts/nodes.md). Other packs add types for vendors and domains: `fluxnova`, `ai`, `aws`, `gcp`, `azure`, `k8s`, `messaging`, `identity` and `opengris`.

To show fewer items, use the [`calm.packs.enabled` and `calm.packs.excludeNodes` settings](reference.md#settings).

## Edit a node

Select a node. In the **Properties** panel you can edit:

- the name and description
- **Interfaces**: select **+ Add Interface**, then add properties
- [controls](standards-and-controls.md#controls)
- **Metadata**: select **+ Add Field**
- **Appearance**: background and text colour

Colours change how the node looks only. They are not part of the architecture.

## Containers

A container is a node that holds other nodes.

<CanvasDemo name="containers" title="Demo: make a container" />

To make a container, drop a node onto another node. The **Container** component makes an empty one, and so does the **Container** checkbox in the node properties. An actor cannot be a container.

Nodes, containers, a selection and new components all follow the same rule: the node under the pointer is the target.

- Drop onto a node or container to put the dragged items in it. A container can go into another, but not into its own members.
- Drag a member out of its container to take it out.
- A drag that starts and ends over the same node or container does not change what an item is in.
- Items that you drop together keep their arrangement. A container grows to hold them. Items beside it move right or down, so that it does not cover them.

While you drag, outlines show the target and the container that an item leaves, and the pointer shows the relationship that the drop makes:

| Relationship | Meaning |
| --- | --- |
| `deployed-in` | The node runs in the container |
| `composed-of` | The node is a part of the container |

The canvas uses the type that the other members of the container have. Hold `Shift` to get the other type.

To change the type later, select the node and use the **In …** list. To take a node out, select **Remove from Container**, or press `Ctrl+Shift+U` (`Cmd+Shift+U`).

A container stays a container when its last member leaves. To make it a plain node, clear the **Container** checkbox.

An empty container has no relationship in the file. The canvas records it in the layout until it gets a member.
