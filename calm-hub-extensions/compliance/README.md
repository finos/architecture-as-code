# CALM Hub Compliance

Run the mapper from the repository root with Node 26:

```sh
npm run --silent offline-report --workspace calm-hub-extensions/compliance -- record-audit-event-applicability.decorator.json
npm run lint --workspace calm-hub-extensions/compliance
npm test --workspace calm-hub-extensions/compliance -- --coverage
```

The offline runner prints indented report JSON and needs no Hub or AI. It accepts the name of a
fixture assessment and, optionally, an absolute path to a different rule-set JSON file.
The [report schema](schemas/compliance-report.schema.json) defines format version 1.

The mapper matches existing assessment classifications by exact `scheme` and `value` pairs.
The rule set selects CCC objectives and requirements. The mapper checks element scope, type, and
metadata before looking for a declared control. A threat can match more than one requirement.

To draft candidate mappings for review, download
[`controls.yaml`](https://github.com/finos/common-cloud-controls/blob/56a388a18a6f2fdf13d933a0f9eddb16c8c9ccac/catalogs/core/core/controls.yaml)
from the pinned release commit and pass its absolute path:

```sh
npm run --silent draft-rule-set --workspace calm-hub-extensions/compliance -- "$PWD/sandbox/controls.yaml"
```

The draft lists the candidates from STRIDE and the pinned catalog. The reviewer selects the
requirements and records why they skipped others. The rule-set validator warns about requirements
left unreviewed in each selected objective.

## Fixtures

| Fixture | Use |
| --- | --- |
| `fixtures/controls-req-framework/` | The demo requirement schemas for offline tests and Hub setup. They declare `CCC.Core.CN01.AR01`, `CCC.Core.CN02.AR01`, and `CCC.Core.CN04.AR01`. The set leaves rate limiting (`CCC.Core.CN15.AR01`) uncovered. |
| `fixtures/mappings/finos-ccc-threat-control-objectives-v2026.11.json` | Candidate CCC threat-to-objective links from the FINOS CCC `v2026.11` catalog releases. |
| `fixtures/threat-model/stride-to-ccc.yaml` | STRIDE categories linked to CCC threats. |
| `fixtures/ccc-rules/0.1.0.rule-set.json` | The reviewed rule set. The requirement index in the same folder lists requirement IDs from the pinned catalog. |
| `fixtures/ccc-rules/4017-ccc-alternative-mapping-rules.yaml` | Reference for the original declaration-only rules. The mapper uses the reviewed rule set. |
| `fixtures/legacy/4017-ccc-mapping-rules.yaml` | Archived inline configuration checks. No code uses this file. |
| `fixtures/architecture/4017-compliance-example-applicability.architecture.json` | Record Audit Event 1.1.0, with controls and applicability metadata for the cases below. |
| `fixtures/reports/` | Sample mapper reports, one per threat decorator: `record-audit-event-applicability.report.json` and `submit-payment.report.json`. |
| `fixtures/follow-up/` | The rate-limiting schema and control for a later rerun. |

The candidate mapping comes from `threats.yaml` and `controls.yaml` in Core and eleven service catalogs
at their `v2026.11` tags in FINOS Common Cloud Controls. The MVP pins Core to `core/core/v2026.11`
at commit `56a388a18a6f2fdf13d933a0f9eddb16c8c9ccac`. Rule set `0.1.0` records the reviewed selections. [Core release](https://github.com/finos/common-cloud-controls/releases/tag/core/core/v2026.11) ·
[Catalog release tags](https://github.com/finos/common-cloud-controls/tags)

### Start the local demo Hub

#### 1. Prepare the worktree

Start Docker and activate JDK 21 and the Node version pinned in `.nvmrc`. From the repository root:

```sh
nvm use
node --version
java -version
docker compose version
npm ci
```

If the pinned Node version is missing, run `nvm install` first. Skip `npm ci` if this worktree
already has its dependencies installed.

#### 2. Start Hub and the sidecar in Terminal 1

From the repository root:

```sh
npm run setup-demo-hub --workspace calm-hub-extensions/compliance
```

Wait for `Demo Hub ready` and leave the terminal running. The script builds the Hub UI and starts
the sidecar as a local Node process. Docker runs MongoDB. The script briefly starts Hub in
`no-auth` to set up the demo admin, then restarts it in `proxy-auth` and loads the demo users,
architectures, and STRIDE assessments.

The script keeps Hub running at `http://127.0.0.1:8080`. Set `COMPLIANCE_HUB_PORT` to use another
port and `COMPLIANCE_SIDECAR_PORT` for the sidecar port (8095 by default).
The script publishes the demo requirement schemas to `demo-common-cloud-controls` and loads
architectures with versioned Hub URLs for these schemas. The source fixtures use logical URLs
that `fixtures/url-mapping.json` resolves for offline use. After you edit a requirement fixture, run
`setup-demo-hub` again to publish it as a new version.
The script publishes the reviewed rule set as `compliance-reviewer`. It exports the manifest,
configures Hub to sign sidecar requests, and reserves the report and finding types for
`compliance-service`. To start with no saved reports, prefix the setup command with
`COMPLIANCE_HUB_DATABASE=calmComplianceDemoFresh` or use another new database name.
Logs and rewritten fixtures are in `sandbox/compliance-demo-hub/`.

#### 3. Start the browser proxy in Terminal 2

From the repository root:

```sh
npm run demo-browser-proxy --workspace calm-hub-extensions/compliance
```

Open the URL printed by the proxy, normally `http://127.0.0.1:8081`. The proxy listens on
loopback and supplies `Remote-User: compliance-writer` for the local demo. If you set
`COMPLIANCE_HUB_PORT` in Terminal 1, set it to the same value in Terminal 2. Use
`COMPLIANCE_BROWSER_PORT` to change the port you open in the browser.

#### 4. Run and check the demo

1. Open **Submit Payment** in the `compliance-demo` namespace and select version **1.0.0**.
2. In the designer, open **Details & extensions → Compliance**. Open **Run compliance analysis**
   and select **Run analysis**, then select **Send** to confirm the version.
3. Check that the report lists six assessed threats and the **Outcome** column shows **Unmapped**
   for the token replay threat.
4. Refresh the diagram and open **Threat findings** in the legend to see the amber findings.
   Run the analysis again and confirm the findings do not duplicate.
5. Run the analysis for **Record Audit Event 1.1.0**. Look for **Control declared** in the
   **Outcome** column and the note that the analysis does not check configuration values.

If Hub fails to start, check `sandbox/compliance-demo-hub/proxy-auth.log`. If the run form is
missing, check that you opened the proxy URL and selected an exact architecture version. If the
form confirms the save but the report is missing, reload and open **Compliance** on the same version.

#### Read the Compliance tab through the Hub API

Use the architecture ID printed by the setup. Send `Remote-User: compliance-writer` for write
access, `compliance-reader` for read access, or `compliance-denied` to check a denied request.

```sh
curl -H 'Remote-User: compliance-writer' \
  http://127.0.0.1:8080/api/calm/extensions/compliance/api/tab/compliance-demo/architectures/1/1.0.0
```

### Sidecar settings

From the repository root, run:

```sh
docker build -f calm-hub-extensions/compliance/Dockerfile -t finos/calm-hub-compliance .
```

The final `.` uses the repository root as the Docker build context. This command only builds the
image. To run the local demo, use `setup-demo-hub` above.

| Setting | Purpose |
| --- | --- |
| `CALM_HUB_URL` | Hub URL for requests and public keys. Defaults to `http://localhost:8080`. |
| `CALM_HUB_ISSUER` | Assertion issuer, matching Hub's `calm.hub.base-url`. Defaults to `CALM_HUB_URL`. |
| `CALM_COMPLIANCE_EXPORT_DIR` | Directory where the sidecar copies `compliance/extension.json` for Hub to read. |
| `CALM_COMPLIANCE_DOMAINS` | Comma-separated control domains. Defaults to `demo-common-cloud-controls`. |
| `CALM_COMPLIANCE_REVIEWER` | Hub principal reserved for `compliance-rule-set`. |
| `CALM_COMPLIANCE_REMOTE_USER` | Service principal for local `proxy-auth`. |
| `CALM_COMPLIANCE_BEARER_TOKEN` | Service credential for a Hub that uses bearer tokens. Set one of the two credential settings. |

The service principal needs write access to the demo namespace and read access to the configured
domains. See the [Hub extension settings](../../docs/docs/calm-hub/index.md#extensions) for
manifest installation and signing.

The sidecar validates the CALM decorator envelope and the STRIDE fields it uses with a
[local schema](schemas/stride-assessment.schema.json). It checks the assessment's flow and
element IDs against the architecture version. The fixture's STRIDE standard URL currently
returns HTTP 404.

### Expected outcomes for the mapper fixtures

Record Audit Event 1.1.0 contains information-disclosure threats. That classification selects both
encryption requirements. The table shows the outcome for the requirement whose scope matches the
element. The other requirement is **Not applicable**.

| Version and threat | Affected element | Expected outcome |
| --- | --- | --- |
| Record Audit Event 1.1.0, in transit | `customer-api-to-audit-api` | **Declared** on the relationship. |
| Same | `audit-api-to-audit-db` | **Reuse existing**. The TLS control on the `audit-api` node is outside the required relationship scope. |
| Same | `customer-api-to-customer-db` | **Undetermined**. `metadata.traffic-type` is missing. |
| Same | `audit-api-to-scratch-db` | **Undetermined**. `metadata.port-exposed` is missing. |
| Same | `audit-api-to-reporting-db` | **Not applicable**. `metadata.port-exposed` is `false`. |
| Record Audit Event 1.1.0, in storage | `customer-db` | **Declared** on the database. |
| Same | `audit-db` | **Reuse existing**. The declared URL is unrecognized, and Hub has a matching schema. |
| Same | `scratch-db` | **Undetermined**. `metadata.data-classification` is missing, even though another database has a matching control. |
| Same | `reporting-db` | **Not applicable**. The classification is `public`. |
| Record Audit Event 1.1.0, `scratch-data-retained` | `scratch-db` | **Undetermined** for storage encryption. `metadata.data-classification` is missing. |
| Submit Payment 1.0.0 and 1.1.0, `t-token-replay` | `mobile-app-to-api-gateway` and `api-gateway` | **Unmapped**. The rule set has no match for `STRIDE / spoofing`. |
| Submit Payment 1.1.0, `t-submit-flood` | `api-gateway` | **Define new** for `CCC.Core.CN15.AR01`. Baseline setup leaves that requirement unpublished. |

For the rate-limiting follow-up, publish `fixtures/follow-up/rate-limiting.requirement.json` to
`demo-common-cloud-controls`. Attach `fixtures/follow-up/rate-limiting.control.json` as `rate-limiting`
on `api-gateway` in a new copy of Submit Payment 1.1.0. Replace the logical requirement URL with the
versioned Hub URL and link the same assessment to the new version. The same threat, element and
requirement should become **Declared** with the same rule set. The demo setup only loads the baseline.

The writer can run analysis. The reader can open the fixture versions and read saved reports.
The denied user has no demo namespace access.

### Browse fixture architectures with no-auth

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
opens without a `Remote-User` header. Use the `proxy-auth` setup above to run compliance analysis.

This Hub has no Compliance extension. Hub shows an extension only when `calm.extensions.dir`
holds its manifest and Hub can reach its sidecar. These commands set neither, so **Details** shows
no **Compliance** tab. To add it, see [Run the sidecar by hand](#run-the-sidecar-by-hand).

### Run the sidecar by hand

Use this to run Hub in `no-auth` with the Compliance extension, with no `proxy-auth` and no browser proxy.
Run 
```sh
npm run setup-demo-hub --workspace calm-hub-extensions/compliance
``` 

one time first. Wait for
`Demo Hub ready`, then press **Ctrl+C**. The script builds the sidecar, loads the demo data, and writes
the signing keys that these steps use. Skip this if you already ran it. Make sure that no other Hub or
sidecar is running before you start, because these steps use ports 8080 and 8095.

From the repository root, start the sidecar in Terminal 1:

```sh
HOST=127.0.0.1 PORT=8095 CALM_HUB_URL=http://127.0.0.1:8080 CALM_COMPLIANCE_REMOTE_USER=compliance-service CALM_COMPLIANCE_REVIEWER=compliance-reviewer CALM_COMPLIANCE_EXPORT_DIR="$PWD/sandbox/compliance-demo-hub/extensions" node calm-hub-extensions/compliance/dist/sidecar.js
```

The sidecar copies its manifest to `CALM_COMPLIANCE_EXPORT_DIR/compliance/extension.json` and prints
`Compliance service listening`. If `dist/sidecar.js` is missing, run
`npm run build --workspace calm-hub-extensions/compliance`.

Start Hub in Terminal 2, from the repository root. Build it first with the `no-auth` command above.

```sh
D="$PWD/sandbox/compliance-demo-hub"
java -Dquarkus.profile=no-auth \
  -Dquarkus.http.host=127.0.0.1 \
  -Dquarkus.http.port=8080 \
  -Dquarkus.mongodb.database=calmComplianceDemo \
  -Dcalm.hub.base-url=http://127.0.0.1:8080 \
  -Dcalm.extensions.dir="$D/extensions" \
  -Dcalm.extensions.compliance.backend-url=http://127.0.0.1:8095 \
  -Dcalm.extensions.identity.private-key-location="$D/hub-private.pem" \
  -Dcalm.extensions.identity.public-key-locations="$D/hub-public.pem" \
  -Dcalm.extensions.allow-without-auth=true \
  -jar calm-hub/target/quarkus-app/quarkus-run.jar
```

The Hub log shows `Enabled extensions: [compliance, ...]`. Open
`http://127.0.0.1:8080` and select **Record Audit Event 1.1.0** in the `compliance-demo` namespace.
Select **Compliance** in **Details**.

`allow-without-auth` is only for local development, because every caller is a global admin. This
set-up does not reserve the report and finding decorator types, as `setup-demo-hub` does.

For curl checks of permissions or writer identity, press **Ctrl+C** to stop this Hub and rerun
`npm run setup-demo-hub --workspace calm-hub-extensions/compliance` to start Hub in `proxy-auth`.

### Stop the demo Hub

1. Press **Ctrl+C** in both terminals to stop the browser proxy, Hub, and the sidecar.
2. From the repository root, stop MongoDB:

   ```sh
   docker compose -f calm-hub/local-dev/docker-compose.yml stop mongodb
   ```

The stop command preserves the demo database for the next run.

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
domain needs `global_admin`. You can run it again. It leaves a control unchanged when Hub already holds the fixture. If you edited a
fixture, it publishes a new minor version of that control, and the architectures link that version.

```sh
CALM_HUB_TOKEN=<token> npm run publish-demo-controls --workspace calm-hub-extensions/compliance -- \
  --hub-url http://localhost:8080
```

It uses the domain `demo-common-cloud-controls` (change it with `--domain`). It also writes copies of the
architectures with Hub URLs to `sandbox/compliance-hub-ready/` in the repository root.
