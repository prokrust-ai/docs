---
title: Workspace policy
description: Set workload limits and check admission rules.
---

Each workspace has one [`ProkrustPolicy/default`](/reference/kubernetes/platform.prokrust.ai/v1beta1/prokrustpolicy/#spec). It sets the limits and permissions that Prokrust applies to workloads. To control who can submit those workloads, configure [workspace access](./rbac.md).

## Find the rule that applies

| Question | Where to look |
| --- | --- |
| Can a run request this model size or number of output partitions? | [`spec.admission`](/reference/kubernetes/platform.prokrust.ai/v1beta1/prokrustpolicy/#admission) sets limits for graphs, training, batch prediction, and serving. Check [compute capacity](./compute.md) separately before raising a limit. |
| Can a workload use this bucket and prefix? | [`spec.authorization`](/reference/kubernetes/platform.prokrust.ai/v1beta1/prokrustpolicy/#authorization) matches the connection, purpose, location, and permitted identities. The storage provider must also grant access. |
| Which images, workflow programs, and ServiceAccounts will run the work? | [`spec.execution`](/reference/kubernetes/platform.prokrust.ai/v1beta1/prokrustpolicy/#execution) selects the release and runtime settings. Check `status.resolved` for the program digests and account UIDs the Operator verified. |

The [Workspace chart](../workspaces.mdx#configure-the-workspace-chart) generates the policy from your values. It derives the `Artifact` rule from [`workspace.storage`](./storage.md). Add separate `Source` or `Destination` rules under [`workspace.connectionRules`](https://github.com/prokrust-ai/helm-charts/blob/main/charts/prokrust-workspace/README.md#authorize-provider-connections) for additional locations.

Keep the chart's default images and workflow settings together. If you manage the policy outside Helm, assign [one owner](https://github.com/prokrust-ai/helm-charts/blob/main/charts/prokrust-workspace/README.md#upgrade-and-ownership) to each workspace default.

## Limit prepared training examples

A training run can produce several examples from one row. For example, one customer can have many observations over time. The Trainer checks the number of prepared examples before fitting. The default limit is 1,000,000 per run.

For a smaller workspace, add this top-level setting to `workspace.yaml`.

```yaml
policy:
  execution:
    controller:
      maxPreparedExamples: 250000
```

`policy.execution.controller.maxPreparedExamples` sets a positive integer limit for newly prepared runs. This example caps each run at 250,000 examples. Existing workflow plans keep their original limit. Omit the setting to use the Trainer default.

For an existing Helm installation, use the [installed chart version and namespace](../operations/upgrade.md#keep-the-installed-chart). Apply just this change to the installed release. `--reuse-values` keeps its other settings.

```bash
helm upgrade prokrust-workspace oci://ar.prokrust.io/charts/prokrust-workspace \
  --version "$CHART_VERSION" \
  --namespace "$WORKSPACE_NAMESPACE" --reuse-values \
  --set policy.execution.controller.maxPreparedExamples=250000 --wait --timeout 10m
```

If GitOps manages the release, update its values in Git. If you manage the policy outside Helm, set the `prokrust.ai/max-prepared-examples` annotation to the decimal string `"250000"` in the owning manifest.

## Verify the policy

The chart stores the limit in an annotation. Check its value directly because a metadata change can leave the generation unchanged.

```bash
kubectl -n "$WORKSPACE_NAMESPACE" get prokrustpolicy/default -o json |
  jq '{limit: .metadata.annotations["prokrust.ai/max-prepared-examples"],
       generation: .metadata.generation, observed: .status.observedGeneration,
       conditions: .status.conditions}'
```

For this example, expect `"250000"`, matching generations, and [`Ready=True`](/reference/kubernetes/platform.prokrust.ai/v1beta1/prokrustpolicy/#status). If `Accepted=True` and `Ready=False` with reason `Blocked`, read the `DependenciesReady` message. Check the named ServiceAccount in the indicated namespace. If the message identifies an image, check the [System settings](../installation/system.md#configure-the-system-chart) and confirm that all three charts belong to the same release.

If a run reports `TRAINING_EXAMPLE_LIMIT_EXCEEDED`, compare the Trainer's count with the limit. Reduce the observation range or raise the limit after checking available memory. Submit a new run.
