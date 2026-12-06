# Developing the CALM DOCS

The [CALM documentation](https://calm.finos.org/) is presented using [Docusaurus](https://docusaurus.io/).  Content is generated from Markdown files within the `docs` directory, starting with `index.md`.

## Running locally

From within the project folder (which contains this developer guide), run these commands to give you a locally-running Docusaurus server:
```bash
npm install
npm run serve -- --build
```
For options such as changing the ports, see the [Docusaurus docs](https://docusaurus.io/docs/cli).

Whilst the server is running, if you run `npm run build` then it'll pick up any changes you've made to the source Markdown files.  You can then simply refresh the browser to view.


## Committing changes

See the main [contributing guide](../README.md#contributing) for details on commit standards, etc.


## Dependency vulnerability scanning

[OSV Scanner](https://google.github.io/osv-scanner/) runs on every pull request and on `main` (`.github/workflows/osv-scanner.yml`). To run the same scan locally, install `osv-scanner` and `jq`, and run this from the repository root:

```bash
OSV_SCANNER=osv-scanner bash scripts/osv-scan.sh /tmp/osv-results.json
bash scripts/osv-threshold.sh /tmp/osv-results.json 5
```

The first command scans the root npm lockfile and the Maven projects. The second applies the CVSS threshold of the check.

Suppressions go in `osv-scanner.toml`, with a justification. See `SECURITY.md`.

## Files for AI agents

`npm run build` uses [`docusaurus-plugin-llms`](https://github.com/rachfop/docusaurus-plugin-llms) to write these files into `build/`:

| File | Contents |
|---|---|
| `llms.txt` | An index of the docs pages, in the [llmstxt.org](https://llmstxt.org) format |
| `llms-full.txt` | All the docs pages in one file |
| `<page>.md` | A Markdown copy of each Markdown page in `docs/` and `src/pages/`, at the page URL with `.md` added |

The plugin runs only on a production build, not on `npm run start`. React pages (`.js`) get no Markdown copy. A `<CalmDiagram>` embed is not in the Markdown copy, so put a link to the architecture JSON next to it. In a link to an `index.md` page, use the file path (`./intermediate/index.md`), not the folder (`./intermediate/`), so that the link also works in the Markdown copy. The plugin removes number prefixes such as `01-` from the file names, so a page with `id: 01-setup` gets its copy at `setup.md`.

`.github/workflows/s3-docs-sync.yml` uploads these files again with the correct `Content-Type`.

Each page also tells agents where `llms.txt` is:

- `src/theme/Layout` puts a hidden link to `/llms.txt` at the top of every HTML page. It is not shown, and screen readers and the keyboard skip it.
- After `docusaurus build`, `npm run build` runs `scripts/add-llms-directive.mjs`, which puts a line that links `llms.txt` at the top of each Markdown copy that `llms.txt` lists. A plain `docusaurus build` does not do this. If `baseUrl` changes from `/`, pass it to the script as a second argument.

## Search Configuration

The documentation uses [Algolia DocSearch](https://docsearch.algolia.com/) for full-text search.

To configure search locally or for production:
1. Apply for DocSearch at https://docsearch.algolia.com/apply
2. Once approved, Algolia will provide an `appId` and `apiKey`
3. Update `docusaurus.config.js` with these credentials
4. The crawler configuration is managed by Algolia, but runs weekly to index the content
