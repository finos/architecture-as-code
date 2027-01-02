---
id: patterns
title: Patterns
sidebar_label: Patterns
---

# Patterns

import CanvasDemo from '@site/src/components/CanvasDemo';

A [pattern](../core-concepts/patterns.md) is a JSON Schema that sets the shape of an architecture.

## Where patterns come from

- `patterns/**/*.pattern.json` in your workspace
- the same folder under `calm.externalAssetsPath`
- [CALM Hub](calm-hub.md)

## Start from a pattern

<CanvasDemo name="patterns" title="Demo: start from a pattern" />

Select **⋮ → New from Pattern** and choose a pattern. The canvas replaces the architecture with the nodes, relationships and flows of the pattern.

Replace each `[[PLACEHOLDER]]` value.

## Apply a pattern to an architecture

Select **Apply Pattern**. The canvas adds the items of the pattern that your architecture does not have, by `unique-id`. It does not change the items that you have.

Both actions record the pattern in `metadata.patterns`. They do not check the pattern's constraints. To check them, run:

```bash
calm validate -p my.pattern.json -a my.architecture.json
```

## Nodes that a pattern takes from a Standard

A node position of a pattern can name a node Standard on CALM Hub with `$ref`:

```json
{
  "allOf": [{ "$ref": "https://hub.example.com/calm/namespaces/acme/standards/payments/versions/1.0.0" }],
  "properties": { "unique-id": { "const": "payments" } }
}
```

The node is a copy of the `default` of the Standard, with the values that the pattern fixes with `const` or `default`. It records the Standard in `definition-id`, as a reference, or as the URL itself for an `/api/calm/` URL. The URL must end in a version and be on the connected CALM Hub. If the canvas cannot read a Standard that it needs, it does not apply the pattern. A `oneOf` position can offer a choice without a Standard.

## Make a pattern

Select **⋮ → Export as Pattern** and give a name. The pattern goes into `patterns/`, in a file named after it. A long name is cut to the 255 bytes that a file name can have, and the pattern's title keeps the whole name. It does not include colours, line styles or links to workspace node files. A `definition-id` that names a CALM Hub Standard stays. If the file cannot be written, an error message says why.
