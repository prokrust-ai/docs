---
title: Troubleshoot an installation
sidebar_label: Troubleshoot
description: Trace failures from the controllers to a specific run.
---

Start with the smallest scope that explains the failure. Use the [namespace variables](../installation/system.md#choose-your-namespaces-and-data-source) for the affected installation and workspace. Confirm the cluster with `kubectl config current-context`.

| Symptom | First check |
| --- | --- |
| Several teams cannot submit work | [System health and licensing](#check-the-system) |
| The Web app does not open | [Gateway and Web API](../configuration/networking.md#check-the-route) |
| Sign-in succeeds but a workspace is missing | [Enrollment](#check-enrollment), then [workspace access](../configuration/rbac.md#check-allowed-and-denied-actions) |
| Only one team cannot start work | [Workspace dependencies](#check-workspace-dependencies) |
| One source fails during a scan | [Connector access](../workspaces.mdx#check-connector-access-after-installation) |
| A run stalls or fails | [Run status and workflow](#trace-a-run) |

## Check the System

```bash
helm list -n "$SYSTEM_NAMESPACE"
kubectl -n "$SYSTEM_NAMESPACE" get deployments,pods
kubectl -n "$SYSTEM_NAMESPACE" get licenseactivation/default -o json |
  jq '{generation: .metadata.generation, conditions: .status.conditions}'
```

If [`helm list`](https://helm.sh/docs/helm/helm_list/) filters out pending releases by default, add `--all` when `helm list --help` lists that option.

Check the available replicas for `prokrust-application-controller`, `prokrust-ballista-cluster-controller` and `prokrust-web-api`. If a Pod is pending or restarting, substitute its name below.

```bash
POD=example-pod
kubectl -n "$SYSTEM_NAMESPACE" describe pod "$POD"
kubectl -n "$SYSTEM_NAMESPACE" logs "$POD" --since=15m --tail=100
```

Read the events first. A scheduling failure points to available capacity or placement. For an image pull failure, check the image reference and the registry Secret in the Pod’s namespace. For a restarted container, add `--previous` to the log command.

If Kubernetes reports a webhook timeout, check the application controller, webhook Service endpoints and [API server ingress](../configuration/networking.md#choose-the-allowed-routes). For certificate errors, check cert-manager and the injected CA bundle.

If the license reports `ActivationPending` or `RenewalFailed`, follow the [license checks](../configuration/licensing.md). A running controller can still be waiting for domain verification.

If the controller logs report an image verification failure, check that all three charts belong to the same release. Check that the workload and connector images match the chart defaults. If the signing information has expired, [upgrade the installation](./upgrade.md#plan-the-upgrade). Prokrust blocks new work until verification succeeds.

## Check enrollment

Inspect the [workspace namespace labels and annotations](../workspaces.mdx#namespace-labels-and-annotations) and the enrollment Job in System.

```bash
kubectl get namespace "$WORKSPACE_NAMESPACE" -o json |
  jq '.metadata | {uid, system: .labels["prokrust.ai/installation"],
    artifactIRSA: .labels["prokrust.ai/artifact-irsa"],
    enrolledBy: .annotations["prokrust.ai/enrollment-installation"],
    enrolledUID: .annotations["prokrust.ai/enrollment-uid"],
    phase: .annotations["prokrust.ai/enrollment-phase"],
    drain: .annotations["prokrust.ai/drain"]}'
kubectl -n "$SYSTEM_NAMESPACE" get jobs
```

Both installation names must match `SYSTEM_NAMESPACE`. The recorded UID must match the live namespace UID. Expect `Ready` with no active drain request.

For chart-managed IRSA storage, expect a hash in `artifactIRSA`. If it is missing, check the enrollment Job and the [Workspace storage settings](../workspaces.mdx#configure-the-workspace-chart). Other authentication methods can report `null`.

- **Missing assignment or failed enrollment hook.** Look for a failed `prokrust-enroll-` Job in the **System** namespace. Read its logs with `kubectl -n "$SYSTEM_NAMESPACE" logs job/<job-name>`. Check the installed System release, namespace owner and installer permissions. Helm removes successful enrollment Jobs.
- **Pending.** Check the application controller logs for missing workspace permissions or a failed watch. Verify that the [Workspace release](../workspaces.mdx#enroll-the-namespace) installed its role bindings.
- **Draining or Released.** The workspace is leaving the installation. Follow the [removal procedure](./uninstall.md#drain-the-workspace). Leave the controller-owned annotations in place until release.

## Check workspace dependencies

```bash
kubectl -n "$WORKSPACE_NAMESPACE" get prokrustpolicy/default artifactstore/default \
  ballistacluster/default -o json |
  jq '.items[] | {kind, generation: .metadata.generation,
    conditions: [.status.conditions[]? | {type, status, reason, message, observedGeneration}]}'
```

Read each condition only after its `observedGeneration` matches the current generation. A missing or older result can mean the controller has yet to process the change. If it persists, check enrollment and controller logs.

1. **Policy.** If `Accepted=True` and `Ready=False` with reason `Blocked`, read `DependenciesReady`. Check the [policy dependencies](../configuration/policy.md#verify-the-policy) named in the message before investigating a worker.
2. **Artifact store.** If `ProbeHealth=False`, inspect [the probe and its diagnostics](../configuration/storage.md#check-access-before-the-first-snapshot). If no Job exists, check policy readiness and the configured endpoint first.
3. **Ballista.** For an idle on-demand cluster, `Configured=True` can accompany `Ready=False`. If active work needs executors, check [quota and scheduling events](../configuration/compute.md#check-the-current-limits).

## Trace a run

For a training failure, replace `example-run` with the run name. Read the [TrainingRun conditions](/reference/kubernetes/ml.prokrust.ai/v1beta1/trainingrun/#status) before looking for a Pod.

```bash
RUN=example-run
kubectl -n "$WORKSPACE_NAMESPACE" get trainingrun "$RUN" -o json |
  jq '{uid: .metadata.uid, generation: .metadata.generation,
       phase: .status.phase, conditions: .status.conditions,
       failure: .status.failure, workflow: .status.workflowRef}'
```

- If `DependenciesReady` reports `UpstreamFailed`, inspect the query or snapshot named in the message.
- If `LicenseReady` reports `LicenseCapacityUnavailable`, check other active work and earlier attempts that still hold capacity. For `LicensePending`, check activation and the workflow step status below.
- If `workflowRef` is present, replace `example-workflow` with the referenced name. During `Committing`, the controller can still be verifying the result after the workflow finishes.

```bash
WORKFLOW=example-workflow
kubectl -n "$WORKSPACE_NAMESPACE" get workflows.argoproj.io "$WORKFLOW" -o json |
  jq '{uid: .metadata.uid, phase: .status.phase, message: .status.message,
       nodeCount: (.status.nodes | length),
       compressed: ((.status.compressedNodes | length) > 0),
       offloaded: ((.status.offloadNodeStatusVersion | length) > 0)}'
kubectl -n "$WORKSPACE_NAMESPACE" get events --sort-by=.metadata.creationTimestamp
```

After steps start, expect a positive `nodeCount` and both flags to be `false`. If `offloaded` is true, ask the Argo administrator to [check the controller settings](../installation/system.md#how-does-prokrust-recognize-argo). If Argo compressed the workflow or it still needs offloading, review the workflow size with the administrator. Prokrust needs the steps in `status.nodes` to authorize the run.

Compare the workflow UID with the recorded reference. Look for the earliest related failure. Inspect the affected Pod’s events and logs in the workspace namespace. For a failed run, read `status.failure` and correct its cause before submitting another run.

After the fix, repeat the failed check. For training, confirm `Ready=True` on the run and verify the published model. If you need support, include the resource UID, generation, timestamps, conditions and relevant events. Remove tokens, credentials and source data from logs before sharing them.
