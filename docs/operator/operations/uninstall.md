---
title: Uninstall Prokrust
sidebar_label: Uninstall
description: Drain a workspace or retire the whole installation.
---

To remove one workspace, stop after [removing its Helm release](#remove-the-workspace-release). Other workspaces can continue to use the same System. To retire the entire installation, repeat the workspace procedure for every assigned namespace before removing System.

These steps use Helm and the [installation variables](../installation/system.md#choose-your-namespaces-and-data-source). Use the actual release names in your cluster. If GitOps owns a release, make the change through that owner. Check its [license removal hook](https://github.com/prokrust-ai/helm-charts/blob/main/charts/prokrust-system/README.md#license-activation-during-uninstall) before you start.

## Confirm the scope

```bash
kubectl config current-context
kubectl get namespaces -l "prokrust.ai/installation=$SYSTEM_NAMESPACE" \
  -o custom-columns='WORKSPACE:.metadata.name,UID:.metadata.uid'
helm list -n "$WORKSPACE_NAMESPACE"
helm list -n "$SYSTEM_NAMESPACE"
```

Confirm the selected cluster, workspace and System owner. Record the UID for `WORKSPACE_NAMESPACE`. Stop if that namespace is absent from the list. Back up definitions and artifacts that the team needs to keep. Review endpoints, connections and workloads with their owners. Keep controllers, permissions, storage credentials and provider registrations available for cleanup.

If OIDC is enabled, [remove the workspace targets](../configuration/rbac.md#revoke-access) from System first. Leave the workspace broker permissions in place until detachment.

## Drain the workspace

**A drain cannot be canceled before the controller releases the workspace.** New submissions stop and the workspace disappears from the Web app. Use an administrator’s Kubernetes credentials to finish removal.

```bash
WORKSPACE_UID=$(kubectl get namespace "$WORKSPACE_NAMESPACE" -o json |
  jq -er --arg system "$SYSTEM_NAMESPACE" '
    .metadata | select(.labels["prokrust.ai/installation"] == $system) | .uid')
test -n "$WORKSPACE_UID" &&
  kubectl annotate namespace "$WORKSPACE_NAMESPACE" prokrust.ai/drain=true --overwrite
kubectl -n "$WORKSPACE_NAMESPACE" get trainingruns,trainingstudies,predictionruns,inferenceendpoints
kubectl -n "$WORKSPACE_NAMESPACE" get tablesnapshots,graphsnapshots,snapshotpreparations,snapshotbuilds
kubectl -n "$WORKSPACE_NAMESPACE" get tableprofiles,performancecaptures,pods
```

Keep `WORKSPACE_UID` in this shell for detachment. The `prokrust.ai/drain` annotation requests release. Allow existing work to finish. Cancel work through its owning resource if it still needs a new submission, such as another study trial.

Retire persistent inference endpoints through their owner. Let on-demand Ballista workers stop. For an always-on cluster, coordinate shutdown with its owner. Keep the provider controllers running while they remove connector runtimes. Leave finalizers intact.

```bash
kubectl wait namespace/"$WORKSPACE_NAMESPACE" \
  --for=jsonpath='{.metadata.annotations.prokrust\.ai/enrollment-phase}'=Released \
  --timeout=10m
```

The controller checks active work, license reservations and connector cleanup before it records `Released`. A timeout leaves the drain in progress. Check remaining Pods, endpoint resources and cleanup status. Inspect the [application controller logs](./troubleshoot.md#check-the-system) if nothing appears active. Wait for `Released` before continuing.

## Detach the namespace

Remove the assignment label and the three enrollment annotations **in one update**. The following command checks the installation, phase and namespace UID. The resource version prevents the patch from overwriting a later change.

```bash
(
  set -euo pipefail
  patch=$(kubectl get namespace "$WORKSPACE_NAMESPACE" -o json |
    jq -ec --arg system "$SYSTEM_NAMESPACE" --arg uid "$WORKSPACE_UID" '
      .metadata |
      select(.uid == $uid and .labels["prokrust.ai/installation"] == $system and
        .annotations["prokrust.ai/enrollment-installation"] == $system and
        .annotations["prokrust.ai/enrollment-uid"] == .uid and
        .annotations["prokrust.ai/enrollment-phase"] == "Released") |
      {metadata: {resourceVersion, labels: {"prokrust.ai/installation": null},
        annotations: {"prokrust.ai/enrollment-installation": null,
          "prokrust.ai/enrollment-uid": null, "prokrust.ai/enrollment-phase": null,
          "prokrust.ai/drain": null}}}')
  kubectl patch namespace "$WORKSPACE_NAMESPACE" --type=merge --patch "$patch"
)
kubectl get namespace "$WORKSPACE_NAMESPACE" -L prokrust.ai/installation
```

The `null` entries remove only the assignment, enrollment markers and drain request. Expect an empty installation column. If the patch fails, recheck the owner, UID and phase before retrying. Stop if the UID changed or the namespace belongs to another installation.

## Remove the Workspace release

If the workspace uses connectors, use the installer authorized to manage their runtime service accounts.

```bash
helm uninstall prokrust-workspace --namespace "$WORKSPACE_NAMESPACE" --wait --timeout 10m
helm list --namespace "$WORKSPACE_NAMESPACE"
kubectl get namespace "$WORKSPACE_NAMESPACE"
```

The release should be absent and the namespace should still exist. If your Helm client filters releases by status, [check all statuses](./troubleshoot.md#check-the-system) before removing storage access. Helm removes chart-owned resources. Review any remaining user resources and external storage. Keep storage permissions until cleanup finishes. Then revoke access to the retired workspace's artifacts. Preserve any grants that other workspaces still need.

If you keep System, remove the namespace from each [provider’s workspace bindings and manager map](../installation/connector-providers.md#configure-workspace-access) in `system.yaml`. Apply the [updated System values](./upgrade.md#keep-the-installed-chart).

## Retire the System installation

Continue only if you intend to remove the entire installation. Confirm that the following command returns no namespace names.

```bash
kubectl get namespaces -l "prokrust.ai/installation=$SYSTEM_NAMESPACE" -o name
```

Uninstalling System also removes the bundled connector controllers. Keep access to the Kubernetes API and license server during uninstall. Keep the installation identity and entitlement Secrets.

```bash
helm uninstall prokrust-system --namespace "$SYSTEM_NAMESPACE" --wait --timeout 10m
helm list --namespace "$SYSTEM_NAMESPACE"
```

For an active installation, the pre-delete Job requests release of the license slot and waits for acknowledgement. If the Job fails, inspect it before retrying.

```bash
kubectl -n "$SYSTEM_NAMESPACE" logs job/prokrust-license-uninstall
```

Restore connectivity and retry the same uninstall with the original identity. Skipping the hook can leave the license slot occupied.

Confirm that the System release is absent. Review retained Secrets, session volumes, object storage and namespace ownership separately. Leave shared CRDs in place. Deleting a CRD removes its instances across the cluster.
