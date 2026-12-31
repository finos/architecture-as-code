---
id: import-export
title: Import, export and generate
sidebar_label: Import and export
---

# Import, export and generate

## Import an SVG diagram

You can turn a draw.io or other SVG diagram into an architecture.

- In the Explorer, right-click the `.svg` file and select **Import SVG as CALM Architecture**. This makes a new file.
- On the canvas, select **Import SVG**. This **replaces** the current architecture, after you confirm.

The import estimates node types from shapes and labels. Check the result.

In an SVG with no draw.io data, a rectangle, circle, ellipse, polygon or closed path becomes a node. A `<line>`, a `<polyline>` or an open `<path>` with no fill becomes a relationship between the shapes at its ends. Shapes under 20 pixels, such as arrowheads, are ignored. A line with no stroke is ignored. A group with `class="node"`, as Graphviz and Mermaid write, is one node. Any other group with more than one shape that has its own text is read as a layer, so each shape becomes a node.

## Export an SVG

Select **Export SVG** and choose where to save the image.

## Export a bundle

A bundle is a ZIP file with an architecture and the files that it uses.

Select **Export Bundle**, or run **CALM: Export CALM Bundle**. The extension saves the open file, then packs its folder. If the folder has an `index.md`, the bundle holds the files that it names. Save the ZIP file outside that folder.

## Import a bundle

Select **Import Bundle**, or run **CALM: Import CALM Bundle**. The extension checks each file against the checksums in the bundle before it extracts them.

The checksums find damage. They do not prove who made the bundle.

A bundle can hold at most 200 MB of extracted files, in 10,000 entries.

The import always makes a new folder, with the name of the ZIP file without `.zip`. If that folder already exists, enter another name. The extension does not change a folder that exists.

## Generate a solution design

**Generate Spec** asks GitHub Copilot Chat to write a solution design document for the architecture. It needs:

- GitHub Copilot Chat
- a prompt file of your own at `.github/agents/calm-prompts/solution-design-creation.md` in the workspace
