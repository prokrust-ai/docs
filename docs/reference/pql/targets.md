---
title: Targets and task modifiers
description: Choose a target for each of the eight PQL tasks and interpret CLASSIFY, RANK TOP and FORECAST.
---

The expression after `PREDICT` defines the answer. Prokrust infers `status.task` from the expression, its data type, the graph relations and any modifier. Check this field before you choose a training metric.

| Desired answer | Target | Inferred task |
| --- | --- | --- |
| Yes or no | A condition or Boolean category | [`BinaryClassification`](#binary-classification) |
| One of several labels | A scalar category | [`MulticlassClassification`](#multiclass-classification) |
| One number | A numerical value | [`Regression`](#regression) |
| A set of labels | A list with `CLASSIFY` | [`MultilabelClassification`](#multilabel-classification) |
| An ordered list of labels | A category list with `RANK TOP k` | [`CategoryRanking`](#category-ranking) |
| Missing connections | Related IDs on an untimestamped graph | [`StaticLinkPrediction`](#static-links) |
| Connections in a future interval | Related IDs in a target window | [`TemporalLinkPrediction`](#temporal-links) |
| One number per future period | A numerical aggregate with `FORECAST` | [`Forecast`](#forecasting) |

## Modifiers

Place a modifier between the target and `FOR EACH`. A condition never takes a modifier. A list requires one.

| Form | Meaning |
| --- | --- |
| `CLASSIFY` | Return the labels whose individual probability is at least 0.5. The result can be empty. |
| `CLASSIFY TOP k` | Return the `k` highest-scoring labels, even if some fall below 0.5. |
| `RANK TOP k` | Rank categories or candidate entities. The ranking depth is also used for evaluation. |
| `FORECAST n TIMEFRAMES` | Predict a sequence of `n` consecutive periods. |

Use a positive integer for `k`. For label sets and category rankings, it must fit the vocabulary learned from training labels. For links, the model can return fewer than `k` candidates if fewer qualify. Bare `TOP` and `RANK` without `TOP k` are invalid.

## Binary classification

```sql
PREDICT COUNT(orders.*, 0, 30, days) > 0
FOR EACH customers.id
```

This asks whether a customer will order in the next 30 days. Removing `> 0` changes the answer to a count and the task to regression. A direct Boolean column with semantic type `Categorical` also gives a binary task.

```sql
PREDICT orders.paid FOR EACH orders.id
```

## Multiclass classification

```sql
PREDICT customers.segment FOR EACH customers.id
```

Each customer has one segment. The target must be a scalar `Categorical` value of type `Utf8`, `Int64` or `Float64`. For example, an integer store code can be a category even though its storage type is numeric.

A raw `Id`, `Timestamp`, `Text` or `Ignored` column cannot serve as a direct scalar target. A comparison on such a column can produce a Boolean target. An exception for IDs is that `MIN` or `MAX` of an ID produces a multiclass target.

## Regression

```sql
PREDICT SUM(orders.amount, 0, 30, days)
FOR EACH customers.id
```

Regression predicts a number in the units of the target. Use a `Numerical` value of type `Int64` or `Float64`. An estimate can be fractional even when the underlying quantity is an integer.

A direct value such as [a sensor reading](../../user/synthetic-table.mdx) gives a static task. A future total gives a temporal task.

## Multilabel classification

```sql
PREDICT customers.tags CLASSIFY
FOR EACH customers.id
```

One customer can have several tags. Each tag gets its own probability. These probabilities need not sum to one.

Use a `Multicategorical` column (`ListUtf8`, `ListInt64` or `ListBoolean`) or a list from [`LIST_DISTINCT`](./aggregates.md#list_distinct). A known empty set means no labels apply. A null list means the labels are unknown.

## Category ranking

```sql
PREDICT LIST_DISTINCT(orders.channel, 0, 30, days)
RANK TOP 2
FOR EACH customers.id
```

This ranks the two channels a customer is most likely to use. The candidates are category values learned from the training data. An empty set has no relevant item for ranking and drops out of labeled examples.

You can also rank a list column directly, as in `PREDICT customers.tags RANK TOP 3 FOR EACH customers.id`. Boolean and timestamp lists cannot be ranked. When ranking with `LIST_DISTINCT`, supply a scalar input.

## Link prediction

Use `LIST_DISTINCT` with `RANK TOP k` to recommend entities from another table. In the [example graph](./index.md#example-graph), each invoice line identifies a customer and a product.

- The invoice line table has one direct relation to the customer table.
- `invoice_lines.product_id` is an `Id` with one outgoing relation to `products.id`, the candidate table’s primary key.
- The key types match. The result contains ranked product keys and scores.

Check the inferred task. Without a unique candidate relation, the query can rank the observed values as categories instead of ranking product rows.

### Static links

```sql
PREDICT LIST_DISTINCT(invoice_lines.product_id)
RANK TOP 5
FOR EACH customers.id
```

Use this form on a graph where **no table declares an event time**. The query learns from existing connections. At prediction time, Prokrust excludes products already linked to the customer in the snapshot. This is useful for finding missing links when there is no transaction clock.

### Temporal links

```sql
PREDICT LIST_DISTINCT(invoice_lines.product_id, 0, 14, days)
RANK TOP 5
FOR EACH customers.id
```

This ranks products for the following 14 days. Ten units of one product count as one product. A product bought before the observation can count again. [History visibility and candidate exclusions](../../user/how-to/tune-link-ranking.md#choose-what-the-model-can-see) are separate model settings.

When the product table records availability, the product must exist for some part of the target window. Its creation time must be at or before the window end. Its end time, if present, must be after the window start.

See [UCI Retail](../../user/how-to/write-a-prediction-query.mdx) for a real customer’s purchase history and a worked ranking example.

## Forecasting

```sql
PREDICT SUM(orders.amount, 0, 7, days)
FORECAST 4 TIMEFRAMES
FOR EACH customers.id
```

This predicts four weekly totals per customer. A single 28-day sum would give one number. Use a future numerical aggregate and a length from 1 to 10,000.

The first window sets the width of every step. See [forecast periods](./time.md#forecast-periods) for boundaries and [forecast settings](../../user/how-to/set-model-parameters.md#forecast-settings) for training overrides.
