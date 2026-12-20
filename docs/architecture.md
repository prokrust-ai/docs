---
title: Architecture
description: See where Prokrust runs on Kubernetes, how it turns source tables into graph snapshots and models, and how batch and online predictions use them.
---

Prokrust runs in your [Kubernetes](https://kubernetes.io/) cluster. One installation can manage several **workspaces**. Each workspace is a Kubernetes namespace where a team defines its data, trains models, and runs predictions.

Kubernetes stores workload definitions and status. The workspace’s [`ArtifactStore`](/reference/kubernetes/platform.prokrust.ai/v1beta1/artifactstore/) identifies where Prokrust saves snapshots, model files, and batch results in Amazon S3 or Google Cloud Storage.

```mermaid
flowchart TB
  accTitle: One Prokrust installation and one of its workspaces
  accDescr: The Web API and Operator manage workspace resources through the Kubernetes API and access the workspace artifact store directly. Connector runtimes read source data and stage it in the artifact store. Workflows read and write artifacts. The optional model server loads a model and graph snapshot from the store.

  subgraph system["System namespace"]
    providers["Connector<br/>controllers"]
    operator["Prokrust<br/>Operator"]
    web["Web API"]
  end

  api([Kubernetes API])
  providers & operator & web <--> api

  subgraph workspace["Workspace namespace"]
    runtime["Connector<br/>runtimes"]
    jobs["Workflows<br/>and Ballista"]
    server["Model server<br/>(optional)"]
  end

  api <--> workspace
  runtime -->|Read| sources[(Data sources)]
  runtime -->|Stage| store[(Artifact store)]
  jobs -->|Read and<br/>write| store
  server -->|Load model<br/>and graph| store
  web -->|Read results| store
  operator -->|Read and publish| store

  class web,operator,providers cyan
  class runtime,jobs,server moss
  class sources,store rust
```

## Where components run

The cluster administrator installs the Prokrust custom resource definitions (CRDs) once per cluster. These add types such as `Graph`, `TrainingRun`, and `Model` to the Kubernetes API.

**System namespace.** Each installation has a dedicated namespace for the Web API, the Prokrust Operator, and connector controllers. The Web app uses the [Web API](/reference/api/#installation-api) to manage Kubernetes resources. You can work with the same resources through `kubectl`.

**Workspace namespace.** Each workspace belongs to one installation and has its own permissions, service accounts, and workload policy. A connector controller manages runtime Pods for each connection in that workspace. Several tables can use the same connection. The runtime needs permission to read the source and separate permission to stage data in the artifact store.

The Operator watches workspace resources and creates workflows for snapshot builds, training, and batch predictions. Once Kubernetes accepts a run, you can close the browser and return later to check its status.

## The trusted System

**The application controller and Web API can access all artifact data in every workspace enrolled in their System.** This includes snapshots, models and prediction results. The controller checks job output and publishes results. The Web API reads stored data when a user opens a table profile, for example.

[Workspace permissions](./operator/configuration/rbac.md) control what each user can see and do. A user with access to one workspace does not inherit System's access to other workspaces.

If two teams cannot share that trust, [install separate Systems](./operator/installation/system.md#choose-your-namespaces-and-data-source). For example, Research and Finance can each have a System with its own workspaces and storage permissions. Systems in the same cluster still share Kubernetes administrators and CRDs. Use [separate clusters](https://kubernetes.io/docs/concepts/security/multi-tenancy/) if each team needs independent cluster administration.

## Technologies behind Prokrust

All Prokrust backend components are written in [Rust](https://rust-lang.org/). These include the Web API, controllers, connectors, data jobs, Trainer, batch predictor, and model server.

Prokrust optimizes for high throughput during data preparation and training, and for low latency during online prediction. For example, when reading Parquet files, data jobs decode only the columns they need. The model server keeps the model and graph loaded between requests.

| Technology | What it does in Prokrust |
| --- | --- |
| [Apache Ballista](https://datafusion.apache.org/ballista/) and [Apache DataFusion](https://datafusion.apache.org/) | Ballista distributes queries across workers. DataFusion executes each worker’s part of the query. |
| [Argo Workflows](https://argo-workflows.readthedocs.io/en/latest/) | Starts Kubernetes Pods for each workflow step and tracks which steps must finish before others can start. |
| [KServe](https://kserve.github.io/website/) | Deploys the Prokrust model server for online predictions. Training and batch predictions run without KServe. |

## From source tables to a model

The [retail example](./overview.md) ranks products for each customer. Its [workspace definitions](https://github.com/prokrust-ai/demo-cd/tree/2d9ec9fb0a8d53553be4d5072ea10b0becafd369/apps/thelook-ecommerce/definitions) show how seven BigQuery tables feed one recommendation model.

1. **Define the graph.** Each [`Table`](/reference/kubernetes/data.prokrust.ai/v1beta1/table/) selects source data through a connection and declares columns and keys. A [`Graph`](/reference/kubernetes/data.prokrust.ai/v1beta1/graph/) describes how the rows connect. These definitions can stay the same as new orders arrive.
2. **Build a snapshot.** A [`SnapshotPreparation`](/reference/kubernetes/data.prokrust.ai/v1beta1/snapshotpreparation/) creates or reuses a snapshot of each table. For new snapshots, connector runtimes read the source and stage data in the artifact store. Data jobs use a [Ballista cluster](/reference/kubernetes/platform.prokrust.ai/v1beta1/ballistacluster/) to process the data in parallel. The resulting `GraphSnapshot` preserves the rows and relationships used for training.
3. **Train the network.** A [`TrainingRun`](./user/how-to/train-a-model.mdx) pairs a graph snapshot with a [`PredictionQuery`](/reference/kubernetes/ml.prokrust.ai/v1beta1/predictionquery/). The query defines what to predict. Data jobs prepare examples from past customer activity. In this example, purchases in the following 90 days supply the training targets. The Trainer fits and evaluates the graph neural network. It can reuse a customer’s sampled neighborhood when comparing several products for that customer. The Operator verifies the model files and publishes a [`Model`](/reference/kubernetes/ml.prokrust.ai/v1beta1/model/) that points to them.

The retail example uses a [training study](./user/how-to/tune-a-model.mdx) to compare two learning rates. The study creates a training run for each trial and selects a model using validation scores.

## Batch and online predictions

Both paths use a published model. The prediction task and the way you serve it determine which graph snapshot you can use.

**Batch predictions for a group of customers.** A [`PredictionRun`](/reference/kubernetes/ml.prokrust.ai/v1beta1/predictionrun/) starts a workflow. You can select a newer compatible snapshot of the same graph to include recent orders without retraining. The batch predictor scores the selected customers. The retail example writes ranked product IDs and scores to Parquet.

**Online predictions after an order.** An [`InferenceEndpoint`](/reference/kubernetes/ml.prokrust.ai/v1beta1/inferenceendpoint/) deploys the Prokrust model server through KServe. Your application [requests recommendations for one customer](./user/how-to/predict-after-an-event.mdx#send-one-order-to-kserve). The server answers the request without starting a workflow or a Ballista cluster. The endpoint keeps serving its selected model until you update it.

Online link prediction and forecasting require the **exact snapshot used for training**. The same rule applies to any endpoint that accepts request context. For example, you can send a new order with a request. It affects only that prediction. To change the base snapshot for these endpoints, [retrain and deploy the new model](./operator/configuration/model-serving.md#choose-the-endpoint-snapshot).

## Trace a prediction to its inputs

You can submit the snapshot preparation, training study, and batch prediction together. The Operator waits for each dependency and records the exact outputs it selects. A later training run cannot change the model that an earlier batch used.

To check a batch, inspect the [`PredictionRun` status](/reference/kubernetes/ml.prokrust.ai/v1beta1/predictionrun/#status).

- If the run is waiting, check the reason and message for `DependenciesReady`.
- To identify the model and graph snapshot, read `status.sourceBindings`.
- To locate the verified batch output, follow `status.result`.
