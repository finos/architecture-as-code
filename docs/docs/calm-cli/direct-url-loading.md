---
id: direct-url-loading
title: Interacting with non-CALM Hub repository
sidebar_label: Direct URL loading
---

# Interacting with non-CALM Hub repository

For an organization that does not require the full functionality of CALM Hub and only needs the ability to store CALM artifacts in a central repository, the CLI's `DirectUrlDocumentLoader` lets `calm validate`, `calm generate`, `calm template` and `calm docify` fetch architectures, patterns, and standards directly from any HTTP(S) endpoint — for example a static file server or an internal artifact repository — without going through CALM Hub.

Depending on the authentication/authorization requirements for the non-CALM Hub repositories the following configurations in `~/.calm.json` are supported. See [Configuring the CLI](configuration.md) for the environment variables and `calm init-config`:

- Public, anonymous access allowed:  
  - **`allowedRemoteHosts`** is an allow-list of hostnames the CLI is permitted to fetch documents. `calm template` and `calm docify` load the references in an architecture (for example `config-url`) in the same way as `calm validate`. To use a document from another host, map its URL to a local file with `--url-to-local-file-mapping`.
- Requires authenticated access: 
  - **`directUrlAuthModule`**: Path to the local JavaScript authentication plugin used for protected direct URLs.
  - **`directUrlAuthConfigPath`**: Optional path passed to the plugin constructor for its own configuration.
  - **`directUrlAuthAuthenticatedHosts`**: List of hostnames that require authentication headers. The CLI sends the headers only over `https`, and refuses an `http` URL on these hosts.

:::note
The `DirectUrlDocumentLoader` may access any host in the union of `allowedRemoteHosts` and `directUrlAuthAuthenticatedHosts`.
:::

:::note
A reference in a document cannot be a network path, for example `\\server\share\a.json`. Windows would connect to that server and offer it your sign-in. A path that you give on the command line or in a URL mapping file can be a network path.
:::

::::note
The `directUrlAuth` plugin mechanism exists to let end user organizations implement their own authentication/authorization method based on HTTP(S) headers. Building, configuring, and securing that plugin is the sole responsibility of the end user organization. The JavaScript plugin module exports a `default class` implementing a `getAuthHeaders(url, requestBody)` function.

**The CALM project provides this mechanism and documentation as-is, with no warranty or support**. 

:::warning
The end user organization is solely responsible for security or correctness of the plugin implementation.
:::
::::

This plugin approach means the auth scheme is not fixed by the CLI itself — the end user supplied  module can implement anything from a hard-coded header, to OAuth2 client-credentials, to a secret pulled from a vault at request time.

[DirectUrlAuth Plugin](../working-with-calm/directurl-auth-plugin.mdx) page provides technical details for writing and configuring the plugin.
