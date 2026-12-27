# @finos/calm-server

The `calm-server` executable provides a standalone HTTP server implementation of CALM validation functionality.

## Architecture

The calm-server provides:

- **Bundled CALM Schemas** - All CALM schemas (release and draft) are bundled during build
- **Health Check Endpoint** (`/health`) - Status endpoint for monitoring
- **Validation Endpoint** (`/calm/validate`) - POST endpoint for validating a CALM architecture. By default it resolves the architecture's `$schema` against the bundled schemas; if the request body also includes an optional `pattern`, the architecture is validated against that runtime-supplied pattern instead. When a pattern is supplied it must include a `$id` field that matches the architecture's `$schema` field
- **Rate Limiting** - Protects against abuse with 100 requests per 15 minutes per IP

## Project Structure

```
calm-server/
├── src/
│   ├── index.ts                    # Entry point, CLI argument parsing
│   ├── document-loader-config.ts   # Document loader options (no reads of referenced local files)
│   ├── server/
│   │   ├── server.ts               # Express server startup
│   │   ├── validation-pool.ts      # Runs validation in worker threads, with a time limit
│   │   ├── validation-worker.ts    # The worker side of the pool
│   │   ├── request-validator.ts    # Checks and validates a /calm/validate body (runs in a worker)
│   │   └── routes/
│   │       ├── routes.ts           # Router setup
│   │       ├── health-route.ts     # Health check endpoint
│   │       └── validation-route.ts # /calm/validate endpoint: rate limit, then the pool
│   ├── index.spec.ts               # Builds the bundle and starts it: time limit, start-up errors
│   └── *.spec.ts                   # Unit tests
├── dist/                           # (generated) build output
│   ├── index.js                    # Compiled executable
│   └── calm/                       # Bundled CALM schemas
│       ├── release/                # Released schema versions
│       └── draft/                  # Draft schema versions
├── package.json
├── tsconfig.json
├── tsconfig.build.json
├── tsup.config.ts                  # Build configuration
├── vitest.config.ts                # Test configuration
└── eslint.config.mjs               # Linting configuration
```

## Building & Running

### Build the package
```bash
npm run build:calm-server
```

This builds the TypeScript code and copies the CALM meta schemas into `dist/calm/`. Released versions come from the `@finos/calm-schema` npm packages that the root `package.json` pins (copied by `scripts/copy-calm-schemas.mjs`).

### Run the server locally
```bash
# Using bundled schemas (default)
./calm-server/dist/index.js --port 3000 --verbose

# Or with custom schemas
./calm-server/dist/index.js -s path/to/schemas --port 3000 --verbose

# Or using npm
npm run build:calm-server
node calm-server/dist/index.js --port 3000
```

### Global installation (for development)
```bash
npm run link:calm-server

# Use bundled schemas (default)
calm-server --port 3000

# Or provide custom schemas
calm-server -s /path/to/schemas --port 3000
```

## Command-Line Options

```
Usage: calm-server [options]

CALM Server - A server implementation for the Common Architecture Language Model

Options:
  -V, --version                   output the version number
  --port <port>                   Port to run the server on (default: "3000")
  --host <host>                   Host to bind the server to (default: "127.0.0.1")
  -s, --schema-directory <path>   Path to the directory containing the meta schemas to use.
                                  (default: bundled schemas in dist/calm)
  -v, --verbose                   Enable verbose logging (default: false)
  -c, --calm-hub-url <url>        URL to CALMHub instance
  --rate-limit-window <ms>        Rate limit window in milliseconds (default: 900000 = 15 minutes)
  --rate-limit-max <requests>     Max requests per IP within the rate limit window (default: 100)
  --validation-timeout <ms>       Time limit for one validation request in milliseconds (default: 10000)
  --allowed-remote-hosts <hosts>  Commma-separated trusted remote hosts allowed for $ref resolution
                                  in user-supplied patterns (default: calm.finos.org).
                                  Also configurable via CALM_ALLOWED_REMOTE_HOSTS.
  --allowed-host-headers <names>  Comma-separated host names, without a scheme, a port or a wildcard,
                                  that clients use to reach this server, for example through a proxy.
                                  Case does not matter. The server always accepts localhost and IP
                                  addresses.
  -h, --help                      display help for command
```

### Security Notes

- **Default Host**: The server binds to `127.0.0.1` (localhost) by default
- **No Authentication**: The server has **NO authentication or authorization controls**
- **Network Exposure Warning**: If you bind to a non-localhost host (e.g., `0.0.0.0`, `::`, public IP), a warning will be logged. Only do this in trusted network environments
- **Host header (DNS rebinding)**: `server.ts` refuses a request with a `403` unless its `Host` is `localhost`, an IP address or a name in `--allowed-host-headers`. Keep this check before the body parser and all routes. It is on when the server is bound to a loopback address or when the option is set. Do not confuse the option with `--allowed-remote-hosts`, which limits `$ref` downloads
- **User-Supplied Pattern `$ref`s** (pattern supplied to `/calm/validate`): `$ref`s in the supplied pattern are restricted to local fragment references (e.g. `#/defs/node`) and absolute `https(s)` URLs. Absolute filesystem paths (`/etc/...`, `C:\...`), relative paths, and `file://` URLs are rejected with a `400` to prevent arbitrary local-file reads. Remote hosts are governed by the `--allowed-remote-hosts` allowlist (`--allowed-remote-hosts` / `CALM_ALLOWED_REMOTE_HOSTS`, default `calm.finos.org`), mirroring the CLI's construct in `shared`'s `DirectUrlDocumentLoader`
- **Time limit**: a request can hold a regular expression or another check that takes hours, and it would block the event loop. Do all work on the content of a request in `RequestValidator`, which runs in a worker thread, not in the route. `ValidationPool` stops the worker at `--validation-timeout` or at its heap limit. Send only strings to the worker: Node cannot copy every parsed body, and that error can stop the server. `dist/index.js` is also the worker file: `src/index.ts` checks `isMainThread`
- **Other references in a request** (`config-url`, `requirement-url`, `detailed-architecture`, `required-pattern`, a pattern's `$schema`, a `$ref` in the architecture, which Spectral resolves through the same loader): the server builds its document loader with `readReferencedFiles: false` (`src/document-loader-config.ts`), so the file system loader reads only the schema directories at start-up and never a local file that a request references
- **Architecture `$schema` (no pattern supplied)**: when no pattern is provided, the `$schema` field is resolved through the document loader to locate the schema, so it must be an absolute `http(s)` URL. Local filesystem paths (absolute or relative) and `file://` URLs are rejected with a `400` to prevent arbitrary local-file reads. When a pattern **is** supplied, `$schema` is only matched against the pattern's `$id` and is not resolved

## Testing

### Run tests
```bash
npm run test:calm-server
```

### Test the health endpoint
```bash
# Start the server (uses bundled schemas)
node calm-server/dist/index.js &
SERVER_PID=$!

# Test health
curl http://localhost:3000/health

# Clean up
kill $SERVER_PID
```

### Test the validation endpoint
```bash
# With a CALM architecture JSON
curl -X POST http://localhost:3000/calm/validate \
  -H "Content-Type: application/json" \
  -d '{"architecture": "{\"$schema\": \"https://...\"...}"}'
```

### Test the validation endpoint with pattern
```bash
# With a CALM architecture and pattern JSON (pattern is optional on /calm/validate)
# The architecture's $schema must match the pattern's $id
curl -X POST http://localhost:3000/calm/validate \
  -H "Content-Type: application/json" \
  -d '{
    "architecture": "{\"$schema\": \"https://example.com/schema\", \"nodes\": []}",
    "pattern": "{\"$id\": \"https://example.com/schema\", \"type\": \"object\"}"
  }'
```

## Dependencies

- `@finos/calm-shared` - Shared utilities, validation logic, schema handling
- `express` - HTTP server framework
- `express-rate-limit` - Rate limiting middleware
- `commander` - CLI argument parsing

## Development Notes

### Copying from CLI

The calm-server implementation mirrors the server functionality from the CLI package (`cli/src/server/`):

- `src/server/server.ts` - Express server setup
- `src/server/routes/routes.ts` - Route configuration
- `src/server/routes/health-route.ts` - Health check
- `src/server/routes/validation-route.ts` - Architecture validation

Both implementations share the same core logic for validation and schema handling through the `@finos/calm-shared` package.

### Build Configuration

The tsup configuration:
- Bundles shared packages (`@finos/calm-shared`, `@finos/calm-models`, `@finos/calm-widgets`)
- Adds Node.js shebang via banner for executable
- Outputs CommonJS format with tree-shaking enabled
- Marks external `node_modules` as external (not bundled)

### Releases

The **CALM Server - Automated Release** workflow releases with semantic-release. `release.config.mjs`
lists the scopes that release the server: `calm-server` and the packages that the build bundles. The
rules and the changelog format are shared with the CLI, in `scripts/release-notes.mjs`.

## Linking for Development

After building, you can link the executable globally:

```bash
npm run link:calm-server
calm-server --help
```

This allows testing the executable without needing to build or reference the dist directory.

## License

Apache-2.0
