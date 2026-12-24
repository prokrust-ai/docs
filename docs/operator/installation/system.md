---
title: Install Prokrust with Helm
sidebar_label: System
description: Install the CRDs and System, then add a workspace.
---

Use the three [public Prokrust Helm charts](https://github.com/prokrust-ai/helm-charts/tree/main/charts). Prepare one values file per chart and install the charts in this order.

| Chart | Values file | What it installs |
| --- | --- | --- |
| [`prokrust-crds`](#install-the-crds) | `crds.yaml` | Resource types shared by the cluster |
| [`prokrust-system`](#configure-the-system-chart) | `system.yaml` | Prokrust Operator, Web API and selected connector controllers |
| [`prokrust-workspace`](../workspaces.mdx) | `workspace.yaml` | A team's workload policy, artifact store and compute resources |

Helm pulls the charts directly from `oci://ar.prokrust.io/charts`. Use the same Prokrust release for all three. Install the CRDs once per cluster and the Workspace chart once per team namespace.

The System chart includes signed image information. The Operator automatically verifies workload images and the bundled connectors you enable.

## Before you start

[Review data access and outbound connections](./security.md) before granting permissions. Check the license requests, image sources and network rules for your installation.

Use Helm and `kubectl` with permission to manage namespaces, custom resource definitions (CRDs), admission policies and cluster-wide roles. The System chart also runs a setup Job in `kube-system`. The examples use Bash and `jq`.

| What you need | Why Prokrust needs it |
| --- | --- |
| A Kubernetes network plugin that enforces [NetworkPolicy](https://kubernetes.io/docs/concepts/services-networking/network-policies/) | Prokrust limits which services can reach your workloads and where your workloads can send data. Without enforcement, Kubernetes accepts the rules but the rules have no effect. |
| Argo Workflows | Argo starts the Pods that build snapshots, train models and run predictions. Configure it to watch each workspace namespace. Prokrust needs [step status in the Workflow](#how-does-prokrust-recognize-argo). |
| TLS certificates for webhooks | Kubernetes calls Prokrust to check workload requests. By default, cert-manager issues certificates and supplies the information Kubernetes needs to verify them. |
| A [license credential](../configuration/licensing.md#configure-the-credential) and access to DNS | The controller uses the credential to request a challenge. You publish a TXT record to prove control of the licensed domain. |
| Object storage | Prokrust saves snapshots, models and prediction results here. The example uses Amazon S3. You can [choose another storage setup](../configuration/storage.md#choose-the-backend). |

**Source connectors are optional at installation.** Enable a [connector](./connector-providers.md) when you want to read a data source. For example, you can save models in S3 without enabling the S3 source connector. For the [retail quickstart](/user/retail-quickstart/), enable the [GitHub provider](./connector-providers.md#read-public-github-files) to read the public files directly. If you prefer S3, copy the four files to a versioned bucket.

## Choose your namespaces and data source

:::info[Choose which teams can share a System]

**The application controller and Web API can access all artifact data in every workspace you enroll.** This includes snapshots, models and prediction results. [User permissions](../configuration/rbac.md) limit each user's access. They do not limit the [System's access](../../architecture.md#the-trusted-system).

If teams cannot share this access, install separate Systems. Give each System its own namespace, workspaces and storage permissions.

:::

Bind each connector controller only to workspaces in its System. [Activate the license](#activate-the-license) for each installation. Systems in one cluster share cluster administrators and one compatible set of CRDs. Coordinate CRD upgrades across Systems.

For one System and one workspace, use two dedicated namespaces. Both charts block incoming and outgoing traffic by default for **all Pods in their namespace**, then allow specific connections. Installing into a shared namespace can interrupt other applications.

`ml-system` and `analytics` are examples. Choose your own names and use them in the commands and values files.

```bash
export SYSTEM_NAMESPACE=ml-system
export WORKSPACE_NAMESPACE=analytics
kubectl config current-context
```

Check that the context points to the right cluster. The install commands use [`--create-namespace`](https://helm.sh/docs/helm/helm_install/). Helm creates the namespace named by `--namespace` if it does not exist.

In this example, the CRD and System releases share the System namespace. The Workspace release uses the team's namespace. Prokrust sets the [workspace labels and annotations](../workspaces.mdx#namespace-labels-and-annotations) automatically during enrollment.

You can pull stable charts from `oci://ar.prokrust.io/charts` without signing in. Kubernetes needs separate [access to private images](#image-pull-secrets).

## Choose a chart release

If this is the first Prokrust installation in your cluster, select the latest stable System chart once. Keep `CHART_VERSION` in the same shell for all three installs. This prevents [Helm](https://helm.sh/docs/helm/helm_install/) from selecting a different release between commands.

```bash
CHART_VERSION=$(helm show chart oci://ar.prokrust.io/charts/prokrust-system | awk '/^version:/ {print $2}')
echo "$CHART_VERSION"
```

If the cluster already has Prokrust CRDs, skip that command. Ask the CRD owner for the installed chart version and set `CHART_VERSION` to that value. To add a workspace to an existing System, [read the installed System version](../operations/upgrade.md#keep-the-installed-chart) instead.

### Check Kubernetes compatibility

Compare the Kubernetes server version with the `kubeVersion` range in each chart before you install or upgrade.

```bash
kubectl version -o json | jq -er '.serverVersion.gitVersion'
for chart in prokrust-crds prokrust-system prokrust-workspace; do
  helm show chart "oci://ar.prokrust.io/charts/$chart" \
    --version "${CHART_VERSION:?Set CHART_VERSION first}" |
    grep -E '^(name|version|kubeVersion):'
done
```

Continue only if all three charts show the release you chose and support your server version. A lower bound with `>=` includes that version. An upper bound with `<` excludes it.

## Install the CRDs

The CRD chart defines the resources Kubernetes can store, including graphs and training runs. Install it once per cluster. If the cluster already has the CRDs, ask their owner to enable any missing connection types and skip the install command.

Save the following as `crds.yaml`. Leave all lines commented for the core resources only. To add connection types, uncomment `features`, `connectors` and each provider you need.

```yaml
# features:
#   connectors:
#     github: true      # GitHub and GitHub Enterprise
#     adls: true        # Azure Data Lake Storage Gen2
#     bigquery: true    # Google BigQuery
#     databricks: true  # Databricks SQL
#     gcs: true         # Google Cloud Storage
#     iceberg: true     # Apache Iceberg
#     paimon: true      # Apache Paimon
#     postgres: true    # PostgreSQL
#     redshift: true    # Amazon Redshift
#     s3: true          # Amazon S3
#     snowflake: true   # Snowflake
#     synthetic: true   # Synthetic
```

For example, `features.connectors.github` adds the `GitHubConnection` resource type. The System chart uses the same switch to install its controller. Check [which providers your release includes](./connector-providers.md#choose-a-provider) before enabling them. Leave the switch off if a separate chart already owns the CRD.

```bash
helm install prokrust-crds oci://ar.prokrust.io/charts/prokrust-crds \
  --version "$CHART_VERSION" \
  --namespace "$SYSTEM_NAMESPACE" --create-namespace -f crds.yaml
```

## When to create a namespace in advance

**System namespace.** The CRD install command above creates this namespace if needed. If you skipped that step and the namespace is missing, run `kubectl create namespace "$SYSTEM_NAMESPACE"`.

Before installing System, create the [license Secret](../configuration/licensing.md#configure-the-credential) named `prokrust-license-credential` in the System namespace. Store the license credential under the key `credential`.

**Workspace namespace.** Let Helm create it when you [install the Workspace chart](../workspaces.mdx#enroll-the-namespace) unless another step needs it first. In these cases, run `kubectl create namespace "$WORKSPACE_NAMESPACE"` if the namespace is missing.

- **Connector access.** If a connector lists the namespace in [`workspaceRbacBindings`](./connector-providers.md#configure-workspace-access), create it before installing System. System creates a RoleBinding there to grant the connector access.
- **Workspace Secrets.** Create the namespace before adding Secrets for image pulls or [S3 access keys](../configuration/storage.md#amazon-s3-with-access-keys).

### Image pull Secrets

Core images under `ar.prokrust.io/prokrust/` require registry access. Stable connector images under `ar.prokrust.io/connectors/` are public. Keep your pull Secrets for core workloads even when all enabled connectors are public.

If the cluster already provides registry access, leave `imagePullSecrets` commented out. Otherwise, open the active license in [My Prokrust](https://my.prokrust.ai/) and select **Download pull secret**. This works for customer and beta licenses before activation. Each organization member gets a separate credential for each license.

Keep `prokrust-pull.json` private. From the download directory, create the Secret in System and each workspace. Create the namespaces first.

```bash
for namespace in "${SYSTEM_NAMESPACE:?Set SYSTEM_NAMESPACE}" "${WORKSPACE_NAMESPACE:?Set WORKSPACE_NAMESPACE}"; do
  kubectl create secret generic prokrust-pull \
    --namespace="$namespace" \
    --type=kubernetes.io/dockerconfigjson \
    --from-file=.dockerconfigjson=prokrust-pull.json \
    --dry-run=client -o yaml | kubectl apply --server-side -f -
done
```

Uncomment `global.imagePullSecrets` in the System and Workspace values files. Use `prokrust-pull` as the Secret name. Delete the downloaded file after import. Never commit it or the Kubernetes Secret to source control.

You can download each credential once. If you lose it, select **Replace pull secret** and repeat the command in every affected namespace. Replacement stops new pulls with the previous credential. Check the expiration date in My Prokrust. If a member leaves, switch their installations to another member's credential before removing them.

## Configure the System chart

Before you write `system.yaml`, identify which network connections to allow, which controller runs jobs and how Prokrust will access storage.

### Which connections are required?

The controllers call the Kubernetes API to watch resources. The API server also calls back into Prokrust to check requests. These calls go in opposite directions and can use different IP addresses.

| Traffic | What to configure |
| --- | --- |
| Controllers to Kubernetes | **Required.** Set `global.networkPolicy.apiServerEndpoints` to the API addresses and ports that the Pods use. |
| Kubernetes to Prokrust | **Required for direct webhook calls.** Set `licensing.webhook.apiServerIngressCIDRs` to the source ranges your cluster uses for those calls. |
| Prokrust to storage | **Required.** Allow the storage endpoints in `global.networkPolicy.artifactStore.cidrs`. |
| Prokrust to the license server | Allow outbound HTTPS to `license.prokrust.ai` on TCP 443. [Restrict the destination ranges](./security.md#restrict-and-verify-outbound-traffic) with `licensing.serverEgressCIDRs`. By default the license rules permit any destination on this port. |

Use the IP ranges your network plugin sees. The [networking guide](../configuration/networking.md#choose-the-allowed-routes) covers DNS, storage and cloud authentication.

### How does Prokrust recognize Argo?

Argo uses a Kubernetes service account to update workflows and create Pods. Prokrust checks that account on each request. If the username is wrong, Prokrust can reject jobs from Argo.

Set `workflowIntegrity.argoControllerUsername` if you use a **shared Argo controller or a custom service account**. You can omit it if Argo uses `argo-workflows-workflow-controller` in each workspace namespace.

Read the [Kubernetes username](https://kubernetes.io/docs/reference/access-authn-authz/authentication/#service-account-tokens) from the controller Deployment. Replace the example Argo namespace and Deployment name. Copy the output into `system.yaml`.

```bash
kubectl -n argo get deployment argo-workflows-workflow-controller \
  -o jsonpath='system:serviceaccount:{.metadata.namespace}:{.spec.template.spec.serviceAccountName}{"\n"}'
```

Prokrust needs the steps in `status.nodes` to authorize training and batch predictions. Leave [`ALWAYS_OFFLOAD_NODE_STATUS`](https://argo-workflows.readthedocs.io/en/latest/environment-variables/) unset or `false` on the Argo controller. Argo can still [compress large workflows](https://argo-workflows.readthedocs.io/en/latest/offloading-large-workflows/) even when database offloading is off. If a run stalls, [check where Argo stored the steps](../operations/troubleshoot.md#trace-a-run).

### How does Prokrust access stored data?

**Storage access is required.** The workspace chooses the bucket and credentials. The application controller writes files there, and the Web API reads results.

This example uses Amazon S3 with [IAM roles for service accounts (IRSA)](../configuration/storage.md#amazon-s3-with-iam-roles). System uses the writer role of the workspace it is processing. Set the role in `workspace.yaml` only.

Allow access to S3 and AWS Security Token Service (STS) in each Region your workspaces use. STS issues temporary credentials.

**Required for IRSA on Amazon EKS.** Set `global.awsRegion` in `system.yaml` to the cluster's Region. The controllers use this value to check the Region that EKS sets on worker Pods.

**Using access keys or Google Cloud Storage?** Follow the [instructions for your storage provider](../configuration/storage.md#choose-the-backend). Those setups need different System settings.

### System values

Save this example as `system.yaml`. Replace the EKS Region, network addresses and Argo username with your own values.

```yaml
global:
  awsRegion: us-west-2  # Region of the EKS cluster.
  # imagePullSecrets:
  #   - name: prokrust-pull  # Optional System pull Secret.
  networkPolicy:
    apiServerEndpoints:    # Where controllers send Kubernetes requests.
      - cidr: 192.0.2.10/32
        port: 443
    artifactStore:
      cidrs: [198.51.100.0/24]  # Regional S3 endpoints.
    awsAuth:
      enabled: true
      stsCIDRs: [192.0.2.40/32]  # STS issues temporary AWS credentials.

licensing:
  serverEgressCIDRs: [203.0.113.10/32]  # Replace with approved license server ranges.
  webhook:
    apiServerIngressCIDRs: [192.0.2.20/32]  # Where webhook calls come from.

workflowIntegrity:
  # Kubernetes username of the Argo controller.
  argoControllerUsername: system:serviceaccount:argo:argo-workflows-workflow-controller
```

For details, see [network settings](../configuration/networking.md#choose-the-allowed-routes) and [IAM roles for storage](../configuration/storage.md#amazon-s3-with-iam-roles).

### Optional source connectors

Skip this section if you do not need a source yet. For bundled providers, append the following to `system.yaml`. Uncomment the switches for the controllers this System needs. First check that each connection type is installed in the cluster. Keep the switch off for [independently managed controllers](../operations/independent-connectors.mdx).

The `connector-github` chart uses `github` as its [System values key](./connector-providers.md#choose-a-provider). Replace `analytics` with your workspace namespace in both places. [Create that namespace](#when-to-create-a-namespace-in-advance) before installing System. Run `kubectl auth whoami` as the Workspace installer and use the reported username in place of `alice@example.com`.

```yaml
# features:
#   connectors:
#     github: true      # GitHub and GitHub Enterprise
#     adls: true        # Azure Data Lake Storage Gen2
#     bigquery: true    # Google BigQuery
#     databricks: true  # Databricks SQL
#     gcs: true         # Google Cloud Storage
#     iceberg: true     # Apache Iceberg
#     paimon: true      # Apache Paimon
#     postgres: true    # PostgreSQL
#     redshift: true    # Amazon Redshift
#     s3: true          # Amazon S3
#     snowflake: true   # Snowflake
#     synthetic: true   # Synthetic

## connector-github
# github:
#   imagePullSecrets:  # Only for a private controller image.
#     - name: registry-credentials
#   controllerApiServerEndpoints:  # Same API destination as System.
#     - cidr: 192.0.2.10/32
#       port: 443
#   workspaceRbacBindings: [analytics]  # Workspaces this controller watches.
#   runtimeServiceAccountManagers:
#     analytics: [alice@example.com]   # Who can manage the runtime account.
#   runtimeTokenAudiences: [sts.amazonaws.com]  # For S3 staging with IRSA.
```

For GitHub, set `github.egress` to allow [GitHub destinations](../configuration/networking.md#github-destinations), DNS and staging access. For another source, copy the controller block under its [provider key](./connector-providers.md#use-a-bundled-provider), such as `s3`. Review [workspace permissions and source settings](./connector-providers.md#configure-workspace-access) for each controller.

## Start the controllers and Web API

```bash
helm install prokrust-system oci://ar.prokrust.io/charts/prokrust-system \
  --version "$CHART_VERSION" \
  --namespace "$SYSTEM_NAMESPACE" --create-namespace -f system.yaml --timeout 10m
```

Wait for the deployments in the dedicated System namespace. License activation requires a DNS record that you create in the next step.

```bash
kubectl -n "$SYSTEM_NAMESPACE" wait deployment --all --for=condition=Available --timeout=10m
kubectl -n "$SYSTEM_NAMESPACE" get deployments
```

Check that the Operator controllers, Web API and each selected connector have their requested replicas ready. If a Pod stays pending, [check its events](../operations/troubleshoot.md#check-the-system).

## Activate the license

Read the [DNS challenge](../configuration/licensing.md) for your installation.

```bash
kubectl -n "$SYSTEM_NAMESPACE" get licenseactivation/default -o json |
  jq '.status | {dnsName, dnsValue, conditions}'
```

Publish a TXT record at `dnsName` with the exact `dnsValue`. The controller checks DNS automatically.

```bash
kubectl -n "$SYSTEM_NAMESPACE" wait licenseactivation/default \
  --for=condition=Ready --timeout=10m
```

When the license is active, [install the Workspace chart](../workspaces.mdx).
