---
title: Statement syntax and graph names
sidebar_label: Statement syntax
description: Read the PQL grammar and resolve table aliases, primary keys, related columns and nested filters.
---

Each statement has one `PREDICT` target and one `FOR EACH` entity. Write the clauses in this order. Square brackets mark optional parts. A vertical bar separates alternatives. Omit the brackets and vertical bars in a query.

```text
PREDICT target [modifier]
FOR EACH alias.primary_key
[WHERE population_condition]
[ASSUMING training_condition]
```

| Clause | What it selects | When it applies |
| --- | --- | --- |
| [`PREDICT`](./targets.md) | A column, aggregate or condition that supplies the correct answer | Training and evaluation derive labels. Scoring returns model estimates. |
| [`CLASSIFY`, `RANK` or `FORECAST`](./targets.md#modifiers) | How to interpret a list or how many periods to forecast | Choose at most one modifier. |
| `FOR EACH` | The primary key of the entity to predict for | One prediction per eligible key at a given observation |
| [`WHERE` after the entity](#population-and-training-conditions) | Which entities qualify | Training, evaluation and scoring |
| [`ASSUMING`](#population-and-training-conditions) | Which future outcomes to require when constructing labeled examples | Training and evaluation only |

## Grammar

```text
target     = value | condition
modifier   = CLASSIFY [TOP k] | RANK TOP k | FORECAST n TIMEFRAMES
value      = column | aggregate
column     = alias.column_name
aggregate  = function(input [WHERE condition] [, start, end [, unit]])
function   = COUNT | COUNT_DISTINCT | SUM | AVG | MIN | MAX
           | FIRST | LAST | LIST_DISTINCT
input      = column | alias.*
start      = integer | -INF | -INFINITY
end        = integer
unit       = minutes | hours | days | months
condition  = term { OR term }
term       = factor { AND factor }
factor     = NOT factor | (condition) | predicate
predicate  = value operator literal | value membership choices
operator   = "=" | "!=" | "<" | "<=" | ">" | ">=" | IS | IS NOT
           | LIKE | NOT LIKE | CONTAINS | NOT CONTAINS
           | STARTS WITH | ENDS WITH
choices    = literal | (literal {, literal})
literal    = number | string | timestamp | TRUE | FALSE | NULL
membership = IN | NOT IN | IS IN
```

Braces mean zero or more repetitions. Use the comparison symbols without the surrounding quotes. The parentheses around an aggregate’s arguments, a group of conditions or a list of literals are part of PQL. A singleton membership test also accepts a literal without parentheses.

See [functions and valid inputs](./aggregates.md), [operators and literal types](./conditions.md) and [window offsets](./time.md). Only `COUNT` accepts `alias.*`. A value on its own is a target, while a condition must contain a test such as `orders.paid = TRUE`.

## Names and comments

- Keywords, function names, time units and Boolean literals ignore case. Alias and column names must match the graph exactly.
- Qualify every column with its graph alias. For a Kubernetes table named `invoice-lines` with alias `invoice_lines`, write `invoice_lines.product_id`.
- PQL identifiers start with an ASCII letter or underscore. Later characters can also be digits. Choose lowercase letters, digits and underscores for graph aliases. A hyphenated name or a leading digit needs a different alias. Rename an incompatible column in the table’s ingestion mapping.
- Separate words with whitespace. A `#` outside a string starts a comment that runs to the end of the line. Omit a trailing semicolon. Use a YAML literal block (`|`) to preserve newlines when a statement contains comments.

```sql
PREDICT orders.amount  # order total
FOR EACH orders.id
```

PQL uses the graph’s declared relations. There is no `FROM`, `JOIN`, `GROUP BY`, alias assignment, arithmetic expression or subquery. Compute derived columns before using them in PQL.

## Resolving related rows

`FOR EACH` starts the query at one row. This row determines which other rows a reference can reach. The examples use the [retail graph](./index.md#example-graph).

| Reference from one order | Which rows it reads |
| --- | --- |
| `orders.amount` | The current row |
| `customers.country` | The single customer reached through `orders.customer_id → customers.id` |
| `SUM(invoice_lines.quantity, 0, 7, days)` | Matching lines reached through `invoice_lines.order_id → orders.id` within the window |

A **scalar column** can follow one outgoing foreign key to a related primary key. If the graph permits a missing match, the related value is null. For example, this statement estimates an order’s amount for orders placed by customers in Canada.

```sql
PREDICT orders.amount
FOR EACH orders.id
WHERE customers.country = 'CA'
```

An **aggregate** can follow one direct relation in either direction. On the current table it matches only the current primary key. To count a customer’s orders, start at `customers.id` and count rows in `orders`.

Both keys must have semantic type `Id` and the same physical type, either `Int64` or `Utf8`. There must be exactly one matching relation. When two foreign keys point to the same table, use distinct graph aliases for their roles. PQL does not search for a path through intermediate tables.

## Three places to filter

### Inside an aggregate

The condition runs once per related row. It changes which rows contribute to that function. A nested aggregate in this condition starts from the row being tested.

```sql
PREDICT COUNT(orders.* WHERE
  COUNT(invoice_lines.* WHERE invoice_lines.quantity >= 3, 0, 7, days) > 0,
  0, 7, days)
FOR EACH customers.id
```

This counts orders with at least one line for three or more units. The outer count starts from a customer. The inner count starts from the current order. Both seven-day windows use the same observation time. The inner window does not restart when the order arrives.

A function’s first argument must be a column or an allowed wildcard. To nest an aggregate, use it in a condition as above.

### Population and training conditions

```sql
PREDICT AVG(orders.amount, 0, 30, days)
FOR EACH customers.id
WHERE COUNT(orders.*, -90, 0, days) > 0
ASSUMING COUNT(orders.*, 0, 30, days) > 0
```

- `WHERE` selects customers who ordered in the previous 90 days. You can check this at prediction time.
- `ASSUMING` keeps labeled examples only when the customer placed an order in the following 30 days.
- `PREDICT` estimates the average order amount **given that the customer orders again**. It does not estimate the probability of a repeat order.

At scoring time every customer who passes `WHERE` can receive an estimate. Prokrust cannot check the future assumption then. Use a separate [binary target](./targets.md#binary-classification) if you need the probability of a repeat order.
