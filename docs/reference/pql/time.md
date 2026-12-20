---
title: Time windows and scoring
description: How observations, interval boundaries, history, label coverage, forecast periods and scoring populations work in PQL.
---

The **observation time** is the instant when you make a prediction. A window gives the start and end of an interval relative to that instant. Training can look ahead to find the correct answer. At scoring time the model must make its estimate with the information available then.

## Window boundaries

```sql
PREDICT SUM(orders.amount, 0, 7, days)
FOR EACH customers.id
WHERE COUNT(orders.*, -30, 0, days) >= 2
```

Read this as “For customers who ordered at least twice in the last 30 days, how much will they spend in the next seven?”

Windows **exclude the start and include the end**. At an observation of May 1 at 12:00 UTC, the two windows divide the orders as follows.

| Order time, UTC | Counts toward the two past orders? | Contributes to future spending? |
| --- | --- | --- |
| April 1, 12:00 | No, exactly at the start | No |
| April 30, 18:00 | Yes | No |
| May 1, 12:00 | Yes, exactly at the observation | No |
| May 1, 12:01 | No | Yes |
| May 8, 12:00 | No | Yes, exactly at the end |
| May 8, 12:01 | No | No |

### Offsets and units

Supply both offsets or omit both. The start must be less than the end. Use signed 32-bit integers. Each windowed aggregate needs an event time on the table it reads. Set that table’s `eventTime` to a UTC timestamp column and use `RowEventTime`.

| Arguments | Interval relative to observation |
| --- | --- |
| `0, 30` | Next 30 days. Days are the default. |
| `0, 15, minutes` | Next 15 minutes |
| `-24, 0, hours` | Previous 24 hours, including the observation |
| `7, 14, days` | Second week after the observation |
| `0, 1, months` | Next calendar month measured from the observation |
| `-INF, 0, days` | All available history through the observation. `-INFINITY` is equivalent. |

Use the plural units `minutes`, `hours`, `days` or `months`. A day is 24 hours. A calendar month preserves the UTC time and clamps the day to the destination month’s last day when necessary. One month after January 31 is February 28 or 29.

## Choosing the window

| Position | Rule |
| --- | --- |
| Target in `PREDICT` | A future window has a finite start of zero or more. All parts of a compound target must agree on static or temporal mode. |
| Population `WHERE` | A window must end at or before zero. A static target cannot use a windowed population test. |
| `ASSUMING` | Requires a temporal target. Each outer test must use a future window. |
| `WHERE` inside an aggregate | Tests the matching fact rows. Nested windows keep the query’s observation time. |

To require a previous purchase as far back as the retained data allows, use an open start.

```sql
PREDICT COUNT(orders.*, 0, 30) > 0
FOR EACH customers.id
WHERE COUNT(orders.*, -INF, 0) > 0
```

Use explicit past windows for historical filters. Check that any related attributes or nested filters used to select customers were also available at the observation time. A snapshot can contain later records.

### Unwindowed expressions

A direct target such as `customers.segment` is **static**, even when the customer has an event time. There is no global observation schedule. A timestamped entity supplies its own observation time.

An aggregate used as a complete target requires a future window, with one exception. `LIST_DISTINCT(...) RANK TOP k` can omit the window on a graph where every table lacks an event time. This is the form used for [static links](./targets.md#static-links).

An aggregate inside a condition can also omit its window. It then tests matching snapshot rows without a time bound. For example, the following **static** target asks whether the snapshot contains any order for each customer.

```sql
PREDICT COUNT(orders.*) > 0 FOR EACH customers.id
```

Use a time window for `FIRST` and `LAST` so there is an event order. Never rely on an unwindowed count to mean “orders before the observation.”

## Training observations and coverage

The query sets relative offsets. A [training run](../../user/how-to/train-a-model.mdx) supplies the actual observation times, also called **anchors**.

- For a static task, omit `anchors` and use `HashRatio`.
- For a temporal task, use `TemporalRatio` with a schedule or [event anchors](../../user/how-to/predict-after-an-event.mdx#train-at-order-times). Event anchors produce one observation per distinct entity and event time in the configured range. An entity with an event time must exist by the observation.

For static value and category tasks, Prokrust splits untimestamped rows by hashing their keys. If the entity has an observation time, the runtime groups rows chronologically even though the run specifies `HashRatio`. Static link prediction splits customer–product pairs together so repeated purchases of one product by one customer stay in one split.

For chronological splits, Prokrust drops a training or validation example if its required window extends past the next split’s first observation. A window ending exactly at that boundary is allowed.

Training needs a snapshot that covers the history and future labels. With 30 days of history and seven days of labels, the first observation needs 30 days of retained history and the last one needs seven more days of recorded outcomes. Check [snapshot coverage](/reference/kubernetes/data.prokrust.ai/v1beta1/snapshotpreparation/#spec) before treating a missing order as zero spending.

Prokrust excludes the columns used to calculate the target, including its local filters, from the model’s input features. A column used only in the population filter or `ASSUMING` does not get that exclusion. Check other features for indirect answers, such as a lifetime total calculated after the observation.

## Forecast periods

```sql
PREDICT SUM(orders.quantity, 2, 5, days)
FORECAST 3 TIMEFRAMES
FOR EACH customers.id
```

The first period starts two days after observation and lasts three days. Each later period advances by the same width.

| Period | Start excluded | End included |
| --- | --- | --- |
| 1 | Day 2 | Day 5 |
| 2 | Day 5 | Day 8 |
| 3 | Day 8 | Day 11 |

The last label needs coverage through day 11. A missing value in one period can leave the other periods usable. A row with every period missing provides no training example. Every period needs some known training labels.

By default the model uses one previous period ending at the observation as a lag input. This example uses days −3 through 0, excluding day −3. Annual history is off by default. The training run’s [forecast settings](../../user/how-to/set-model-parameters.md#forecast-settings) can override the number of periods and select more historical inputs.

## Which rows get predictions?

Scoring applies the population `WHERE` and skips `ASSUMING`. For temporal tasks the observation must lie within the retained coverage of the referenced timestamped tables. History filters need their full windows. The future labels are unnecessary for scoring.

| Task | Batch behavior |
| --- | --- |
| Static values and categories | The default population, `GeneratedMissing`, selects null labels. Zero, `FALSE` and empty lists are known answers. |
| Static links | Rank eligible candidates after excluding known connections. |
| Temporal tasks | Supply the scoring observation time. Prokrust uses the available entities and history at that time. |

The static `COUNT(orders.*) > 0` example gives every customer a known answer. The default batch would return no rows. Choose `AllEligible` to score customers with known answers too. See [batch prediction settings](../../user/how-to/run-batch-predictions.mdx#choose-who-to-score-and-when).

A [batch prediction](/reference/kubernetes/ml.prokrust.ai/v1beta1/predictionrun/#spec) can use a compatible query on the same graph with a different population `WHERE` or `TOP`. Keep the entity, target expression, inner filters, target window, `ASSUMING`, task and candidate source unchanged. Forecast scoring uses the fitted model’s settings.
