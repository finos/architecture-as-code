#!/usr/bin/env bash
# Build the local calm-hub:smoke JVM image used by the CLI/CalmHub smoke tests.
# Mirrors the image built by .github/workflows/docker-publish-calm-hub.yml.
# Set MVN to use another Maven, e.g. MVN=mvn in CI, where the wrapper's download of Maven itself has no retry.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT}/calm-hub"

# The calm-hub tests run in its own build. Here they only delay the image and repeat its failures.
echo "[build-hub-smoke-image] Packaging calm-hub with Maven..."
${MVN:-../mvnw} clean package -DskipTests

# The base image comes from the Red Hat registry, which sometimes refuses its anonymous token.
echo "[build-hub-smoke-image] Building Docker image calm-hub:smoke..."
for attempt in 1 2 3; do
    docker build -f src/main/docker/Dockerfile.jvm -t calm-hub:smoke . && break
    if [[ ${attempt} -eq 3 ]]; then
        exit 1
    fi
    echo "[build-hub-smoke-image] docker build failed, trying again in 30 seconds..."
    sleep 30
done

echo "[build-hub-smoke-image] Done. Image: calm-hub:smoke"
