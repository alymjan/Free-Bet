#!/usr/bin/env bash
# Evidence for Milestone 3: data in MongoDB survives deleting the mongo-0 pod
# and restarting every API pod, because it lives on a PersistentVolumeClaim.
# Run on the RKE2 server node (or anywhere kubectl points at the cluster).
set -euo pipefail
NS=free-bet

count_users() {
  kubectl exec -n "$NS" mongo-0 -c mongo -- \
    mongosh free_bet_v2 --quiet --eval 'db.users.countDocuments() + " users, " + db.wagers.countDocuments() + " wagers"'
}

echo "== PVC backing MongoDB"
kubectl get pvc -n "$NS"

echo
echo "== Before: $(count_users)"

echo
echo "== Deleting mongo-0 and restarting the API at $(date +%T)"
kubectl delete pod -n "$NS" mongo-0
kubectl rollout restart deploy/transaction-api -n "$NS"

kubectl wait --for=condition=Ready pod/mongo-0 -n "$NS" --timeout=180s
kubectl rollout status deploy/transaction-api -n "$NS" --timeout=180s

echo
echo "== After:  $(count_users)"
echo "(The counts should match: the new mongo-0 pod reattached the same volume.)"
