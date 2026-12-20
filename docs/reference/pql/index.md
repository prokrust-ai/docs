---
title: Prediction Query Language (PQL)
sidebar_label: PQL
slug: /reference/pql
description: Define what to predict, for whom, and over which time period. Look up PQL clauses, functions, types and errors.
---

PQL defines the question a model learns to answer. Prokrust uses a graph snapshot to find known answers, called **labels**, for training. At prediction time the model estimates the answer for each eligible entity.

## Read a query

**How much will each active customer spend on paid orders in the next 30 days?**

```sql
PREDICT SUM(orders.amount
  WHERE orders.paid = TRUE,
  0, 30, days)
FOR EACH customers.id
WHERE customers.active = TRUE
```

Suppose a customer has three orders in those 30 days. Two are paid, for $20 and $35. The other is unpaid, for $90. The training label for this customer is **55**. At prediction time the future orders are unknown. The model returns an estimate in the same units as `orders.amount`.

| Part | Meaning |
| --- | --- |
| `FOR EACH customers.id` | Produce an answer per customer. The graph links orders to their customer. |
| `WHERE customers.active = TRUE` | Include only active customers. |
| `WHERE orders.paid = TRUE` inside `SUM` | Include only paid orders in the total. A customer with no paid orders still qualifies and has a label of zero. |
| `0, 30, days` | Start just after the observation time. Include orders up to and including the same time 30 days later. |
| `PREDICT SUM(orders.amount …)` | Learn a numerical total. The inferred task is `Regression`. |

## Find a language rule

| Question | Reference |
| --- | --- |
| Which clauses can I use, and in what order? | [Statement syntax and graph names](./syntax.md) |
| How do I predict a class, a list, a link or a series of numbers? | [Targets and task modifiers](./targets.md) |
| What do the nine aggregate functions return for missing data? | [Aggregate functions](./aggregates.md) |
| How do I match text, compare dates or test for nulls? | [Conditions and literals](./conditions.md) |
| Which records can the model see at each observation? | [Time windows and scoring](./time.md) |
| Why did a query fail or return no predictions? | [Diagnostics and limits](./diagnostics.md) |

## Example graph

The examples use this small retail graph. Substitute the **aliases and columns in your graph**. The names describe example data and carry no special meaning in PQL.

```mermaid
flowchart TD
  L["invoice_lines"] -->|order_id| O["orders"]
  O -->|customer_id| C["customers"]
  L -->|customer_id| C
  L -->|product_id| P["products"]

  class P cyan
  class L,O rust
  class C moss
```

Each arrow connects a foreign key to an `id` primary key. All keys use semantic type `Id` and physical type `Int64`. Each table has a UTC event time, `created_at`. The [static link example](./targets.md#static-links) uses a copy of the graph without timestamps.

- **`customers`** has one row per shopper. It records `active` (Boolean), `age` and `balance` (numbers), `country` and `segment` (categories), `tags` (a list of strings) and `notes` (text).
- **`orders`** has one row per order. It records `customer_id`, `amount`, `quantity`, `status`, `channel` and `paid`. The last three describe the order’s status, sales channel and payment flag.
- **`invoice_lines`** has one row per product on an order. It records `customer_id`, `order_id`, `product_id`, `quantity` and `unit_price`.
- **`products`** has one row per item for sale. It records `price`, `category`, `name` and an optional end of availability, `ends_at`.

Set `feature: false` for keys, timestamps, `Text` and `Multicategorical` columns in the [table definition](/reference/kubernetes/data.prokrust.ai/v1beta1/table/#spec). PQL can still use them in a query. For example, `customers.tags` can supply labels even though the model cannot use the list as an input feature.

## Use PQL in Prokrust

Enter the statement in **Queries** or put it in [`PredictionQuery.spec.pql`](/reference/kubernetes/ml.prokrust.ai/v1beta1/predictionquery/#spec). The `graphRef` selects the graph. Prokrust checks names, relationships and types, then reports the query’s `mode` and `task`.

- [Follow a real UCI Retail purchase](../../user/how-to/write-a-prediction-query.mdx) to save a query with the Web app, Kubernetes or an SDK.
- [Run the retail quickstart](../../user/retail-quickstart.mdx) to turn purchase histories into product recommendations.
- [Train a model](../../user/how-to/train-a-model.mdx) to choose the snapshot, observation times, split and evaluation metric.
