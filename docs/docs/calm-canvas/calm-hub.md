---
id: canvas-calm-hub
title: Connect to CALM Hub
sidebar_label: CALM Hub
---

# Connect to CALM Hub

import Screenshot from '@site/src/components/Screenshot';

Connect to [CALM Hub](../working-with-calm/calm-hub.md) to use the standard nodes, controls and patterns that your organisation shares.

## Connect

1. Run **CALM: Connect to Hub** from the Command Palette.
2. Type the final Hub URL (for example `https://hub.example.com`). Redirects are refused.
3. If the Hub needs you to sign in, finish the sign-in in your browser.

The extension saves the URL in `calm.hub.url` in your user settings. VS Code ignores this setting in a project. When `calm.hub.autoConnect` is on, it connects by itself in a project that has a CALM file. Set this in your user settings too: earlier versions also read it from a project.

Earlier versions also read the URL from project and remote settings. If you have it there, remove it, then run **CALM: Connect to Hub** and type the URL. One URL applies to all your VS Code profiles.

## The status bar menu

<Screenshot name="calm-hub" alt="The CALM Hub status bar menu, with Hub components in the canvas" />

Select **CALM Hub** in the status bar to open its menu:

- **Select Namespaces**
- **Refresh from Hub**
- **Change Hub URL**
- **Disconnect**

The number after **CALM Hub** counts the namespaces. With no selection, all namespaces show.

## Refresh and disconnect

The extension keeps a local copy of Hub assets. **CALM: Refresh from Hub** gets them again.

**CALM: Disconnect from Hub** signs you out and removes Hub assets from the canvas. It keeps the URL.

## If the connection fails

The status bar shows **CALM Hub (error)**. Select it to retry, change the URL or clear it. See the **CALM Canvas** output channel for details.
