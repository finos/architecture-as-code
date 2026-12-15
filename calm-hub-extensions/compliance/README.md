# CALM-to-CCC mapping demo

From the monorepo root with Node 26:

```sh
npm ci
npm run demo --workspace calm-hub-extensions/compliance
npm run typecheck --workspace calm-hub-extensions/compliance
npm test --workspace calm-hub-extensions/compliance
```

The report evaluates declared evidence against three bundled mapping rules. Expect
three compliant and four non-compliant results. Each row identifies the CALM
element and CCC requirement. Findings explain missing controls, unavailable
inline configuration, and failed checks.

Validate the sample and its local control references separately:

```sh
npm run build:cli
node cli/dist/index.js validate \
  -a calm-hub-extensions/compliance/fixtures/architecture/4017-compliance-example.architecture.json \
  -u calm-hub-extensions/compliance/fixtures/url-mapping.json
```
