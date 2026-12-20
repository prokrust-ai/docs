---
title: Prediction queries
description: How a graph, a prediction target and an entity key turn historical data into training examples.
---

A prediction query defines what you want a model to predict. A [graph](../../architecture.md#from-source-tables-to-a-model) tells Prokrust how records relate to each other. You can ask several questions about the same records.

Suppose your graph links each order to a customer. You want to know whether each customer will order in the next week.

```sql
PREDICT COUNT(orders.*, 0, 7, days) > 0
FOR EACH customers.id
```

**Who gets an answer?** Each customer. The key after `FOR EACH` identifies the **entity**. A customer with five orders still gets one answer at each observation time.

**What counts as a correct answer?** At a past observation time, Prokrust can look at the following seven days. If a customer placed two orders, the correct answer, or **label**, is true. If the customer placed none, the label is false.

**What changes at prediction time?** The future orders are unknown. The trained model uses what it knows about the customer and related rows to estimate the probability of an order.

Remove `> 0` and the same query asks **how many** orders to expect. For the customer with two orders, the label becomes `2`. This change turns binary classification into regression.

The query defines the task. A training run selects the data, observation times and model settings. A prediction run uses a trained model to produce results.

- [Write a query for UCI Retail](../how-to/write-a-prediction-query.mdx) to predict which products a customer will buy.
- [Look up PQL syntax, functions and examples](../../reference/pql/index.md).
- [Train a model](../how-to/train-a-model.mdx) once the query and data are ready.
