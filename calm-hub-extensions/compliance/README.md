# CALM-to-CCC mapping demo

From the monorepo root with Node 26:

```sh
npm ci
npm run demo --workspace calm-hub-extensions/compliance
npm run typecheck --workspace calm-hub-extensions/compliance
npm run lint --workspace calm-hub-extensions/compliance
npm test --workspace calm-hub-extensions/compliance -- --coverage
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

Run the mapping-only demo from the monorepo root:

```sh
npm run demo2 --workspace calm-hub-extensions/compliance
```

A control on the same element must use a URL accepted by the YAML rule.
The local requirement file for that URL must also declare the rule's FINOS CCC
requirement ID. Expect five compliant and two non-compliant results.

## Fixtures

| Fixture | Use |
| --- | --- |
| `fixtures/controls-req-framework/` | Demo control requirement schemas. Each declares its FINOS CCC requirement ID in `framework-mappings`. `url-mapping.json` maps their logical URLs to these files for offline tests. |
| `fixtures/mappings/finos-ccc-threat-control-objectives-v2026.11.json` | CCC threats and their control objectives for release 2026.11. Source: [FINOS CCC catalogs](https://ccc.finos.org/catalogs). |
| `fixtures/threat-model/stride-to-ccc.yaml` | STRIDE categories linked to CCC threats. |
| `fixtures/architecture/4017-compliance-example-applicability.architecture.json` | Databases that are inapplicable or missing a classification, for the not-applicable and undetermined cases. |

### Publish the demo schemas to a Hub

The schemas are not part of Hub's seed data. Publish them to a writable Hub with a script. Creating the
domain needs `global_admin`. The script skips controls that exist, so you can run it again.

```sh
CALM_HUB_TOKEN=<token> npm run publish-demo-controls --workspace calm-hub-extensions/compliance -- \
  --hub-url http://localhost:8080
```

It uses the domain `demo-common-cloud-controls` (change it with `--domain`). It also writes copies of the
architectures with Hub URLs to `sandbox/compliance-hub-ready/` in the repository root.

The **Threat model** section follows the mapping-only report. The local STRIDE decorator
assesses the **Record audit event** flow. A YAML fixture links each assessed threat and
affected element to a CCC rule. The report shows the CCC requirement and CALM requirement
URL for review.

| Threat | Finding |
| --- | --- |
| Audit records exposed in transit | The connection from the Customer API to the Audit API declares encryption in transit. Its inline configuration fails both TLS checks. |
| Audit records exposed in storage | The audit database needs an encryption-at-rest control declaration. |
