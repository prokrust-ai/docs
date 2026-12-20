---
title: PQL diagnostics and limits
description: Interpret PredictionQuery status, fix compiler errors and warnings, and diagnose missing examples and prediction results.
---

Start with the [PredictionQuery status](/reference/kubernetes/ml.prokrust.ai/v1beta1/predictionquery/#status). Check that `status.observedGeneration` matches `metadata.generation`. An older result describes an earlier definition.

| Observed state | What to check |
| --- | --- |
| `Invalid` | Read `status.diagnostics`. Fix the first error and check the new generation. |
| `Blocked` | Inspect `status.conditions` for the missing dependency. Check the graph and tables in the same workspace. |
| `Ready` | Compare `status.mode` and `status.task` with your [intended result](./targets.md). Read any warnings before training. |

`status.canonicalPql` shows the normalized statement. It can change keyword case, quotes and spacing and omit comments. Use the **original** `spec.pql` text when locating a diagnostic. Its `sourceSpan` uses one-based lines and columns. Byte offsets start at zero, refer to UTF-8 and exclude the end offset.

## Syntax and name errors

| Code | Likely cause and correction |
| --- | --- |
| `PQL_SYNTAX` | Check [clause order](./syntax.md#grammar), parentheses and commas. Remove a trailing semicolon. Check the function, time unit and date format. |
| `PQL_LIMIT_EXCEEDED` | Shorten the statement or identifier. See [limits](#limits). |
| `UNKNOWN_TABLE`, `UNKNOWN_COLUMN` | Copy the case-sensitive graph alias and mapped column name. The source header and Kubernetes table name can differ. |
| `AMBIGUOUS_TABLE`, `AMBIGUOUS_COLUMN` | Give each graph alias and each column within a table a unique name. |
| `ENTITY_NOT_PRIMARY_KEY` | Use the entity table’s `Id` primary key after `FOR EACH`. |
| `NO_RELATION` | Check the direction and [current row](./syntax.md#resolving-related-rows). Use an aggregate when multiple rows can match. |
| `AMBIGUOUS_RELATION` | More than one direct relation matches. Give the destination a separate alias for each role. |
| `INVALID_RELATION` | Check that the destination is a primary key and both IDs have matching physical types. |

For example, `PREDICT orders.amount FOR EACH customers.id` asks for one scalar from potentially many orders. To estimate the customer’s total spending over a week, use an aggregate.

```sql
PREDICT SUM(orders.amount, 0, 7) FOR EACH customers.id
```

## Type and target errors

| Code | Likely cause and correction |
| --- | --- |
| `WILDCARD_REQUIRES_COUNT` | Only `COUNT` accepts `alias.*`. Give other functions a column. |
| `AGGREGATE_TYPE_UNSUPPORTED` | Check the [function input](./aggregates.md#function-index). For example, `COUNT_DISTINCT` rejects keys and `AVG` needs a numeric non-key column. |
| `LITERAL_TYPE_MISMATCH` | Check the [operator and literal](./conditions.md#operators). Use an unquoted date for timestamps and `CONTAINS` for a list element. |
| `TARGET_TYPE_UNSUPPORTED` | Check the [modifier](./targets.md#modifiers). A list needs `CLASSIFY` or `RANK TOP k`. A condition takes neither. A raw ID cannot be a direct target. |

If you expected link prediction and got `CategoryRanking`, check the argument of `LIST_DISTINCT`. It must identify a candidate through a unique outgoing relation to that candidate’s primary key.

## Time errors

| Code | Likely cause and correction |
| --- | --- |
| `WINDOW_REQUIRES_EVENT_TIME` | Check the event time of the table inside the function. A timestamp on the entity alone cannot date its orders. |
| `TARGET_WINDOW_NOT_FUTURE` | Give the target or assumption a finite start of zero or more and a later end. Check [when a window is required](./time.md#unwindowed-expressions). |
| `ENTITY_FILTER_NOT_PAST` | End population windows at or before zero. A future condition on labeled examples belongs in `ASSUMING`. |
| `STATIC_TARGET_TEMPORAL_FILTER` | Remove the history window from the population test or choose a temporal target. |
| `INVALID_WINDOW` | Check that all terms of a target agree on static or temporal mode. Use `ASSUMING` only with future windows and a temporal target. |

For example, `WHERE COUNT(orders.*, 0, 7) > 0` would require knowing next week’s orders to decide who gets a prediction. To select customers who **already** ordered in the past week, use the following query.

```sql
PREDICT SUM(orders.amount, 0, 7)
FOR EACH customers.id
WHERE COUNT(orders.*, -7, 0) > 0
```

## Warnings

A query can be `Ready` with warnings. The controller reports up to 32 warnings.

| Code | What to review |
| --- | --- |
| `PQL_DEPRECATED_OPERATOR` | Replace `IS IN` with `IN`. |
| `PQL_SEMANTIC_WARNING` | Check whether an operation makes sense for the column. For example, adding numeric category codes or ordering IDs can give a misleading answer. |
| `PQL_POSSIBLE_LEAKAGE` | A static entity has no observation time but a related table has timed records. Check whether later information could reveal the answer. |

## Limits

| Input | Limit |
| --- | --- |
| `PredictionQuery.spec.pql` | 16,384 characters. The parser also has a 65,536-byte UTF-8 limit. |
| Tokens | 4,096 per statement. Whitespace and comments do not use tokens. |
| Identifier | 255 ASCII bytes. Graph aliases have a separate 63-character limit. |
| Conditions, literals and nested expressions | The parser stops at a recursion depth of 64. One pair of parentheses can consume multiple levels. |
| Membership list | At most 4,096 elements. The statement token limit also counts commas and literals, so it usually applies first. |
| Finite window offset | −2,147,483,648 through 2,147,483,647. The resulting timestamps must also be representable. |
| `TOP k` | Positive integer up to 4,294,967,295. Use a practical depth that fits the [task and available labels](./targets.md#modifiers). |
| `FORECAST n TIMEFRAMES` | 1 through 10,000 periods |

## When the query is ready but the run fails

Compilation checks the definition against the graph. The snapshot and training split determine which examples and labels actually exist.

| Symptom | Next check |
| --- | --- |
| No usable training rows | Check `WHERE`, `ASSUMING` and missing labels. Check whether [windows overlap the next split](./time.md#training-observations-and-coverage). An empty category ranking has no relevant label. Link tasks need positive links in each split. |
| Window outside coverage | Check the earliest history request and the end of the last target or forecast period against [retained data](./time.md#training-observations-and-coverage). |
| `TOP` exceeds the fitted vocabulary | Reduce `k` or train on more distinct labels. The vocabulary comes from the training split. |
| Empty static batch | Check for missing answers. To score rows that already have answers, select [`AllEligible`](./time.md#which-rows-get-predictions). |
| A scoring query does not match the model | Check the graph, task, target, entity, inner filters and `ASSUMING`. Changing only the population filter or output depth can be compatible. |

For job conditions, logs and failed dependencies, [trace the run](../../operator/operations/troubleshoot.md#trace-a-run).
