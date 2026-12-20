---
title: Aggregate functions
description: Look up aggregate arguments, input and output types, null and empty results, event ordering and nested filters.
---

An aggregate combines matching rows into one value or list for the current entity. For example, `SUM(orders.amount, 0, 7)` adds orders in the next seven days for one customer.

```text
function(alias.column [WHERE condition] [, start, end [, unit]])
```

The column selects the table. A local `WHERE` filters rows from that table before the function runs. The optional offsets define a [time window](./time.md). A standalone aggregate target normally requires a future window. See [unwindowed expressions](./time.md#unwindowed-expressions) for the exceptions.

## Function index

| Function | Result | No matches or all input values null |
| --- | --- | --- |
| [`COUNT`](#count) | Number of matching rows, `Int64` | Zero for no matches. Null values still count. |
| [`COUNT_DISTINCT`](#count_distinct) | Number of different non-null values, `Int64` | `0` |
| [`SUM`](#sum) | Total, `Float64` | `0` |
| [`AVG`](#avg) | Arithmetic mean, `Float64` | `NULL` |
| [`MIN`](#min) | Smallest non-null value, input type | `NULL` |
| [`MAX`](#max) | Largest non-null value, input type | `NULL` |
| [`FIRST`](#first) | Value on the earliest matching row, input type | `NULL` |
| [`LAST`](#last) | Value on the latest matching row, input type | `NULL` |
| [`LIST_DISTINCT`](#list_distinct) | List of different non-null values | Empty list |

For example, three matching orders with amounts `10`, `NULL` and `30` give a count of 3, a sum of 40 and an average of 20. These results assume the snapshot covers the window. Missing coverage is different from a complete window with no orders.

## COUNT

```sql
PREDICT COUNT(orders.*, 0, 7, days)
FOR EACH customers.id
```

Use `alias.*` to make row counting explicit. `COUNT(orders.amount, 0, 7)` also counts every matching row, including rows with a null amount. To count only orders with a recorded amount, filter them first.

```sql
PREDICT COUNT(orders.* WHERE orders.amount IS NOT NULL, 0, 7)
FOR EACH customers.id
```

Only `COUNT` accepts a wildcard. Always qualify it with the table alias.

## COUNT_DISTINCT

```sql
PREDICT COUNT_DISTINCT(orders.channel, 0, 30)
FOR EACH customers.id
```

Count each channel once. For a list input, the function counts distinct elements across the matching rows. Primary keys, foreign keys and other `Id` columns are invalid inputs. To count order rows, use `COUNT(orders.*, 0, 30)`.

## SUM

```sql
PREDICT SUM(orders.amount WHERE orders.status = 'paid', 0, 30)
FOR EACH customers.id
```

Add the non-null amounts of paid orders. `SUM` and `AVG` require a non-key `Int64` or `Float64` input. Choose a `Numerical` column. Summing integer category codes can compile with a warning and usually has no useful interpretation.

## AVG

```sql
PREDICT AVG(orders.amount, 0, 30)
FOR EACH customers.id
```

Divide the sum by the number of non-null amounts. If no amount is known, the label is missing. Use `SUM` when zero is the appropriate total for a customer who spends nothing.

## MIN

```sql
PREDICT MIN(orders.amount, 0, 30)
FOR EACH customers.id
```

Find the smallest known amount. Use `MIN` and `MAX` on comparable scalar values. They order values, independently of when the rows arrived.

## MAX

```sql
PREDICT MAX(orders.amount, 0, 30) >= 100
FOR EACH customers.id
```

This predicts whether the largest order reaches 100. If a customer has no order, the maximum is null and this comparison has an unknown answer. If you want a definite **no** in that case, count qualifying rows instead.

```sql
PREDICT COUNT(orders.* WHERE orders.amount >= 100, 0, 30) > 0
FOR EACH customers.id
```

`MIN` and `MAX` preserve the input type. For text and timestamps, use the result in a compatible condition. Ordering categories or Boolean values can produce a warning. `FALSE` sorts before `TRUE`.

## FIRST

```sql
PREDICT FIRST(orders.channel, 0, 7)
FOR EACH customers.id
```

Predict the channel of the first order. Supply a window on a table with an event time. The earliest timestamp wins. For a tie, `FIRST` selects the lowest primary key.

## LAST

```sql
PREDICT LAST(orders.amount WHERE orders.amount IS NOT NULL, 0, 7)
FOR EACH customers.id
```

Predict the last recorded amount. `LAST` selects the latest timestamp and then the highest primary key. Neither `FIRST` nor `LAST` can directly predict an ID or foreign key.

Normally both functions return the selected row’s value even if it is null. Use a local `IS NOT NULL` filter to skip missing values. For a forecast over a related table with minute, hour or day windows, the outer `FIRST` or `LAST` already skips null values. Nested expressions and calendar-month windows keep the usual row selection.

## LIST_DISTINCT

```sql
PREDICT LIST_DISTINCT(orders.channel, 0, 30)
CLASSIFY
FOR EACH customers.id
```

Collect each channel once. With list inputs, the function combines elements across rows before removing duplicates. The list represents a set. Its order carries no preference.

Use [`CLASSIFY`](./targets.md#multilabel-classification) to predict a set or [`RANK TOP k`](./targets.md#category-ranking) to rank scalar categories. Ranking IDs that point to a candidate table produces [link prediction](./targets.md#link-prediction).

## Combining functions

Use a second function in the first function’s `WHERE` condition to count rows that meet a group-level test. The [nested order example](./syntax.md#inside-an-aggregate) shows which row each function sees.
