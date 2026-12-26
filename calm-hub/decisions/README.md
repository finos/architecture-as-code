# Architecture Decision Records

This directory holds ADRs for `calm-hub` — decisions about how the backend
itself is built, not to be confused with the CALM **ADR resource type**
(`org.finos.calm.store.AdrStore` etc.), which lets *users* record decisions
about *their own* architectures via the API.

Format: lightweight MADR-style — Status, Context, Decision, Consequences.
`Status` is one of `Proposed`, `Accepted`, `Implemented`, `Superseded by
ADR-000N`.

**Only `Implemented` means the code works this way today.** `Proposed` and
`Accepted` both describe a target design: `Proposed` is still up for debate,
`Accepted` has been agreed but may not be built yet. Check the `Status` line —
it also carries a note on how much of the ADR has actually landed — before
assuming anything here reflects current behaviour.

| ADR | Title | Status |
|---|---|---|
| [0001](0001-versioned-artefact-storage.md) | Versioned artefact storage redesign | Implemented |
| [0002](0002-version-key-encoding.md) | Version field encoding — dots, not dashes | Implemented |
| [0003](0003-shared-version-store-helper.md) | Shared header/version store helper | Implemented |
| [0004](0004-defer-control-and-decorator-storage.md) | Defer Control and Decorator storage redesign | Accepted — fulfilled for Control by 0007 and for Decorator by 0020 |
| [0005](0005-layout-is-hub-internal-not-a-calm-schema.md) | Layout is a Hub-internal shape, not a CALM schema | Implemented |
| [0006](0006-denormalize-adr-title-onto-header.md) | Denormalize ADR title onto the header | Implemented |
| [0007](0007-control-storage-header-version-split.md) | Control storage — header/version split via two composed helper instances | Implemented |
| [0008](0008-pattern-implementations-read-the-architecture-schema.md) | Pattern implementations are found by reading the architecture's `$schema` | Implemented |
| [0009](0009-extensions-run-out-of-process-behind-a-hub-proxy.md) | Extensions run out of process, behind a Hub proxy | Accepted — manifests and the proxy built |
| [0010](0010-extension-identity-is-a-hub-signed-assertion.md) | Extension identity is a Hub-signed, request-bound assertion | Accepted |
| [0011](0011-extension-proxy-request-handling.md) | Extension proxy request handling | Accepted — built, with streaming and its limits |
| [0012](0012-extension-manifest-registry-and-versioning.md) | Extension manifest, registry and versioning | Accepted — built |
| [0013](0013-extension-ui-is-tiered-with-hub-rendered-blocks-by-default.md) | Extension UI is tiered, with Hub-rendered blocks by default | Accepted — blocks, decorator views, diagram lenses and the diagram inspector built; iframe tier not built |
| [0014](0014-extension-commands-in-the-cli-and-mcp.md) | Extension commands in the CLI and MCP | Accepted — CLI and MCP built |
| [0015](0015-architecture-validation-is-a-hub-feature-behind-an-spi.md) | Architecture validation is a Hub feature behind an SPI, recorded async first | Accepted — not built. The `applies-to` sentinel is superseded by 0024 |
| [0016](0016-store-write-seam-and-outbox-for-post-write-events.md) | Store write seam and outbox for post-write events | Accepted — not built |
| [0017](0017-reserved-decorator-types-and-decorator-history.md) | Reserved decorator types and decorator history | Accepted — reserved types, Standard check, `supersedes` history and one document per decorator built; `validation`, `system` flag, key supersede not built |
| [0018](0018-personal-namespaces.md) | Personal namespaces | Accepted |
| [0019](0019-convention-type-registry-and-namespace-defaults.md) | Convention type registry and namespace defaults | Implemented |
| [0020](0020-decorator-storage-one-document-per-decorator.md) | Decorator storage — one document per decorator | Implemented |
| [0021](0021-login-providers-are-extensions-that-issue-the-oidc-token.md) | Login providers are extensions that issue the OIDC token | Proposed |
| [0022](0022-a-hub-sign-in-page-comes-before-any-redirect.md) | A Hub sign-in page comes before any redirect | Proposed |
| [0023](0023-user-records-and-registration.md) | User records and registration | Proposed |
| [0024](0024-whole-target-decorators-have-no-applies-to.md) | A decorator for the whole target has no `applies-to` | Accepted |
