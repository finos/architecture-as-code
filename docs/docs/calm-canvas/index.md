---
id: calm-canvas-overview
title: CALM Canvas
sidebar_label: Overview
---

# CALM Canvas

import Screenshot from '@site/src/components/Screenshot';

CALM Canvas is a visual editor for [CALM](../core-concepts/index.md) architectures in VS Code. You edit a diagram, and it changes the JSON file.

<Screenshot name="problems" alt="CALM Canvas beside its JSON file, with one error in the Problems panel" />

## What you can do

| Task | Page |
| --- | --- |
| Install the extension | [Install](installation.md) |
| Make your first architecture | [Quick start](quick-start.md) |
| Find your way around the canvas | [Canvas basics](canvas-basics.md) |
| Add nodes and put them in containers | [Nodes and containers](nodes-and-containers.md) |
| Connect nodes | [Relationships](relationships.md) |
| Search the model and open detailed architectures | [Find and navigate](navigate.md) |
| See and correct problems | [Validation](validation.md) |
| Reuse nodes and add controls | [Standards and controls](standards-and-controls.md) |
| Start from a pattern, or make one | [Patterns](patterns.md) |
| Use shared assets from CALM Hub | [CALM Hub](calm-hub.md) |
| Import and export diagrams and bundles | [Import, export and generate](import-export.md) |
| Look up a setting or shortcut | [Reference](reference.md) |

## The canvas and the file

The JSON file is your architecture. The canvas has no storage of its own.

- A change on the canvas changes only the applicable parts of the file. Your formatting stays.
- A change in the JSON editor shows on the canvas before you save.
- The files work with the other CALM tools, such as the [CALM CLI](../working-with-calm/cli.md) and CALM Hub.

## If you used CALM Tools

CALM Canvas replaces the CALM Tools extension under the same Marketplace ID. See [Move from CALM Tools](move-from-calm-tools.md).
