---
title: Model serving
description: Enable KServe and check each workspace runtime.
---

Enable serving when an application needs a prediction for an individual request. The default installation supports training and batch predictions without KServe. For online predictions, Prokrust creates a KServe `InferenceService` for each [`InferenceEndpoint`](/reference/kubernetes/ml.prokrust.ai/v1beta1/inferenceendpoint/).

**Prepare every enrolled workspace before you enable serving in System.** The application controller checks each workspace's serving runtime and ServiceAccount when it resolves the policy. A missing runtime can block the policy even if the workspace has no endpoints.

## Check KServe

Install KServe with its admission webhooks and support for Standard deployments. Configure it to watch the workspace namespaces. The Prokrust charts leave KServe and its CRDs under your platform administrator's control. Use the [installation variables](../installation/system.md#choose-your-namespaces-and-data-source) for your System and workspaces.

```bash
kubectl get crd servingruntimes.serving.kserve.io inferenceservices.serving.kserve.io \
  -o json | jq -r '.items[] | [.metadata.name,
    (.spec.versions[] | select(.served) | .name)] | @tsv'
kubectl get namespaces -l "prokrust.ai/installation=$SYSTEM_NAMESPACE"
```

Confirm that the cluster serves `serving.kserve.io/v1alpha1` for `ServingRuntime` and `serving.kserve.io/v1beta1` for `InferenceService`.

## Prepare the workspaces

Use the [installed chart version](../operations/upgrade.md#keep-the-installed-chart) for System and its workspaces. For each namespace listed above, set `WORKSPACE_NAMESPACE` to its name. Use its existing Helm release name if it differs from the example.

```bash
helm upgrade prokrust-workspace oci://ar.prokrust.io/charts/prokrust-workspace \
  --version "$CHART_VERSION" \
  --namespace "$WORKSPACE_NAMESPACE" --reuse-values \
  --set serving.enabled=true --wait --timeout 10m
kubectl -n "$WORKSPACE_NAMESPACE" get serviceaccount prokrust-kserve-runtime
kubectl -n "$WORKSPACE_NAMESPACE" get servingruntimes.serving.kserve.io
```

In the Workspace chart, `serving.enabled` adds the runtime, its ServiceAccount, controller permissions, and network policies. Keep the chart's model server image. The runtime name includes a digest of its specification and namespace. For an externally managed policy, match [`spec.execution.serving.runtime`](/reference/kubernetes/platform.prokrust.ai/v1beta1/prokrustpolicy/#execution) to the installed runtime.

## Enable serving in System

Find the KServe controller Deployment. Replace the example namespace and Deployment name with yours. Read the controller's ServiceAccount from the Pod template.

```bash
KSERVE_NAMESPACE=kserve
KSERVE_CONTROLLER=kserve-controller-manager
KSERVE_ACCOUNT=$(kubectl -n "$KSERVE_NAMESPACE" get deployment "$KSERVE_CONTROLLER" \
  -o json | jq -er '.spec.template.spec.serviceAccountName')
echo "$KSERVE_ACCOUNT"
```

Confirm the account with the platform administrator. In System, `serving.enabled` starts reconciliation of serving resources. Set `workflowIntegrity.kserveControllerUsername` to the exact Kubernetes username authorized to deploy the predictor.

```bash
helm upgrade prokrust-system oci://ar.prokrust.io/charts/prokrust-system \
  --version "$CHART_VERSION" \
  --namespace "$SYSTEM_NAMESPACE" --reuse-values --set serving.enabled=true \
  --set-string "workflowIntegrity.kserveControllerUsername=system:serviceaccount:$KSERVE_NAMESPACE:$KSERVE_ACCOUNT" \
  --wait --timeout 10m
```

Save these settings in your existing `system.yaml` and each `workspace.yaml` for future upgrades. Enable serving when you install additional workspaces.

## Choose the endpoint snapshot

Set `spec.graphSnapshotSource` to the **exact training snapshot** for link prediction, forecasting or any endpoint with `spec.requestContext`. To use a newer base snapshot, train on it and deploy the resulting model with it. [Request context](../../user/how-to/predict-after-an-event.mdx#allow-request-time-graph-context) adds facts for one prediction and leaves the snapshot unchanged.

Other online endpoints can use a newer compatible snapshot of the same graph. For [batch predictions](../../architecture.md#batch-and-online-predictions), `IndependentTemporalV2` also requires the exact training snapshot.

By default, the server prepares `IndependentTemporalV2` predictions at the end of snapshot coverage before it reports readiness. A [GPU replica](./compute.md#check-gpu-support) also checks discovery on the device. Use observation times at or after the end of calibration. See [request retries](../../user/how-to/predict-after-an-event.mdx#troubleshoot-a-rejected-request) when a client selects another cutoff.

## Verify the runtime and endpoint

Check each workspace after the controller rolls out.

```bash
kubectl -n "$WORKSPACE_NAMESPACE" get prokrustpolicy/default -o json |
  jq '{runtime: .spec.execution.serving.runtime,
       resolvedDigest: .status.resolved.servingRuntimeDigest,
       generation: .metadata.generation, conditions: .status.conditions}'
```

Wait for `Ready=True` on the current generation. Confirm that `resolvedDigest` matches the runtime's `specDigest`. If they differ, inspect `DependenciesReady` and check the runtime name, image, and ServiceAccount.

Allow the application to reach the cluster-local predictor. By default, the Workspace chart accepts TCP traffic on port 8080 from Pods in the same namespace labeled `prokrust.ai/inference-client=true`. Set `global.networkPolicy.inferenceClientPodSelector` in the Workspace chart to use other client labels. Allow the corresponding egress from the client.

[Create an endpoint](../../user/how-to/predict-after-an-event.mdx#create-the-resources) with the model and selected snapshot. Check its [conditions](/reference/kubernetes/ml.prokrust.ai/v1beta1/inferenceendpoint/#status). `Available=True` can refer to the previous revision. Wait for `Ready=True` for the requested revision. If `RevisionPending` persists, check the conditions on the KServe resource below.

## Find the serving URL

Replace `post-order` with the endpoint name. In the same workspace, follow `status.inferenceServiceRef.name` to the managed KServe `InferenceService`.

```bash
ENDPOINT_NAME=post-order
SERVICE_NAME=$(kubectl -n "$WORKSPACE_NAMESPACE" get inferenceendpoint "$ENDPOINT_NAME" -o json |
  jq -er '.status.inferenceServiceRef.name')
kubectl -n "$WORKSPACE_NAMESPACE" get inferenceservices.serving.kserve.io "$SERVICE_NAME" -o json |
  jq '.status | {address: .address.url, url, conditions}'
```

Prokrust creates a cluster-local service. Use the internal `address` (`status.address.url`) from an allowed client. If it is missing, check the [KServe URL](https://kserve.github.io/website/docs/model-serving/predictive-inference/frameworks/custom-predictor) and conditions with your platform administrator. A URL in the status does not guarantee access from outside the cluster.

Give the application team the endpoint name, the reachable base URL and any authentication requirements. For external clients, use a gateway your administrator has configured for this service. From the authorized client, [check the model metadata](../../user/how-to/predict-after-an-event.mdx#send-one-order-to-kserve) before sending an order.
