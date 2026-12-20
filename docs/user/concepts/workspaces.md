---
title: Workspaces
description: Choose the right workspace and account for your data, training runs and predictions.
---

A **workspace** is a Kubernetes namespace that an administrator has enrolled in Prokrust. The team’s connections, tables, graphs, models and runs belong to that workspace.

Suppose your team has a test workspace and a production workspace. Both can have a table named `customers`. A graph in the test workspace resolves `customers` to the test table. If you create a training run there, look for its model in the same workspace.

## Which workspace am I using?

| Where you work | What selects the workspace | What determines your permissions |
| --- | --- | --- |
| Web app | The workspace selected after sign-in | The account you selected for that workspace |
| [SDK](/user/sdk/) | The namespace you pass to the client | The Kubernetes ServiceAccount whose token you supply |
| `kubectl` | The namespace in your command or current context | The identity in your Kubernetes context |

You can switch tools and work with the same resources. Check the installation or cluster and namespace first. Signing in to the Web app leaves your SDK and `kubectl` credentials unchanged.

## What does access include?

A reader might see a table definition but lack permission to build a snapshot. If an action is forbidden, tell your administrator which workspace, account, resource and action you used. They can [check the role for that account](/operator/configuration/rbac/#check-allowed-and-denied-actions).

The workspace has an **artifact store** for snapshots, trained models and prediction results. The [shared System](/architecture/#the-trusted-system) can access artifacts across all its enrolled workspaces. Each user’s access depends on their own permissions.

Once you have access, [connect a data source](/user/how-to/connect-a-data-source/) or try the [retail quickstart](/user/retail-quickstart/) with public purchase data.
