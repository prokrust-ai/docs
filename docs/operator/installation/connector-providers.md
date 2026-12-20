---
title: Configure connector providers
sidebar_label: Connector providers
description: Choose a source for the retail tables and grant workspace access.
---

Connectors are optional. Enable one when a team needs to read a source. A **provider** supports one type of data source. A **connection** gives a workspace access to a specific source. For example, the BigQuery controller can manage connections to several projects.

## Choose a provider

The [retail quickstart](/user/retail-quickstart/) reads four Parquet files from [Prokrust datasets](https://github.com/prokrust-ai/datasets/tree/e78434217f72860a6c3c2ba698de0693d5b42c9a/uci-retail/v1). Use the [standalone GitHub provider](#read-public-github-files) to read them directly. If your System uses only bundled providers, [copy the same files to S3](/user/how-to/connect-a-data-source/) and enable S3 below. Both paths use the same graph and prediction query.

## Install the GitHub provider {#read-public-github-files}

The [GitHub connector](/reference/connectors/github/) reads files at a specific commit and checks their length and SHA-256. Public GitHub.com files need no credentials. For private repositories or custom hosts, [prepare a source Secret](/reference/connectors/github/#authenticate-to-github). Both modes require workspace storage.

GitHub is a standalone provider. The bundled charts have no `features.connectors.github` switch. For a local check without Kubernetes, [verify the retail files from source](https://github.com/prokrust-ai/connector-github#verify-the-retail-files).

### Verify the release

Ask your System administrator for [external evidence](https://github.com/prokrust-ai/helm-charts/blob/main/charts/prokrust-system/README.md#external-evidence) that covers the GitHub runtime and every other active or retained connector. System uses this evidence to authorize runtime images. The chart signatures alone cannot authorize a runtime. If you lack this evidence, use the [bundled S3 path](/user/how-to/connect-a-data-source/).

[Verify both GitHub charts](/reference/connectors/github/#verify-the-signed-charts) with Cosign. Keep `GITHUB_CRD_CHART` and `GITHUB_CONTROLLER_CHART` in the same shell. Set [the System and workspace namespaces](./system.md#choose-your-namespaces-and-data-source). Use the same GitHub release for both charts. The [System release](./system.md#choose-a-chart-release) has its own version.

### Install the connection type

Install the CRD once per cluster. If another System already uses it, confirm compatibility with the CRD owner and skip the install command.

```bash
helm install prokrust-github-crds "oci://${GITHUB_CRD_CHART:?Verify the GitHub charts first}" \
  --namespace "${SYSTEM_NAMESPACE:?Set SYSTEM_NAMESPACE}" --create-namespace
kubectl wait --for=condition=Established --timeout=60s crd/githubconnections.sources.prokrust.ai
```

### Enable discovery

Add these settings to [System values](./system.md#optional-source-connectors). Configure the [evidence Secret and digest pins](https://github.com/prokrust-ai/helm-charts/blob/main/charts/prokrust-system/README.md#external-evidence) in the same update.

```yaml
connectors:
  discovery:
    enabled: true
    providers: [github]
```

`connectors.discovery.enabled` makes System read provider registrations in its namespace. List every trusted provider under `connectors.discovery.providers`, including any enabled bundled controllers. Preserve the existing names on upgrade.

[Install System](./system.md#start-the-controllers-and-web-api) or [update the existing installation](../operations/upgrade.md#keep-the-installed-chart).

### Install the controller

Inspect the controller defaults before preparing your values file.

```bash
helm show values "oci://${GITHUB_CONTROLLER_CHART:?Verify the GitHub charts first}"
```

Save only your [workspace access settings](#configure-workspace-access) in `github.yaml`. Put them at the top level. Omit `controllerImage`, `runtimeImage` and `descriptorDigest` so Helm uses the pins in the signed chart.

Allow [network routes](../configuration/networking.md#choose-the-allowed-routes) for workspace storage and [the required GitHub destinations](../configuration/networking.md#github-destinations). [Create the workspace namespace](./system.md#when-to-create-a-namespace-in-advance) before installing the controller.

```bash
helm install connector-github "oci://${GITHUB_CONTROLLER_CHART:?Verify the GitHub charts first}" \
  --namespace "${SYSTEM_NAMESPACE:?Set SYSTEM_NAMESPACE}" -f github.yaml
```

[Check the provider registration](#check-the-provider). Add `githubconnections` and its [staging account](../workspaces.mdx#optional-connector-access) to the workspace before creating a connection.

## Use a bundled provider

| Source | Chart name | Key in `crds.yaml` and `system.yaml` |
| --- | --- | --- |
| Google BigQuery | `connector-bigquery` | `bigquery` |
| Google Cloud Storage | `connector-gcs` | `gcs` |
| Amazon S3 | `connector-s3` | `s3` |
| Apache Iceberg | `connector-iceberg` | `iceberg` |
| Apache Paimon | `connector-paimon` | `paimon` |

The [System chart](https://github.com/prokrust-ai/helm-charts/blob/main/charts/prokrust-system/Chart.yaml) assigns a short key to each bundled connector. In `workspace.yaml`, the examples use the full chart name to label the storage permissions.

For example, to read from BigQuery, make these changes before you install.

1. In [`crds.yaml`](./system.md#install-the-crds), uncomment `features`, `connectors` and `bigquery: true`. Kubernetes can then store `BigQueryConnection` resources.
2. In [`system.yaml`](./system.md#optional-source-connectors), enable the same switch. Uncomment the controller block and change its top-level key from `s3` to `bigquery`. This starts the controller that manages BigQuery connections.
3. In [`workspace.yaml`](../workspaces.mdx#optional-connector-access), enable connectors and uncomment the `bigqueryconnections` row. Under `connectors.artifactAccess`, name the entry `connector-bigquery` and set `serviceAccount.name` to `prokrust-connector-runtime-bigquery`. This gives the runtime an identity for staging data.

Configure [BigQuery source access](https://github.com/prokrust-ai/connector-bigquery) separately from [staging access](../configuration/storage.md#grant-connector-access). For multiple providers, add a separate controller block, connection type and staging account for each.

## Configure workspace access

The controller runs in System. Its runtime reads the files in your workspace. For GitHub, set these keys in the standalone controller values file. For a bundled provider, put the same settings under its key in `system.yaml`, as in the [S3 example](./system.md#optional-source-connectors).

| Controller setting | How to choose it |
| --- | --- |
| `imagePullSecrets` | Name the registry Secret in the System namespace if the controller needs it to pull its image. |
| `controllerApiServerEndpoints` | Use the Kubernetes API destination `cidr` and `port` that the controller can reach. |
| `workspaceRbacBindings` | List only workspaces in this System that need the connector. [Create each namespace](./system.md#when-to-create-a-namespace-in-advance) before installing or upgrading System so Helm can create its RoleBinding there. |
| `runtimeServiceAccountManagers` | When Helm creates the runtime ServiceAccount, list the Workspace installer’s Kubernetes username under its workspace namespace. These users also need Kubernetes RBAC permissions. |
| `runtimeTokenAudiences` | Allow `sts.amazonaws.com` for IRSA. Include any other audience required by your source identity. |
| `egress` | Preserve DNS. Add the [network routes](../configuration/networking.md#choose-the-allowed-routes) for the source, storage and credential endpoints. For S3, include the regional S3 and STS addresses. |
| `runtimeServiceAccountName` | Set `prokrust-connector-runtime-github` for GitHub. Use the same name in [Workspace values](../workspaces.mdx#optional-connector-access). |

The provider installer needs permission to register the provider's ConfigMap. Cluster administrators have this permission. For delegated installation, grant `register` on the provider's ConfigMap to the installer.

## Check the provider

After [installing System](./system.md#start-the-controllers-and-web-api), check each enabled connector. These commands check the GitHub provider. For the bundled S3 path, use `s3connections.aws.sources.prokrust.ai` and `prokrust-connector-s3-registry`.

```bash
kubectl get crd githubconnections.sources.prokrust.ai
kubectl -n "$SYSTEM_NAMESPACE" get configmap prokrust-connector-github-registry -o json |
  jq '.data["registration.json"] | fromjson | {id, release, enabled, controllerNamespace}'
```

Check that `id` matches the provider (`prokrust.ai/github` or `prokrust.ai/s3`) and `release` matches the connector version. Expect `enabled` to be `true` and `controllerNamespace` to match `SYSTEM_NAMESPACE`.

After [installing the workspace](../workspaces.mdx), [check access to the source and staging storage](../workspaces.mdx#check-connector-access-after-installation).
