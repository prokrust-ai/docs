---
title: Graphs and snapshots
description: Understand how keys connect rows and how a graph snapshot preserves the data used for training and prediction.
---

A **graph** describes how rows in your tables relate to each other. A **graph snapshot** captures the rows and links from a particular set of table snapshots. You can build several snapshots from one graph as new data arrives.

## How a row becomes part of a graph

In the [UCI Retail example](/user/how-to/write-a-prediction-query/), customer `4472` bought 30 red bags on invoice `36447`. The purchase occupies one invoice line. Its three foreign keys connect it to three other rows.

```mermaid
flowchart LR
  accTitle: The rows connected to one invoice line
  accDescr: One invoice line links to customer 4472, invoice 36447 and product 149 through its foreign keys.
  L["Invoice line<br/>Quantity 30"] -->|customer_id| C["Customer 4472"]
  L -->|invoice_id| I["Invoice 36447"]
  L -->|product_id| P["Product 149"]

  class P cyan
  class L,I rust
  class C moss
```

Each row becomes a **node**. Each matching pair of keys creates an **edge** for the declared relation. The model can use these edges to learn from related rows. The quantity belongs to the invoice line, so buying 30 bags still gives the graph one line node.

The [graph definition](/user/how-to/create-a-graph/) gives each table an **alias**. For example, the graph `uci-retail` calls the `invoice-lines` table `invoice_lines`. Relations and [prediction queries](/user/concepts/prediction-queries/) use that alias.

## What a snapshot preserves

A [snapshot preparation](/user/how-to/build-a-snapshot/) coordinates the work. It creates or reuses a `TableSnapshot` for each alias, then builds a `GraphSnapshot` from those inputs. In the retail example, `retail-history` names the preparation. Its `status.outputs.graphSnapshot` identifies the published graph snapshot.

If the shop receives another invoice tomorrow, the existing snapshot stays the same. To include that purchase, prepare a new snapshot with fresh data for the affected tables.

A single snapshot can support many historical predictions. For a prediction made on December 1, a purchase made on December 8 can supply a future label. Its invoice line becomes visible as a feature only when the purchase is recorded. See [how observation times work](/reference/pql/time/).
