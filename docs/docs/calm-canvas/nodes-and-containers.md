---
id: nodes-and-containers
title: Nodes and containers
sidebar_label: Nodes and containers
---

# Nodes and containers

import CanvasDemo from '@site/src/components/CanvasDemo';

## Add a node

- Core CALM node types, and vendor packs (`core`, `fluxnova`, `ai`, `aws`, `gcp`, `azure`, `k8s`, `messaging`, `identity`, `opengris`).
- Show or hide packs and node types.

## Node properties

- Name, description, interfaces, custom metadata (object and list forms, #4214 and #4221).

## Appearance

- Background and text colour. Style is not part of the architecture.

## Containers

<CanvasDemo name="containers" title="Demo: make a container" />

- Drop a node on a node, or use the **Container** component.
- **Deployed in** and **composed-of**: the drag cursor, `Shift`, and the field in **Properties**.
- **Remove from Container** (`Ctrl+Shift+U`).
- Screenshot: the drop target outline.
