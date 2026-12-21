---
title: Configure connector providers
sidebar_label: Connector providers
description: Enable any of twelve bundled connector providers, grant workspace access or use a separate controller.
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

If both charts list your provider, [use the bundled charts](#use-a-bundled-provider). If the switch is absent, [upgrade the core charts](../operations/upgrade.md#plan-the-upgrade) or install [GitHub](#install-github-separately) or a [database, warehouse or lake provider](#standalone-sources) separately.

If another Helm release owns a CRD or controller, leave its corresponding core switch off. A core upgrade does not transfer Helm ownership.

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

If you also install separate controllers, [enable discovery](#enable-discovery). When discovery is on, `connectors.discovery.providers` must include every trusted separate provider and every enabled bundled provider. Its default list contains only `bigquery`, `gcs`, `iceberg`, `paimon`, `s3` and `synthetic`. Add the other keys you use explicitly.

You can pull stable connector controller and runtime images from `ar.prokrust.io/connectors/` without signing in. Leave the connector's `imagePullSecrets` unset for these images. Keep the [pull Secrets for private Prokrust images](./system.md#image-pull-secrets) in System and each workspace. The connector still needs the access required by your data source.

If an older chart pins a connector under `ar.prokrust.io/prokrust/`, keep its registry credentials until you upgrade. Install the signed chart for the new release so the image path and digest match its release evidence.

## Enable GitHub for the retail quickstart {#read-public-github-files}

The [GitHub connector](/reference/connectors/github/) reads files at a specific commit and checks their length and SHA-256. Public GitHub.com files need no credentials. For private repositories or custom hosts, [prepare a source Secret](/reference/connectors/github/#authenticate-to-github). Both modes require workspace storage.

1. In [`crds.yaml`](./system.md#install-the-crds), set `features.connectors.github: true` once per cluster. This installs `GitHubConnection`.
2. In [`system.yaml`](./system.md#optional-source-connectors), set `features.connectors.github: true`. Configure [controller access](#configure-workspace-access) under `github`. Allow DNS, [GitHub destinations](../configuration/networking.md#github-destinations) and staging access in `github.egress`.
3. In [`workspace.yaml`](../workspaces.mdx#optional-connector-access), enable `githubconnections` in `sources.prokrust.ai`. Use `connector-github` for the staging entry and `prokrust-connector-runtime-github` for its account.

[Check registration](#check-the-provider) after installation. To use another provider, substitute its key, controller chart and workspace resource from the table. Give each runtime its own staging account and configure the source permissions linked above.

## Install GitHub separately

Use this path for an earlier release without the GitHub switch or an independently managed controller. For a local check without Kubernetes, [verify the retail files from source](https://github.com/prokrust-ai/connector-github#verify-the-retail-files).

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

## Install a standalone warehouse, database or lake provider {#standalone-sources}

Use this path when your release lacks the provider switch or you manage the provider separately. Install its CRD once per cluster and its controller once per System namespace. Leave the matching switches off in the core charts.

Use [workspace access settings](#configure-workspace-access) at the top level of the standalone controller values file.

| Source and required access | Provider key | Reads | Authentication |
| --- | --- | --- | --- |
| [Amazon Redshift](/reference/connectors/redshift/#source-access) | `redshift` | A cluster or Serverless table | AWS role with IAM database credentials or a Secrets Manager secret |
| [Azure Data Lake Storage Gen2](/reference/connectors/adls/#source-access) | `adls` | One approved CSV or Parquet file | Entra federation or application client secret |
| [Databricks SQL](/reference/connectors/databricks/#source-access) | `databricks` | A managed Delta table in Unity Catalog | Federation, OAuth client credentials or personal access token |
| [PostgreSQL](/reference/connectors/postgres/#source-access) | `postgres` | An ordinary permanent table | TLS client certificate or password |
| [Snowflake](/reference/connectors/snowflake/#source-access) | `snowflake` | A native table | Federation or programmatic access token |

### Install the verified CRD

Choose the [System and workspace namespaces](./system.md#choose-your-namespaces-and-data-source). [Verify both charts](/reference/connectors/standalone/#verify-both-signatures) for one provider. Stay in that shell for the remaining commands. If the CRD already exists, confirm compatibility with its owner and skip the first command.

```bash
helm install "prokrust-$PROVIDER-crds" "oci://${CRD_CHART:?Verify both charts first}" \
  --namespace "${SYSTEM_NAMESPACE:?Set SYSTEM_NAMESPACE}" --create-namespace
kubectl wait --for=condition=Established --timeout=60s \
  "crd/${PROVIDER}connections.$SOURCE_GROUP"
```

### Authorize discovery and the runtime

Set `connectors.discovery.enabled` to `true` in [System values](./system.md#optional-source-connectors). Add the provider key to `connectors.discovery.providers`. Preserve every trusted provider still in use. Update the [System evidence Secret and digest pins](https://github.com/prokrust-ai/helm-charts/blob/main/charts/prokrust-system/README.md) to cover the new runtime and all active or retained versions.

[Install System](./system.md#start-the-controllers-and-web-api) or [upgrade the existing installation](../operations/upgrade.md#keep-the-installed-chart). [Create the workspace namespace](./system.md#when-to-create-a-namespace-in-advance) before installing the provider.

### Configure the provider controller

Review the signed chart defaults. Create one values file named after the provider key, for example `postgres.yaml`.

```bash
helm show values "oci://${CONTROLLER_CHART:?Verify both charts first}"
```

1. Set the [workspace access settings](#configure-workspace-access). Use `prokrust-connector-runtime-<provider>` for `runtimeServiceAccountName`. Keep `protectRuntimeRoots` enabled. Preserve `controllerImage`, `runtimeImage` and `descriptorDigest` from the chart by omitting those keys from your file.
2. Follow the source access link in the table above. For each source that requires a binding, add the exact non-secret connection settings to `providerConfig.bindings`. Databricks also needs the result storage hosts. PostgreSQL checks the destination against its source Secret.
3. For a projected source token, set `runtimeSourceTokenAudience` and include that value in `runtimeTokenAudiences`. Otherwise, omit `runtimeSourceTokenAudience`. Keep any audiences required for staging. Allow [network access](../configuration/networking.md#choose-the-allowed-routes) to both source and staging endpoints. Keep source credentials out of Helm values.

Install the controller in the System namespace. Check its registration against the signed release.

```bash
helm install "connector-$PROVIDER" "oci://$CONTROLLER_CHART" \
  --namespace "$SYSTEM_NAMESPACE" -f "$PROVIDER.yaml"
kubectl -n "$SYSTEM_NAMESPACE" get configmap "prokrust-connector-$PROVIDER-registry" -o json |
  jq -e --arg id "prokrust.ai/$PROVIDER" --arg version "$CONNECTOR_VERSION" --arg ns "$SYSTEM_NAMESPACE" \
    '.data["registration.json"] | fromjson |
      .id == $id and .release == $version and .enabled == true and .controllerNamespace == $ns'
```

Expect `true`. In [Workspace values](../workspaces.mdx#optional-connector-access), enable the corresponding connection resource and grant the runtime its own staging account. After workspace installation, [choose a connection](/user/how-to/connect-a-data-source/#choose-a-connection) and adapt the provider’s example.

### Check source access separately

[Inspect the current generation and conditions](../workspaces.mdx#check-connector-access-after-installation) using your connection’s resource and name. If `ConfigValid` reports `InvalidConnectionSpec`, compare the immutable spec with the provider’s connection fields. If `CredentialsValid` reports `CredentialBindingUnavailable`, check the workspace Secret name.

A valid credential reference cannot confirm remote access. [Probe the source](/reference/api/provider-catalog-service/probe-source-connection/) and [inspect one table or file](/reference/api/provider-catalog-service/inspect-connector-source/). To verify staging, scan a small test table or file and compare the row count and values with the source.

## Configure workspace access

The controller runs in System. Its runtime reads the source from your workspace. Put controller settings under the provider key in `system.yaml`, as in the [GitHub example](./system.md#optional-source-connectors). For a separate controller, set these keys at the top level of its own values file. For example, `snowflake.providerConfig.bindings` in System becomes `providerConfig.bindings` in the Snowflake chart.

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
