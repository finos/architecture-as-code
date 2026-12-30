# CALM Hub - AI Assistant Guide

This guide helps AI assistants work efficiently with the CALM Hub backend codebase.

## Tech Stack

- **Language**: Java 21
- **Framework**: Quarkus (Reactive REST, CDI) — version is set via `quarkus.platform.version` in the root `pom.xml`. Use [LTS releases](https://quarkus.io/blog/tag/lts/) only: upgrade to a new LTS release or a patch of the current LTS, never to a non-LTS minor release
- **Build Tool**: Maven (via parent POM)
- **Databases**: 
  - MongoDB (production default)
  - NitriteDB (embedded, standalone mode)
- **Testing**: JUnit 5, TestContainers
- **API Docs**: OpenAPI/Swagger UI
- **Security**: Per-namespace permissions enforced via Quarkus Security (`org.finos.calm.security`); four auth modes — the default is **secure** (rejects all requests with 401), `no-auth` (open, local testing only), OIDC/Keycloak (`secure` profile), and proxy-injected header (`proxy-auth`)

> **Note**: Netty must stay on whatever 4.1.x version the Quarkus platform BOM manages — never add an explicit `netty-bom` override. Quarkus 3.x applies a `CleanerJava9` bytecode transformation incompatible with Netty 4.2. See the comment near the top of `calm-hub/pom.xml` for the full rationale.

## Key Commands

```bash
# Build & Test
../mvnw clean package                    # Full build
../mvnw -P integration verify            # Include integration tests
../mvnw test                              # Unit tests only
../mvnw -Pserver-only clean package       # Backend only — skips the Node/npm frontend stage

# Development Mode (Hot Reload)
# NOTE: The default profile is secure (401 on all requests). Use no-auth for local testing.
../mvnw quarkus:dev -Dquarkus.profile=no-auth        # No-auth (local testing, MongoDB)
../mvnw quarkus:dev -Pstandalone                     # Standalone (NitriteDB) — no-auth is implicit, no Docker needed
../mvnw quarkus:dev -Pstandalone,server-only         # Standalone + no frontend build — profiles compose
../mvnw quarkus:dev -Dquarkus.profile=secure         # Secure mode (Keycloak; needs the truststore flags in README.md)

# Docker
docker-compose up                         # From deploy/ - production-like
cd local-dev && docker-compose up        # MongoDB for development

# Packaging
../mvnw package                           # Create quarkus-app/
java -jar target/quarkus-app/quarkus-run.jar  # Run packaged app

# Docker Build
docker buildx build --platform linux/amd64,linux/arm64 \
  -f src/main/docker/Dockerfile.jvm -t calm-hub --push .

# Docker image variants (from repo root)
bash calm-hub/build-readonly-image.sh                 # JVM read-only (calm-hub:read-only-static)
bash calm-hub/build-native-image.sh                   # Native MongoDB (calm-hub:native)
bash calm-hub/build-readonly-native-image.sh          # Native read-only (calm-hub:read-only-native)

# Smoke tests — validate a running image (MODE: readonly | readwrite | oidc)
bash calm-hub/smoke-test.sh http://localhost:8080 readonly 120
bash calm-hub/smoke-test.sh http://localhost:8080 readwrite 120
```

## Architecture Overview

### Directory Structure
```
src/
├── main/java/org/finos/calm/
│   ├── resources/            # REST API endpoints (namespace-scoped under /calm/...)
│   ├── services/             # Business logic
│   ├── security/             # Auth: CalmHubPermissionChecker, CalmHubScopes,
│   │                         #   UserAccessValidator, NoAuthAuthenticationMechanism,
│   │                         #   ProxyAuthenticationMechanism, ReadOnlyRequestFilter
│   ├── mcp/                  # MCP server (@Tool classes under mcp/tools/)
│   ├── store/                # Data access layer
│   │   ├── interfaces        # Store abstractions
│   │   ├── mongo/           # MongoDB implementations
│   │   ├── nitrite/         # NitriteDB implementations
│   │   ├── github/          # Read-only stores over cloned GitHub repos (+ config/sync/registry/api/access)
│   │   ├── classpath/       # CALM meta-schemas bundled in the JAR (GitHub mode has no database)
│   │   ├── noop/            # GitHub-mode stubs for stores with nothing to back them
│   │   └── producer/        # CDI producers for store selection
│   ├── domain/               # Domain models
│   └── config/               # Configuration beans
├── test/java/                # Unit tests
└── integration-test/java/    # Integration tests (TestContainers)
```

### REST API Pattern (Quarkus JAX-RS)

Resources are **namespace-scoped** under `/calm/...`. `ArchitectureResource` and
`NamespaceResource` both use `@Path("/calm/namespaces")` with sub-paths such as
`{namespace}/architectures`. Endpoints are guarded with `@PermissionsAllowed`
(e.g. `CalmHubScopes.READ` / `WRITE`).

```java
@Path("/calm/namespaces")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
public class ArchitectureResource {

    @Inject
    ArchitectureStore store;

    @GET
    @Path("{namespace}/architectures")
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getArchitecturesForNamespace(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace
    ) {
        return Response.ok(new ValueWrapper<>(store.getArchitecturesForNamespace(namespace))).build();
    }
}
```

ADRs are on the name-based API too, addressed by an immutable slug held on the ADR header
(not in `resource_mappings`), with integer revisions under `/versions/` and kebab-case
`adr.json` bodies (`store/util/AdrDocumentMapper`). The `$id`-driven and semver write routes
reject ADRs with a 400.

Resource types are not limited to architectures/patterns/controls — the `resources/`
package also covers ADR, Decorator, Domain, Flow, Interface, Standard, Timeline,
Search, and UserAccess (per-namespace and domain-level access grants).

### Storage Mode Selection

CALM Hub supports pluggable storage backends via CDI Producers:

**Configuration Property**: `calm.database.mode` (default: `mongo`)

**Modes**:
1. **mongo** (default) - MongoDB production storage
2. **standalone** - NitriteDB embedded storage (no external DB needed)
3. **read-only** - `standalone` + `calm.readonly=true`; pre-seeded NitriteDB opened with `.readOnly(true)`
4. **github** - read-only; namespaces map to cloned GitHub repos (`calm.github.namespaces`, one
   `namespace|repo|branch|groups` entry each). Writes return 501. Versions are commit SHAs, never
   `latest`. Needs no database.

**How It Works**:
- Store interfaces defined in `org.finos.calm.store`
- Implementations in `store/mongo/`, `store/nitrite/` and `store/github/`
- `store/github/` reads from an in-memory registry (`registry/`) rebuilt after each clone or pull
  (`sync/`). Its stores extend `AbstractGitHubStore` (no file to read) or
  `AbstractReadOnlyGitHubStore` (reads the file at a SHA or from the clone).
- A store with nothing to back it in GitHub mode gets a stub: `store/noop/` for stores that
  need no namespace check, or a `store/github/` store that only does `verifyNamespace` (e.g.
  `GitHubDocumentStore`). `GitHubAdrStore` serves the `.json` files under `adrs/` (kebab-case
  `adr.json` or camelCase); its numeric API sees one revision, `1`, and its name-based API
  lists commit SHAs
- Producers in `store/producer/` select the implementation at runtime from `DatabaseMode`. Every
  producer needs a `github` arm: the Mongo store is gated on the mode, so a missing arm fails
  every request in GitHub mode with an unsatisfied resolution.
- `MongoVersionDocumentStore` and `NitriteVersionDocumentStore` stamp each header and version
  with `creationDateTime`, `createdBy`, `updateDateTime` and `updatedBy` (#3912), next to
  `content`, never inside it. `PrincipalWriteStamper` gives the caller's principal name. A write
  with no request and no caller fails: run in-process writes (migrations, seeders) in
  `SystemWrites.run(...)`, which stamps `system`
- `WriteStampStore` reads the stamps through `StampedFamily`, which repeats each store's collection
  names, id field and discriminator. A new versioned type, or a renamed collection, needs an entry
  there. A version resource adds `?detail=true`, `Last-Modified` and `…/metadata` through
  `WriteStampResponses`; the `…/metadata` method calls the version `GET` first, so both give the
  same errors
- Each header and version has a `metadata` object (#2856): `status` (`ARCHIVED`, or absent for active), `user`
  (free data) and `calm`, which only Hub writes (`archivedDateTime`, `archivedBy`, a hidden `revision`, and the
  ADR 0016 `hooks`). A user patch reaches only `status` and `user` (`MetadataPatch`). Archive state follows
  `MetadataState.apply`; a version's effective archive is `ItemMetadata.ofVersion`. A metadata patch never changes
  the update stamp. Mongo patches compare the `revision` and retry. Nitrite merges nested documents on `update`, so
  it writes a removed value as `null` and clears `user` in its own update first. Test Nitrite changes against a real
  in-memory database: a mocked collection cannot show this
- `ResourceMetadataStore` (Mongo, Nitrite, and a GitHub store that refuses a patch with 501) reads and patches
  that metadata for each `StampedFamily`. A resource's metadata `PATCH` checks that the item exists through the
  resource's own `GET` first, like the `…/metadata` `GET`. A new versioned type needs routes for both levels
  (`…/{id}/metadata` and `…/versions/{version}/metadata`), an `AuditRequestFilter` case for a method that does not
  follow the generic path rules, and a row in `TestWriteStampEndpointsShould`
- A list of documents or versions leaves out archived items unless `?includeArchived=true`. The resource does this
  with `ArchivedItems` and the two reads of `ResourceMetadataStore` (`archivedDocumentIds`, `hiddenVersions`), not the
  store, so store methods and the services that call them still return everything. A new list route of a versioned
  type takes the `includeArchived` parameter, and a paged list uses `ArchivedItems.visiblePage`, which pages in the
  store only while no document is archived. A document-level metadata route asks for archived items too, so that an
  archived document can be unarchived
- The present state of a document leaves archived versions out too: an implied architecture timeline with its
  `current-moment`, and "latest" on `GET …/flows/{flowId}` and the name-based route. `CurrentVersions.of` holds the
  rule: when no version is left, as for an archived document, all are used. A stored timeline follows it too: an
  archived timeline is not the timeline of an architecture, and its version is picked with `CurrentVersions.of`.
  `ArchitectureTimelineService` reads both from `ResourceMetadataStore`, unless `includeArchived=true`. A new route that
  picks or lists versions must apply this rule or `ArchivedItems`
- With `includeArchived=true`, an archived entry says so: `ArchivedItems` calls `markArchived()` on an `Archivable` summary, `ArchivedItems.Versions` tells `WriteStampResponses.versions` which versions of a `detail=true` list are archived, and the search stores set `SearchResult.archived`. The flag is `true` or absent. A new summary type that a list returns implements `Archivable`
- Search (`SearchStore.search` with `includeArchived`) and the counts (`CountsService`, through the same two reads) leave out
  archived documents. `NamespaceContentService.hasContent` does not: a namespace with archived content cannot be deleted.
  `HubCapabilities` gives the `capabilities` section of `ui/config`, from the storage mode and `calm.readonly`
- The MCP list and list-versions tools and `searchHub` take an optional `includeArchived` and filter as the resources do
  (`ArchivedItems`, `ResourceMetadataStore`). A tool that lists for another purpose, such as one that looks a document
  up by name, still sees archived items
- A decorator target of `.../architectures/{id}` with no version applies to every version. A version target
  (`.../architectures/{id}/versions/{v}`) also finds those decorators; an architecture target finds only them.
  Both decorator stores match through `DecoratorTargets.matching`, so change the rule there, not in each store
- `resteasy.patchfilter.disabled=true` is required: for a `PATCH` of `application/merge-patch+json`, RESTEasy
  otherwise calls the `GET` of the same path and gives the patched result to the method, not the patch
- REST responses use JSON-B (`quarkus-resteasy-jsonb`), not Jackson: `@JsonUnwrapped` and
  `@JsonInclude` have no effect there. Give a flat field its own getter (see `NamespaceResourceSummary`)

Example Producer Pattern:
```java
@ApplicationScoped
public class ArchitectureStoreProducer {

    @Inject
    @ConfigProperty(name = "calm.database.mode", defaultValue = "mongo")
    String databaseMode;

    @Inject Instance<MongoArchitectureStore> mongoStore;

    @Inject Instance<NitriteArchitectureStore> nitriteStore;

    @Inject Instance<GitHubArchitectureStore> gitHubStore;

    @Produces
    @ApplicationScoped
    public ArchitectureStore produceStore() {
        if (DatabaseMode.GITHUB.equals(databaseMode)) {
            return gitHubStore.get();
        } else if (DatabaseMode.STANDALONE.equals(databaseMode)) {
            return nitriteStore.get();
        }
        return mongoStore.get();
    }
}
```

### Security & Authorization

Authorization is **per-namespace**, not role-flat. Entitlements are stored as
`UserAccess` records (in the active store), each granting a user `read`, `write`,
or `admin` action on a single namespace, plus a `global_admin` scope that applies
across all namespaces. Scope constants live in
`org.finos.calm.security.CalmHubScopes` (`READ`, `WRITE`, `ADMIN`,
`DOMAIN_READ`, `DOMAIN_WRITE`, `GLOBAL_ADMIN`). Enforcement runs through Quarkus
Security: `@PermissionsAllowed` on resource methods is resolved by
`CalmHubPermissionChecker`, which consults `UserAccessValidator` against the
caller's grants. See [PERMISSIONS.md](./PERMISSIONS.md) for the full model.

#### Preventing Cross-Site Scripting (XSS) in Responses

**CRITICAL — never echo user-controlled input into a response body unsanitized.** CodeQL's
`java/xss` rule (CWE-79) flags any path where a request value (`@PathParam`, `@QueryParam`,
request-body field, or `exception.getMessage()` derived from one) reaches a `Response` entity
or a log line. `@Pattern` bean-validation on the parameter is **not** a recognised barrier — CodeQL
still flags it, and content negotiation can serve the error body as `text/html`, making reflected
XSS exploitable.

**The barrier:** wrap every user-derived value with the shared OWASP sanitizer before
concatenating it into a body or log message:

```java
import static org.finos.calm.resources.ResourceValidationConstants.STRICT_SANITIZATION_POLICY;

return Response.status(Response.Status.NOT_FOUND)
        .entity("Invalid namespace provided: " + STRICT_SANITIZATION_POLICY.sanitize(namespace))
        .build();

logger.error("Cannot parse JSON for namespace [{}]: [{}]",
        namespace, STRICT_SANITIZATION_POLICY.sanitize(request.getJson()), e);
```

Rules:
- **Sanitize in the helper, not the call site.** Fix shared/private error-response helpers
  (e.g. `invalidNamespaceResponse`, `invalidDomainResponse`) so every caller is covered — not just
  the one method CodeQL happened to flag.
- **Prefer not echoing input at all.** When the value adds no diagnostic value to the *client*,
  return a generic message (see `CalmResourceErrorResponses.invalidJsonResponse`, which deliberately
  does not echo the payload). Sanitize only when the echoed value genuinely helps the caller.
- **Always set `@Produces`.** Every endpoint should declare `@Produces(MediaType.APPLICATION_JSON)`
  (mutating endpoints with no return body included). A missing `@Produces` lets the entity be
  content-negotiated to `text/html`, which is what turns an echoed string into an XSS sink.
- The reference implementations are `ControlResource`, `MappingControllerResource`, and
  `CalmResourceErrorResponses` — match how they sanitize.

There are **four auth modes**, each selected by a separate property file:

**Default** (secure, no mechanism configured) — `application.properties`:
- `calm.auth.enabled=true`, `quarkus.oidc.tenant-enabled=false`
- No auth mechanism provides an identity → all requests return 401
- Forces explicit profile selection; nothing works until you choose an auth mode

**No-auth** (open, local development only) — `application-no-auth.properties`:
- `quarkus.oidc.tenant-enabled=false`, `calm.auth.enabled=false`
- `NoAuthAuthenticationMechanism` supplies a non-anonymous identity so all permission checks pass
- **Never use in production**; activate with `-Dquarkus.profile=no-auth`
- With auth off, in every profile, `HostHeaderFilter` refuses a request with 403 unless its `Host` is `localhost`, an IP
  address, the host of `calm.hub.base-url` or a name in `calm.hub.allowed-hosts` (DNS rebinding). It is a Vert.x filter, so
  it covers `/mcp`, the UI and Swagger UI too. `hub.calm.finos.org` has auth off and takes the image of each release: it
  works because the read-only images set `CALM_HUB_BASE_URL` to that name
- When Hub listens only on localhost (the default in dev mode), `quarkus.http.host-validation` runs first and returns 400 for
  every other name and address, also for one in `calm.hub.allowed-hosts`

**Secure** (OIDC / Keycloak) — `application-secure.properties`:
- `quarkus.oidc.tenant-enabled=true`, `calm.auth.enabled=true`
- `quarkus.oidc.auth-server-url=https://calm-hub.finos.org:9443/realms/calm-hub-realm`
  (requires an `/etc/hosts` entry mapping `calm-hub.finos.org`; uses self-signed certs)
- Hub checks the certificate of the IdP. Trust a self-signed one with a named truststore (see README.md). OIDC ignores the
  default `quarkus.tls.trust-store`. Do not turn the check off in a profile: `TestProfilePropertiesShould` refuses it
- App serves SSL on port **8443** (`quarkus.http.ssl-port=8443`)

**Proxy-auth** (proxy-injected header) — `application-proxy-auth.properties`:
- `quarkus.oidc.enabled=false`, `calm.auth.enabled=true`
- The upstream proxy injects the authenticated username in a header (default
  `Remote-User`, overridable via `calm.security.proxy.username-header`), handled by
  `ProxyAuthenticationMechanism` / `ProxyIdentityProvider`

## Docker Image Variants

CALM Hub is published as **four container image variants**:

| Tag | Dockerfile | Runtime | Storage | Writes |
|:----|:-----------|:--------|:--------|:-------|
| `latest` | `Dockerfile.jvm` | JVM (OpenJDK 21) | MongoDB (external) | ✅ Yes |
| `latest-native` | `Dockerfile.native` | GraalVM native binary | MongoDB (external) | ✅ Yes |
| `latest-read-only-static` | `Dockerfile.readonly-static` | JVM | Pre-seeded NitriteDB | ❌ 405 |
| `latest-read-only-native` | `Dockerfile.readonly-native` | GraalVM native binary | Pre-seeded NitriteDB | ❌ 405 |

All images are multi-arch (`linux/amd64` + `linux/arm64`). Native images are built per-arch on native runners (no QEMU).

### Read-Only Mode

**How it works:**

1. `ReadOnlyRequestFilter` (`@PreMatching`, `@Priority(0)`) intercepts every request to `/calm/*`.  
   Any mutating method (POST, PUT, DELETE, PATCH) is immediately rejected with `HTTP 405` and `Allow: GET, HEAD, OPTIONS`.  
   The filter reads `calm.readonly` via `ConfigProvider` (not `@ConfigProperty`) so the value is respected in native images where runtime config injection may differ.

2. `NitriteDBConfig` opens the NitriteDB file with `.readOnly(true).autoCommit(false)`. The database file must exist (pre-seeded) — the application will throw on startup if the file is absent.

**Environment variables for read-only images:**
```
CALM_READONLY=true
QUARKUS_PROFILE=standalone
CALM_STANDALONE_DATA_DIRECTORY=/deployments/data
CALM_HUB_BASE_URL=https://hub.calm.finos.org
```

### How the Read-Only Data Image Layer is Built

The read-only images use a **two-stage Docker build**:

```
Stage 1 — seed (JVM, writable)
  FROM ubi8/openjdk-21 (static) or ubi9/openjdk-21 (native)
  COPY quarkus-app/ + released meta-schemas (npm copy) + controls/ + interfaces/
  RUN boot Quarkus in standalone (writable) mode
      init script POSTs all namespaces, schemas, controls
      graceful SIGTERM → NitriteDB flushes + commits (~290–450 KB)
      result: /data/calmSchemas.db

Stage 2 — runtime (minimal base)
  COPY --from=seed /data/calmSchemas.db   ← baked as an image layer
  chmod 0444                              ← filesystem-level immutability
  ENV CALM_READONLY=true
  ENV QUARKUS_PROFILE=standalone
  ENV CALM_HUB_BASE_URL=https://hub.calm.finos.org
```

**Why native read-only uses JVM for seeding:** GraalVM native binaries cannot reliably *write* (commit) the H2 MVStore backing NitriteDB due to Java serialisation requirements not fully supported in native. The JVM seed stage writes the database; the native binary only reads it. Serialisation metadata for the read path is registered in `META-INF/native-image/org.finos/calm-hub/serialization-config.json`.

### Build Scripts

| Script | Output | Notes |
|:-------|:-------|:------|
| `build-readonly-image.sh [--no-docker] [--no-maven] [TAG]` | `calm-hub:read-only-static` | `--no-docker` skips local build (used by CI buildx); `--no-maven` reuses existing build (used by CI, which builds with the runner's `mvn`) |
| `build-native-image.sh [TAG]` | `calm-hub:native` | GraalVM Mandrel container build; requires ≥8 GB Docker RAM |
| `build-readonly-native-image.sh [TAG]` | `calm-hub:read-only-native` | Builds JVM jar (for seed stage) AND native binary; two-stage Docker |

### Smoke Tests

`smoke-test.sh [BASE_URL] [MODE] [TIMEOUT]` is the shared assertion script used by all four Docker-publish CI workflows.

**Arguments:**
- `BASE_URL` — default `http://localhost:8080`
- `MODE` — `readonly`, `readwrite` or `oidc` (default: `readwrite`)
- `TIMEOUT` — seconds to wait for startup (default: `120`)

**Readiness:** polls `/q/swagger-ui` (always available regardless of DB profile).

**Assertions:**
- `readonly` and `readwrite`: `GET /api/calm/user-access/current` lists a grant with its fields. A native image can return an empty object if Quarkus has no reflection metadata for a type returned in a plain `Response`; `@RegisterForReflection` on the type fixes it
- `readonly`: `GET /api/calm/namespaces` → 200 (reads seeded data); POST/PUT/DELETE → 405 on both `/api/calm/...` and `/calm` (ReadOnlyRequestFilter)
- `readwrite`: `GET /api/calm/namespaces` → 200; `POST /api/calm/namespaces` → 201; name-based `/calm/...` POST/GET → 201/200; a new decorator and a new document come back with their fields; `PUT /calm` → 403
- `oidc`: `/api/calm/auth/config` shows that sign-in is on, with the client ID from `CALM_OIDC_CLIENT_ID=calm-hub`. The native workflow runs it, because a native binary ignores the `application-<profile>.properties` file of a profile chosen at startup unless `quarkus.native.resources.includes` has it

```bash
# Read-only image (auth disabled by the standalone profile baked into the image)
docker run --rm -p 8080:8080 calm-hub:read-only-static
bash calm-hub/smoke-test.sh http://localhost:8080 readonly 120

# MongoDB image (requires running Mongo; disable auth for unauthenticated smoke-test calls)
cd calm-hub/local-dev && docker-compose up -d && cd ../..
docker run --rm -p 8080:8080 \
  -e QUARKUS_MONGODB_CONNECTION_STRING=mongodb://localhost:27017 \
  -e CALM_AUTH_ENABLED=false \
  calm-hub:latest
bash calm-hub/smoke-test.sh http://localhost:8080 readwrite 120
```

## MCP Server

CALM Hub includes an experimental [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server.

**Dependency:** `io.quarkiverse.mcp:quarkus-mcp-server-http`, version managed by `quarkus-mcp-server-bom` (imported in the root `pom.xml`, tracking the same `quarkus.platform.version`)  
**Endpoint:** `POST /mcp` (HTTP Streamable JSON-RPC 2.0)  
**Config:** `calm.mcp.enabled=false` (env: `CALM_MCP_ENABLED`)

Tool providers are in `src/main/java/org/finos/calm/mcp/tools/`:  
`ArchitectureTools`, `PatternTools`, `ControlTools`, `DomainTools`, `InterfaceTools`,  
`NamespaceTools`, `SearchTools`, `StandardTools`, `TimelineTools`, `AdrTools`, `ConventionTools`.  
`ExtensionTools` registers one `ext_<id>_<command>` tool for each extension command at start-up, with `ToolManager`, only when MCP is on. The Javadoc and `docs/docs/calm-hub/mcp-and-api.md` have the detail. Rules for changes:
- Command schemas must use the 2020-12 subset that `schemaError` accepts: one schema that the MCP TypeScript SDK cannot compile makes `listTools()` throw. Do not add support for schema identifiers (`$id`, anchors).
- A command that Hub cannot check or register is skipped with a warning, also on a `StackOverflowError`, so a manifest never stops Hub. Rethrow other `VirtualMachineError`s.
- Order at call time: argument size and depth, request mapping, scope (`ExtensionProxyService.checkAccess`), input schema. Keep the scope check before the input check, which can be slow.
- vertx must never run java.util.regex on caller input. `InputSchema` moves input patterns into Hub formats that `LinearPatterns` matches with RE2J, within one `EcmaRegex.Budget` per call. Input formats are limited to `LINEAR_FORMATS`.
- A 2xx reply must match the output schema (`outputValidator`), because SDK clients check `structuredContent` and throw on a mismatch.
- Trust model: manifests, their schemas and the extension backends are trusted operator configuration. Do not add checks against schemas made to be pathological. Do bound what a caller controls: argument size and depth, linear-time input patterns, scope before the input check.
`ToolManager` adds a tool before its `ToolAdded` observers run, so a failed tool is removed again. It never registers over, or removes, a tool that has the same name.

Enable for development:
```bash
../mvnw quarkus:dev -Dcalm.mcp.enabled=true
# or
export CALM_MCP_ENABLED=true && ../mvnw quarkus:dev
```

Dev-mode traffic logging: `%dev.quarkus.mcp.server.traffic-logging=true` (set in `application.properties`).

Test with curl:
```bash
curl -s -X POST http://localhost:8080/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

## GitHub Actions — Docker Publish Workflows

| Workflow file | Tag suffix |
|:-------------|:-----------|
| `docker-publish-calm-hub.yml` | (none) |
| `docker-publish-calm-hub-native.yml` | `-native` |
| `docker-publish-calm-hub-readonly.yml` | `-read-only-static` |
| `docker-publish-calm-hub-readonly-native.yml` | `-read-only-native` |

Each workflow pushes different tags for a merge and for a release:

| Run | Tags |
|:----|:-----|
| Push to `main` (path filter: `calm-hub/**` excl. `calm-hub/ec2/**`, `calm-hub-ui/**`, `calm-models/**`, `calm-diagram/src/layout/**`, `calm-diagram/src/packs/**`, `calm-diagram/package.json`, `calm-diagram/tsup.config.ts`, `package.json`, `package-lock.json`, `scripts/copy-calm-schemas.mjs`), or `workflow_dispatch` from `main` | `main<suffix>`, `sha-<short><suffix>` |
| `workflow_call` from `automated-release-calm-hub.yml` | `<version><suffix>`, `<major.minor><suffix>`, `latest<suffix>` |

A version tag is pushed once. `scripts/check-calm-hub-release.sh` fails the release if the tag is
already in the registry, or if `pom.xml` is not at that version. Security advisories name these
versions, so never push a version tag by hand.

All four workflows:
- Run `smoke-test.sh` against a locally loaded single-arch image before pushing to Docker Hub.
- Use `${{ secrets.DOCKER_USERNAME }}/calm-hub` as the image namespace.
- Have `cancel-in-progress: false` (a publish in flight is never cancelled).

**Native workflows** (`-native.yml`) use a per-architecture build matrix (`ubuntu-latest` for `amd64`, `ubuntu-24.04-arm` for `arm64`). Each runner builds for its own arch, pushes by digest, and a final merge job assembles the multi-arch manifest via `docker buildx imagetools create`.

The hosted Hub, `hub.calm.finos.org`, follows CALM Hub releases, not merges. Its setup files (`ec2/`) default to
`latest-read-only-native`.
`docker-publish-calm-hub-extensions.yml` publishes each folder of `calm-hub-extensions/` as
`finos/calm-hub-<id>`, with the `main` and `sha-<short>` tags on each merge. They have no release.

## Releasing

`automated-release-calm-hub.yml` releases CALM Hub every Tuesday, or on demand:

1. semantic-release (`release.config.mjs`) finds the next version from the commits since the last
   `calm-hub-v*` tag. It releases on the `calm-hub`, `calm-hub-ui`, `calm-diagram` and `deps` scopes, and on unscoped
   `feat`/`fix`/`perf`/`revert`, but only for commits that changed the paths the image is built from.
2. It opens a `release/calm-hub-v<version>` PR that sets the `pom.xml` version and adds to
   `CHANGELOG.md`. Merging the PR approves the release. The shared rules give a breaking change a
   minor release, so a major release needs `force-release` with `release-type: major`.
3. On merge, it tags the merge commit `calm-hub-v<version>`, calls the four Docker workflows for
   that commit, then creates the GitHub release.

The `pom.xml` version changes only in a release PR. The workflow needs a `calm-hub-v*` tag to start
from; it fails if there is none.

## Key Concepts

### Resource IDs

`{id}` path segments are strings. `ResourceIdResolver` builds a `NumericResourceId` in MongoDB/standalone modes (non-numeric → `InvalidResourceIdException` → 400) and a `GitHubResourceId` (stem + optional `path`/`variant`) in GitHub mode. Name-based `/calm/...` routes use the same resolver; GitHub resolves the composite identity through `ResourceRegistry.find` and `RegistryLookup.singleOrNull`, which prefers a file with no value for an omitted tag and fails closed when more than one file remains. Document `unique-id` is not part of GitHub identity. `ResourceMapping.numericId` stays a primitive int internally (`NO_NUMERIC_ID = 0` for GitHub) and is omitted from JSON by `ResourceMappingView`. Numeric MongoDB URLs and the `resource_mappings` collection are unchanged — no migration.

### Quarkus Dev Mode
- Hot reload for Java code changes
- Accessible at http://localhost:8080
- Swagger UI at http://localhost:8080/q/swagger-ui
- Dev UI at http://localhost:8080/q/dev

### Adding New Storage Modes
1. Create implementation package: `org.finos.calm.store.newmode`
2. Implement store interfaces
3. Update every Producer class: inject `Instance<NewStore>` and add a `DatabaseMode` arm
4. Add mode to configuration documentation

### MCP Server
- An MCP server exposes CALM Hub operations as tools to AI clients
- Tool classes live in `mcp/tools/` (~13 classes; the `*Tools` ones carry `@Tool` methods)
- **Gated by `calm.mcp.enabled`** (default `false`): when disabled, every `@Tool`
  method returns a disabled error, though the `/mcp` HTTP endpoint stays reachable
- Enable with `-Dcalm.mcp.enabled=true` or `CALM_MCP_ENABLED=true`
- **Read-only mode:** `/mcp` is a Vert.x route, so `ReadOnlyRequestFilter` never sees it. Put
  `@ReadOnlyHubGuard` on each `*Tools` class: on a read-only Hub it refuses each `@Tool` that needs more
  than a read scope. Its priority (`PLATFORM_BEFORE`) puts it before the `@PermissionsAllowed` check.
  `TestMcpToolsReadOnlyShould` fails for a write tool in a class without it. `ReadOnlyHubToolFilter` uses the
  same rule (`changesData`) to hide those tools from `tools/list` for all users. It does not filter `tools/call`, so
  the guard still gives the read-only error. This is not the per-user `ToolFilter` that ADR 0014 rejects. A tool
  registered through `ToolManager` has no method, so it stays listed and must refuse writes itself

### UI Customization
- `config/UiConfig` (`@ConfigMapping(prefix = "calm.ui")`) holds the operator values that
  `GET /api/calm/ui/config` (`UiConfigResource`) returns to CALM Hub UI
- `UiConfigValidator` fails startup on a bad colour, URL or item, so do not relax its checks:
  they stop CSS injection and `javascript:` links in the UI
- The response leaves out a section that is not configured or not enabled. The server does not
  read `SecurityIdentity` unless `calm.ui.identity.enabled=true`
- `calm.ui.branding.*` and `calm.ui.navigation.*` brand the UI and set its menus. `BrandingLogos` reads the logo files
  one time, with the shared `assets/ImageAsset` checks, and `GET /api/calm/ui/branding/logo/{variant}` serves them.
  The config gives each logo as that URL with `?v=<version>`, so a new image gets a new URL
- `navigation.show-*` only hides menu entries. Do not use it in an access check: a deep link to a hidden section
  must still open
- `navigation.start-page` accepts only the UI routes in `UiConfigValidator.START_PAGE`. Add a route there when the
  UI gets a new top-level page that an operator may open first

### Extensions
- ADRs 0009–0014 in `decisions/` are the design. `ExtensionRegistry` loads manifests at start up from
  `calm.extensions.dir` and from the classpath index `META-INF/calm-extensions/builtin/index.txt`.
  `ExtensionManifestLoader` validates them with the schema in `META-INF/calm-extensions/schema/<hubApi>/`
  (vertx-json-schema) and then does the cross-reference checks. A bad manifest or setting stops start up
- `ExtensionsConfig` declares the per-id keys (`calm.extensions."<id>".enabled|order|backend-url|allow-http|...`) only
  so that SmallRye accepts them. The registry reads them by full name, because a map key with a dash
  does not bind from an environment variable
- The unknown-id warning matches `ExtensionRegistry.PER_ID_KEYS` in property and environment-variable form. Add a
  new per-id key there, in `ExtensionsConfig.Extension`, and in the settings table of `docs/docs/calm-hub/index.md`
- `inspectorWidth` (320 to 1600, schema only) is the width at which the UI opens the inspector on the extension. Each copy
  of the manifest (`withForms`, `withLogo`, `withRoutes`, the lens copy in the loader) keeps it
- A field change in `domain/extensions/ExtensionManifest` needs the same change in the schema: the
  schema rejects unknown fields
- `ExtensionProxyService` holds every rule of a proxied call: route match, path checks, scope, read-only,
  identity assertion, header allow-lists, limits and audit. `ExtensionProxyResource` and the MCP tools
  must both call it, because MCP does not pass through the JAX-RS filters (ADR 0011)
- `mcp/tools/ExtensionTools` registers the command tools after `ExtensionRegistry` loads (observer priority).
  `ToolManager` lists them after the `@Tool` methods, in registration order, so it registers them sorted.
  The MCP server does not check arguments against `inputSchema`, so the handler does
- `ReadOnlyRequestFilter` exempts only the proxy and form paths, `^/api/calm/extensions/[^/]+/(api|forms)(/|$)`, the chat endpoint, `^/api/calm/extensions/[^/]+/chat/<entry id>$`, the wizard step endpoint, `^/api/calm/extensions/[^/]+/wizards/<wizard>/steps/<step>$`, and the proposal check, `^/api/calm/extensions/[^/]+/proposals/check$`, in normal form. The proposal save is not exempt. The proxy then allows a non-GET method only on a `readOnly` route
- A form route (`contributes.form`) is a dedicated route: `ExtensionManifest.dedicatedRoutes()`. Only
  `ExtensionFormService` calls it, through `ExtensionProxyService.callDedicated`, after it checks the target and the
  input. `authorise(..., dedicatedRoute)` refuses it on the generic proxy and MCP with a 404, and
  `checkDedicatedRoutes` in the loader refuses a command or another contribution that names it. A new endpoint
  of this kind adds its routes to `dedicatedRoutes()` and calls the proxy with its route id
- A wizard (`contributes.wizard`) has two dedicated routes: `state` (`GET` `readOnly`) and `route` (the save). `ExtensionWizards`
  holds its loader rules and checks the state reply. A step with `fields` is checked as a form (`ExtensionWizards.stepForm`),
  so `ExtensionFormService.saveStep` shares the form path. `ExtensionWizardResource` uses `ExtensionFormResource.dispatch`,
  so its replies have the same `Calm-Extension-Dispatch` header
- A form `choice` with `optionsFrom` names a `GET` `readOnly` route that the UI calls through the generic proxy, so it
  is not a dedicated route. Hub does not hold its options and checks the value as one line of text. `ExtensionFormService`
  checks the `next` link of a `2xx` JSON reply with `ExtensionDestinations.link` and the caller's read access, as
  `ExtensionSearch` does, and removes it when it fails
- `ExtensionForms` holds the form rules. `calm-hub-ui/src/extensions/forms/formRules.ts` copies its messages, and
  `extensions-test/form-input.json` holds the cases that both test. Change both, and the cases, together. An `integer`
  field takes only whole numbers that JavaScript holds exactly (`MAX_SAFE_INTEGER`), and the loader refuses limits and
  defaults outside that range
- `ExtensionFormFiles` holds the `file` field rules: the types it detects from the bytes (`TYPES`; the loader refuses an
  `accept` type that is not one), canonical base64, the name and the size. It detects an Office file from the names in
  its ZIP directory and never unpacks it. The check is on part names only: do not describe it as proof that a file
  has no macros. `extensions-test/office/` holds real Office files that both sides test.
  Chat `attachments` (`ExtensionManifest.ChatAttachments`) use the same rules: `ExtensionChat` checks the files of the
  last user message with `attachmentError` and earlier ones, which have no `content`, with `sentAttachmentError`.
  `extensions-test/chat-attachments.json` holds the cases that both sides test.
  `ExtensionRegistry` refuses an `accept` type that `calm.extensions.file-types` does not allow, for forms and chats. `ExtensionRegistry` sets each `maxBytes` that
  the manifest leaves out, and refuses files that do not fit in `max-request-bytes` as base64. The audit entry gets
  only `files` (`field:type:size`). Never log or store a file's name or content
- The loader reads the manifest records from the text, not from the Vert.x `JsonObject`, which holds each decimal as
  a double. So a form `minimum`, `maximum` and `default` keep their digits, and the loader refuses a number that
  JavaScript would read as another number. The schema still validates the `JsonObject`
- `ExtensionForms.javaScriptString` writes a double as JavaScript does. Do not use `Double.toString` or Jackson's
  Schubfach port for this check: they keep at least two digits and write 4.9E-324 where JavaScript writes 5e-324.
  `extensions-test/javascript-numbers.json` holds the cases: `formRules.test.ts` checks them against JavaScript, and
  `TestExtensionFormsShould` against Hub
- `ExtensionFormResource` sets `Calm-Extension-Dispatch` on each reply: `not-sent`, `sent`, or `unknown` (a proxy
  502 or 504). The UI reads only the header to tell a Hub refusal from a backend reply, so keep it on every path
- `ExtensionSearch` (endpoint `ExtensionSearchResource`, a `GET`, so no read-only exemption) owns the search
  contract: it copies only known fields, READ-checks each namespace a result names (`namespace`, `hub.namespace`,
  `screen.context.namespace`) and drops `next` when it filtered out a whole page. Route scope alone does not show
  what the caller may see. It refuses a reply whose `next` makes the request for the next page longer than
  `MAX_REQUEST_LINE` (3584 bytes, under the HTTP server's 4096-byte request line), so the UI can always send a
  cursor back; it counts a byte that can be percent-encoded as three. Its route is also in `dedicatedRoutes()`
- A `200` `text/event-stream` reply streams through `ExtensionEventStream` (JAX-RS can skip the body of another 2xx), only to a caller that accepts it and to
  a dedicated endpoint that passes an `ExtensionEventStream.Policy` (the chat). With a policy, the backend must stream,
  and the policy filters the events and names the ones that end the stream. It writes each event again with only
  `event` and `data`, and ends the stream with an `error` event at a limit. Each open stream holds a slot of its pool
  (`max-concurrent-streams` for the proxy and MCP, `max-concurrent-chat-streams` for the chat), a per-user count
  (`max-concurrent-streams-per-user`, in each pool) and its backend connection until `close()`, and its writer holds a
  worker thread until `writeTo` returns. A count of 0 removes the user's entry, so the map holds only users with an
  open stream. In no-auth mode every caller is the `no-auth` principal, so all callers share one per-user count. Keep the heartbeat comment: a failed write is how Hub sees that the
  caller went away, and `close()` then cancels the backend call. The writer closes a stream that Hub passes on, and the end of the Vert.x
  exchange closes it too, because a failed response filter skips the writer. Vert.x does not call an end handler that is
  added after the exchange ended (the caller left while Hub waited for the backend), so `ExtensionProxyResource` then
  closes the stream at once. `ExtensionStreamWatchdog` (application scoped, started and stopped with Hub; a stop closes
  every open stream) calls `close()` `max-stream-seconds` after the stream opens, also when no writer runs. It sends no
  `error` event: only a running writer does. The call and its stream share one release-once callback for the slot and the user's count, and
  a stream that the backend opens after its call has failed (a timeout) closes at once. A write to the caller has no
  time limit (RESTEasy Classic writes block), so a caller that stops reading holds a worker thread until the
  connection fails, also after `close()`. JAX-RS does not call the writer for `HEAD`, so `ExtensionProxyResource`
  closes the stream itself. `ExtensionChat` checks the chat body, reads the
  shared document with the caller's read scope, and drops a citation that `ExtensionDestinations.link` refuses or that
  names a namespace the caller cannot read, a `suggestions` event over the limits of a chat entry's `suggestions`, and
  a `status` event that is not one line of 1 to 200 characters (`ExtensionChat.events`). It parses them strictly (no duplicate key, nothing after it), because Hub sends the data on
  as it came. Only a `chat` entry (`RouteContribution`) can have `opening`, `suggestions`, `opensConversation`, `companion` and
  `refreshCompanion`: the schema's `chatEntry` allows them, `routeContribution` does not. The loader needs a `companion` to
  be the route of a `designer-tab` of the same extension, and refuses `refreshCompanion` without a `companion`
  (`checkCompanion`). With `opensConversation`, `ExtensionChat.body` accepts an
  opening request: an empty `messages` list, only with a `context`
- A screen or chat entry with `menu: "caller"` shows in the UI menu only when the `menuRoute` reply lists it for the caller. `RouteContribution.menu`
  is a `Boolean` or `"caller"` (`menuByCaller()`). The loader needs `menuRoute` to name a `GET` `readOnly` route with no
  path parameters that is not a dedicated route, and needs `menuRoute` and a `"caller"` screen or chat entry together. The registry refuses `send-identity=false`
  with a `menuRoute`. Hub does not read the reply: it hides links only and is no access check
- A chat entry with `availability: "caller"` (`availableByCaller()`) shows anywhere in the UI only when the `menuRoute`
  reply lists it in `chats`. The loader needs a `menuRoute` for it, and a `menuRoute` accepts it in place of a
  `"caller"` menu entry. It hides the chat only: the route scope still controls access
- A route with `callerPermissions` gets the `perm` claim: the caller's `read`/`write`/`admin` on the path's
  `{namespace}`, from `CalmHubPermissionChecker` after the scope check (`ExtensionProxyService.callerPermissions`), so
  a global admin has all three. The loader needs `{namespace}` in its path. It shows what the caller can do; it never
  replaces the route scope check
- `ExtensionIdentitySigner` signs with the JDK, not a JWT library. `ExtensionAssertionRejectingMechanism`
  refuses a bearer token with `typ: calm-ext+jwt` in every auth mode, and sends the 401 challenge for it itself, so
  that an OIDC provider that is down cannot make it a 500
- Tests generate key pairs at run time (`ExtensionTestKeys`); `*.pem` is git-ignored. `FixtureBackend` is a
  loopback backend for proxy tests. A test that waits for `streamBroken()` or `brokenStreams()` must use
  `FixtureBackend.Stream.untilClosed`: a stream of a set size can end before Hub's close takes effect
- `calm-hub-extensions/` holds the extensions we own (`c4`, `ea-layers`): real services, each with its own notation.
  Each runs as a sidecar and copies its folder to the shared `calm.extensions.dir` volume (`deploy/docker-compose.yml`).
  `TestExtensionManifestLoaderShould` loads that folder, so a manifest or notation that Hub refuses fails the Java tests
- A manifest `logo` names image files next to `extension.json`. `ExtensionManifestLoader` reads each one with
  `assets/ImageAsset.read`, which checks the type from the bytes, the size and the pixel size, and refuses active or
  external SVG content. `ExtensionResource` serves the result at `{id}/logo/{light|dark}`. `ImageAsset` is shared with
  organisation branding: use it for every image that Hub serves, and do not add a remote image fetch. Give
  `ImageAsset.read` an `InputStream`, not the whole file, so that it stops reading at the size limit
- `ExtensionHubData` builds the body of a `hubData` route, with the scope of the caller: the document, detailed
  architectures in the same namespace only, conventions only where `permissions.canRead` allows, and the latest
  visible version of each pattern, standard and interface of the namespace and each parent that the caller can read
  (archived documents and versions left out with `ResourceMetadataStore`, `ResourceVersion.latestRelease`). The proxy
  replaces the caller's body with it before it signs, so `bdh` covers it. Keep the limits (`MAX_*`). The namespace
  lists also stop before the body passes `max-request-bytes` and name each cut list in `truncated`. A store failure
  (a `RuntimeException`) fails the call with `503`; only a checked not-found skips an item. Never turn a failed read
  into an empty list
  `ExtensionManifestLoader` lets a designer tab or a detail panel name a `hubData` route (`RESOURCE_VIEW_POINTS`); a
  screen and a landing card still need `GET` (`GET_ONLY_POINTS`). A `hubData` route needs `{namespace}`, and
  `{resourceType}/{resourceId}` only with `document`
- A chat route can have `hubData`, but not `document` (the context holds it). The proxy does not build its body:
  `ExtensionChat.body` calls `ExtensionHubData.add` for the namespace of the checked context and puts the result in
  `hubData`. The loader skips the path rules for a chat route, because the namespace comes from the context, which
  the chat endpoint READ-checks. A context can be a namespace alone (`{"namespace": ...}`); its audit entry names
  only the namespace
- `ExtensionDestinations` checks a link that Hub passes on to the UI (a search result, a chat citation) against
  `blocks.schema.json` `$defs/destination` or `$defs/link`, then the limits that the schema cannot express: 8 screen
  params and 12 table and wizard step keys (any name with a dot) counted apart, 2048 form-encoded characters to the screen route, no control character
  or lone surrogate, and an `href` whose host and port a browser accepts (an IDN host goes through `IDN.toASCII`).
  The schema and the UI count lengths in code points. It returns the namespaces that the caller must READ-check. calm-hub-ui
  `navigation/destinations.ts` has the same limits; change both together
- A `proposal` (#4048) is a CALM document that an extension returns in a form or wizard `2xx` reply, a chat `proposal`
  event or a `proposal` block. `ExtensionProposals` holds its shape (`blocks.schema.json` `$defs/proposal` has the same);
  `ExtensionFormService` and `ExtensionChat.events` drop one that does not match. The extension never writes:
  `ExtensionProposalResource` checks the document (`ArchitectureSchemaValidator`, against `core.json` of the release that
  `$schema` names, because Hub does not bundle the JSON Schema meta-schema that `calm.json` also names; it decides
  validity with `OutputFormat.Flag`, and lists errors only up to `MAX_LISTED_VALUES`, because the validator makes every
  error before it returns; both endpoints refuse a body over the extension's `max-response-bytes`) and saves it
  with the caller's grant through `MappingControllerService.createOrAddVersion`, with the title and description from the
  request (`Details`). A number with a name saves on the name; a number with no name saves through
  `MappingControllerService.addArchitectureVersion`, which applies the same version rules to the numeric id (#4107).
  It stages the audit entry before its own `canWrite` check. The save runs in `ProposalWrites.run`,
  so the version-document helpers write `metadata.calm.proposal` in the same write as the content, and any other
  version write clears it. Mongo cannot set `metadata` and a path below it in one update, so an upsert sets the
  proposal path to the proposal or to `null` in the same update as the content; a read takes `null` as absent. A
  proposal version must have a separator in it and at most 64 characters (`ExtensionProposals.isVersion`):
  `SNAPSHOT_VERSION_REGEX` backtracks for seconds on a long string of digits, and these checks run before the grant
  check. The test classpath has a fixture CALM 1.0 that accepts any document,
  so a `@QuarkusTest` mocks `ArchitectureSchemaValidator`
- `apply-proposals=snapshot` (#4108, `RegisteredExtension.appliesProposals`) lets `ExtensionProposalResource.apply`
  save a chat proposal with no review. The registry sends it to the UI in `ChatProvider.applyProposals` only for the
  chat provider and only when Hub is not read-only, and the endpoint checks that same `ChatProvider`. It saves over the
  base only when the base is a snapshot whose `calm.proposal` has this extension, `applied` and the conversation;
  any other write clears that. Otherwise it saves `nextSnapshot`, a snapshot whose release and snapshot do not exist,
  with `addArchitectureVersion(..., mustBeNew)`, so a write that took it first gives `409` and the endpoint chooses
  again. It never saves over a release or another snapshot. `undo=true` needs the base to be such a snapshot, and skips the schema check and
  `max-response-bytes`: `before` came from Hub, and a change can repair or shrink it. A refused write's plain-text
  body is wrapped as `{"error": ...}`, the field that the chat shows. The
  conversation id is no access check: the WRITE grant is, and a writer can save over any snapshot anyway. The reply
  holds `before`, the base document, for Undo. The WRITE grant also gives READ.
  Reply with a Jackson `ObjectNode` as a string: the REST layer writes a `JsonNode` inside a `Map` as a bean
- `send-identity=false` (`RegisteredExtension.sendsIdentity`) skips the assertion for an open service. The registry
  allows it only when every route is `GET` or `readOnly`, and no route has `callerPermissions`. An audited call to such an extension, such as a chat call or
  a `GET` that is not `readOnly`, then has no `jti` in its entry.
- Every authenticated chat call is audited as a `READ` (`ExtensionProxyService.chat`), even though its route is `readOnly`.
  A `401` from `@Authenticated` comes before the audit and sends nothing out, as for the proxy and forms. This differs
  from core CRUD, where `AuditRequestFilter` records a `401` as `DENIED`.
  `ExtensionChat.body` gives the validated context to the proxy before its read check, so the entry names the shared
  resource (`resourceType`, `resourceId`, namespace and version) and a refused one is `DENIED`. Never put message text
  in an entry. `AuditService` skips the store on a read-only Hub, so the log line is the only record there.
- Try it: see `local-dev/extensions/example-services/README.md`. `local-dev/demo-extensions/` holds a demo
  (release-tracker) that uses every UI extension point, to test the UI layout.
  Keep it out of `local-dev/extensions`: it has routes, so a Hub that loads it without its `backend-url` does
  not start

### Conventions
- Versioned tool settings at `/api/calm/namespaces/{ns}/conventions/{type}`, with a namespace default that child
  namespaces inherit (`ConventionService.resolveDefault`). See ADR 0019
- To add a convention type: put its JSON Schema in `src/main/resources/META-INF/calm-convention-types/` with the `$id`
  that the new `ConventionType` constant names, and add the constant. `ConventionSchemaValidator` fails start-up if the
  file is missing or its `$id` differs. Storage, REST, MCP and GitHub mode need no change
- GitHub mode reads `conventions/<type>/*.json`. `conventions/<type>/default.json` is the namespace default

### Read-Only Deployment Mode
- `calm.readonly=true` opens Nitrite with `readOnly(true)` and installs
  `ReadOnlyRequestFilter`, which rejects mutating verbs (POST/PUT/PATCH/DELETE)
  on every JAX-RS path with `405 Method Not Allowed`. It checks only the method, not the path. The extension
  proxy is the one exception: it enforces read-only mode itself. MCP is not JAX-RS, so its tools refuse writes themselves
- `build-readonly-image.sh` packages a static, pre-seeded read-only Docker image
  (Maven package + stage the released meta-schemas from `target/calm-schemas`, controls,
  standards, patterns and interfaces + build `Dockerfile.readonly-static`)

### Bundled CALM Meta-Schemas
- GitHub mode serves `/calm/schemas` from `META-INF/calm-schemas/` on the classpath (`ClasspathCoreSchemaStore`)
- The frontend stage runs `npm run calm-hub:copy-schemas` after `npm install`. It copies every
  `@finos/calm-schema` release that the root `package.json` pins into `target/calm-schemas`, which
  the build bundles. The build removes the previous copy first, and an enforcer check fails the
  build if the copy did not run
- `versions.txt` and each `files.txt` under `src/main/resources/META-INF/calm-schemas/` are
  hand-authored. When the root `package.json` adds a release, add it to them;
  `TestClasspathCoreSchemaResourcesShould` fails until you do
- In standalone mode, `POST /calm/schemas` refuses a value more than 100 levels deep with `400`
  (`NitriteCoreSchemaStore`), because NitriteDB saves the file with recursion

### Local-Dev Nitrite Seeding
- `nitrite/init-nitrite.sh` is the standard script for seeding a local Nitrite
  database for standalone development; `nitrite/seed-readonly.sh` seeds the
  read-only variant. `-u` sets the URL the script calls and, unless
  `CALM_HUB_BASE_URL` or `--base-url` is set, the name-based `$id` base. That
  base must equal the server's `calm.hub.base-url`. Resolve it after argument
  parsing (`resolve_calm_hub_base_url`); defaulting it at the top ignores `-u`
- The released meta-schemas come from `target/calm-schemas/release`, the npm copy that
  `./mvnw package` makes (`npm run calm-hub:copy-schemas` makes it without Maven). The
  seed data under `mongo/` (controls, standards, patterns, interfaces) is one directory per domain
  or namespace
- The name-based seed reads only the JSON files at the top of each `mongo/standards/<namespace>/`
  directory, and requires a hub `$id`. Each subdirectory of `mongo/standards/finos.calm/` holds copies
  of the decorator standards of one calm-schema release, with their calm.finos.org `$id`, so
  `create_standards` seeds them through the numeric API instead, `deployment/` first
- A version write (`POST .../architectures/{id}/versions/{version}`) takes
  `{name, description, architectureJson: "<document as a JSON string>"}`, not the CALM document
  itself. Patterns and flows take `patternJson` and `flowJson`. See `init-nitrite.sh`
- A Standard is a JSON document: a JSON Schema that extends CALM. Do not serve or
  style Markdown as a Standard
- The `sdlc-control-requirement` Standard stays in the `finos.sdlc-common-controls` namespace with
  its controls. `finos.calm` holds only the standards that calm-schema releases

### Integration Tests
- Located in `src/integration-test/java/`
- Use TestContainers (requires Docker)
- Run via Maven only: `../mvnw -P integration verify`
- Cannot run from IDE unless Docker configured

### API Documentation
- OpenAPI spec auto-generated by Quarkus
- Available at `/q/swagger-ui` in dev/secure mode
- Annotations: `@Operation`, `@APIResponse`, etc.

## Testing

### Coverage Requirements

**CRITICAL**: JaCoCo enforces **90% line coverage per class**. CI runs `mvn clean verify` which includes the JaCoCo coverage check. Any class below 90% will fail the build.

```bash
# Run the same check CI uses — always run this before pushing changes
../mvnw clean verify
```

**Exclusions** (from `pom.xml`): `**/*Builder.*`, `**/*CalmResourceErrorResponses.*`, `**/*Constants.*`, `**/*NamespaceStandardSummary.*`, `**/*ArchitectureRequest.*`, `**/config/**/*`, and `**/domain/**/*` are excluded from the coverage check.

If coverage drops below 90% for a class you've modified, add tests for uncovered error paths (catch blocks, edge cases) until the threshold is met. Check the JaCoCo report at `target/site/jacoco/` for details on uncovered lines.

### Unit Tests
```bash
../mvnw test                  # All unit tests
../mvnw test -Dtest=ClassName # Specific test class
```

### Integration Tests
```bash
../mvnw -P integration verify  # Requires Docker running
# Only the integration tests, without coverage data:
../mvnw -P integration verify -DskipUnitTests -Djacoco.skip=true -Dquarkus.jacoco.enabled=false
```

CI runs the unit tests and the integration tests as two parallel jobs in `build-calm-hub.yml`.
The integration tests write to the same JaCoCo data as the unit tests, through the JaCoCo agent and
the `quarkus-jacoco` extension. The integration job turns off both, so only the unit tests count for
the coverage check.

### Test Structure
- `src/test/java/` - Unit tests (fast, no containers)
- `src/integration-test/java/` - Integration tests (TestContainers)

### Test Conventions

All tests must follow these conventions. The Pattern and Architecture tests are the reference implementations — Controls and any new resource types must match them.

#### Class & Method Naming
- Test class: `Test<ClassName>Should` (e.g. `TestPatternResourceShould`, `TestMongoPatternStoreShould`)
- Test methods: `snake_case` descriptive names (e.g. `return_a_400_when_an_invalid_format_of_namespace_is_provided_on_get_patterns`)

#### Resource Tests (`@QuarkusTest` + `@InjectMock`)

**Mock field naming**: Prefix store mocks with `mock` — e.g. `mockPatternStore`, `mockControlStore`, not `patternStore` or `controlStore`.

```java
@InjectMock
PatternStore mockPatternStore;
```

**Parameterized tests for exception/status-code scenarios**: Use `@ParameterizedTest` + `@MethodSource` to consolidate multiple error-path tests into one:

```java
static Stream<Arguments> provideParametersForGetPatternVersionTests() {
    return Stream.of(
            Arguments.of("finos", new NamespaceNotFoundException(), 404),
            Arguments.of("finos", new PatternNotFoundException(), 404),
            Arguments.of("finos", null, 200)
    );
}

@ParameterizedTest
@MethodSource("provideParametersForGetPatternVersionTests")
void respond_correctly_to_get_pattern_versions_query(String namespace, Throwable exceptionToThrow, int expectedStatusCode) throws Exception {
    // ...
}
```

**Input validation tests**: Every endpoint with `@Pattern`-annotated path parameters must have corresponding 400-validation tests:
- Invalid domain format (e.g. `invalid_domain` with underscores) → 400 with `DOMAIN_NAME_MESSAGE`
- Invalid namespace format (e.g. `fin_os`) → 400 with `NAMESPACE_MESSAGE`
- Invalid version format (e.g. `1.0.invalid0`) → 400 with `VERSION_MESSAGE`

```java
@Test
void return_a_400_when_an_invalid_format_of_namespace_is_provided_on_get_patterns() {
    given()
            .when()
            .get("/calm/namespaces/fin_os/patterns")
            .then()
            .statusCode(400)
            .body(containsString(NAMESPACE_MESSAGE));
}
```

Import validation constants from `ResourceValidationConstants`:

```java
import static org.finos.calm.resources.ResourceValidationConstants.DOMAIN_MESSAGE;
import static org.finos.calm.resources.ResourceValidationConstants.VERSION_MESSAGE;
import static org.finos.calm.resources.ResourceValidationConstants.NAMESPACE_MESSAGE;
import static org.finos.calm.resources.ResourceValidationConstants.USERNAME_MESSAGE;
```

#### Mongo Store Tests (`@QuarkusTest` + `@InjectMock`)

**Inner interfaces for type-safe mocking** — never use `@SuppressWarnings("unchecked")`:

```java
private interface DocumentFindIterable extends FindIterable<Document> {
}

private interface DocumentMongoCollection extends MongoCollection<Document> {
}

@BeforeEach
void setup() {
    patternCollection = Mockito.mock(DocumentMongoCollection.class);
    // ...
}

private FindIterable<Document> mockFindIterable() {
    return Mockito.mock(DocumentFindIterable.class);
}
```

**Field naming**: Use short names without the `mongo` prefix:
- `counterStore` (not `mongoCounterStore`)
- `domainStore` (not `mongoDomainStore`)
- `namespaceStore` (not `mongoNamespaceStore`)

**Shared fixture helpers**: Extract common Document setup into reusable helpers:
- `setupInvalidPattern()` — mock find returning null for not-found scenarios
- `mockSetupPatternDocumentWithVersions()` — mock a full document with versions
- `setupPatternVersionDocument()` — build a Document fixture

#### Nitrite Store Tests (`@ExtendWith(MockitoExtension.class)`)

Nitrite tests use plain Mockito (not `@QuarkusTest`). Follow the same patterns as Mongo store tests where applicable.

**Constants**: Always use `private static final` (not `private final`):
```java
private static final String NAMESPACE = "finos";
private static final int PATTERN_ID = 42;
```

## Common Tasks

### Adding a New REST Endpoint
1. Create resource class in `resources/`
2. Implement service logic in `services/`
3. Add store methods if needed in `store/`
4. Write unit tests in `test/`
5. Add integration test in `integration-test/`
6. Document with OpenAPI annotations
7. Declare `@Produces(MediaType.APPLICATION_JSON)` on every method, and sanitize any
   user-derived value echoed into a response body or log with `STRICT_SANITIZATION_POLICY.sanitize(...)`
   (see [Preventing Cross-Site Scripting (XSS) in Responses](#preventing-cross-site-scripting-xss-in-responses))
8. **A new mutating endpoint gets audit-trail coverage automatically** — no action needed —
   as long as it follows the existing `{namespace|domain}/.../{id}[/versions/{version}]`
   path convention and, for server-generated IDs, returns `Response.created(...)` with a
   `Location` that embeds the new ID (see [Audit Logging](#audit-logging)). A one-line
   addition is only needed in `AuditRequestFilter`'s `RESOURCE_CLASS_TO_ENTITY_TYPE` map
   (and `LocationSegmentParser` if the new entity is server-ID-generated) when introducing
   a genuinely new resource *type*, not a new endpoint on an existing one.

## Audit Logging

Every mutating (POST/PUT/DELETE) request that completes with a 2xx or 401/403 status is
recorded to the `auditLogs` collection (and, if enabled, a structured log line under the
`org.finos.calm.audit` category) by `security/AuditRequestFilter.java`, a post-matching
`ContainerResponseFilter` — deliberately *not* `@PreMatching` like `ReadOnlyRequestFilter`,
since it needs `UriInfo.getPathParameters()` resolved after routing. See that class's
javadoc for the full entity-resolution design (path params → `Location`-header fallback →
staged `AuditContext` for the handful of body-derived endpoints). `store/AuditLogStore.java`
is append-only (no `update`/`delete`) and follows the standard Mongo/Nitrite dual-backend
pattern. Toggle independently with `calm.audit.store.enabled` / `calm.audit.log.enabled` /
`calm.audit.capture-source-ip` (all in `application.properties`). No REST API exposes the
trail in this iteration — read it via direct DB access or ops tooling.

A request gives one entry, except a decorator `PUT` that supersedes a reserved-type decorator
(`201`). It gives an `UPDATE` of the old id and a `CREATE` of the new id from `Location`.

GitHub storage mode (`calm.database.mode=github`) has no database, so it does not persist the
trail: `GitHubAuditLogStore.query()` always returns an empty list, and the structured log line
is the only record. `GitHubStartupInitializer` logs a warning about this at startup. Route the
`org.finos.calm.audit` category to a durable sink if you need the trail in GitHub mode.

### Adding a New Storage Backend
1. Create package: `org.finos.calm.store.mybackend`
2. Implement all store interfaces
3. Update all Producer classes to include new implementation (`Instance<>` + a `DatabaseMode` arm)
4. Add a producer test for the new mode
5. Document in README.md

### Working with MongoDB
1. Start dev MongoDB: `cd local-dev && docker-compose up`
2. Connection details in `application.properties`
3. Database name: `calm-hub` (default)

### Secure Mode Development
1. Generate certificates (see README.md)
2. Add an `/etc/hosts` entry mapping `calm-hub.finos.org` to localhost (the OIDC
   `auth-server-url` uses this hostname, not `localhost`)
3. Start Keycloak: `cd keycloak-dev && docker-compose up`
4. Login to Keycloak: https://calm-hub.finos.org:9443 (admin/password)
5. Switch to `calm-hub-realm`
6. Use `demo` user for testing
7. Run the app with the truststore flags from README.md (serves SSL on port 8443)

## Configuration Files

- `pom.xml` - Maven dependencies and build config
- `src/main/resources/application.properties` - Default (secure, rejects all requests) config
- `src/main/resources/application-no-auth.properties` - No-auth profile (local testing only, no IdP)
- `src/main/resources/application-secure.properties` - Secure (OIDC/Keycloak) profile config
- `src/main/resources/application-proxy-auth.properties` - Proxy-auth profile config (proxy-injected `Remote-User` header)

**Do not add a second `application.properties` under `src/test/resources`.** It can replace the
main file instead of merging with it. Put test settings in the `%test.` block of
`src/main/resources/application.properties`.

**When you add a `SchemaMigrationStep`, update `mongo/init-mongo.js` in the same change.**
That script seeds a fresh database directly in the current storage shape and pins
`LATEST_SCHEMA_VERSION`, so `SchemaMigrationRunner` skips every step on first startup.
Two consequences: the seed data must already be in the shape your new step produces, and
because step 0 is skipped along with the rest, the script creates the whole index
inventory itself — a duplicate of `MongoIndexInitializationStep` that has to be kept in
step. Miss the version bump and the seeded stack runs migrations it does not need; miss
the index list and duplicate-prevention silently disappears. See
[ADR 0001](decisions/0001-versioned-artefact-storage.md).

- `PERMISSIONS.md` - Per-namespace permission model reference
- `PERSONAL_NAMESPACES.md` - Personal namespaces (`calm.namespaces.personal.*`, `/api/calm/me/namespace`; ADR 0018)
- `decisions/` - Architecture Decision Records for calm-hub's own backend
  design (not the CALM ADR resource type). See `decisions/README.md` for
  the format; check each ADR's `Status` field before assuming it describes
  current behaviour rather than a proposed/pending design.

## Dependencies on Other Packages

```
calm-hub depends on:
  └── cli (via parent POM, but loosely coupled)
```

CALM Hub is largely independent - it's a standalone REST API server.

## Common Pitfalls

1. **TestContainers Errors**: Ensure Docker is running before integration tests
2. **Port Conflicts**: Check if port 8080 is free (or change `quarkus.http.port`)
3. **MongoDB Connection**: Start MongoDB before dev mode (unless using `-Pstandalone` for NitriteDB)
   - **IMPORTANT**: Use `-Pstandalone` (Maven profile), not `-Dquarkus.profile=standalone`. Dev mode
     does not apply a `quarkus.profile` set with `-D` on the Maven command line; the Maven profile injects
     `quarkus.profile=standalone` via the plugin's own `systemProperties` configuration. Other `-D`
     flags reach the app.
   - Standalone turns off all dev services, so it needs no Docker. To start the Grafana LGTM
     observability dev service, add `-Dquarkus.devservices.enabled=true` (needs Docker).
     OpenTelemetry stays off until you also set `CALM_OTEL_DISABLED=false`.
4. **Certificate Issues**: Use exact CN in URLs when using self-signed certs
5. **Profile Selection**: Remember to pass `-Dquarkus.profile=secure` for secure mode
6. **Reflected XSS in error bodies/logs**: Concatenating a raw `@PathParam`/`@QueryParam`/request
   field into a `Response` entity or log message triggers CodeQL `java/xss`. `@Pattern` validation
   is not a barrier — wrap the value in `STRICT_SANITIZATION_POLICY.sanitize(...)`. See
   [Preventing Cross-Site Scripting (XSS) in Responses](#preventing-cross-site-scripting-xss-in-responses).
7. **`-Pserver-only` does not build or refresh the bundled UI**: it skips the Node/npm frontend
   stage entirely (see [README.md](./README.md#skipping-the-frontend-build)). A fresh clone built
   with this profile ships no UI at all; never use it for a release, Docker image, or CI build
   that needs to serve the UI. It (and `-Dskip.npm`) also skips the meta-schema copy, so after
   `clean` the jar has no bundled meta-schemas and GitHub mode serves none.
8. **Maven runs `npm install` at the repository root**: the frontend-maven-plugin runs it in the
   `initialize` phase of every build goal. In a second worktree, do not link `node_modules` to
   another checkout before you run Maven, or the install changes that checkout's tree. Run
   `npm ci` in the worktree instead.
9. **An old UI after a rebuild**: `calm-hub-ui:prod` copies the new bundle with `rsync -a` and does
   not delete the old hashed files, and browsers cache `index.html`. Check a UI change in a new
   browser context, or add a query string such as `/?fresh=1`, and make sure that the page loads
   the newest file in `META-INF/resources/assets/`.
10. **CodeQL Java barriers**: `java/polynomial-redos` has no length-check barrier, so take the
    ambiguous regex off the tainted path. A regex check in an early return such as
    `if (x != null && !P.matcher(x).matches()) return 400;` does not guard the sink, because it is
    skipped when `x` is null. Put the check in the non-null branch and give the checked value to
    the sink. Before you push a CodeQL fix, run the same query locally with the CodeQL version CI
    uses (`--build-mode=none` takes about a minute here).

## Known Issues

### Java 24+ Thread-Local Access Warning
If using Java 24 or later, you may see thread-local access warnings during tests:
```
java.lang.IllegalAccessError: module java.base does not open java.lang to unnamed module
```

These warnings are harmless and don't affect test results. To suppress them, add JVM options:
```bash
../mvnw test -Dquarkus.args="--add-opens java.base/java.lang=ALL-UNNAMED"
```

**Recommended**: Use Java 21 LTS for development (as specified in pom.xml).

## Quarkus-Specific Tips

### Configuration
- Use `@ConfigProperty` to inject config values
- Profile-specific: `%profile.property.name=value`
- Environment overrides: `PROPERTY_NAME=value`

### CDI (Dependency Injection)
- Use `@Inject` for dependency injection
- Scopes: `@ApplicationScoped`, `@RequestScoped`
- Producers: `@Produces` for factory methods

### REST Endpoints
- `@Path` for routing
- `@GET`, `@POST`, `@PUT`, `@DELETE` for HTTP methods
- `@PathParam`, `@QueryParam` for parameters

## Useful Links

- [README.md](./README.md) - Detailed setup and deployment guide
- [Quarkus Docs](https://quarkus.io/guides/) - Framework documentation
- [Root README](../README.md) - Monorepo overview
- Swagger UI: http://localhost:8080/q/swagger-ui (when running)
