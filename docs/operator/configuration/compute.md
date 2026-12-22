---
title: Compute and capacity
description: Size the Ballista pool, check GPU support and limit concurrent work.
---

Use the [Workspace chart](../workspaces.mdx#configure-the-workspace-chart) to control how many jobs can run together. Apache Ballista distributes queries across executors. Each executor needs CPU, memory, and local storage in the workspace namespace. Workflow Pods, probes, and model servers share that namespace's quota.

## Check the current limits

Use the namespace variables and [installed chart version](../operations/upgrade.md#keep-the-installed-chart) from installation. Compare the pool size with the resources Kubernetes can admit.

```bash
kubectl -n "$WORKSPACE_NAMESPACE" describe resourcequota namespace-bounds
kubectl -n "$WORKSPACE_NAMESPACE" describe limitrange container-defaults
kubectl -n "$WORKSPACE_NAMESPACE" get ballistacluster/default -o json |
  jq '.spec | {capacity, schedulerResources, executorReplicas, executor,
       targetPartitions, probeResources, maxConcurrentProducers}'
```

The quota shows current use and the hard limit. The LimitRange supplies defaults when containers omit requests or limits. Include Argo's helper containers in your estimate.

The managed workspace starts one executor on demand. It has two execution slots and requests 2 CPUs, 6 GiB of memory, and 10 GiB of local storage. The pool drains after 180 idle seconds. An idle quota report can therefore overstate the space available for other jobs.

## Choose what to change

| Goal | Workspace setting |
| --- | --- |
| Limit concurrent conversion Pods | Set `conversionSemaphore.limit` to a value between 1 and 128. The managed chart uses it for both the Argo semaphore and the policy. |
| Limit work that submits queries to Ballista | Choose a `producerSemaphore.limit` between 1 and 16 **before creating the cluster**. A larger value lets more producers share the same executors. |
| Change the namespace budget | Set `namespaceResources.resourceQuota` in the Workspace values. Check Pod count and both requests and limits for CPU, memory, and ephemeral storage. A larger quota still requires available nodes and licensed capacity. |

For a custom pool, use the existing owner of the [`BallistaCluster` specification](/reference/kubernetes/platform.prokrust.ai/v1beta1/ballistacluster/#spec). A full-spec Workspace release uses `tenantDefaults[].ballistaCluster`. The managed `workspace.storage` configuration supplies its own pool. Keep the [ownership modes](https://github.com/prokrust-ai/helm-charts/blob/main/charts/prokrust-workspace/README.md#upgrade-and-ownership) separate.

- Size [each executor](/reference/kubernetes/platform.prokrust.ai/v1beta1/ballistacluster/#executor) first. Align `vcores` with the CPU budget. Leave memory above `memoryPool` for process overhead. Multiply requests and limits by `executorReplicas`, then add the scheduler, probe, and workflow Pods.
- Use [`capacity.mode`](/reference/kubernetes/platform.prokrust.ai/v1beta1/ballistacluster/#capacity) to choose between `AlwaysOn` for frequent queries and `OnDemand` for intermittent work. Increase `capacity.idleTimeoutSeconds` to keep the pool warm between bursts.
- The executor count, executor resources, target partition count, and producer limit are immutable. Plan a drain and cluster replacement to change them. Keep `maxConcurrentProducers` equal in the cluster, policy, and producer semaphore.

## Check GPU support

The workspace can use CPU for every stage. For CUDA, check the workspace license and quota. Use an amd64 node with a compatible NVIDIA GPU, driver, container runtime and device plugin. For example, use an NVIDIA L4 with a driver compatible with CUDA 12.8. Check that the selected placement templates allow these nodes.

Check the [workspace policy](./policy.md#verify-the-policy) for the image used by each stage.

```bash
kubectl -n "$WORKSPACE_NAMESPACE" get prokrustpolicy/default -o json |
  jq '.spec.execution.images | {trainerCuda, batchPredictorCuda, modelServerCuda}'
```

| Stage | Required policy image | Where to request one GPU |
| --- | --- | --- |
| [Training](../../user/how-to/set-model-parameters.md#evaluation-and-compute) | `trainerCuda` | `TrainingRun.spec.resources` or `TrainingStudy.spec.template.resources` per trial |
| [Batch scoring](../../user/how-to/run-batch-predictions.mdx#choose-the-scoring-device) | `batchPredictorCuda` | `PredictionRun.spec.predictorResources` for the predictor |
| [Online serving](../../user/how-to/serve-a-model.mdx#choose-the-serving-device) | `modelServerCuda` | `InferenceEndpoint.spec.resources` per replica |

Use the image digests from the signed release installed in the workspace. If an image is missing, check the [installed charts](../operations/upgrade.md#keep-the-installed-chart). Set `nvidia.com/gpu` to `"1"` in both requests and limits for each selected stage. Count concurrent training trials and serving replicas separately. Omit both GPU keys on stages that should use CPU.

## Limit conversions in an existing workspace

If concurrent conversions exhaust the quota, try four slots instead of the managed default of sixteen. This example applies to a workspace configured with `workspace.storage`. For a full-spec or externally managed policy, update `spec.execution.controller.conversionParallelism` through its owner together with the semaphore.

Keep the other settings with `--reuse-values`. Record the same change in `workspace.yaml` for future upgrades.

```bash
helm upgrade prokrust-workspace oci://ar.prokrust.io/charts/prokrust-workspace \
  --version "$CHART_VERSION" \
  --namespace "$WORKSPACE_NAMESPACE" --reuse-values \
  --set conversionSemaphore.limit=4 --wait --timeout 10m
```

Check the semaphore, policy, and pool.

```bash
kubectl -n "$WORKSPACE_NAMESPACE" get configmap prokrust-conversion-semaphore \
  -o jsonpath='{.data.limit}{"\n"}'
kubectl -n "$WORKSPACE_NAMESPACE" get prokrustpolicy/default -o json |
  jq '{limit: .spec.execution.controller.conversionParallelism,
       generation: .metadata.generation, conditions: .status.conditions}'
kubectl -n "$WORKSPACE_NAMESPACE" get ballistacluster/default -o json |
  jq '.status | {phase, capacity, executors, conditions, failure}'
```

Expect both limits to show `4` and the policy to report `Ready=True` for the current generation. Check [Ballista status](/reference/kubernetes/platform.prokrust.ai/v1beta1/ballistacluster/#status) during the next distributed query. `Configured=True` is sufficient while idle. With active work, expect `Ready=True` after the remote health query verifies the executors. If the pool stays in `Starting`, inspect Pod events for quota or scheduling failures.
