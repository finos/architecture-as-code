---
id: installation
title: Install CALM Canvas
sidebar_label: Install
---

# Install CALM Canvas

## Requirements

- VS Code 1.88 or later.

You do not need the CALM CLI.

## Install the pre-release

CALM Canvas 0.9 is a pre-release. The Marketplace does not install it by default.

1. Open the Extensions view (`Ctrl+Shift+X`, or `Cmd+Shift+X` on macOS).
2. Search for `FINOS.calm-vscode-plugin`.
3. Select **Install Pre-Release Version**. If the extension is installed already, select **Switch to Pre-Release Version**.

To install a specific version, download the `.vsix` file from a `vscode-v` [GitHub release](https://github.com/finos/architecture-as-code/releases), then run **Extensions: Install from VSIX…** from the Command Palette.

## Go back to the release version

In the Extensions view, open the extension and select **Switch to Release Version**.

## Check the installation

Open a JSON file that holds a CALM architecture. A **View in CALM Canvas** link shows at the top of the file.

If it does not, open the **Output** panel and select the **CALM Canvas** channel.
