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

## Convert an old node file

The older form is a CALM architecture file with one node. A node Standard can also state what a node must have. CALM checks this when you validate an architecture against a [pattern that names the Standard](patterns.md#nodes-that-a-pattern-takes-from-a-standard). A node that you drag onto the canvas is not checked.

CALM Canvas 0.9.16 or later can drop a converted file that stays in `standard-nodes/`, so make sure that each user has it before you convert.

Before, in `standard-nodes/payments.calm.json`:

```json
{
  "$schema": "https://calm.finos.org/release/1.2/meta/calm.json",
  "nodes": [
    {
      "unique-id": "payments",
      "node-type": "service",
      "name": "Payments service",
      "description": "Takes payments",
      "owner": "payments-team",
      "metadata": { "standard-node-type": "infrastructure" }
    }
  ],
  "relationships": []
}
```

After, in the same file:

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "Payments service",
  "allOf": [
    { "$ref": "https://calm.finos.org/release/1.4/meta/core.json#/defs/node" },
    {
      "type": "object",
      "properties": {
        "node-type": { "const": "service" },
        "owner": { "type": "string" }
      },
      "required": ["owner"]
    }
  ],
  "default": {
    "unique-id": "payments",
    "node-type": "service",
    "name": "Payments service",
    "description": "Takes payments",
    "owner": "payments-team"
  }
}
```

1. Keep the file name and folder. Architectures link to the file by its name, and CALM Canvas 0.9.16 does not read `standards/`.
2. Move the node into `default`. Leave out the `standard-node-type` and `standard-node-behaviour` keys, and rename `standard-node-style` to `_style`.
3. In `allOf`, keep the `$ref` to the core `node`, and add each rule that a node must follow: its type, its required properties and its controls. To require controls, add `controls` to `required`, and each control to `properties.controls.required`. Make sure that `default` follows the rules.
4. When you publish the file to CALM Hub, add `$id`. In [GitHub storage mode](../calm-hub/github-storage.md), a commit publishes the file, and `$id` has no version, because a file cannot name its own commit: `https://hub.example.com/calm/namespaces/acme/standards/payments`. Otherwise, end it with the version, such as `.../standards/payments/versions/1.0.0`. The `$ref` of a pattern ends in a version in both cases.

A link to an older version of the file still gets the old form. If a check validates the files in `standard-nodes/` as architectures, remove the converted files from it.

For a new Standard, use a name that CALM Hub accepts: it starts with a letter and has letters, digits and single hyphens. Do not rename an old file to follow this rule.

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
