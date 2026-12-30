---
id: generate
title: Generating Architectures
sidebar_label: generate
---

# Generating Architectures

The `generate` command allows you to create an architecture from a predefined CALM pattern. This command helps you quickly set up the structure of your architecture using reusable patterns, which can then be customized to fit your specific needs.

## Basic Usage

To generate an architecture, you will need a pattern file that defines the architecture template. You can use the `generate` command with the `--pattern` option to specify the path to the pattern file:

```shell
calm generate -p calm/pattern/api-gateway.json
```

This will create an architecture in the current working directory with the default filename `architecture.json`.

The CLI stops with an error if the output file is a symbolic link, or if the output path goes through a symbolic link. To use a linked directory, give the path that the link leads to, or [allow the directory](configuration.md#symbolic-links-in-output-paths). The current directory can be a link that is not in a Git repository, and `/tmp`, `/var` and `/home` can be links. A command that writes one file can also write to `/dev/stdout`, `/dev/stderr` and `/dev/fd/<n>`. This applies to every command with an `--output` option.

## Command Options

- **`-p, --pattern <source>`**: Path to the pattern file to use. This can be a file path or a URL.
- **`-o, --output <output>`**: Path to the location where the generated file will be saved (default is `architecture.json`).
- **`-s, --schema-directory <path>`**: Path to the directory containing schemas to use in architecture.
- **`-c, --calm-hub-url <url>`**: URL to CALMHub instance.
- **`-u, --url-to-local-file-mapping <path>`**: Path to a JSON file that maps URLs to local file paths (see [URL Mapping](#url-to-local-file-mapping) below).
- **`--option-choices <choices>`**: Pre-defined option choices as a JSON object, or a path to a JSON file. Skips interactive prompts (see [Pattern Options](#pattern-options) below).
- **`-v, --verbose`**: Enable verbose logging.

## Example

Here is an example command that generates an architecture from a CALM pattern file and saves it with a custom filename:

```shell
calm generate -p calm/pattern/microservices.json -o my-architecture.json
```

This command uses the `microservices.json` pattern and outputs the result to `my-architecture.json`.

## Regular Expressions in a Pattern

`generate` matches the regular expressions in `patternProperties` with RE2, because some expressions can take hours with the JavaScript engine. An expression must be valid in JavaScript with the `u` flag, as for `calm validate`: write `-`, not `\-`, outside a character class. `generate` stops with an error that names the expression if it contains one of these, although `calm validate` accepts them:

- Look-ahead (`(?=x)`), look-behind (`(?<=x)`), back references (`(x)\1`) or modifiers (`(?i:x)`).
- Some Unicode property escapes, including `\p{Letter}`, `\p{gc=Lu}`, `\p{ASCII}` and `\p{Script=Greek}`. Write `\p{L}` for `\p{Letter}`, and `\p{Lu}` for `\p{gc=Lu}`.
- `[\b]`, or `[:` after the first character of a character class.
- A group name that is not written with ASCII letters, digits and `_`, or the same group name in two alternatives.
- A repeat count above 1000 or with leading zeros: write `{2}`, not `{02}`. The counts of nested repeats are multiplied, so `^(?:[a-z]{1,63}\.){0,20}$` is above 1000.

`generate` also stops if an expression is very large, or if all the expressions and property names in the pattern together need too much work to match. This limit is an estimate, so it can also stop expressions that are fast.

## Pattern Options

Some CALM patterns contain `options` relationships that present a choice of which nodes and relationships to include in the generated architecture. When you run `calm generate` against such a pattern, the CLI will interactively prompt you to make each choice.

### Interactive prompts

For each options relationship in the pattern, the CLI will ask you to select a choice:

- **`oneOf`** options present a single-select prompt — you must pick exactly one.
- **`anyOf`** options present a multi-select prompt — you can pick zero or more.

### Pre-defining choices non-interactively

You can skip the interactive prompts by passing `--option-choices` with a JSON object that maps each option's `unique-id` to the chosen description(s).

- For **`oneOf`** options, supply a **string** (exactly one choice). Every `oneOf` option needs one.
- For **`anyOf`** options, supply a **string** or an **array of strings**. An empty array, or leaving the option out, chooses none. That drops the `prefixItems` position of its alternatives, so the nodes after it move up one position.

```shell
# oneOf option — single string
calm generate -p pattern.json --option-choices '{"connection-options": "Application A connects to Application C"}'

# anyOf option — array of strings
calm generate -p pattern.json --option-choices '{"node-options": ["Node 1", "Node 2"]}'

# Mixed oneOf and anyOf
calm generate -p pattern.json --option-choices '{"connection-options": "Application A connects to Application C", "node-options": ["Node 1", "Node 2"]}'
```

You can also save the choices to a file in the same JSON format and pass the path instead:

```json
{
  "connection-options": "Application A connects to Application C",
  "node-options": ["Node 1", "Node 2"]
}
```

```shell
calm generate -p pattern.json --option-choices choices.json
```

The keys in the object must match the `unique-id` of the options relationship in the pattern. The values must match the `description` of one or more of the available choices within that option.

:::tip
After running `calm generate` interactively, the CLI prints your selections in the `--option-choices` format so you can save them for later use:

```
info: Selected choices (reusable with --option-choices): {"connection-options":"Application A connects to Application C","node-options":["Node 1","Node 2"]}
```
:::

### What a choice can name

A choice names nodes and relationships that the pattern declares. They can be the alternatives of a `prefixItems` entry, or the candidates in an `items` catalogue. `calm generate` builds the ones that a selected choice names. Without a choice that names them, `calm generate` builds no `items` candidate, but an architecture can still add one by hand. See [The `options` relationship](../core-concepts/patterns.md#the-options-relationship).

## URL to Local File Mapping

When developing patterns locally, you may want to reference Standards or other schemas via canonical URLs (e.g., `https://example.com/standards/node-standard.json`) while the actual files exist on your local filesystem. The `-u, --url-to-local-file-mapping` option allows you to map these URLs to local paths.

### Mapping File Format

Create a JSON file that maps URLs to relative file paths:

```json
{
  "https://example.com/standards/node-standard.json": "standards/node-standard.json",
  "https://example.com/standards/relationship-standard.json": "standards/relationship-standard.json"
}
```

Paths in the mapping file are resolved relative to the mapping file's location.

### Example Usage

```shell
calm generate -p pattern.json -o architecture.json -u url-mapping.json
```

### Relative Path Resolution

For patterns that don't have an `$id` field, the CLI automatically resolves relative `$ref` paths against the pattern file's directory. For example, if your pattern is at `patterns/my-pattern.json` and contains:

```json
{
  "$ref": "standards/my-standard.json"
}
```

The CLI will look for the standard at `patterns/standards/my-standard.json`.
