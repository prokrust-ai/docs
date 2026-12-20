---
title: What is Prokrust?
sidebar_label: Overview
description: See how Prokrust uses graph neural networks to learn from connected tables and recommend products to individual customers.
---

Prokrust uses **graph neural networks (GNNs)** to make predictions from related tables. A GNN learns how to combine the values in each row with information from connected rows. This approach to learning from tables is called [relational deep learning](https://proceedings.mlr.press/v235/fey24a.html).

You choose the input columns, define the relationships, and specify what to predict. Prokrust trains and runs the model in your Kubernetes cluster.

## What does the graph add?

Maya and Leo each bought two items last month and spent $100. Should your store recommend the same products to both?

In a typical tabular workflow, you decide how to summarize each customer’s purchases before training. If you use only item count and total spending, Maya and Leo look identical. To distinguish them, you could join several tables and calculate spending by category.

In Prokrust, each row becomes a **node** in a graph. The keys you specify connect related rows with **edges**. In this example, each order item connects a customer to an inventory item that records the product category.

```mermaid
flowchart LR
  accTitle: How product categories reach customers in two GNN layers
  accDescr: Each customer bought a $40 item and a $60 item. Both of Maya’s purchases were sweaters. Both of Leo’s were jeans. Information flows from inventory items through order items to customers.

  subgraph inventory["Inventory items"]
    s1["Sweater"]
    s2["Sweater"]
    j1["Jeans"]
    j2["Jeans"]
  end
  subgraph orders["Order items"]
    a["$40"]
    b["$60"]
    c["$40"]
    d["$60"]
  end
  subgraph customers["Customers"]
    maya([Maya])
    leo([Leo])
  end

  s1 --> a --> maya
  s2 --> b --> maya
  j1 --> c --> leo
  j2 --> d --> leo

  class s1,s2,j1,j2 cyan
  class a,b,c,d rust
  class maya,leo moss
```

## How the network learns

A GNN represents each row as a list of numbers called an **embedding**. Each layer updates that embedding using information from neighboring nodes. The arrows show how this [message passing](https://graph-neural-networks.github.io/static/file/chapter16.pdf#page=10) works across two layers.

1. **First layer.** The network combines each order item’s sale price with the category from its inventory item.
2. **Second layer.** The network combines each customer’s own features with information from their order items.

The model can now tell that Maya bought sweaters and Leo bought jeans. During training, it learns how to combine information from each type of relationship to predict what happens next.

You can reuse the same [retail graph](https://github.com/prokrust-ai/demo-cd/blob/2d9ec9fb0a8d53553be4d5072ea10b0becafd369/apps/thelook-ecommerce/definitions/graphs/thelook-main.yaml) to train a model that predicts total spending without building a new table of customer summaries.

## Which products will each customer buy next?

Prokrust’s [retail demo](https://github.com/prokrust-ai/demo-cd/blob/2d9ec9fb0a8d53553be4d5072ea10b0becafd369/apps/thelook-ecommerce/definitions/queries/personal-recommendations-90d.yaml) defines the prediction task in [Prediction Query Language (PQL)](./reference/pql/index.md).

```sql
PREDICT LIST_DISTINCT(
  order_items.product_id,
  0, 90, days
)
RANK TOP 10
FOR EACH users.id
```

**Training.** Prokrust builds examples from a graph snapshot. For each customer (`users.id`) and prediction date, the model sees the history available by that date. `LIST_DISTINCT` collects the unique product IDs (`order_items.product_id`) the customer bought in the following 90 days. Those IDs tell the model which products it should have ranked highest.

**Prediction.** The model scores each candidate product using the customer and product embeddings. `RANK TOP 10` limits the list to ten products per customer. You can get ranked IDs and scores in a batch or request recommendations for one customer from an inference endpoint.

## Where to start

- [Install Prokrust](./operator/installation/system.md) and [enroll a workspace](./operator/workspaces.mdx) if your team needs a new installation.
- [Follow a UCI Retail customer](./user/how-to/write-a-prediction-query.mdx) to see how a shop can check its recommendations against real purchases.
- [Run the Synthetic quickstart](./user/synthetic-table.mdx) to estimate readings from dates without connecting a database.
- [Trace the path from tables to a model](./architecture.md#from-source-tables-to-a-model). The [Table example](/reference/kubernetes/data.prokrust.ai/v1beta1/table/#example) shows how to select data and define columns.
- [Train a model](./user/how-to/train-a-model.mdx) once you have a ready prediction query and a published graph snapshot in the same workspace.
- [Set graph parameters](./user/how-to/set-model-parameters.md#graph-settings) to control how many layers and neighbors the model uses.
- [Predict after an event](./user/how-to/predict-after-an-event.mdx) to update recommendations when a customer places an order.
