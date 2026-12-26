---
id: diff
title: Comparing CALM Documents
sidebar_label: diff
---

# Comparing CALM Documents

The `diff` command compares two versions of a CALM architecture or pattern, or the moments of a [CALM timeline](../core-concepts/timelines.md). It matches nodes, relationships and flows by their `unique-id`. It reports each node and relationship as added, removed, modified, renamed or unchanged, and each flow as added, removed, modified or unchanged.

## Basic Usage

```shell
# Two documents
calm diff -a baseline.arch.json -b updated.arch.json

# Each adjacent pair of moments in a timeline
calm diff --timeline calm-timeline.json

# Two specified moments in a timeline
calm diff --timeline calm-timeline.json --from moment-1 --to moment-3
```

The command finds the document type automatically. Use `--type` to set it.

## Command Options

- **`-a, --document-a <file>`**: Path to the first (baseline) CALM document.
- **`-b, --document-b <file>`**: Path to the second CALM document to compare with the baseline.
- **`--timeline <file>`**: Path to a CALM timeline file. Compares each adjacent pair of moments, or the pair that `--from` and `--to` give.
- **`--from <momentId>`**: With `--timeline`, the `unique-id` of the baseline moment. Requires `--to`.
- **`--to <momentId>`**: With `--timeline`, the `unique-id` of the moment to compare with the baseline. Requires `--from`.
- **`-f, --format <format>`**: Output format: `json` (default) or `summary`.
- **`-t, --type <type>`**: Set the document type: `architecture` or `pattern`.
- **`-o, --output <file>`**: Path of the file for the diff output. If you do not supply it, the output goes to stdout.
- **`--exit-code`**: Exit with a non-zero status code when there are changes.
- **`--include-layout`**: With `--exit-code`, also count layout and style changes.
- **`-v, --verbose`**: Enable verbose logging.

The command resolves the `detailed-architecture` references of timeline moments relative to the directory of the timeline file.

## Summary Output

Use `--format summary` for output that people can read:

```shell
$ calm diff -a ./baseline.arch.json -b ./updated.arch.json --format summary
CALM architecture diff
----------------------
Key: + added  - removed  ~ modified  ↔ renamed  = unchanged
Nodes:         +1  -0  ~1  ↔0  =3
Relationships: +1  -0  ~0  ↔0  =2
Flows:         +0  -0  ~1  =1

Nodes added:
  - audit-service
...
```

The `Key:` line gives the meaning of each symbol. The `Flows:` line shows only when a document has flows. Flows have no renamed count.

## Pattern Obligations

A pattern declares each node and relationship at one of four obligations. See [Choices and optional elements](../core-concepts/patterns.md#choices-and-optional-elements).

| Obligation | Declared as | An architecture has the item |
|---|---|---|
| `required` | An entry in `prefixItems` that `minItems` counts | Once, at that position |
| `alternative` | An option of a `oneOf` or `anyOf` entry in `prefixItems` | Only if chosen, then once, at that position |
| `optional-beyond-minimum` | An entry in `prefixItems` that `minItems` does not count | Once, at that position, or not at all if each entry after it is also omitted |
| `catalogue` | An option of `items` | Any number of times, or not at all |

A `oneOf` or `anyOf` entry with one option is a plain entry.

When both versions declare an item at a different obligation, the diff counts it as modified and shows the change, for example `cache (catalogue -> required)`. The JSON output lists the change under `obligationChanged`, with `from` and `to`.

`minItems` sets how many items an architecture must have. The diff reports a change to it on its own line, for example `Nodes minItems: 1 -> 2`, and under `minItemsChanged` in the JSON output. A pattern without `minItems` counts as 0. A change to `minItems` can also change the obligation of a plain entry, for example `cache (required -> optional-beyond-minimum)`.

## Layout and Styles

The tools keep diagram layout in `metadata._layout` and styles in `metadata._style`. These do not change the model, so the diff of two architectures reports them apart, under `presentationChanges` in the JSON output and on the `Layout:` and `Styles:` lines of the summary. Older style keys count as styles too, so a move to `_style` is not a change, unless it moves other data to another item of a list. A key with a value of another type, such as a `routing` that is an object, is part of the model.

## Using `diff` in CI

`--exit-code` makes the command fail when it finds a change. A change includes items that the command skipped because they have no `unique-id`, and pattern items whose obligation changed. Use it to make sure that a changed document also gets a new version. A layout or style change counts only with `--include-layout`:

```shell
calm diff -a ./baseline.arch.json -b ./updated.arch.json --exit-code
```

To make a timeline from versioned architecture files, use [`calm timeline`](timeline.md).
