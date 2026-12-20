---
title: Configure connector providers
sidebar_label: Connector providers
description: Choose bundled controllers and grant workspace access.
---

Connectors are optional. Enable one when a team needs to read a source. A **provider** supports one type of data source. A **connection** gives a workspace access to a specific source. For example, the BigQuery controller can manage connections to several projects.

## Choose a provider

Choose a provider for each source you want to read. You can use S3 for model storage, for example, and enable only BigQuery as a source.

| Source | Chart name | Key in `crds.yaml` and `system.yaml` |
| --- | --- | --- |
| Generated test data | `connector-synthetic` | `synthetic` |
| Google BigQuery | `connector-bigquery` | `bigquery` |
| Google Cloud Storage | `connector-gcs` | `gcs` |
| Amazon S3 | `connector-s3` | `s3` |
| Apache Iceberg | `connector-iceberg` | `iceberg` |
| Apache Paimon | `connector-paimon` | `paimon` |

The [System chart](https://github.com/prokrust-ai/helm-charts/blob/main/charts/prokrust-system/Chart.yaml) assigns a short key to each bundled connector. In `workspace.yaml`, the examples use the full chart name to label the storage permissions.

For example, to use BigQuery instead of Synthetic, make these changes before you install.

1. In [`crds.yaml`](./system.md#install-the-crds), uncomment `features`, `connectors` and `bigquery: true`. Kubernetes can then store `BigQueryConnection` resources.
2. In [`system.yaml`](./system.md#optional-source-connectors), enable the same switch. Uncomment the controller block and change its top-level key from `synthetic` to `bigquery`. This starts the controller that manages BigQuery connections.
3. In [`workspace.yaml`](../workspaces.mdx#optional-connector-access), enable connectors and uncomment the `bigqueryconnections` row. Under `connectors.artifactAccess`, name the entry `connector-bigquery` and set `serviceAccount.name` to `prokrust-connector-runtime-bigquery`. This gives the runtime an identity for staging data.

Configure [BigQuery source access](https://github.com/prokrust-ai/connector-bigquery) separately from [staging access](../configuration/storage.md#grant-connector-access). For multiple providers, add a separate controller block, connection type and staging account for each.

## Configure workspace access

The [optional Synthetic example](./system.md#optional-source-connectors) uses the following [controller settings](https://github.com/prokrust-ai/helm-charts/blob/main/charts/prokrust-system/README.md#bundled-controllers). The controller runs in System. Its runtime reads data in the workspace.

| Setting in `system.yaml` | How to choose it |
| --- | --- |
| `synthetic.imagePullSecrets` | Name the registry Secret in the System namespace if the controller needs it to pull its image. |
| `synthetic.controllerApiServerEndpoints` | Use the Kubernetes API destination `cidr` and `port` that the controller can reach. |
| `synthetic.workspaceRbacBindings` | List only workspaces in this System that need the connector. [Create each namespace](./system.md#when-to-create-a-namespace-in-advance) before installing or upgrading System so Helm can create its RoleBinding there. |
| `synthetic.runtimeServiceAccountManagers` | When Helm creates the runtime ServiceAccount, list the Workspace installer’s Kubernetes username under its workspace namespace. These users also need Kubernetes RBAC permissions. |
| `synthetic.runtimeTokenAudiences` | Allow `sts.amazonaws.com` for IRSA. Include any other audience required by your source identity. |
| `synthetic.runtimeServiceAccountName` | Keep the default `prokrust-connector-runtime-synthetic` or match the account in [Workspace values](../workspaces.mdx#configure-the-workspace-chart). |

The System installer needs permission to register the provider's ConfigMap. Cluster administrators have this permission. For delegated installation, grant `register` on the provider's ConfigMap to the installer.

## Check the provider

After [installing System](./system.md#start-the-controllers-and-web-api), check each enabled connector. These commands assume you enabled Synthetic. For another source, use its resource name from [Workspace values](../workspaces.mdx#optional-connector-access) and its provider key in the ConfigMap name.

```bash
kubectl get crd syntheticconnections.sources.prokrust.ai
kubectl -n "$SYSTEM_NAMESPACE" get configmap prokrust-connector-synthetic-registry -o json |
  jq '.data["registration.json"] | fromjson | {id, enabled, controllerNamespace}'
```

For Synthetic, expect `id` to be `prokrust.ai/synthetic`, `enabled` to be `true` and `controllerNamespace` to match `SYSTEM_NAMESPACE`. After [installing the workspace](../workspaces.mdx), [check access to the source and staging storage](../workspaces.mdx#check-connector-access-after-installation).
