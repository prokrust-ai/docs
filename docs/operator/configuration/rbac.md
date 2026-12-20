---
title: Grant workspace access
sidebar_label: RBAC and workspace access
description: Grant read-only access or let trusted users submit training and batch runs in one workspace.
---

Give members of an OIDC group permission to list and read table definitions in one workspace. They can inspect the definitions without permission to change them or start a snapshot.

Use a [working OIDC sign-in](./oidc.md#test-sign-in) and an [enrolled workspace](../workspaces.mdx#enroll-the-namespace). Use the [installed chart version](../operations/upgrade.md#keep-the-installed-chart) and your existing `workspace.yaml`. This example uses the provider `sso`, group `table-readers` and ServiceAccount `table-reader`. Replace them with your own names.

These permissions apply to users. The [trusted System](../../architecture.md#the-trusted-system) has its own access to artifacts across all its workspaces.

Three checks determine user access.

| Question | Who sets the answer? |
| --- | --- |
| Which accounts can the Web API offer? | The System administrator approves each workspace and account pair. |
| Which users can select an approved account? | The workspace administrator matches provider claims in a `ProkrustAccessBinding`. |
| What can they do with it? | Kubernetes checks the roles bound to the selected ServiceAccount. |

## Create a read-only account

Choose a new ServiceAccount for people. Keep controller, workflow and cloud identities separate. As a workspace administrator, create the account and its namespaced role.

```bash
kubectl -n "$WORKSPACE_NAMESPACE" create serviceaccount table-reader
kubectl -n "$WORKSPACE_NAMESPACE" create role read-tables \
  --verb=get,list --resource=tables.data.prokrust.ai
kubectl -n "$WORKSPACE_NAMESPACE" create rolebinding read-tables \
  --role=read-tables --serviceaccount="$WORKSPACE_NAMESPACE:table-reader"
```

`list` lets the account enumerate tables. `get` lets it read one definition. The binding limits this role to the chosen namespace. Kubernetes combines all applicable grants. Check for other bindings before you approve the account.

## Match a group to the account

Merge these settings into `workspace.yaml`. Preserve any existing accounts and bindings.

```yaml
access:
  serviceAccounts:
    - table-reader
  bindings:
    read-tables:
      providerRef: sso
      serviceAccountRef:
        name: table-reader
      rule: "'table-readers' in groups"
```

- `access.serviceAccounts` lists existing accounts the Web API may inspect and impersonate in this namespace. Add each by name. The Workspace chart grants the Web API permission to list access bindings here.
- `access.bindings.read-tables` creates a [`ProkrustAccessBinding`](/reference/kubernetes/platform.prokrust.ai/v1beta1/prokrustaccessbinding/#spec) named `read-tables`. Its name is independent of the Kubernetes RoleBinding.
- `providerRef` matches the provider ID under `global.oidc.providers`. `serviceAccountRef.name` must match an entry in `access.serviceAccounts`.
- `rule` is a Common Expression Language (CEL) expression. Only `true` grants access. This rule tests the groups from the provider’s `groupsClaim`. To select one person, use an expression such as `subject == 'user-427'` with the provider’s stable subject identifier.

Apply the Workspace settings first. A missing permission to list bindings in an approved workspace can prevent the Web API from listing any workspace choices.

```bash
helm upgrade prokrust-workspace oci://ar.prokrust.io/charts/prokrust-workspace \
  --version "$CHART_VERSION" \
  --namespace "$WORKSPACE_NAMESPACE" -f workspace.yaml --timeout 10m
kubectl -n "$WORKSPACE_NAMESPACE" get prokrustaccessbinding read-tables -o yaml
```

Compare the provider, rule and account in `spec` with the values above. The binding has no status field.

## Approve the account in System

As a System administrator, add the pair under `global.oidc.targets` in `system.yaml`. Keep all other OIDC settings and approved pairs. Replace `analytics` with the actual value of `WORKSPACE_NAMESPACE`.

```yaml
global:
  oidc:
    revision: 2
    targets:
      - namespace: analytics
        serviceAccount: table-reader
```

`global.oidc.targets[].namespace` selects the enrolled workspace. `serviceAccount` selects the account in that namespace. Use a new `global.oidc.revision` greater than the current value. This example follows the initial revision in the sign-in guide.

[Apply the System settings](./oidc.md#apply-the-system-settings). Wait for the Web API rollout before testing access.

## Check allowed and denied actions

Run these checks as an administrator who can impersonate both accounts.

```bash
broker="system:serviceaccount:$SYSTEM_NAMESPACE:prokrust-web-api"
reader="system:serviceaccount:$WORKSPACE_NAMESPACE:table-reader"
kubectl -n "$WORKSPACE_NAMESPACE" auth can-i list prokrustaccessbindings.platform.prokrust.ai --as="$broker"
kubectl -n "$WORKSPACE_NAMESPACE" auth can-i impersonate serviceaccounts/table-reader --as="$broker"
kubectl -n "$WORKSPACE_NAMESPACE" auth can-i list tables.data.prokrust.ai --as="$reader"
kubectl -n "$WORKSPACE_NAMESPACE" auth can-i create tables.data.prokrust.ai --as="$reader"
```

Expect three `yes` answers. The last check should print `no` and return a nonzero exit code. If it prints `yes`, inspect other RoleBindings and ClusterRoleBindings for the account and its groups.

Sign in again as a member of `table-readers`. If prompted, select the workspace and `table-reader` account. On first sign-in, the Web app selects the only available choice automatically. Verify that a user outside the group with no other matching binding cannot select that account.

If the workspace is missing, check [enrollment](../workspaces.mdx#enroll-the-namespace), the approved pair and the groups supplied at sign-in. If the workspace appears but a request is forbidden, check the verb and resource for the selected account.

## Allow training and batch predictions

Keep `table-reader` read-only. Use a separate [namespaced Role](https://kubernetes.io/docs/reference/access-authn-authz/rbac/) for trusted users who submit runs with `kubectl`. The example assumes a ready prediction query, a published graph snapshot and output in the workspace artifact store.

Save the following as `run-models.yaml`. For the [S3 path](/user/how-to/connect-a-data-source/), substitute `s3connections` in API group `aws.sources.prokrust.ai` and use `uci-retail-s3`. Only grant access to the selected source.

The Operator checks the submitter’s permission to create workflows and publish models during execution. Grant these permissions only to people you trust to run workloads in this workspace.

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: run-models
rules:
  - apiGroups: [ml.prokrust.ai]
    resources: [trainingruns, predictionruns]
    verbs: [create, get, watch]
  - apiGroups: [ml.prokrust.ai]
    resources: [models]
    verbs: [create, get]
  - apiGroups: [ml.prokrust.ai]
    resources: [predictionqueries]
    verbs: [get]
  - apiGroups: [data.prokrust.ai]
    resources: [graphsnapshots]
    verbs: [get]
  - apiGroups: [platform.prokrust.ai]
    resources: [artifactstores]
    resourceNames: [default]
    verbs: [get]
  - apiGroups: [argoproj.io]
    resources: [workflows]
    verbs: [create]
```

Each rule names an API group, the resources it covers and the actions it allows. Users can submit and watch named runs, read the inputs and use the resulting model. The `resourceNames` restriction limits the artifact store lookup to `default`. Creating queries, preparing snapshots, exporting to a connector and deploying endpoints need additional permissions.

Replace `model-authors` with the group name your Kubernetes cluster recognizes. Apply the role and bind it in the team's workspace.

```bash
kubectl -n "$WORKSPACE_NAMESPACE" apply -f run-models.yaml
kubectl -n "$WORKSPACE_NAMESPACE" create rolebinding run-models \
  --role=run-models --group=model-authors
```

Give users the workspace namespace and the names of the query and snapshot. Ask them to run these checks with their own Kubernetes identity before they [train a model](../../user/how-to/train-a-model.mdx).

```bash
kubectl -n "$WORKSPACE_NAMESPACE" auth can-i create trainingruns.ml.prokrust.ai
kubectl -n "$WORKSPACE_NAMESPACE" auth can-i create workflows.argoproj.io
kubectl -n "$WORKSPACE_NAMESPACE" auth can-i create models.ml.prokrust.ai
kubectl -n "$WORKSPACE_NAMESPACE" auth can-i create predictionruns.ml.prokrust.ai
```

Expect four `yes` answers. For a denial, check the namespace and the user's group membership.

**Web access.** The Web API uses the selected ServiceAccount. Bind the role to a separate approved account and [map the group](#match-a-group-to-the-account). Grant `list` on the resource types users need to browse. To read training reports with workspace IRSA, also grant `get` on `prokrustpolicies.platform.prokrust.ai/default`. Share the Web address, sign-in provider, workspace, account and enabled connectors with the team.

## Grant access for the retail quickstart

The [quickstart](/user/retail-quickstart/) also creates its own inputs. Use a dedicated test workspace. Start with the [run permissions](#allow-training-and-batch-predictions) above and extend that role for the test group.

| API group | Additional resources | Actions |
| --- | --- | --- |
| `sources.prokrust.ai` | `githubconnections` | `create`, `get` |
| `data.prokrust.ai` | `tables`, `graphs`, `snapshotpreparations`, `tablesnapshots`, `graphsnapshots`, `snapshotbuilds` | `create`, `get` |
| `ml.prokrust.ai` | `predictionqueries` | `create`, `get` |
| `platform.prokrust.ai` | `prokrustpolicies` named `default` | `get` for the output preview with workspace IRSA |

For the [S3 path](/user/how-to/connect-a-data-source/), substitute `s3connections` in API group `aws.sources.prokrust.ai` and use `uci-retail-s3`. Only grant access to the selected source.

The Operator checks the submitter’s permissions for snapshots and builds even when it creates them automatically. If you [create the exact `uci-retail-github` connection](../workspaces.mdx#check-connector-access-after-installation) for the team, users only need to read it. Grant `list` for the resources users browse in the Web app. Keep cleanup permissions separate if an administrator will remove the resources.

After the connection exists, [grant staging access](./storage.md#grant-connector-access) and [check its conditions](../workspaces.mdx#check-connector-access-after-installation). Give the team the name of the workspace and tell them whether to create `uci-retail-github` or use the existing connection.

## Revoke access

For direct Kubernetes access, remove the corresponding RoleBinding. For Web access, remove the matching binding from `workspace.yaml` and apply the Workspace settings again. Check for other rules that grant the same account. The Web API checks bindings on the next request. Group changes at the identity provider take effect on the next sign-in.

To retire an account, remove its System target and roll out a higher OIDC revision first. Then remove its workspace grants and any dedicated role bindings. This order keeps other workspace choices available during the change.
