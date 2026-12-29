# @finos/calm-server

A standalone HTTP server for the Common Architecture Language Model (CALM) validation functionality.

The `calm-server` executable provides HTTP endpoints for CALM architecture validation.

## Features

- **Bundled CALM Schemas** - All CALM schemas (release and draft) are bundled with the executable
- **Health Check Endpoint** (`GET /health`) - Status endpoint for monitoring
- **Validation Endpoint** (`POST /calm/validate`) - Validate CALM architectures against bundled schemas, or against an optional pattern supplied in the request

## Usage

### Starting the Server

```bash
# Basic usage (uses bundled schemas by default)
calm-server

# With custom port
calm-server --port 8080

# With verbose logging
calm-server --port 3000 --verbose

# Or provide a custom schema directory
calm-server -s /path/to/calm/schemas --port 3000
```

### Command-Line Options

```
Usage: calm-server [options]

Options:
  -V, --version                   output the version number
  --port <port>                   Port to run the server on (default: "3000")
  --host <host>                   Host to bind the server to (default: "127.0.0.1")
  -s, --schema-directory <path>   Path to the directory containing the meta schemas
                                  (default: bundled schemas in dist/calm)
  -v, --verbose                   Enable verbose logging (default: false)
  -c, --calm-hub-url <url>        URL to CALMHub instance
  --rate-limit-window <ms>        Rate limit window in milliseconds (default: 900000 = 15 minutes)
  --rate-limit-max <requests>     Max requests per IP within the rate limit window (default: 100)
  --validation-timeout <ms>       Time limit for one validation request in milliseconds (default: 10000)
  --allowed-remote-hosts <hosts>  Comma-separated trusted remote hosts allowed for $ref resolution
                                  in user-supplied patterns (default: calm.finos.org).
                                  Also configurable via CALM_ALLOWED_REMOTE_HOSTS.
  --allowed-host-headers <names>  Comma-separated host names, without a scheme, a port or a wildcard,
                                  that clients use to reach this server, for example through a proxy.
                                  Case does not matter. The server always accepts localhost and IP
                                  addresses.
  -h, --help                      display help for command
```

### Security Considerations

- **Default Host is Localhost**: By default, the server binds to `127.0.0.1` for security
- **No Built-in Authentication**: This server has no authentication or authorization controls
- **Network Exposure**: When binding to non-localhost addresses, a security warning is logged. Only expose to the network in trusted environments
- **Host header**: a web page can use DNS rebinding to send requests to a server on your machine under the page's own host name. When the server is bound to a loopback address (the default), it answers a request with a `403` unless the `Host` header is `localhost`, an IP address or a name in `--allowed-host-headers`. Set that option when a proxy forwards the original host name. On other addresses, such as `0.0.0.0`, the server checks the header only when you set the option, and logs a warning when you do not
- **User-Supplied Pattern `$ref`s**: When a `pattern` is supplied in the `/calm/validate` request, the server compiles it. To prevent arbitrary local-file reads and SSRF, `$ref`s in the supplied pattern are restricted to **local fragment references** (e.g. `#/defs/node`) and **absolute `https(s)` URLs**. Absolute filesystem paths (`/etc/...`, `C:\...`), relative paths, and `file://` URLs are rejected with a `400`. Remote hosts are further restricted to the `--allowed-remote-hosts` allowlist (default `calm.finos.org`)
- **Time limit**: a pattern can hold a regular expression that takes hours. The server validates in worker threads and stops a request that takes longer than `--validation-timeout`, with a `503`. The limit starts when the server has received the request. It includes the time that the request waits for one of the two workers, so many slow requests at the same time can also give a `503` to other validation requests. Slow validation does not block `/health`
- **Memory limit**: each of the two workers can use about 512 MB of heap. A request that needs more gets a `500`. If you set `--max-old-space-size` for Node, that value replaces this limit
- **Other references in a request**: the server never reads a local file that a request references, for example in `config-url`, `requirement-url`, `detailed-architecture` or a `$ref` in the architecture. It reads only its schema directories, at start-up. Remote references follow the `--allowed-remote-hosts` allowlist
- **Architecture `$schema` (no pattern supplied)**: when no pattern is provided, the `$schema` field is resolved through the document loader to locate the schema, so it must be an **absolute `http(s)` URL**. Local filesystem paths (absolute or relative) and `file://` URLs are rejected with a `400` to prevent arbitrary local-file reads. (When a pattern **is** supplied, `$schema` is only matched against the pattern's `$id` and is not resolved).

## API Endpoints

### Health Check

Check if the server is running:

```bash
curl http://localhost:3000/health
```

Response:
```json
{
  "status": "OK"
}
```

### Validate Architecture

Validate a CALM architecture document:

```bash
curl -X POST http://localhost:3000/calm/validate \
  -H "Content-Type: application/json" \
  -d '{
    "architecture": "{\"$schema\":\"https://calm.finos.org/release/1.2/meta/calm.json\",\"nodes\":[]}"
  }'
```

### Validate Architecture against a Pattern

Validate a CALM architecture against a runtime-supplied pattern by including an optional `pattern` field in the same `/calm/validate` request:

```bash
curl -X POST http://localhost:3000/calm/validate \
  -H "Content-Type: application/json" \
  -d @calm-server/test_fixtures/validation_route/valid_instantiation_with_pattern.json
```

> **Request requirements** (otherwise the endpoint responds with `400`):
> - Both `architecture` and `pattern` are sent as **JSON-encoded strings** inside the request body, and each must parse to a JSON **object**.
> - The architecture's `$schema` field must **exactly match** the pattern's `$id` field. If they differ, the request is rejected before validation runs.
> - `$ref`s in the supplied pattern must be local fragment references (`#/...`) or absolute `http(s)` URLs to allowed hosts (see [Security Considerations](#security-considerations)).

Response (success):
```json
{
  "jsonSchemaValidationOutputs":[],
  "spectralSchemaValidationOutputs":[],
  "hasErrors":false,
  "hasWarnings":false
}
```

Response (validation errors):
```json
{
  "jsonSchemaValidationOutputs":[],
  "spectralSchemaValidationOutputs":[...],
  "hasErrors":true,
  "hasWarnings":false
}
```

Response when validation takes longer than `--validation-timeout` (`503`):
```json
{
  "error": "Validation did not finish within 10000 ms"
}
```

## Development

### Building

```bash
# From repository root
npm run build:calm-server

# Or from calm-server directory
cd calm-server
npm run build
```

### Testing

```bash
# From repository root
npm run test:calm-server

# Or from calm-server directory
cd calm-server
npm test

# With coverage
npm test -- --coverage
```

### Linting

```bash
# From calm-server directory
npm run lint
npm run lint-fix
```

## License

Apache-2.0

