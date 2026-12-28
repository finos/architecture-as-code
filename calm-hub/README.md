# Calm Hub

## Quick Start - No Coding, Just Product

You can run a version of CALM Hub locally using the published Docker images.
The provided `docker-compose` file exposes four profiles, one per published image variant:

| Profile           | Image                                  | Architectures   | Storage             |
| ----------------- | -------------------------------------- | --------------- | ------------------- |
| `jvm` *(default)* | `finos/calm-hub:latest`                | `amd64`/`arm64` | MongoDB sidecar     |
| `native`          | `finos/calm-hub:latest-native`         | `amd64`/`arm64` | MongoDB sidecar     |
| `readonly-static` | `finos/calm-hub:latest-read-only-static` | `amd64`/`arm64` | NitriteDB baked in (read-only) |
| `readonly-native` | `finos/calm-hub:latest-read-only-native` | `amd64`/`arm64` | NitriteDB baked in (read-only) |

The `latest` tags are the most recent release (see [CHANGELOG.md](CHANGELOG.md)). To use a fixed
release, replace `latest` with its version, for example `0.8.0-native`. To try unreleased changes,
replace `latest` with `main`.

```shell
cd deploy

# Default JVM image with MongoDB sidecar (uses .env COMPOSE_PROFILES=jvm)
docker compose up

# Or pick a specific variant
docker compose --profile native up
docker compose --profile readonly-static up
docker compose --profile readonly-native up
```

The `jvm` and `native` profiles seed MongoDB with the released CALM meta-schemas from
`calm-hub/target/calm-schemas/release`. Make it first, from the repository root:

```shell
npm ci && npm run calm-hub:copy-schemas
```

The `jvm` and `native` profiles also run the [extensions we own](../calm-hub-extensions/README.md) as sidecars, for the C4 and Layers lenses of the Diagram tab. Compose builds their images from source the first time.

A version of CALM Hub will be up and running on: [http://localhost:8080](http://localhost:8080)
The API documentation can be found at: [http://localhost:8080/q/swagger-ui/#/](http://localhost:8080/q/swagger-ui/#/)

> **Note:** The `jvm` and `native` profiles start CALM Hub with the `no-auth` Quarkus profile for local convenience. The default profile is **secure** (see [Auth Profiles](#auth-profiles) below) and rejects all requests with 401 unless you explicitly select an auth profile. The `readonly-static` and `readonly-native` profiles use the `standalone` Quarkus profile (NitriteDB baked into the image) and reject all mutating HTTP verbs with 405. They serve the `$id` of each name-based document under `https://hub.calm.finos.org`. To use a different base, set `CALM_HUB_BASE_URL`.

## Working with the project

There are three main locations for the Java code base:

- `src/main/java` - The location of the main code base
- `src/test/java` - The location of the test code for the project
- `src/integration-test/java` - The location of integration tests for the project

The integration tests are set up a little different, as once TestContainers is configured - Docker is required for all tests (even where TestContainers are not used).
Integration tests need to be run via Maven, with Docker up and running on your machine.

The main location for the UI is located in [/calm-hub-ui/src](/calm-hub-ui/src) directory, when creating a final build this is packaged by Maven.

```shell
#Run all tests including integration tests
mvn -P integration verify
```

## Running in Development Mode

Development mode is designed to provide a great developer experience from using modern tools and build systems.

### Skipping the frontend build

CalmHub will install and build the frontend every time you run it by default.
This takes a while and can be rather tedious for backend-only work.

The `server-only` Maven profile skips the whole frontend stage — Node/npm download,
the monorepo `npm install`, the CALM meta-schema copy, and the calm-hub-ui build:

```shell
../mvnw -Pserver-only package
```

The realistic day-to-day loop for backend work combines it with `standalone`
(NitriteDB, no external Mongo needed) — profiles compose comma-separated:

```shell
../mvnw quarkus:dev -Pstandalone,server-only
```

If you only want to skip the npm commands but still let Maven install/verify the Node
toolchain, use the narrower `-Dskip.npm` property instead:

```shell
../mvnw quarkus:dev -Dskip.npm
```

**Consequence of skipping the frontend build:** the built UI is copied into
`src/main/resources/META-INF/resources` by the npm script, and that directory is
gitignored — `mvn clean` does not remove it, since it lives under `src/`, not `target/`.
So on a fresh clone, `-Pserver-only` produces a jar/dev server with **no UI at all**
(404 at `/`); on a machine that has built before, it silently keeps serving whatever UI
was last built. Never use `-Pserver-only` for a release, Docker image, or CI build that
needs to ship the UI.

`-Pserver-only` and `-Dskip.npm` also skip the copy of the CALM meta-schemas from npm
into `target/calm-schemas`. After `mvn clean`, the jar has no bundled meta-schemas, and
GitHub storage mode serves none from `/calm/schemas`.

### Storage Modes

Calm Hub supports three different storage modes:

1. **MongoDB Mode (Default)**: Uses MongoDB for data persistence. This is the default mode and is suitable for production deployments.
2. **Standalone Mode**: Uses NitriteDB (an embedded NoSQL database) for data persistence. This mode is useful for development and testing without requiring an external MongoDB instance.
3. **GitHub Mode**: Read-only; namespaces map to cloned repositories. Versions are commit SHAs.

Resource IDs are strings on the wire. MongoDB and standalone modes parse `{id}` as a decimal number (a non-numeric value returns `400`); GitHub mode resolves the filename stem with optional `?path=` and `?variant=` query parameters. Existing numeric URLs stay valid, and no MongoDB migration is required. `id` fields in listing and search responses are strings in every mode. See [MCP & API Reference](../docs/docs/calm-hub/mcp-and-api.md#resource-ids-in-responses-breaking-change) for the full contract.

#### Selecting Storage Mode

The storage implementation is selected based on the active Quarkus profile:

- **Default profile** (no profile specified): Uses MongoDB implementation
- **Standalone profile**: Uses NitriteDB implementation

To run the application in standalone mode:

```shell
# Development mode with standalone storage (uses Maven -Pstandalone profile)
../mvnw quarkus:dev -Pstandalone

# Production mode with standalone storage
java -Dquarkus.profile=standalone -jar target/quarkus-app/quarkus-run.jar
```

> **Note:** In dev mode use `-Pstandalone` (the Maven profile), not `-Dquarkus.profile=standalone`.
> Dev mode does not apply a `quarkus.profile` set with `-D` on the Maven command line; the Maven
> profile `standalone` sets it through the plugin's own `systemProperties`, so it reaches the
> running app. Other `-D` flags reach the app as usual.
> The `standalone` Quarkus profile activates `calm.database.mode=standalone`, suppresses
> MongoDB health-checks and turns off all dev services, so standalone dev mode needs no Docker.
> To start the Grafana LGTM observability dev service, add `-Dquarkus.devservices.enabled=true`
> (needs Docker). OpenTelemetry stays off until you also set `CALM_OTEL_DISABLED=false`.
> For production (`java -jar …`) the JVM flag `-Dquarkus.profile=standalone` is passed directly
> to the process and works as expected.

#### Seeding a standalone instance

`nitrite/init-nitrite.sh` loads namespaces, schemas, and the name-based documents through the REST API.

```shell
bash nitrite/init-nitrite.sh -u http://localhost:18091
```

`-u` is the URL the script calls. Name-based document `$id` values use `CALM_HUB_BASE_URL` or `--base-url`. That value must equal the server's `calm.hub.base-url` (default `http://localhost:8080`). When you do not set it, the script uses the `-u` URL. The Hub returns HTTP 400 when a seed `$id` does not match `calm.hub.base-url`.

```shell
java -Dquarkus.profile=standalone -Dquarkus.http.port=18091 \
  -Dcalm.hub.base-url=http://localhost:18091 \
  -jar target/quarkus-app/quarkus-run.jar
bash nitrite/init-nitrite.sh -u http://localhost:18091
```

### Mongo Database Startup

In the `local-dev` directory, launch:

```
docker-compose up
```

This setups a Mongo Database that works with the application.
You might see a conflict if you have run using the deploy profile, you can `docker rm container-name` to fix this.

### Adding additional storage modes
To prevent ambiguous dependency injection using Quarkus, but enable runtime storage optionality, if you add a new set of store implementations, you must add them to the Producer classes.

* The store interfaces are located in the `org.finos.calm.store` package.
* The specific implementations are placed in their own specific package, e.g. `org.finos.calm.store.nitrite` and `org.finos.calm.store.mongo`.
* The producers are located in the `org.finos.calm.store.producer` package.

Using the AdrStoreProducer as an example, once you have added your new store implementation would `@Inject` it into an implementation specific property and add the selection criteria to the  `@Produces` annotated method.

```java
public class AdrStoreProducer {

    @Inject
    @ConfigProperty(name = "calm.database.mode", defaultValue = "mongo")
    String databaseMode;

    @Inject
    MongoAdrStore mongoAdrStore;

    @Inject
    NitriteAdrStore standaloneAdrStore;

    /**
     * Produces the appropriate AdrStore implementation based on the configured database mode.
     *
     * @return the AdrStore implementation
     */
    @Produces
    @ApplicationScoped
    public AdrStore produceAdrStore() {
        if ("standalone".equals(databaseMode)) {
            return standaloneAdrStore;
        } else {
            return mongoAdrStore;
        }
    }
}
```

### Server Side with Hot Reload

From the `calm-hub` directory

1. `../mvnw package`
2. `../mvnw quarkus:dev -Dquarkus.profile=no-auth`

> **Note:** The default profile is secure and rejects all requests with 401. Pass `-Dquarkus.profile=no-auth` for local development without an IdP, or `-Dquarkus.profile=secure` / `-Dquarkus.profile=proxy-auth` for authenticated modes.


### Auth Profiles

The default profile is **secure by default**: no authentication mechanism is wired, so all requests are rejected with 401. You must explicitly activate one of the following profiles:

| Profile | How to activate | When to use |
|---|---|---|
| `no-auth` | `-Dquarkus.profile=no-auth` | Local development and testing — **not for production** |
| `secure` | `-Dquarkus.profile=secure` | Production with JWT/OIDC (Keycloak or another IdP) |
| `proxy-auth` | `-Dquarkus.profile=proxy-auth` | Production behind an authenticating reverse proxy |

With a native image, set `QUARKUS_PROFILE` to `no-auth`, `secure` or `oidc`. Native images do not read `JAVA_OPTS`. If you already run a native image with a profile, read the [upgrade notes](../docs/docs/calm-hub/developer-guide.md#upgrade-and-rollback-notes) first.

#### no-auth profile

For local development and testing where you do not want to configure an IdP:

```bash
# MongoDB backend
../mvnw quarkus:dev -Dquarkus.profile=no-auth

# Standalone (NitriteDB) backend — no-auth is implicit, just use -Pstandalone
../mvnw quarkus:dev -Pstandalone
```

> **Warning:** The `no-auth` profile disables all authentication. Never use it in a production or shared environment.

With authentication off (`no-auth`, `standalone` and the read-only images), CalmHub refuses a request with a 403 unless its
`Host` header is `localhost`, an IP address or the host of `calm.hub.base-url`. This stops a web page that uses DNS
rebinding to reach CalmHub on your machine or network. If clients use another name, for example a container name, add it to
`calm.hub.allowed-hosts` (`CALM_HUB_ALLOWED_HOSTS`). Use names without a scheme, a port or a wildcard, separated by commas.

- When CalmHub listens only on localhost, as dev mode does by default, Quarkus also has its own check. It runs first and
  returns a 400 for every name except `localhost`, `127.0.0.1` and `[::1]`. To accept others, also list them in
  `quarkus.http.host-validation.allowed-hosts`, together with `localhost`.
- If CalmHub takes the host name from forwarded headers (`quarkus.http.proxy.enable-forwarded-host` or
  `quarkus.http.proxy.allow-forwarded`), also set `quarkus.http.proxy.trusted-proxies`. Without it, any caller can choose the
  host name that CalmHub checks.

There are two authenticated profiles, `secure` and `proxy-auth`.
Using either will enable entitlements driven by the database.

The two modes are slightly different:
- `secure`: Enables JWT-based authentication using Quarkus' OAuth 2 libraries.
  - User identities will be extracted from the provided JWT which will be validated against the Authorization Server's Json Web Key Set (JWKS.)
- `proxy-auth`: Assumes CalmHub will be deployed behind an additional proxy component, such as `nginx` or `apache`, that performs OAuth 2 (or other) authentication for you.
  - User identity is expected to be passed via a header; by default this is `Remote-User`.

#### Proxy profile

To launch CalmHub with the proxy auth mode enabled:

```bash
../mvnw quarkus:dev -Dquarkus.profile=proxy-auth
```

**Important notes**:
- It is strongly recommended that the sidecar runs in the same pod or container as CalmHub, and that **CalmHub should only be accessible via this proxy.**

- This is because if users can directly call CalmHub, they can simply set the header to trivially impersonate any identity.

#### Secure profile

The secure profile requires an Identity Provider (IdP) to authenticate users. 
The IdP will most likely be managed by your organisation in an enterprise environment, or by your Cloud Service Provider if you're deploying on public cloud.

CalmHub checks the certificate of the IdP. If Java does not trust it, for example because a private CA signed it, set a named truststore.
Until CalmHub trusts the certificate, it cannot check tokens, so every request that needs one fails.

```properties
quarkus.tls.idp.trust-store.pem.certs=/path/to/ca.pem
quarkus.oidc.tls.tls-configuration-name=idp
```

In a container, mount the file and use its path in the container.
The sign-in of the VS Code extension (`oidc` profile) does not use this truststore. For it, also add the CA to the default truststore of Java.

> **Warning:** Do not set `quarkus.oidc.tls.verification=none`. Anyone who can answer for the IdP can then sign in as any user.

However, for local testing and development purposes, CalmHub includes a simple pre-configured IdP, Keycloak, that you can spin up locally to simulate a real IdP.

The following sections describe how to start Keycloak, and how to configure CalmHub to use it correctly.

#### Launch keycloak

From the `keycloak-dev` directory in `calm-hub`

Create self-signed X.509 certificate for Keycloak:

```shell
  mkdir ./certs &&
  openssl req -x509 -newkey rsa:2048 \
    -keyout ./certs/key.pem \
    -out ./certs/cert.pem -days 90 -nodes \
    -subj "/C=GB/ST=England/L=Manchester/O=finos/OU=Technology/CN=calm-hub.finos.org"
```

Launch KeyCloak:
```shell
export KC_BOOTSTRAP_ADMIN_PASSWORD=<set me>
docker-compose up
```
- Open KeyCloak UI: https://localhost:9443, login with admin user.
- Switch realm from `master` to `calm-hub-realm`.
- You can find a `demo` user with a temporary credentials under `calm-hub-realm` realm.
- During local development, you can use the `demo` user to authenticate with `keycloak-dev` when integrating calm-ui using the `authorization code flow`.

#### Server Side with secure profile

From the `calm-hub` directory
1. Create a server-side certificate
    ```shell
    openssl req -x509 -newkey rsa:2048 \
      -keyout ./src/main/resources/key.pem \
      -out ./src/main/resources/cert.pem -days 90 -nodes \
      -subj "/C=GB/ST=England/L=Manchester/O=finos/OU=Technology/CN=calm-hub.finos.org"
    ```
2. `../mvnw package`
3. Add `127.0.0.1 calm-hub.finos.org` to `/etc/hosts`. CalmHub connects to Keycloak with this name, so the certificate must have it too.
4. Start CalmHub, and trust the certificate that you made for Keycloak:
    ```shell
    ../mvnw quarkus:dev -Dquarkus.profile=secure \
      -Dquarkus.tls.keycloak.trust-store.pem.certs=keycloak-dev/certs/cert.pem \
      -Dquarkus.oidc.tls.tls-configuration-name=keycloak
    ```
5. Some browsers may block `.well-known` endpoints that use self-signed certificates (e.g., https://calm-hub.finos.org:9443/realms/calm-hub-realm/.well-known/openid-configuration). Ensure these endpoints are accessible in your browser before accessing `calm-hub-ui`.
6. Open Calm UI at the URL matching your self-signed certificate’s CN: https://calm-hub.finos.org:8443 or https://localhost:8443.

### Personal namespaces

Each user can create one private namespace, `users.<name>`, for scratch work. The feature is off
by default, and stays off when auth is off, when Hub is read-only, and in GitHub mode.

```bash
../mvnw quarkus:dev -Dquarkus.profile=proxy-auth -Dcalm.namespaces.personal.enabled=true
```

See [PERSONAL_NAMESPACES.md](PERSONAL_NAMESPACES.md) for the API, the grants and the naming rules.

### UI branding and navigation

The `calm.ui.branding.*` and `calm.ui.navigation.*` properties set the organisation name, logo and colour of
the UI, its menu layout, the sections it shows and its start page. CALM Hub reads the logo files at start up and does
not start if a value is not valid.

```bash
../mvnw quarkus:dev -Pstandalone "-Dcalm.ui.branding.organisation-name=Northstar Financial" \
  -Dcalm.ui.branding.colour=#0f766e -Dcalm.ui.navigation.layout=sidebar
```

See [UI Customization](https://calm.finos.org/calm-hub/#ui-customization) for every property and the logo rules.

### UI with hot reload (from src/main/webapp)

The first time, you may need to run `npm install`.

1. `npm start`

The UI is now ready for hot reloading and development across the stack.

### Running CalmHub MCP (Model Context Protocol)

CalmHub embeds an [MCP](https://modelcontextprotocol.io/) server that exposes the
same architecture/decorator/control/namespace data as the REST API to MCP-capable
AI clients (e.g. Claude, VS Code Copilot connectors). It uses the
[Quarkiverse MCP Server](https://docs.quarkiverse.io/quarkus-mcp-server/dev/index.html)
extension and is backed by the same store implementations selected via
`calm.database.mode`, so it works with both MongoDB and standalone (Nitrite) modes.

#### Tools exposed

The tool implementations live in
[`src/main/java/org/finos/calm/mcp/tools`](src/main/java/org/finos/calm/mcp/tools):

- **ArchitectureTools** — list, create and read architectures (and their versions) for a namespace.
- **ControlTools** — list and read control requirements; create control requirements and control configurations within a domain.
- **DecoratorTools** — full CRUD over decorators.
- **DomainTools** — list and create control domains.
- **NamespaceTools** — list and create namespaces.
- **SearchTools** — global cross-resource search with capped, grouped results.

#### Endpoint

When the application is running, the MCP server is available over Streamable HTTP at:

```
http://localhost:8080/mcp
```

In dev mode (`../mvnw quarkus:dev`) every JSON-RPC message is logged to the
console (`%dev.quarkus.mcp.server.traffic-logging=true` in
`application.properties`), and the Quarkus Dev UI ships a built-in MCP tester
at [http://localhost:8080/q/dev-ui](http://localhost:8080/q/dev-ui).

#### Enabling / disabling

MCP is an **experimental feature** and is disabled by default. `calm.mcp.enabled` gates **tool invocations** — when `false`, every `@Tool` method returns a disabled error to the MCP client. The `/mcp` HTTP endpoint itself remains reachable regardless of this flag; network-level controls or authentication are needed to restrict endpoint access.

```properties
calm.mcp.enabled=false
```

Enable it from the command line or environment:

```shell
../mvnw quarkus:dev -Dcalm.mcp.enabled=true
# or
export CALM_MCP_ENABLED=true
```

#### Exposing your local MCP via ngrok

To let a remote MCP client (e.g. the Claude desktop / web app) talk to your
local CalmHub:

1. Start CalmHub locally with MCP enabled:

   ```shell
   ../mvnw quarkus:dev -Dquarkus.profile=no-auth -Dcalm.mcp.enabled=true
   ```

2. Create `ngrok-policy.yml` with the address ranges of your MCP client. ngrok
   then refuses all other callers (see
   [Restrict IPs](https://ngrok.com/docs/traffic-policy/actions/restrict-ips/)):

   ```yaml
   on_http_request:
     - actions:
         - type: restrict-ips
           config:
             enforce: true
             allow:
               - 203.0.113.0/24
   ```

3. In another terminal, expose port `8080` with [ngrok](https://ngrok.com/). Do
   not open the tunnel without the policy. CalmHub refuses the ngrok host name, so
   `--host-header=rewrite` makes ngrok send `localhost`:

   ```shell
   ngrok http 8080 --host-header=rewrite --traffic-policy-file ngrok-policy.yml
   ```

4. Copy the `https://...ngrok-free.app` (or your reserved domain) URL ngrok
   prints, and create a connector in your MCP client pointing at:

   ```
   https://<your-ngrok-host>/mcp
   ```

The ngrok URL changes each session unless you use a reserved domain.

> **⚠ Security note** — the tunnel publishes all of CalmHub, including the REST API.
> With the `no-auth` or `standalone` profile, CalmHub runs **without
> authentication**, and each caller that the policy allows has full access. A hosted
> MCP client can share its address ranges with other customers, so do not expose
> private data in this way. Stop the tunnel when you are done.
> `calm.mcp.enabled=false` turns off only the MCP tools, not the REST API.

With the default profile, each MCP tool call is refused, because no caller can sign
in. With an authenticated profile, tools that read or write documents check the
caller's [permission](PERMISSIONS.md) for the namespace or control domain.

### Building for Deployment

#### Packaging and Running as a jar (from `calm-hub` directory)

1. `../mvnw -P integration clean package`
2. `$ java -jar target/quarkus-app/quarkus-run.jar`

#### Building a Docker Image

1. `docker buildx build --platform linux/amd64,linux/arm64 -f src/main/docker/Dockerfile.jvm -t calm-hub --push .`

#### Automated Docker Builds with GitHub Actions

The repository includes a GitHub Action workflow that builds and pushes multi-architecture Docker images to Docker Hub through manual triggering.

To set up automated Docker builds:

1. Add the following secrets to your GitHub repository:

   - `DOCKER_USERNAME`: Your Docker Hub username
   - `DOCKER_PASSWORD`: Your Docker Hub password or access token

2. Trigger the workflow manually from the GitHub Actions tab by selecting the "Docker Publish Calm Hub" workflow.

3. You can specify a custom tag for the Docker image when triggering the workflow, or use the default "latest" tag.

#### How to Specify a Custom Tag

To specify a custom tag when triggering the workflow:

1. Go to the GitHub repository in your browser
2. Click on the "Actions" tab
3. Select "Docker Publish Calm Hub" from the workflows list on the left
4. Click the "Run workflow" button
5. A dropdown will appear with an input field for "Image tag"
6. Enter your desired tag (e.g., "v1.0.0", "stable", etc.)
7. Click the green "Run workflow" button to start the build

The Docker image will be built and pushed to Docker Hub as `username/calm-hub:your-custom-tag`.

#### Experimental - Multistage Docker Build

1. `docker buildx build --platform linux/amd64,linux/arm64 -f src/main/docker/Dockerfile.multistage -t calm-hub .`

Known limitations, doesn't run integration tests.

### Versioned CALM documents API

CALM Hub exposes namespace-scoped Markdown documents at
`/api/calm/namespaces/{namespace}/documents/{documentType}`. Supported types are
`knowledge` and `sad`. Use `GET` to list documents, `POST` to create version `1.0.0`, and
`GET`/`POST` on `/{id}/versions` and `/{id}/versions/{version}` to list, read,
and create immutable versions. Request Markdown must start with a YAML mapping
frontmatter block delimited by complete `---` lines.
