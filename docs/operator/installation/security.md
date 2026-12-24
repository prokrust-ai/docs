---
title: Review data access and outbound connections
sidebar_label: Security and data access
description: Check what the license server receives, which services need network access and how to verify the rules.
---

Prokrust trains models and runs predictions in your Kubernetes cluster. You choose the data sources and the [artifact store](../configuration/storage.md) for snapshots, model files and batch results.

**The license server receives no training data, models or predictions.** The System application controller makes outbound HTTPS requests to `license.prokrust.ai` on TCP 443. Licensing requires no inbound connection from Prokrust.

## What does the license server receive?

The controller checks a signed license locally. It normally renews **about every 12 hours per installation**, across all workspaces. Starting a training job or requesting a prediction does not trigger a license server call.

| When | What the installation sends |
| --- | --- |
| [Activation](../configuration/licensing.md#prove-domain-ownership) | The license credential, requested operation, installation ID and public key. The controller sends a challenge ID and signature to verify the DNS record and activate the installation. |
| Renewal | The operation, installation ID, activation ID and public key in [GetChallenge](/reference/api/license-runtime-service/get-challenge/), then the challenge ID and signature in [Renew](/reference/api/license-runtime-service/renew/). |
| [System uninstall](../operations/uninstall.md#retire-the-system-installation) | For an active installation, the removal Job uses the installation and activation IDs, public key and a signed challenge to [release the license slot](/reference/api/license-runtime-service/deactivate/). |

The controller stores the installation private key in a Kubernetes Secret and signs challenges locally. The [licensing API](/reference/api/license-runtime-service/) receives no private key, source credentials, table rows, graph contents, queries, usage reports or logs. The server can see the connection's source IP address.

The hosted service schedules renewal halfway through a grant, normally valid for 24 hours. Grants can be shorter near the license end date. DNS verification and retries can cause more frequent requests. Keep the route available.

If renewal fails, the current grant remains valid until `expiresAt`. After expiry, Prokrust blocks new licensed capacity reservations. [Check renewal status](../configuration/licensing.md#monitor-renewal) and restore connectivity before expiry.

## What else needs access?

| Caller | Destination and purpose |
| --- | --- |
| Helm and cluster nodes | Helm downloads charts from `ar.prokrust.io`. Nodes [pull images](https://kubernetes.io/docs/concepts/containers/images/) from the registries in the manifests, including `ar.prokrust.io` and Docker Hub. New nodes can require fresh pulls. |
| Controllers and workloads | Cluster DNS, the Kubernetes API and internal services. Workers request startup authorization from the controller inside your cluster. |
| Connectors and storage clients | [Configured sources](./connector-providers.md), object storage and any cloud identity services they require. These destinations can be outside the cluster. |
| Web API and browsers | Your installation and, if enabled, your [sign-in provider](../configuration/oidc.md). |

## Review permissions and images

The application controller and Web API can access artifacts in every workspace enrolled in their System. Use [separate Systems](../../architecture.md#the-trusted-system) for teams that cannot share this access. Limit each connector's permissions to the sources it needs.

Before installation, render the [selected charts](./system.md#choose-a-chart-release) with your values. Review cluster-wide roles, admission webhooks and the setup Job in `kube-system`. The Operator verifies workload image digests against signed release information. Scan the images separately for known vulnerabilities.

## Restrict and verify outbound traffic

**By default, the license rules permit TCP 443 to any destination** from the application controller and the uninstall Job. The configured server URL alone does not restrict network access.

1. In [System values](./system.md#system-values), set `licensing.serverEgressCIDRs` to the approved IP ranges for the license service. Update the ranges when addresses change. For hostname restrictions, use a firewall or network plugin that enforces them.
2. Check that your network plugin enforces [Kubernetes NetworkPolicy](https://kubernetes.io/docs/concepts/services-networking/network-policies/). Review every policy that selects the same Pods. Kubernetes combines all allowed destinations. Preserve the [other required routes](../configuration/networking.md#choose-the-allowed-routes).
3. After activation, check the controller's rule and the renewal schedule. Use your [System namespace](./system.md#choose-your-namespaces-and-data-source).

   ```bash
   kubectl -n "$SYSTEM_NAMESPACE" get networkpolicy prokrust-license-server-egress \
     -o json | jq '.spec | {podSelector, egress}'
   kubectl -n "$SYSTEM_NAMESPACE" get licenseactivation/default \
     -o json | jq '{server: .spec.serverUrl, renewAfter: .status.renewAfter, expiresAt: .status.expiresAt}'
   ```

   Expect the approved ranges under `egress[].to`. If `to` is absent, that rule permits any destination on the listed port.

4. Run a prediction with test data. Compare controller and worker network flow logs during the prediction and across a renewal. Expect the controller to contact the license service around `renewAfter`. Prediction workers should have no connections to that service.

Flow logs show destinations and timing. The [API reference](/reference/api/license-runtime-service/) lists the fields in each request.
