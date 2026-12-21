#!/usr/bin/env bash
# Scans every dependency tree in the repository and writes the osv-scanner JSON output.
# The OSV Scanner and OSV Fix workflows both use it, so the fix is judged on the same
# sources as the osv-scanner check. Vulnerabilities do not fail it: osv-threshold.sh
# gives the verdict.
# Usage: osv-scan.sh <output-file>   (OSV_SCANNER overrides the ./osv-scanner binary)
set -uo pipefail

OUTPUT="$1"

# Maven Central rate-limits CI runners (HTTP 429) and osv-scanner does not retry the
# POM downloads, so a scan error is retried with a growing delay.
ATTEMPTS="${OSV_SCAN_ATTEMPTS:-4}"
for ATTEMPT in $(seq 1 "$ATTEMPTS"); do
  "${OSV_SCANNER:-./osv-scanner}" scan source \
    --config osv-scanner.toml \
    --lockfile package-lock.json \
    --lockfile calm-hub/pom.xml \
    --lockfile calm-models/pom.xml \
    --format json \
    --output-file "$OUTPUT"
  STATUS=$?
  [ "$STATUS" -le 1 ] && break
  if [ "$ATTEMPT" -lt "$ATTEMPTS" ]; then
    DELAY=$((ATTEMPT * 20))
    echo "⚠️ osv-scanner failed with exit code $STATUS (attempt $ATTEMPT of $ATTEMPTS). Retrying in ${DELAY}s."
    sleep "$DELAY"
  fi
done

# 0 = nothing found, 1 = vulnerabilities found; anything else is a scan error.
if [ "$STATUS" -gt 1 ]; then
  echo "❌ osv-scanner failed with exit code $STATUS."
  exit "$STATUS"
fi
