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

Run the mapping-only demo from the monorepo root:

```sh
npm run demo2 --workspace calm-hub-extensions/compliance
```

A control on the same element must use a URL accepted by the YAML rule.
The local requirement file for that URL must also declare the rule's FINOS CCC
requirement ID. Expect five compliant and two non-compliant results.

The **Threat model** section follows the mapping-only report. The local STRIDE decorator
assesses the **Record audit event** flow. A YAML fixture links each assessed threat and
affected element to a CCC rule. The report shows the CCC requirement and CALM requirement
URL for review.

| Threat | Finding |
| --- | --- |
| Audit records exposed in transit | The connection from the Customer API to the Audit API declares encryption in transit. Its inline configuration fails both TLS checks. |
| Audit records exposed in storage | The audit database needs an encryption-at-rest control declaration. |
