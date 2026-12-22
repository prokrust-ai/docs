---
title: Upgrade an installation
sidebar_label: Upgrade
description: Update the CRDs, System and workspaces in order.
---

Use the same three charts and values files as [installation](../installation/system.md). System upgrades its bundled connector controllers. Use your actual Helm release names and namespaces.

## Keep the installed chart

If you only need to change configuration, read the installed chart version from [Helm](https://helm.sh/docs/helm/helm_get_metadata/). Run this command in the shell you use for the configuration examples.

```bash
CHART_VERSION=$(helm get metadata prokrust-system -n "$SYSTEM_NAMESPACE" -o json | jq -er '.version')
echo "$CHART_VERSION"
```

Check that Helm returned a value. The configuration commands use `--version "$CHART_VERSION"` to keep that release. For example, after editing `system.yaml`, apply the complete file.

```bash
helm upgrade prokrust-system oci://ar.prokrust.io/charts/prokrust-system \
  --version "$CHART_VERSION" --namespace "$SYSTEM_NAMESPACE" -f system.yaml --wait --timeout 10m
```

For a configuration change, stop here. Follow the remaining steps when you want to upgrade Prokrust.

## Plan the upgrade

- Read the release notes. Check compatibility with every installation that shares the CRDs.
- Save your current values, including any command-line overrides. Back up installation identity and license records.
- Pause new submissions. Let accepted work finish or cancel it through its owning resource. Wait for publication and cleanup.
- Review `crds.yaml`, `system.yaml` and each team's `workspace.yaml`. Keep the provider flags, workspace bindings and network rules you need. Use the [System settings](../installation/system.md#configure-the-system-chart) for the target release.

If the target release adds a [bundled provider](../installation/connector-providers.md#use-a-bundled-provider) that you already installed separately, keep its switches off. Leave the existing controller and CRD releases in place. Preserve their [discovery and external evidence settings](./independent-connectors.mdx#enable-discovery). Before changing ownership, drain accepted work and coordinate the change with the CRD owner. Never start two controllers for the same provider in one System.

If `connectors.discovery.enabled` is `true`, check `connectors.discovery.providers`. Explicitly include each enabled bundled provider and each trusted separate controller.

List the workspaces and identify the Helm release that owns the shared CRDs.

```bash
helm list --all-namespaces --filter '^prokrust-crds$'
kubectl get namespaces -l "prokrust.ai/installation=$SYSTEM_NAMESPACE" \
  -o custom-columns='WORKSPACE:.metadata.name,UID:.metadata.uid'
```

## Upgrade the CRDs and System

Set `CHART_VERSION` to the target release. The following example selects the latest stable System chart. Confirm that this is the release you want before continuing.

```bash
CHART_VERSION=$(helm show chart oci://ar.prokrust.io/charts/prokrust-system | awk '/^version:/ {print $2}')
echo "$CHART_VERSION"
```

[Check Kubernetes compatibility](../installation/system.md#check-kubernetes-compatibility) for all three charts. Upgrade the CRDs once per cluster. Use the namespace of the existing CRD release if it differs from `SYSTEM_NAMESPACE`.

```bash
helm upgrade prokrust-crds oci://ar.prokrust.io/charts/prokrust-crds \
  --version "$CHART_VERSION" --namespace "$SYSTEM_NAMESPACE" -f crds.yaml
kubectl wait --for=condition=Established crd \
  -l app.kubernetes.io/part-of=prokrust --timeout=180s
```

Wait for the CRDs of each enabled provider to become established too. Upgrade System and check that its license is active.

```bash
helm upgrade prokrust-system oci://ar.prokrust.io/charts/prokrust-system \
  --version "$CHART_VERSION" --namespace "$SYSTEM_NAMESPACE" -f system.yaml --wait --timeout 10m
kubectl -n "$SYSTEM_NAMESPACE" wait licenseactivation/default \
  --for=condition=Ready --timeout=5m
```

If you use connectors, check the [connector registrations](../installation/connector-providers.md#check-the-provider). If the controller rollout stalls, check [System health](./troubleshoot.md#check-the-system).

## Upgrade each workspace

Set `WORKSPACE_NAMESPACE` and use the values for that team. Compare the proposed resources with the existing defaults before you upgrade.

```bash
helm template prokrust-workspace oci://ar.prokrust.io/charts/prokrust-workspace \
  --kube-version "$(kubectl version -o json | jq -er '.serverVersion.gitVersion')" \
  --version "$CHART_VERSION" --namespace "$WORKSPACE_NAMESPACE" -f workspace.yaml \
  --show-only templates/tenant-defaults.yaml
kubectl -n "$WORKSPACE_NAMESPACE" get artifactstore/default ballistacluster/default -o yaml
```

- Keep the [artifact store](../configuration/storage.md) specification unchanged. A change to its location or credentials in the spec requires a separate migration.
- Compare `spec.schedulerImage` and `spec.executorImage` on `BallistaCluster/default`. These image references are immutable. If either changes, wait for the cluster to become idle. Have its owner remove the old cluster and wait for its workers, Services and capacity records to clear. Let the Workspace upgrade recreate a chart-owned cluster. Leave externally managed clusters with their owner.

For IRSA, the Workspace upgrade records the approved writer role and storage location in the [`prokrust.ai/artifact-irsa` label](../workspaces.mdx#namespace-labels-and-annotations). Let the Workspace chart manage this label. Editing the policy alone cannot authorize a new storage location.

Run the upgrade with the original workspace installer. Keep `installation.namespace` set to the System namespace. Leave `supportedSystemVersion` at the chart default.

```bash
helm upgrade prokrust-workspace oci://ar.prokrust.io/charts/prokrust-workspace \
  --version "$CHART_VERSION" --namespace "$WORKSPACE_NAMESPACE" -f workspace.yaml --timeout 10m
```

Check [enrollment and workspace defaults](../workspaces.mdx#enroll-the-namespace) and [connector access](../workspaces.mdx#check-connector-access-after-installation) in each namespace. Resume submissions when the current resources pass those checks. Run a small, familiar workload and verify its published result.

## Check temporal link models

An upgrade keeps existing model families unchanged. The independent option in Web defaults to `IndependentTemporalV2` for new runs and studies. You can still select `IndependentTemporalV1` explicitly. Check that the installed training API offers the new family.

```bash
kubectl get crd trainingruns.ml.prokrust.ai -o json |
  jq -e '.spec.versions[] | select(.name == "v1beta1" and .served) |
    .schema.openAPIV3Schema.properties.spec.properties.model.properties.family.enum |
    index("IndependentTemporalV2") != null'
```

Expect `true`. Check the CRD release if the command fails or returns `false`. To [move a legacy model to V2](../../user/how-to/tune-link-ranking.md#move-a-legacy-model-to-v2), train a new model. [Check GPU support](../configuration/compute.md#check-gpu-support) for each stage that will use CUDA.

## If an upgrade stops

Keep submissions paused. Use `helm status` and `helm history` with the affected release name and namespace. Compare the last successful revision with the failed step. Correct the cause and retry that step before moving on.

A Helm rollback changes one release. It cannot reverse a data migration or restore compatibility across all workspaces. Check the earlier charts against the installed CRDs and stored data before reverting. For [OIDC settings](../configuration/oidc.md#test-sign-in), restore the previous content with a higher authentication revision.
