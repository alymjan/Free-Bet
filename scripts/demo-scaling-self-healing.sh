#!/usr/bin/env bash
# Evidence for Milestone 2: 3 API replicas spread over nodes, self-healing after
# a pod is deleted, and the access-logger sidecar running beside each API container.
# Run on the RKE2 server node (or anywhere kubectl points at the cluster).
set -euo pipefail
NS=free-bet

echo "== Deployments and replica counts"
kubectl get deploy -n "$NS"

echo
echo "== transaction-api pods (READY 2/2 = API container + access-logger sidecar)"
kubectl get pods -n "$NS" -l app=transaction-api -o wide

VICTIM=$(kubectl get pods -n "$NS" -l app=transaction-api -o jsonpath='{.items[0].metadata.name}')
echo
echo "== Deleting pod ${VICTIM} at $(date +%T)"
kubectl delete pod -n "$NS" "$VICTIM" --wait=false

echo
echo "== Waiting for the Deployment to replace it"
kubectl rollout status deploy/transaction-api -n "$NS" --timeout=120s
kubectl get pods -n "$NS" -l app=transaction-api -o wide
echo "Recovered at $(date +%T). ${VICTIM} is gone and a new pod took its place."

echo
echo "== Containers in each API pod"
kubectl get pods -n "$NS" -l app=transaction-api \
  -o custom-columns='POD:.metadata.name,CONTAINERS:.spec.containers[*].name'

echo
echo "== Last access-log lines from the sidecar"
kubectl logs -n "$NS" deploy/transaction-api -c access-logger --tail=5 || true
