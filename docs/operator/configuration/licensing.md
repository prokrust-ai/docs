---
title: License activation
description: Verify domain ownership and monitor renewal.
---

Activate the license once in the System namespace. All enrolled workspaces share the installation's licensed capacity. You need the license credential and permission to publish TXT records for the licensed domain.

## Configure the credential

Use the [System namespace](../installation/system.md#choose-your-namespaces-and-data-source) from installation. Create the Secret `prokrust-license-credential` in `SYSTEM_NAMESPACE` with your secret manager. Store the credential in the key `credential`. Keep the value out of Helm files and shell history.

The [System chart](../installation/system.md#configure-the-system-chart) creates [`LicenseActivation/default`](/reference/kubernetes/platform.prokrust.ai/v1beta1/licenseactivation/#spec). The application controller uses the credential to request the first challenge.

- If your Secret has another name, set `licensing.credentialSecret` to that name in `system.yaml` before installation.
- Set `licensing.serverEgressCIDRs` to the approved destination ranges for `license.prokrust.ai`. Keep HTTPS access available for renewal.
- Leave `licensing.identitySecret` and `licensing.entitlementSecret` at their original names. The controller stores the installation key and the signed license in these separate Secrets.

For an installed System awaiting activation, you can correct the credential reference without replacing other settings. Replace `team-license` with your existing Secret name. Set [`CHART_VERSION`](../operations/upgrade.md#keep-the-installed-chart) to keep the installed chart.

```bash
helm upgrade prokrust-system oci://ar.prokrust.io/charts/prokrust-system \
  --version "$CHART_VERSION" \
  --namespace "$SYSTEM_NAMESPACE" --reuse-values \
  --set-string licensing.credentialSecret=team-license --timeout 10m
```

Record the same name in your installation values for future upgrades.

## Prove domain ownership

Read the challenge and the latest [conditions](/reference/kubernetes/platform.prokrust.ai/v1beta1/licenseactivation/#status).

```bash
kubectl -n "$SYSTEM_NAMESPACE" get licenseactivation/default -o json |
  jq '{generation: .metadata.generation, challenge: .status.dnsName,
       value: .status.dnsValue, conditions: .status.conditions}'
```

When the controller supplies both fields, publish the exact `dnsValue` as a TXT record at `dnsName`. If your DNS provider appends the zone name, enter only the part before that suffix. Preserve other TXT values.

```bash
kubectl -n "$SYSTEM_NAMESPACE" wait licenseactivation/default \
  --for=condition=Ready --timeout=10m
```

Expect `Ready=True` with reason `Active` for the current generation. The controller clears the DNS fields after success. If `ActivationPending` persists, check the condition message. Compare the published record with the latest challenge. If there is no challenge, check the credential key and [license server egress](./networking.md).

## Monitor renewal

The controller signs [renewal requests](../installation/security.md#what-does-the-license-server-receive) with the installation key. Normal renewal needs no new DNS record. The hosted service typically schedules renewal every 12 hours. Use the times below to [verify outbound traffic](../installation/security.md#restrict-and-verify-outbound-traffic).

```bash
kubectl -n "$SYSTEM_NAMESPACE" get licenseactivation/default -o json |
  jq '.status | {renewAfter, expiresAt, conditions}'
```

- `renewAfter` tells you when renewal is due. `Renewing=True` with reason `Renewed` means the latest check succeeded, even before renewal is due.
- `Renewing=False` with reason `RenewalFailed` can occur while `Ready=True`. The previous license remains valid until `expiresAt`. Read the message and restore connectivity before that deadline. Check that the next successful renewal advances `expiresAt`.

Preserve the installation identity, entitlement, and `prokrust-license-ledger` ConfigMap during recovery. If the identity is lost, restore the original Secret. A new key cannot authenticate the existing installation.
