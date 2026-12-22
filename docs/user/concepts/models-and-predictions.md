---
title: Models and predictions
description: Follow a prediction query through training and decide whether to score a group of records or answer an application request.
---

Suppose your [prediction query](/user/concepts/prediction-queries/) asks whether each customer will place an order in the next seven days. Historical orders tell you which customers actually did. A **model** learns from these examples so it can estimate the probability of a new order.

## What training produces

A [training run](/user/how-to/train-a-model/) combines a query, a graph snapshot and training settings. For this question, each example represents one customer at a particular observation time. The model can learn from earlier purchases. Orders in the following week supply the correct answer.

When the run succeeds, `status.outputs.model` identifies the published `Model`. The model points to the learned parameters in the workspace artifact store. The training report tells you how well the model performed. Compare its scores with a simple baseline before you use it.

A [training study](/user/how-to/tune-a-model/) compares several configurations using validation data. Reserve the test data for the final evaluation.

## How to use the model

| What you need | What to use | Where the answer goes |
| --- | --- | --- |
| Score all eligible customers for a weekly campaign | A [batch prediction](/user/how-to/run-batch-predictions/) starts a `PredictionRun`. | The workflow saves results in the workspace artifact store. |
| Get a score while a customer is using your app | An [online endpoint](/user/how-to/serve-a-model/) keeps a model and graph snapshot loaded. | The server returns a response to the application. |

Both paths use the graph snapshot you select. New purchases in the source do not automatically reach the model. For a batch with the general graph model, you can select a newer compatible snapshot of the same graph.

For temporal links, [independent experts](../how-to/tune-link-ranking.md#choose-a-model-family) rank familiar and new destinations separately. When you enable them in Web, new runs and studies use `IndependentTemporalV2` by default. This family uses the exact training snapshot for both batch and online predictions.

Online link prediction, forecasting and endpoints that accept [request context](/user/how-to/predict-after-an-event/) require the [exact training snapshot](/operator/configuration/model-serving/#choose-the-endpoint-snapshot). Request context lets you supply new facts for one prediction without changing that snapshot.
