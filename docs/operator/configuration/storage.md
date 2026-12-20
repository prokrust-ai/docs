---
title: Artifact storage
description: Choose a store and verify access for each role.
---

Prokrust stores snapshots, model bundles, and batch prediction results in object storage. The workspace's `ArtifactStore/default` identifies the bucket, prefix, and credentials. You can read source tables from BigQuery and keep the resulting artifacts in S3.

**Choose the store before you install the workspace.** Kubernetes rejects changes to `ArtifactStore.spec`, including a different bucket, prefix, or credential reference. To move to another store, prepare a new workspace. Keep the old store accessible while workloads or endpoints still use its artifacts.

## Choose the backend

Reserve a separate prefix for each workspace. For a chart-managed store, use one `workspace.storage` block in [`workspace.yaml`](../workspaces.mdx#configure-the-workspace-chart). Keep credentials out of Helm values.

### Amazon S3 with IAM roles

Use a versioned bucket in the selected AWS Region. This example uses [IAM roles for service accounts (IRSA)](https://docs.aws.amazon.com/eks/latest/userguide/iam-roles-for-service-accounts.html). Pods obtain temporary credentials from AWS Security Token Service (STS).

Give each workspace a writer role and a separate Ballista role. Restrict both roles to the workspace's bucket and prefix. Keep [connector staging](#grant-connector-access) separate. One System can use a different writer role for each workspace.

In `workspace.yaml`, use the following `workspace.storage` settings. Remove any previous `secretName` entries.

```yaml
workspace:
  storage:
    backend: S3
    bucket: example-team-artifacts
    prefix: team/artifacts/
    region: us-east-1
    auth:
      provider: IRSA
      roleArn: arn:aws:iam::123456789012:role/team-writer
    ballistaAuth:
      provider: IRSA
      roleArn: arn:aws:iam::123456789012:role/team-ballista
```

- `workspace.storage.backend` selects S3. Replace `bucket`, `prefix`, and `region` with your bucket name, reserved path, and bucket Region. Use a short, literal prefix without wildcards or IAM policy variables.
- `auth` selects the writer role. The workspace jobs and storage probe use it. The application controller also uses it to verify output, publish artifacts and clean up files. The Web API uses it to read results.
- `ballistaAuth` selects the role for the Ballista scheduler and executors. Allow them to read inputs and write intermediate results. Reserve final publication and cleanup for the writer.
- In each block, `provider` selects the authentication method. Set `roleArn` to the Amazon Resource Name (ARN) of the corresponding IAM role. For IRSA, specify these ARNs only in `workspace.yaml`.

#### Configure IAM trust

IAM permissions specify what a role can do. Its [trust policy](https://docs.aws.amazon.com/eks/latest/userguide/associate-service-account-role.html) specifies who can assume it. Helm configures the Kubernetes accounts. You configure both policies in AWS.

1. [Preview the Workspace chart](#check-access-before-the-first-snapshot) with your values. In `ProkrustPolicy/default`, find the connection rule with `purpose: Artifact`.
2. Group the entries under `auth.workloadIdentityBindings` by `roleArn`. Check each namespace and service account before granting access.
3. In each role's trust policy, use the cluster's OIDC provider. Match the audience (`aud`) to `sts.amazonaws.com` and each subject (`sub`) to `system:serviceaccount:<namespace>:<serviceAccount>`. Use exact names.

In the [example installation](../installation/system.md#choose-your-namespaces-and-data-source), the writer role trusts the listed writer accounts in `analytics`. Include both System accounts in the same trust policy.

- `system:serviceaccount:ml-system:prokrust-application-controller`
- `system:serviceaccount:ml-system:prokrust-web-api`

Replace `ml-system` with `installation.namespace`. System selects the role for each workspace. Leave both System accounts without a fixed IAM role annotation or EKS Pod Identity association.

The Ballista role trusts only `prokrust-ballista-scheduler` and `prokrust-ballista-executor` in the workspace namespace.

**Treat both System accounts as trusted writers.** The Web API requests a read-only session for results. Its service account still has permission to assume the writer role. Protect both accounts and limit who can run Pods under them. [User permissions](./rbac.md) control what individuals can request through the API.

#### Allow access to S3 and STS

For IRSA on EKS, set `global.awsRegion` in [`system.yaml`](../installation/system.md#system-values) to the cluster's Region (`us-west-2` in this example). Set it even if you manage network access outside the chart. The S3 bucket can be in a different Region, such as `us-east-1` in the Workspace example above.

In both `system.yaml` and `workspace.yaml`, merge these settings into `global.networkPolicy`. Keep the [S3 and Kubernetes routes](./networking.md#choose-the-allowed-routes).

```yaml
global:
  networkPolicy:
    awsAuth:
      enabled: true
      stsCIDRs: [192.0.2.40/32]
```

`global.networkPolicy.awsAuth.enabled` enables the AWS authentication rules. Replace `stsCIDRs` with the regional STS addresses that your network plugin sees. Use one host per entry. Include the STS and S3 destinations for all enrolled workspaces in System. Each workspace needs only its own destinations.

If you changed network settings on an installed System, apply your complete System values before enrollment. Use the [installed chart version](../operations/upgrade.md#keep-the-installed-chart).

```bash
helm upgrade prokrust-system oci://ar.prokrust.io/charts/prokrust-system \
  --version "$CHART_VERSION" \
  --namespace "$SYSTEM_NAMESPACE" -f system.yaml \
  --wait --timeout 10m
```

Wait for the controllers and Web API to become available. Check the [rendered workspace settings](#check-access-before-the-first-snapshot) before you enroll.

### Amazon S3 with EKS Pod Identity

[EKS Pod Identity](https://docs.aws.amazon.com/eks/latest/userguide/pod-id-association.html) associates each Kubernetes service account with a fixed IAM role. Use IRSA if workspaces in one System need different writer roles.

- In `workspace.yaml`, set `provider` to `EKSPodIdentity` under both `workspace.storage.auth` and `workspace.storage.ballistaAuth`. Give each a distinct `roleArn`.
- In `system.yaml`, set `artifactCredentials.authMode` to `workload-identity`. Set `provider` to `EKSPodIdentity` and `roleArn` to the writer ARN under both `artifactCredentials.workloadIdentity` and `web-api.webApi.artifactWorkloadIdentity`.
- Create the corresponding service account associations in EKS. Enable `global.networkPolicy.awsAuth.enabled` and `global.networkPolicy.awsAuth.podIdentityAgentEnabled` in both charts so Pods can reach the agent.

### Amazon S3 with access keys

Use separate Secrets for the writer and Ballista in the workspace namespace. Give each Secret the keys `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`. Replace the `auth` and `ballistaAuth` blocks in `workspace.storage` with `auth: {secretName: team-artifact-writer}` and `ballistaAuth: {secretName: team-ballista}`. Substitute your own Secret names.

In System, use `artifactCredentials.authMode: mounted-secret`. Set `artifactCredentials.existingSecret` to a Secret in the System namespace with the writer's keys.

Before installation, check that the rendered [`spec.storage.s3.endpoint`](/reference/kubernetes/platform.prokrust.ai/v1beta1/artifactstore/#storage) matches the `Artifact` rule's endpoint origin. The probe requires an explicit endpoint with Secret credentials. If the chart omits it, use workload identity or supply the complete policy, store, and cluster settings through [`tenantDefaults`](https://github.com/prokrust-ai/helm-charts/blob/main/charts/prokrust-workspace/README.md#upgrade-and-ownership). Choose one method. The chart rejects `tenantDefaults` together with `workspace.storage`.

### Google Cloud Storage

Use Google Application Default Credentials (ADC) for workloads with Google identities.

```yaml
workspace:
  storage:
    backend: GCS
    bucket: example-team-artifacts
    prefix: team/artifacts/
    auth:
      provider: ADC
```

`workspace.storage.backend` selects Google Cloud Storage. Supply your own `bucket` and `prefix`. With `auth.provider: ADC`, each workload uses its own Google identity. Omitting `ballistaAuth` selects ADC for Ballista too. Grant the writer and Ballista ServiceAccounts their respective bucket permissions.

For an ADC-only installation, set `artifactCredentials.authMode` to `workload-identity` in `system.yaml`. Remove the IAM role settings and AWS network rules from both charts. Configure the controller and Web API identities separately. Allow access to the required Google APIs and identity endpoints in both namespaces. For external identity federation, follow the [Workspace chart settings](https://github.com/prokrust-ai/helm-charts/blob/main/charts/prokrust-workspace/README.md#configure-artifact-storage).

## Grant connector access

Skip this section if you have no source connectors. A connector needs its own storage access to read scan plans and stage data. Keep final publication permissions with the writer. For the [example workspace](../workspaces.mdx#prepare-storage), use the namespace and connection UIDs to scope these permissions.

- Allow versioned reads under `team/artifacts/connector-control/<workspace-uid>/<connection-uid>/`.
- Allow reads and writes under `team/artifacts/connector-staging/<workspace-uid>/<connection-uid>/`. Allow the access probe to delete its test objects.

If a connection is recreated, Kubernetes assigns it a [new UID](https://kubernetes.io/docs/concepts/overview/working-with-objects/names/#uids) even if its name stays the same. Grant access to the new paths before the next scan. Retire grants dedicated to the old UID after cleanup completes.

Replace `team/artifacts/` with your prefix. See [connector artifact permissions](https://github.com/prokrust-ai/helm-charts/blob/main/charts/prokrust-workspace/README.md#give-connector-runtimes-artifact-access) for listing and retention settings.

For GitHub, set `connectors.artifactAccess.connector-github.auth` in `workspace.yaml` to match the controller settings under `github` in `system.yaml` or in the standalone chart’s values file. These credentials apply only to staging. For authenticated reads, configure a separate [GitHub source Secret](/reference/connectors/github/#prepare-the-source-secret). For bundled S3, use `connector-s3` as the entry name and put the controller settings under `s3` in `system.yaml`.

| Storage identity | Workspace authentication | Controller settings |
| --- | --- | --- |
| S3 with IRSA | Use the staging role from the [Workspace example](../workspaces.mdx#optional-connector-access). | Include `sts.amazonaws.com` in `runtimeTokenAudiences`. |
| S3 with access keys | Set `secretName` to a dedicated staging Secret such as `prokrust-connector-runtime-artifact-github`. Create it in the workspace before enrollment. | Set `runtimeArtifactCredentialsSecretName` to the same name. |
| Google Cloud Storage | Set `provider` to `ADC`. Grant the runtime ServiceAccount access to the staging prefix. | Allow access to the metadata service and Google APIs. |

When changing identities, replace the previous authentication block. Remove any token audiences the runtime no longer uses.

## Check access before the first snapshot

Use the [installed chart version](../operations/upgrade.md#keep-the-installed-chart) and your workspace namespace. Preview the store and its [workspace policy](./policy.md) together.

```bash
helm template prokrust-workspace oci://ar.prokrust.io/charts/prokrust-workspace \
  --version "$CHART_VERSION" \
  --kube-version "$(kubectl version -o json | jq -er '.serverVersion.gitVersion')" \
  --namespace "$WORKSPACE_NAMESPACE" -f workspace.yaml \
  --show-only templates/tenant-defaults.yaml
```

Compare the storage location and identity references with the policy's `Artifact` rule. For IRSA, check the [role trust policies](#configure-iam-trust) before enrollment.

[Enroll the workspace](../workspaces.mdx#enroll-the-namespace) when they agree. Then inspect the probe.

```bash
kubectl -n "$WORKSPACE_NAMESPACE" get artifactstore/default -o json |
  jq '{generation: .metadata.generation, observed: .status.observedGeneration,
       conditions: .status.conditions, capabilities: .status.capabilities,
       job: .status.probeRef, expires: .status.probeExpiresAt,
       diagnostics: .status.diagnostics}'
```

Expect matching generations and `Ready=True`. Check [`ProbeHealth`](/reference/kubernetes/platform.prokrust.ai/v1beta1/artifactstore/#outcome-probehealth) for the latest result.

- `Fresh` means the probe succeeded. During `Rechecking`, the previous result remains valid for the same identity until `probeExpiresAt`.
- If `Ready` reports `Blocked`, check the policy and the probe Job in `probeRef`. If `ProbeHealth` reports `Failed`, inspect `diagnostics`, the writer credentials, and storage egress.
- The probe tests workspace access. If a job succeeds but System cannot publish or read its results, check the two System accounts in the [writer role trust policy](#configure-iam-trust) for IRSA. Check [storage routes](./networking.md#choose-the-allowed-routes) in the System namespace.
- If the store is ready but scans fail, check the connection's [`ArtifactAccessReady` condition](../workspaces.mdx#check-connector-access-after-installation).

## Retain published artifacts

With [`ManifestLast`](/reference/kubernetes/platform.prokrust.ai/v1beta1/artifactstore/#publication), Prokrust writes the data first and publishes the manifest last. Use the published reference to find a complete result. [`Retain`](/reference/kubernetes/platform.prokrust.ai/v1beta1/artifactstore/#retentionpolicy) sets no expiry. Review bucket lifecycle rules so they preserve every object that a published manifest still references.
