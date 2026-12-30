---
id: calm-ai-tools
title: CALM AI Tools
sidebar_position: 6
---

# CALM AI Tools

CALM AI Tools provides AI-powered development assistance for CALM architecture modeling by integrating specialized knowledge and tools directly into your development environment and coding assistant.

## Overview

The `init-ai` command configures your development environment with comprehensive tool prompts that help your coding agent understand CALM schema requirements, validation rules, and best practices. This enables you to get intelligent assistance when creating and modifying CALM architectures. At present we support these IDEs and coding assistants:

|LLM Supported|IDE / Assistant|
|------------|---|
|LLM available in GitHub Copilot|VS Code|
|Claude family of LLM|KIRO|
|Claude family of LLM|Claude Code - CLI|
|OpenAI Codex|Codex CLI, IDE extension, or app|
|IBM Bob supported models|IBM Bob CLI, IDE extension, or app|
|OpenCode supported models|OpenCode CLI or IDE extension|

## Prerequisites

Before setting up CALM AI Support, ensure you have:

### VSCode
- **VS Code**: Version 1.107+
- **GitHub Copilot**: Active GitHub Copilot subscription
- **GitHub Copilot Chat Extension**: Installed in VS Code

### AWS Kiro
- **Kiro**: Version 0.8.0 or later
- **AI Support**: Active Kiro Plan

### Claude Code - CLI
- **Claude Code**: Version 2.0.74 or later
- **AI Support**: Active Claude Code Plan

### Codex
- **Codex**: Codex CLI, IDE extension, or app with access to the target repository

### IBM Bob
- **IBM Bob**: IBM Bob CLI, IDE extension, or app with access to the target repository

### OpenCode
- **OpenCode**: OpenCode CLI or IDE extension with access to the target repository

### Install CALM CLI
- **CALM CLI**: Installed globally (`npm install -g @finos/calm-cli`)
- **Git Repository**: Your project should be in a Git repository

## Setting Up CALM AI Support

To set up AI assistance for your CALM project, run the following command in your project directory:

```shell
calm init-ai -p copilot
```

Or specify a different directory:

```shell
calm init-ai -p kiro --directory /path/to/your/calm-project
```

This command creates assistant-specific configuration files in your repository. For Codex, it creates a CALM skill under `.agents/skills/calm` and does not create or modify root `AGENTS.md`. For OpenCode, it creates a CALM skill under `.opencode/skills/finos-calm`.

`init-ai` stops with an error if a file that it writes is a symbolic link, or if a linked directory in the target directory leads out of it or into `.git`. Another linked directory that stays in the target directory is allowed. If the path of the target directory goes through a symbolic link, you must [allow the directory](../calm-cli/configuration.md#symbolic-links-in-output-paths) that it leads to.

## Command Options

- **`-p, --provider <provider>`**: The AI coding assistant to setup.  Currently, these are supported `copilot`, `kiro`, `claude`, `codex`, `bob`, and `opencode`.
- **`-d, --directory <path>`**: Target directory (defaults to current directory)
- **`-v, --verbose`**: Enable verbose logging (default: false)
- **`-h, --help`**: Display help for command

## Example Usage

### Help information for `init-ai`
```shell
$ calm init-ai --help
Usage: calm init-ai [options]

Augment a git repository with AI assistance for CALM

Options:
  -p, --provider <provider>  AI provider to initialize (choices: "copilot", "kiro", "claude", "codex", "bob", "opencode")
  -d, --directory <path>     Target directory (defaults to current directory) (default: ".")
  -v, --verbose              Enable verbose logging. (default: false)
  -h, --help                 display help for command
```


### Use cursor keys to select the AI Assistant then press "Enter" key
```shell
$ calm init-ai
? Select an AI provider: (Use arrow keys)
❯ copilot
  kiro
  claude
  codex
  bob
  opencode
```

### Specify the AI Assistant
```shell
$ calm init-ai -p copilot
Selected AI provider: copilot
info [calm-ai-tools]:     Setting up CALM AI tools for provider "copilot" in: /Desktop/finos/architecture-as-code/cli
warn [calm-ai-tools]:     Warning: No .git directory found. This may not be a git repository.
info [calm-ai-tools]:     🔍 Validating bundled AI tool resources...
info [calm-ai-tools]:     AI assistant top level directory: .github/agents
info [calm-ai-tools]:     Creating enhanced agent config at: /Desktop/finos/architecture-as-code/cli/.github/agents/CALM.agents.md
info [calm-ai-tools]:     ✅ Created configuration from bundled resource
info [calm-ai-tools]:     📁 Created calm-prompts directory
info [calm-ai-tools]:     ✅ Successfully created all 14 tool prompt files
info [calm-ai-tools]:     ✅ CALM AI tools setup completed successfully!
info [calm-ai-tools]:     🚀 To use: Open this repository in your IDE and start a chat with the CALM agent
info [calm-ai-tools]:     📁 Files created in .github/agents directory following copilot AI Assistant conventions
```

## What Gets Configured

The AI assistant provides support with:

- **Schema-Accurate Guidance**: Complete JSON schema definitions for all CALM components ensure that suggestions follow the official CALM specification.
- **Critical Validation Requirements**: Emphasis on important constraints like `oneOf` requirements for interfaces and proper relationship structures.
- **Best Practice Enforcement**: Guidance on naming conventions, relationship patterns, and proper architecture structure.

### Specialized Tools

The AI Support includes separate tools for each CALM component:

- **Architecture Creation**: Guide for creating complete CALM architecture documents
- **Node Creation**: Creating nodes with proper validation and interface definitions
- **Relationship Creation**: Creating relationships with correct types and constraints
- **Interface Creation**: Critical guidance for interface `oneOf` constraints
- **Control Creation**: Security controls, requirements, and configurations
- **Flow Creation**: Business process flows and transitions
- **Pattern Creation**: Reusable architectural patterns using JSON schema
- **Metadata Creation**: Metadata structure and requirements
- **Standards Creation**: JSON Schema 2020-12 Standards for extending CALM components with organizational requirements
- **Documentation Creation**: Generating documentation from CALM models
- **Moment Creation**: Guide for adding moments to timelines with proper validation
- **Timeline Creation**: Guide for creating architecture timelines
- **Decorator Creation**: Guide for creating decorators

## Using CALM AI Tools

Once configured, how you get started with CALM AI Assistant will depend on our IDE.

### VSCode
With GitHub Copilot Chat in VS Code:

1. Open GitHub Copilot Chat (Ctrl+Shift+I or Cmd+Shift+I)
2. Select the **CALM** agent from the mode selector
3. Ask questions or request assistance with your CALM architecture

### AWS Kiro
With AWS Kiro:

1. Open Kiro Chat
2. Load CALM knowledge into your context window by entering `#CALM.chatmode.md` and press enter key
3. Ask questions or request assistance with your CALM architecture

### Claude Code - CLI
With Claude Code:

1. Start `claude` cli
2. After the `claude` REPL starts, enter `/calm` to enable the CALM skill
3. Ask questions or request assistance with your CALM architecture

### Codex
With Codex:

1. Open the repository in Codex CLI, the Codex IDE extension, or the Codex app
2. Use the generated CALM skill for CALM architecture work, for example by asking Codex to use the `calm` skill
3. Ask questions or request assistance with your CALM architecture

### IBM Bob
With IBM Bob:

1. Open the repository in IBM Bob CLI, IDE extension, or app
2. Use the generated CALM skill under `.bob/skills/calm` for CALM architecture work, for example by asking Bob to use the `calm` skill
3. Ask questions or request assistance with your CALM architecture

### OpenCode
With OpenCode:

1. Open the repository in OpenCode CLI or IDE extension
2. Use the generated CALM skill under `.opencode/skills/finos-calm` for CALM architecture work; OpenCode discovers it automatically from `SKILL.md`
3. Ask questions or request assistance with your CALM architecture

### Example Queries

Here are some examples of how to use CALM AI assistance:

**Creating Components:**
```
Create a new node for an API gateway service with REST interfaces
```

**Validation Help:**
```
Why is my interface definition failing validation?
```

**Best Practices:**
```
What's the recommended way to model a database relationship?
```

**Documentation:**
```
Generate documentation for my CALM architecture
```

## Updating AI Support Configuration

If you update the CALM CLI or want to refresh the agent configuration:

```shell
calm init-ai -p <provider> --directory /path/to/your/calm-project
```

This will update the AI Support files with the latest tool prompts and guidance.

## Next Steps

- Learn about [Voice Mode](voice-mode) for hands-free architecture modeling
