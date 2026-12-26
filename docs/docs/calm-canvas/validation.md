---
id: validation
title: Validation
sidebar_label: Validation
---

# Validation

## See problems

- **Problems** panel (also with the canvas closed), badges on nodes, total on the canvas.
- Screenshot: one error in both places.

## What is checked

- The schema release in `$schema`, semantic rules, control requirements.
- Pattern constraints are not checked. Use [`calm validate`](../calm-cli/validate.md).

## When the canvas refuses an edit

- An edit that makes a valid document fail its schema.

## Test draft or local schemas

- `calm.schemas.additionalFolders`.
