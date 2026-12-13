#!/usr/bin/env bash
# Build and push both images with a fixed version tag (no :latest).
# The tag must match the image tags in k8s/02-transaction-api.yaml and k8s/03-frontend.yaml.
#
#   docker login
#   ./scripts/build-and-push.sh            # uses TAG=0.2.0
#   TAG=0.2.1 ./scripts/build-and-push.sh
set -euo pipefail

REGISTRY_USER="${REGISTRY_USER:-alymjanrejepov}"
TAG="${TAG:-0.2.0}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

docker build -t "${REGISTRY_USER}/free-bet-transaction-api:${TAG}" "${ROOT}/backend"
docker build -t "${REGISTRY_USER}/free-bet-frontend:${TAG}" "${ROOT}/frontend"

docker push "${REGISTRY_USER}/free-bet-transaction-api:${TAG}"
docker push "${REGISTRY_USER}/free-bet-frontend:${TAG}"

echo "Pushed ${REGISTRY_USER}/free-bet-transaction-api:${TAG} and ${REGISTRY_USER}/free-bet-frontend:${TAG}"
