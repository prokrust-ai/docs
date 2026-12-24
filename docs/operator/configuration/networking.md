---
title: Networking
description: Route Web traffic and allow required connections.
---

A Kubernetes [NetworkPolicy](https://kubernetes.io/docs/concepts/services-networking/network-policies/) controls which network connections a Pod can make or receive. The [System](../installation/system.md#configure-the-system-chart) and [Workspace](../workspaces.mdx#configure-the-workspace-chart) charts start by blocking traffic in both directions for every Pod in their namespaces. They then allow the connections each component needs.

For example, training jobs need to reach the artifact store to read snapshots. They do not need access to every service in your cluster. The network plugin enforces that boundary. If it ignores NetworkPolicy, Kubernetes can accept the rules without restricting traffic.

## Choose the allowed routes

Use the addresses and ports that the network plugin sees at the Pod. Ask the cluster administrator how the plugin handles Service address translation. Record the settings in the existing `system.yaml` and `workspace.yaml` files.

| Traffic | Chart settings |
| --- | --- |
| Pods to DNS | In both charts, match `global.networkPolicy.dns.namespaceSelector` and `podSelector` to the namespace and Pods that serve DNS. For a node-local resolver, add its host address to `global.dnsServerCIDRs` as a `/32` or `/128`. Allow UDP and TCP on port 53. |
| Pods to Kubernetes | In both charts, set `global.networkPolicy.apiServerEndpoints` to the destination ranges and TCP ports. In System, set [each controller’s API endpoints](../installation/connector-providers.md#configure-workspace-access), such as `github.controllerApiServerEndpoints` or `s3.controllerApiServerEndpoints`. |
| GitHub runtime to source files | Allow TCP 443 to the [GitHub destinations](#github-destinations) for the connections this controller serves. |
| Kubernetes to webhooks | In System, set `licensing.webhook.apiServerIngressCIDRs` to the **source** ranges that reach the application controller. The webhook Service maps TCP 443 to 8443. If your cluster routes webhook calls through Konnectivity agents, check `licensing.webhook.allowKonnectivityAgents` instead. |
| Application controller and uninstall Job to license server | In System, set `licensing.serverEgressCIDRs` to the approved ranges for `license.prokrust.ai`. An empty list allows TCP 443 to any destination in these rules. [Check the effective access](../installation/security.md#restrict-and-verify-outbound-traffic). |
| Application controller, Web API and workers to storage | Set `global.networkPolicy.artifactStore.cidrs` and `port` for the storage endpoints. System needs routes to every enrolled workspace's store. Each workspace needs routes to its own store. For managed S3 storage, include the regional dual-stack endpoint ranges. The Workspace chart also uses these ranges to validate resolved addresses. |
| Pods to AWS STS | For IRSA, set `global.networkPolicy.awsAuth.enabled` to `true` in both charts. In [System values](../installation/system.md#system-values), also set `global.awsRegion` to the EKS cluster's Region. In `global.networkPolicy.awsAuth.stsCIDRs`, list each regional STS host as a `/32` or `/128`. Include every required region in System. |

A provider can require separate access to its source. Check the [provider settings](../installation/connector-providers.md) before opening source access to other workloads. When changing a list of ranges, include every destination that must remain reachable. Helm replaces the entire list.

## GitHub destinations

List the approved destination ranges in `github.egress` in `system.yaml`. For [a separate GitHub controller](/operator/operations/independent-connectors/?provider=github#configure-the-provider-controller), set `egress` in its own values file. For hostname rules, use a network plugin that enforces them. Preserve DNS, staging and identity routes when replacing the list.

| Connection | HTTPS destination on TCP 443 |
| --- | --- |
| Public GitHub.com files without a Secret | `raw.githubusercontent.com` |
| GitHub.com with a Secret | `api.github.com` |
| [Enterprise Cloud](https://docs.github.com/en/enterprise-cloud@latest/rest/using-the-rest-api/getting-started-with-the-rest-api#introduction) on `*.ghe.com` | Prefix the repository host with `api.`. For `retail.ghe.com`, allow `api.retail.ghe.com`. |
| [Enterprise Server](https://docs.github.com/en/enterprise-server@latest/rest/using-the-rest-api/getting-started-with-the-rest-api) | Allow the repository host itself. For `github.corp.example`, the runtime uses `https://github.corp.example/api/v3`. |

Configure [the host and Secret](/reference/connectors/github/#authenticate-to-github) on each connection. Enter the repository host there. The runtime derives the API address and uses it for both file access and GitHub App token requests.

## Give users HTTPS access

The Web API serves the browser app at `/ui/` and API requests on the same origin. The System chart creates the internal `prokrust-web-api` Service on TCP 8080.

1. Configure your gateway to terminate TLS for the chosen host. Forward requests to the Service over HTTP. Preserve the request paths.
2. Allow the gateway Pods to reach the Web API Pods on TCP 8080. For a gateway in the System namespace, the chart accepts Pods labeled `prokrust.ai/api-client=true`. Allow the matching gateway egress.
3. For a gateway in another namespace, add a NetworkPolicy in the System namespace. Select `app.kubernetes.io/name=prokrust-web-api` as the destination. In one ingress peer, match **both** the gateway namespace and its Pod labels. Restrict this rule to TCP 8080.

Set `web-api.webApi.browserOrigin` to the exact HTTPS origin that users open, without a path or trailing slash. Replace the example host. Use the [installed chart version](../operations/upgrade.md#keep-the-installed-chart) and keep the other values.

```bash
PROKRUST_URL=https://ml.example.org
helm upgrade prokrust-system oci://ar.prokrust.io/charts/prokrust-system \
  --version "$CHART_VERSION" \
  --namespace "$SYSTEM_NAMESPACE" --reuse-values \
  --set-string "web-api.webApi.browserOrigin=$PROKRUST_URL" --wait --timeout 10m
```

Save the origin in `system.yaml` for future upgrades. Without [OIDC](./oidc.md), browser sessions require one Web API replica. With OIDC, match the provider's callback URL to this origin.

## Check the route

```bash
kubectl -n "$SYSTEM_NAMESPACE" get endpointslices \
  -l kubernetes.io/service-name=prokrust-web-api
curl -fsS -o /dev/null -w '%{http_code}\n' "$PROKRUST_URL/ui/"
```

Expect a backend address and HTTP `200` for the app. If there is no backend, inspect the Web API Deployment and its `/readyz` probe. For a gateway timeout, check both network policies and the upstream port. Sign in and open an authorized workspace to verify API access.

If the app opens but workloads fail, check [license activation](./licensing.md) and the [workspace conditions](../workspaces.mdx#check-the-workspace-defaults). A successful browser request verifies only the path through the gateway.
