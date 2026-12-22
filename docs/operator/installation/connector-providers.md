---
title: Configure connector providers
sidebar_label: Connector providers
description: Enable a bundled connector, grant workspace access and check provider registration.
---

Connectors are optional. Enable one when a team needs to read a source. A **provider** supports one type of data source. A **connection** gives a workspace access to a specific source. For example, the BigQuery controller can manage connections to several projects.

## Choose a provider

The [current core charts](/reference/#connectors) include twelve optional providers. All are off by default. For the [retail quickstart](/user/retail-quickstart/), [enable GitHub](#read-public-github-files) to read the four public files directly. You can also [copy the same files to S3](/user/how-to/connect-a-data-source/).

Check the [chart release](./system.md#choose-a-chart-release) you plan to use. Earlier releases can have fewer providers.

```bash
for chart in prokrust-crds prokrust-system; do
  helm show chart "oci://ar.prokrust.io/charts/$chart" \
    --version "${CHART_VERSION:?Set CHART_VERSION first}" |
    grep 'condition: features.connectors.'
done
```

If both charts list your provider, [use the bundled charts](#use-a-bundled-provider). If the switch is missing, [upgrade the core charts](../operations/upgrade.md#plan-the-upgrade).

If you cannot upgrade yet or another Helm release owns the provider, see [Install connectors independently](../operations/independent-connectors.mdx). Leave the corresponding core switches off. A core upgrade does not transfer Helm ownership.

## Use a bundled provider

Use the same provider key in `features.connectors` in both charts. In `system.yaml`, put controller settings under the top-level key from this table. In `workspace.yaml`, enable the resource and name its staging entry after the controller chart.

| Source and settings | Provider key | Controller chart | Workspace resource |
| --- | --- | --- | --- |
| [GitHub and GitHub Enterprise](/reference/connectors/github/) | `github` | `connector-github` | `githubconnections` |
| [Amazon Redshift](/reference/connectors/redshift/#source-access) | `redshift` | `connector-redshift` | `redshiftconnections` |
| [Amazon S3](/reference/connectors/s3/) | `s3` | `connector-s3` | `s3connections` |
| [Apache Iceberg](/reference/connectors/iceberg/) | `iceberg` | `connector-iceberg` | `icebergconnections` |
| [Apache Paimon](/reference/connectors/paimon/) | `paimon` | `connector-paimon` | `paimonconnections` |
| [Azure Data Lake Storage Gen2](/reference/connectors/adls/#source-access) | `adls` | `connector-adls` | `adlsconnections` |
| [Databricks SQL](/reference/connectors/databricks/#source-access) | `databricks` | `connector-databricks` | `databricksconnections` |
| [Google BigQuery](/reference/connectors/bigquery/) | `bigquery` | `connector-bigquery` | `bigqueryconnections` |
| [Google Cloud Storage](/reference/connectors/gcs/) | `gcs` | `connector-gcs` | `gcsconnections` |
| [PostgreSQL](/reference/connectors/postgres/#source-access) | `postgres` | `connector-postgres` | `postgresconnections` |
| [Snowflake](/reference/connectors/snowflake/#source-access) | `snowflake` | `connector-snowflake` | `snowflakeconnections` |
| [Synthetic](/reference/connectors/synthetic/) | `synthetic` | `connector-synthetic` | `syntheticconnections` |

System registers enabled bundled controllers automatically when `connectors.discovery.enabled` is `false`, the default. Keep the signed runtime evidence that System supplies. Leave `controllerImage`, `runtimeImage` and `descriptorDigest` at their packaged values.

If discovery is already on, [include every enabled provider](../operations/independent-connectors.mdx#enable-discovery) in `connectors.discovery.providers`.

You can pull stable connector controller and runtime images from `ar.prokrust.io/connectors/` without signing in. Leave the connector's `imagePullSecrets` unset for these images. Keep the [pull Secrets for private Prokrust images](./system.md#image-pull-secrets) in System and each workspace. The connector still needs the access required by your data source.

If an older chart pins a connector under `ar.prokrust.io/prokrust/`, keep its registry credentials until you upgrade. Install the signed chart for the new release so the image path and digest match its release evidence.

## Enable GitHub for the retail quickstart {#read-public-github-files}

The [GitHub connector](/reference/connectors/github/) reads files at a specific commit and checks their length and SHA-256. Public GitHub.com files need no credentials. For private repositories or custom hosts, [prepare a source Secret](/reference/connectors/github/#authenticate-to-github). Both modes require workspace storage.

1. In [`crds.yaml`](./system.md#install-the-crds), set `features.connectors.github: true` once per cluster. This installs `GitHubConnection`.
2. In [`system.yaml`](./system.md#optional-source-connectors), set `features.connectors.github: true`. Configure [controller access](#configure-workspace-access) under `github`. Allow DNS, [GitHub destinations](../configuration/networking.md#github-destinations) and staging access in `github.egress`.
3. In [`workspace.yaml`](../workspaces.mdx#optional-connector-access), enable `githubconnections` in `sources.prokrust.ai`. Use `connector-github` for the staging entry and `prokrust-connector-runtime-github` for its account.

[Check registration](#check-the-provider) after installation. To use another provider, substitute its key, controller chart and workspace resource from the table. Give each runtime its own staging account and configure the source permissions linked above.

## Configure workspace access

The controller runs in System. Its runtime reads the source from your workspace. Put controller settings under the provider key in `system.yaml`, as in the [GitHub example](./system.md#optional-source-connectors).

| Controller setting | How to choose it |
| --- | --- |
| `imagePullSecrets` | For a private controller image, use the registry Secret in System. For a private runtime image, set `global.imagePullSecrets` in the Workspace chart or `imagePullSecrets` on a separately managed ServiceAccount. Public connector images need neither setting. |
| `controllerApiServerEndpoints` | Use the Kubernetes API destination `cidr` and `port` that the controller can reach. |
| `workspaceRbacBindings` | List only workspaces in this System that need the connector. [Create each namespace](./system.md#when-to-create-a-namespace-in-advance) before installing or upgrading System so Helm can create its RoleBinding there. |
| `runtimeServiceAccountManagers` | When Helm creates the runtime ServiceAccount, list the Workspace installer’s Kubernetes username under its workspace namespace. These users also need Kubernetes RBAC permissions. |
| `providerConfig.bindings` | Configure approved workspaces and sources for ADLS, Databricks, Redshift and Snowflake. Use the exact binding fields in the [provider reference](#use-a-bundled-provider). Keep credentials out of Helm values. |
| `runtimeSourceTokenAudience` | Set the audience for a projected source token if the provider requires one. Include that audience in `runtimeTokenAudiences`. |
| `runtimeTokenAudiences` | Allow `sts.amazonaws.com` for IRSA. Include any other audience required by your source identity. |
| `egress` | Preserve DNS. Add the [network routes](../configuration/networking.md#choose-the-allowed-routes) for the source, storage and credential endpoints. For S3, include the regional S3 and STS addresses. |
| `runtimeServiceAccountName` | Use a dedicated account for each provider, such as `prokrust-connector-runtime-github` for GitHub. Use the same name in [Workspace values](../workspaces.mdx#optional-connector-access). |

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
