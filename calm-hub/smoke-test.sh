#!/bin/bash
# Docker smoke test for calm-hub images.
#
# Usage: smoke-test.sh [BASE_URL] [MODE] [TIMEOUT]
#   BASE_URL  - base URL of the running container (default: http://localhost:8080)
#   MODE      - 'readonly', 'readwrite' or 'oidc' (default: readwrite)
#   TIMEOUT   - seconds to wait for readiness (default: 120)
#
# API surface tested
# ──────────────────
# Numeric-ID storage endpoints live under /api/calm/... (NamespaceResource,
# ArchitectureResource, PatternResource, etc.)
#
# User-facing name-based endpoints live under /calm/... (MappingControllerResource):
#   POST /calm/namespaces/{ns}/{type}/{name}/versions/{version}
#   GET  /calm/namespaces/{ns}/{type}/{name}/versions
#   GET  /calm/namespaces/{ns}/{type}/{name}/versions/{version}
#   GET  /calm/namespaces/{ns}/{type}
#   PUT  /calm  → 403 when allow.put.operations=false (default)
#
# Readonly and readwrite modes (authentication is off):
#   GET    /api/calm/namespaces  with an unknown Host         -> 403  (HostHeaderFilter)
#   GET    /api/calm/user-access/current                     -> 200 + body contains "permission":"admin","namespace":"GLOBAL"
#
# Readonly mode assertions (curated hosted-hub dataset):
#   GET    /api/calm/namespaces  with Host hub.calm.finos.org -> 200  (the hosted Hub takes the image of each release)
#   GET    /api/calm/namespaces                              -> 200  (reads work)
#   GET    /api/calm/namespaces                              body contains "finos.calm","finos.traderx","workshop","finos.fluxnova"
#   GET    /api/calm/namespaces/finos.calm/standards         -> 200 + body contains "name"
#   GET    /api/calm/namespaces/finos.calm/interfaces        -> 200 + body contains "name"
#   GET    /api/calm/domains/counts                          -> 200 + body contains "controlCount","finos-ai-governance"
#   GET    /api/calm/domains/finos-ai-governance/controls    -> 200 + body contains "id":"1","AIR-OP-004
#   GET    /api/calm/namespaces/workshop/patterns            -> 200 + body contains "Conference Signup Pattern"
#   GET    /api/calm/namespaces/workshop/architectures       -> 200 + body contains "name","description"
#   GET    /api/calm/namespaces/finos.traderx/architectures  -> 200 + body contains "name"
#   GET    /api/calm/namespaces/finos.fluxnova/architectures -> 200 + body contains all six "FluxNova: *" names
#   GET    /calm/namespaces/finos.fluxnova/architectures/fluxnova-platform/versions/1.0.0 -> 200 (slug mapping) + body contains "$id":"https://hub.calm.finos.org/..."
#   GET    /api/calm/domains/finos-sdlc-common-controls/controls -> 200 + body contains "sdlc-prev-001-code-review"
#   GET    /calm/namespaces/finos.sdlc-common-controls/standards/sdlc-control-requirement/versions/1.0.0 -> 200 + body contains "$id":"https://hub.calm.finos.org/..."
#   GET    /calm/schemas                                    -> 200 + body contains "release/1.3"
#   GET    /calm/schemas/release%2F1.3/meta/calm.json       -> 200 + body contains "$id":"https://calm.finos.org/release/1.3/meta/calm.json"
#   Conference Signup Pattern: versions list contains "1.0.0" and "2.0.0" (uses jq)
#   GET    /calm/search?q=conference                        -> 200 + body contains "architectures","Conference Signup Pattern"
#   POST   /api/calm/namespaces                             -> 405  (blocked by ReadOnlyRequestFilter)
#   PUT    /api/calm/namespaces/smoke                       -> 405
#   DELETE /api/calm/namespaces/smoke                       -> 405
#   POST   /calm                                            -> 405  (user-facing API also blocked)
#   PUT    /calm                                            -> 405
#
# Readwrite mode assertions:
#   GET    /api/calm/namespaces                                          -> 200
#   POST   /api/calm/namespaces                                          -> 201  (create namespace)
#   GET    /api/calm/namespaces                                          -> 200
#   POST   /calm/namespaces/smoke-test/architectures/smoke-arch/versions/1.0.0  -> 201
#   GET    /calm/namespaces/smoke-test/architectures                     -> 200
#   GET    /calm/namespaces/smoke-test/architectures                     body contains "name"
#   GET    /calm/namespaces/smoke-test/architectures/smoke-arch/versions -> 200
#   GET    /calm/namespaces/smoke-test/architectures/smoke-arch/versions/1.0.0  -> 200
#   GET    /calm/namespaces/smoke-test/architectures/smoke-arch/versions/1.0.0  body contains "$id"
#   POST   /api/calm/namespaces/smoke-test/decorators                   -> 201
#   GET    /api/calm/namespaces/smoke-test/decorators/values             body contains "uniqueId":"smoke-decorator"
#   POST   /api/calm/namespaces/smoke-test/documents/knowledge          -> 201
#   GET    /api/calm/namespaces/smoke-test/documents/knowledge/{id}/versions/1.0.0  body contains "documentMarkdown"
#   GET    /calm/search?q=smoke                                          -> 200 + body contains "architectures"
#   PUT    /calm                                                         -> 403  (allow.put.operations=false)
#
# Oidc mode assertions (start the container with the oidc profile and CALM_OIDC_CLIENT_ID=calm-hub). They show that
# the settings of the profile apply. No login server is needed, so no request signs in:
#   GET    /api/calm/auth/config                            -> 200 + body contains "enabled":true,"clientId":"calm-hub"
#
# Readiness polling uses /q/swagger-ui rather than /q/health/ready because the
# MongoDB health check is disabled in standalone profile, causing /q/health/ready
# to return 404.  The /q/swagger-ui endpoint becomes available as soon as Quarkus
# has finished starting, which is the signal we need.  This matches the idiom
# used in seed-readonly.sh.

set -euo pipefail

BASE_URL="${1:-http://localhost:8080}"
MODE="${2:-readwrite}"
TIMEOUT="${3:-120}"

# ── Readiness poll ────────────────────────────────────────────────────────────
echo "[smoke] Waiting for ${BASE_URL} to become ready (timeout: ${TIMEOUT}s)..."
elapsed=0
interval=3
until curl -sf "${BASE_URL}/q/swagger-ui" > /dev/null 2>&1; do
    sleep "${interval}"
    elapsed=$((elapsed + interval))
    if [[ "${elapsed}" -ge "${TIMEOUT}" ]]; then
        echo "[smoke] ERROR: Timed out waiting for ${BASE_URL} after ${TIMEOUT}s." >&2
        exit 1
    fi
    echo "[smoke]   still waiting... ${elapsed}s / ${TIMEOUT}s"
done
echo "[smoke] Ready."

# ── Assertion helper ──────────────────────────────────────────────────────────
# assert METHOD PATH EXPECTED_CODE [extra curl args...]
assert() {
    local method="$1" path="$2" expected="$3"
    shift 3
    local actual
    actual=$(curl -s -o /dev/null -w '%{http_code}' -X "${method}" "${BASE_URL}${path}" "$@")
    if [[ "${actual}" == "${expected}" ]]; then
        echo "[smoke] OK   ${method} ${path} -> ${actual}"
    else
        echo "[smoke] FAIL ${method} ${path} -> ${actual} (expected ${expected})" >&2
        exit 1
    fi
}

# assert_body_contains METHOD PATH SUBSTRING
# Fetches the response body and fails unless it contains SUBSTRING.  This guards
# against the native-image serialization regression where summary endpoints
# returned HTTP 200 but with empty objects (e.g. {"values":[{}]}) because DTOs
# returned via raw Response were not registered for reflection.
assert_body_contains() {
    local method="$1" path="$2" needle="$3"
    local body
    body=$(curl -s -X "${method}" "${BASE_URL}${path}")
    if [[ "${body}" == *"${needle}"* ]]; then
        echo "[smoke] OK   ${method} ${path} body contains '${needle}'"
    else
        echo "[smoke] FAIL ${method} ${path} body missing '${needle}' -> ${body}" >&2
        exit 1
    fi
}

# assert_body_contains_all METHOD PATH NEEDLE...
# Single-fetch variant of assert + assert_body_contains: requests PATH once
# (status and body in the same round-trip), asserts HTTP 200, then asserts the
# body contains every NEEDLE. Use when checking many substrings of one response.
assert_body_contains_all() {
    local method="$1" path="$2"
    shift 2
    local response code body needle
    response=$(curl -s -w '\n%{http_code}' -X "${method}" "${BASE_URL}${path}")
    code=${response##*$'\n'}
    body=${response%$'\n'*}
    if [[ "${code}" == "200" ]]; then
        echo "[smoke] OK   ${method} ${path} -> ${code}"
    else
        echo "[smoke] FAIL ${method} ${path} -> ${code} (expected 200)" >&2
        exit 1
    fi
    for needle in "$@"; do
        if [[ "${body}" == *"${needle}"* ]]; then
            echo "[smoke] OK   ${method} ${path} body contains '${needle}'"
        else
            echo "[smoke] FAIL ${method} ${path} body missing '${needle}' -> ${body}" >&2
            exit 1
        fi
    done
}

# ── Assertions ────────────────────────────────────────────────────────────────
echo "[smoke] Running assertions (mode: ${MODE})..."

if [[ "${MODE}" != "oidc" ]]; then
    assert GET /api/calm/namespaces 403 -H 'Host: site.example'
    assert_body_contains_all GET /api/calm/user-access/current '"permission":"admin"' '"namespace":"GLOBAL"'
fi

if [[ "${MODE}" == "oidc" ]]; then
    assert_body_contains_all GET /api/calm/auth/config '"enabled":true' '"clientId":"calm-hub"'
elif [[ "${MODE}" == "readonly" ]]; then
    # Read access and curated namespace list
    assert GET /api/calm/namespaces 200
    assert GET /api/calm/namespaces 200 -H 'Host: hub.calm.finos.org'
    assert_body_contains GET /api/calm/namespaces '"finos.calm"'
    assert_body_contains GET /api/calm/namespaces '"finos.traderx"'
    assert_body_contains GET /api/calm/namespaces '"workshop"'
    assert_body_contains GET /api/calm/namespaces '"finos.fluxnova"'

    # finos.calm — deployment standard and interfaces must be present
    assert GET /api/calm/namespaces/finos.calm/standards 200
    assert_body_contains GET /api/calm/namespaces/finos.calm/standards '"name"'
    assert GET /api/calm/namespaces/finos.calm/interfaces 200
    assert_body_contains GET /api/calm/namespaces/finos.calm/interfaces '"name"'

    # Control-domain counts (browse rail) — guards against DomainControlCount
    # serializing as an empty object in native (missing @RegisterForReflection)
    assert GET /api/calm/domains/counts 200
    assert_body_contains GET /api/calm/domains/counts '"controlCount"'
    assert_body_contains GET /api/calm/domains/counts '"finos-ai-governance"'

    # Control detail list (domain page) — same native reflection guard, for
    # ControlDetail. (ControlConfigDetail's /configurations endpoint has no
    # equivalent coverage: the curated seed creates no control configurations,
    # so there is no populated body to assert against.)
    assert GET /api/calm/domains/finos-ai-governance/controls 200
    assert_body_contains GET /api/calm/domains/finos-ai-governance/controls '"id":"1"'
    assert_body_contains GET /api/calm/domains/finos-ai-governance/controls '"AIR-OP-004'

    # workshop — patterns and architectures must be present with populated payloads
    # (native-image serialization regression guard: non-empty name/description fields)
    assert GET /api/calm/namespaces/workshop/patterns 200
    assert_body_contains GET /api/calm/namespaces/workshop/patterns '"Conference Signup Pattern"'
    assert GET /api/calm/namespaces/workshop/architectures 200
    assert_body_contains GET /api/calm/namespaces/workshop/architectures '"name"'
    assert_body_contains GET /api/calm/namespaces/workshop/architectures '"description"'

    # finos.traderx — TraderX architecture must be present
    assert GET /api/calm/namespaces/finos.traderx/architectures 200
    assert_body_contains GET /api/calm/namespaces/finos.traderx/architectures '"name"'

    # finos.fluxnova — all six FluxNova example architectures must be present
    assert_body_contains_all GET /api/calm/namespaces/finos.fluxnova/architectures \
        '"FluxNova: Platform"' \
        '"FluxNova: Microservices Orchestration"' \
        '"FluxNova: KYC Onboarding"' \
        '"FluxNova: Post-Trade Settlement"' \
        '"FluxNova: Flash Risk Management"' \
        '"FluxNova: AI Agent Orchestration"'

    # Slug mappings must be baked into the read-only image (the fluxnova seeds go
    # through the name-based API): resolve one architecture by its customId. The
    # image sets CALM_HUB_BASE_URL, so the served $id must use the public URL.
    assert_body_contains_all GET /calm/namespaces/finos.fluxnova/architectures/fluxnova-platform/versions/1.0.0 \
        '"$id":"https://hub.calm.finos.org/calm/namespaces/finos.fluxnova/architectures/fluxnova-platform/versions/1.0.0"'

    # The SDLC Common Controls Catalog: its control domain and the Standard its documents declare (both seeded
    # from calm-hub/mongo/).
    assert_body_contains_all GET /api/calm/domains/finos-sdlc-common-controls/controls '"sdlc-prev-001-code-review"'
    assert_body_contains_all GET /calm/namespaces/finos.sdlc-common-controls/standards/sdlc-control-requirement/versions/1.0.0 \
        '"$id":"https://hub.calm.finos.org/calm/namespaces/finos.sdlc-common-controls/standards/sdlc-control-requirement/versions/1.0.0"'

    # Released meta-schemas. They hold Boolean and BigDecimal values, which the native
    # read path deserializes only when serialization-config.json registers them.
    assert_body_contains_all GET /calm/schemas '"release/1.3"'
    assert_body_contains_all GET /calm/schemas/release%2F1.3/meta/calm.json \
        '"$id":"https://calm.finos.org/release/1.3/meta/calm.json"'

    # Conference Signup Pattern must have both v1.0.0 (always seeded) and v2.0.0
    # (only seeds when post_pattern_version sends the correct {name,patternJson} envelope).
    # Requires jq to extract the pattern id (a string) from the summary response.
    conf_pattern_id=$(curl -s "${BASE_URL}/api/calm/namespaces/workshop/patterns" \
        | jq -r '.values[] | select(.name == "Conference Signup Pattern") | .id // empty' 2>/dev/null || true)
    if [[ -z "$conf_pattern_id" ]]; then
        echo "[smoke] FAIL could not resolve Conference Signup Pattern id from workshop/patterns" >&2
        exit 1
    fi
    assert_body_contains GET "/api/calm/namespaces/workshop/patterns/${conf_pattern_id}/versions" '"1.0.0"'
    assert_body_contains GET "/api/calm/namespaces/workshop/patterns/${conf_pattern_id}/versions" '"2.0.0"'

    # Global search — native @RegisterForReflection guard: '"architectures"' (always
    # present on a correct response) catches the {} regression; the pattern hit proves
    # a populated SearchResult serializes.
    assert GET '/calm/search?q=conference' 200
    assert_body_contains GET '/calm/search?q=conference' '"architectures"'
    assert_body_contains GET '/calm/search?q=conference' '"Conference Signup Pattern"'

    # All mutating methods must be blocked on both API surfaces
    assert POST   /api/calm/namespaces       405 -H 'Content-Type: application/json' -d '{"name":"smoke-test","description":"smoke test namespace"}'
    assert PUT    /api/calm/namespaces/smoke  405
    assert DELETE /api/calm/namespaces/smoke  405
    assert POST   /calm                      405 -H 'Content-Type: application/json' -d '{}'
    assert PUT    /calm                      405 -H 'Content-Type: application/json' -d '{}'
else
    # Reads work before any writes (numeric-ID storage API)
    assert GET /api/calm/namespaces 200
    # Create and verify namespace via numeric-ID API
    assert POST /api/calm/namespaces 201 -H 'Content-Type: application/json' -d '{"name":"smoke-test","description":"smoke test namespace"}'
    assert GET  /api/calm/namespaces 200

    # Create an architecture via the user-facing name-based API.
    # The $id must equal the canonical versioned URL:
    #   {BASE_URL}/calm/namespaces/{namespace}/{type}/{name}/versions/{version}
    # calm.hub.base-url defaults to http://localhost:8080, which matches BASE_URL
    # when the smoke container is accessed on localhost:8080.
    arch_id="${BASE_URL}/calm/namespaces/smoke-test/architectures/smoke-arch/versions/1.0.0"
    arch_body='{"$id":"'"${arch_id}"'","title":"Smoke Architecture","description":"smoke test architecture"}'
    assert POST /calm/namespaces/smoke-test/architectures/smoke-arch/versions/1.0.0 \
        201 -H 'Content-Type: application/json' -d "${arch_body}"

    # List and retrieve via the user-facing API
    assert GET /calm/namespaces/smoke-test/architectures 200
    # Summary payload must carry the resource name (customId field in ResourceMapping)
    assert_body_contains GET /calm/namespaces/smoke-test/architectures '"customId"'
    assert GET /calm/namespaces/smoke-test/architectures/smoke-arch/versions 200
    assert GET /calm/namespaces/smoke-test/architectures/smoke-arch/versions/1.0.0 200
    # The returned document must carry $id rewritten to the canonical versioned URL
    assert_body_contains GET /calm/namespaces/smoke-test/architectures/smoke-arch/versions/1.0.0 '"$id"'

    # A decorator and a document must carry their fields. The native {} guards for them are here, because the
    # read-only dataset has neither.
    assert POST /api/calm/namespaces/smoke-test/decorators 201 -H 'Content-Type: application/json' \
        -d '{"$schema":"https://example.com/smoke.json","unique-id":"smoke-decorator","type":"smoke","target":["/calm/namespaces/smoke-test/architectures/smoke-arch/versions/1.0.0"],"applies-to":["smoke"],"data":{}}'
    assert_body_contains GET /api/calm/namespaces/smoke-test/decorators/values '"uniqueId":"smoke-decorator"'
    assert POST /api/calm/namespaces/smoke-test/documents/knowledge 201 -H 'Content-Type: application/json' \
        -d '{"name":"Smoke Document","description":"smoke test document","documentMarkdown":"---\ntitle: Smoke Document\n---\n# Smoke"}'
    doc_id=$(curl -s "${BASE_URL}/api/calm/namespaces/smoke-test/documents/knowledge" | jq -r '.values[0]')
    assert_body_contains GET "/api/calm/namespaces/smoke-test/documents/knowledge/${doc_id}/versions/1.0.0" '"documentMarkdown":"---\ntitle: Smoke Document'

    # Global search reachable + returns the grouped envelope. (The native {} regression
    # is guarded in the readonly block; on a JVM container this always passes.)
    assert GET '/calm/search?q=smoke' 200
    assert_body_contains GET '/calm/search?q=smoke' '"architectures"'

    # PUT /calm must return 403 when allow.put.operations=false (the default)
    assert PUT /calm 403 -H 'Content-Type: application/json' -d '{}'
fi

echo "[smoke] All assertions passed (mode: ${MODE})."
