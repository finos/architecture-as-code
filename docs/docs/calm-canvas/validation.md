---
id: validation
title: Validation
sidebar_label: Validation
---

# Validation

import Screenshot from '@site/src/components/Screenshot';

The extension checks CALM files as you edit. The canvas does not have to be open.

<Screenshot name="problems" alt="One error in the Problems panel and on the canvas" />

## See problems

- The **Problems** panel lists each problem, and underlines the value at fault in the file. Type `@source:CALM` in its filter to see only CALM problems.
- On the canvas, each node shows its count. A problem on a relationship shows on the nodes that it connects.
- The total on the canvas shows **✓ Valid** when there are none. Select it to open the panel.

## What is checked

- The schema of the CALM release in `$schema`. With no `$schema`, the latest release.
- CALM rules, such as duplicate ids and references to nodes that do not exist.
- The configuration of [controls](standards-and-controls.md#controls) against their requirements.

If a check takes more than 10 seconds, the extension stops it and shows a warning. A control requirement or a local schema can cause this, for example with a slow regular expression.

The extension does not check the constraints of a pattern. To do that, use [`calm validate`](../calm-cli/validate.md).

## When the canvas does not make a change

The canvas does not make a change that would cause a valid file to fail its schema. A **Change not made** message says why.

A file that already fails is not blocked, so that you can repair it.

## Check against draft or local schemas

Set `calm.schemas.additionalFolders` in your user settings to folders that hold CALM schemas. A schema replaces the built-in one with the same `$id`. A relative folder must be in the workspace folder. Use an absolute path for other folders.

Earlier versions also read `calm.schemas.additionalFolders` and `calm.externalAssetsPath` from project and remote settings. If you have them there, move them to your user settings.
