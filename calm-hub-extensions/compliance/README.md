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
| `fixtures/controls-req-framework/` | The demo requirement schemas for offline tests and Hub setup. They declare `CCC.Core.CN01.AR01`, `CCC.Core.CN02.AR01`, and `CCC.Core.CN04.AR01`. The set leaves rate limiting (`CCC.Core.CN15.AR01`) uncovered. |
| `fixtures/mappings/finos-ccc-threat-control-objectives-v2026.11.json` | Candidate CCC threat-to-objective links from the FINOS CCC `v2026.11` catalog releases. |
| `fixtures/threat-model/stride-to-ccc.yaml` | STRIDE categories linked to CCC threats. |
| `fixtures/ccc-rules/4017-ccc-alternative-mapping-rules.yaml` | Three declaration-only rules that provide the starting point for the reviewed MVP rule set. |
| `fixtures/legacy/4017-ccc-mapping-rules.yaml` | Inline configuration checks used by the legacy demo reports. |
| `fixtures/architecture/4017-compliance-example-applicability.architecture.json` | Databases that are inapplicable or missing a classification, for the not-applicable and undetermined cases. |

The candidate mapping comes from `threats.yaml` and `controls.yaml` in Core and eleven service catalogs
at their `v2026.11` tags in FINOS Common Cloud Controls. The MVP pins Core to `core/core/v2026.11`
at commit `56a388a965f66df1319b544ee8630308ddc450c5`. Phase 1 reviews the links and selects the
requirements for rule set `0.1.0`. [Core release](https://github.com/finos/common-cloud-controls/releases/tag/core/core/v2026.11) ·
[Catalog release tags](https://github.com/finos/common-cloud-controls/tags)

### Start the local demo Hub

To start the local MongoDB-backed demo Hub and load the controls, architectures and assessments,
run from the repository root with Docker, Java 21 and the repository's Node version:

```sh
npm run setup-demo-hub --workspace calm-hub-extensions/compliance
```

The script keeps Hub running at `http://127.0.0.1:8080`. Set `COMPLIANCE_HUB_PORT` to use another
port. Send `Remote-User: compliance-writer` for write access. Use `compliance-reader` for
read access or `compliance-denied` to check a denied request.
The script publishes the demo requirement schemas to `demo-common-cloud-controls` and loads
architectures with versioned Hub URLs for these schemas. The source fixtures use logical URLs
that `fixtures/url-mapping.json` resolves for offline use.
Logs and rewritten fixtures are in `sandbox/compliance-demo-hub/`.

### Browse the demo in Chrome with no-auth

Run the setup script first to load the demo fixtures and build the browser assets. When it prints
`Demo Hub ready`, press **Ctrl+C** to stop Hub. Leave MongoDB running. From the repository root:

```sh
./mvnw -pl calm-hub -am -Pserver-only package \
  -DskipTests -Dquarkus.profile=no-auth

java -Dquarkus.profile=no-auth \
  -Dquarkus.http.host=127.0.0.1 \
  -Dquarkus.http.port=8080 \
  -Dquarkus.mongodb.database=calmComplianceDemo \
  -jar calm-hub/target/quarkus-app/quarkus-run.jar
```

Open `http://127.0.0.1:8080` in Chrome. This Hub uses the same seeded demo database and
opens without a `Remote-User` header.

For curl checks of permissions or writer identity, press **Ctrl+C** to stop this Hub and rerun
`npm run setup-demo-hub --workspace calm-hub-extensions/compliance` to start Hub in `proxy-auth`.

### Stop the demo Hub

1. Press **Ctrl+C** in the terminal running `setup-demo-hub` to stop Hub.
2. From the repository root, stop MongoDB:

   ```sh
   docker compose -f calm-hub/local-dev/docker-compose.yml stop mongodb
   ```

The stop command preserves the `calmComplianceDemo` database for the next run.

#### Delete the demo database

After stopping Hub, run these commands from the repository root to delete the demo database and
stop MongoDB. The setup script recreates the database and reloads the fixtures on the next run.

```sh
docker compose -f calm-hub/local-dev/docker-compose.yml up -d mongodb
docker compose -f calm-hub/local-dev/docker-compose.yml exec -T mongodb \
  mongosh --quiet calmComplianceDemo --eval 'db.dropDatabase()'
docker compose -f calm-hub/local-dev/docker-compose.yml stop mongodb
```

### Publish the demo schemas to an existing Hub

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
