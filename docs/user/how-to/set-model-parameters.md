---
title: Set model parameters
description: Choose model settings, splits, sampling, validation, stopping rules, forecast inputs, and CPU or GPU resources.
---

Use this guide to adjust a [training run](./train-a-model.mdx) or a [study](./tune-a-model.mdx). Start with the task and the metric. Increase model size only after you check the training and validation curves.

The paths below start at `TrainingRun.spec`. For a study, use the same paths under `TrainingStudy.spec.template`, except for `seed` and `evaluationMode`. Use `spec.seeds` on the study. The controller sets each trial to `ValidationOnly`.

Your workspace can enforce tighter limits in `ProkrustPolicy.spec.admission.training.model`. The numbers in the examples are starting values. A required field needs a value even if you keep the example setting.

## Inputs and time ranges

| Field | How to choose it |
| --- | --- |
| `queryRef.name` | Use the name of a ready prediction query. Keep its target, horizon, and ranking depth fixed during a comparison. |
| `graphSnapshotSource.kind` and `.name` | Select `GraphSnapshot` and its name for published data. Select `SnapshotPreparation` and its name to wait for its output. Reuse the same published snapshot across candidates. |
| `graphSnapshotSource.expected.producerUid` | Optionally copy the producer's `metadata.uid`. This catches deletion and recreation under the same name. |
| `graphSnapshotSource.expected.output.uid` | Optionally pin the published snapshot's UID. For a direct snapshot, the producer and output UIDs must agree. |
| `graphSnapshotSource.expected.output.artifactDigest` and `.dataIdentity` | Copy both hashes from the reviewed snapshot publication to pin the artifact and data. Supply both or omit both. |
| `anchors.start` and `.end` | For a temporal query, supply RFC 3339 timestamps. The start is inclusive and the end is exclusive. Include history before the first observation and labels after the last one. |
| `anchors.step` | Use a positive interval such as `30m`, `6h`, `7d`, or `1mo`. Shorter intervals produce more observations. Overlapping target windows can count the same event more than once. |
| `anchors.event.table` and `.entityRelation` | For decisions triggered by events, replace `step` with `event`. Use the graph alias of a table with a primary key and event time. Name its forward relation to the query entity. Each distinct entity and event time is an observation. |
| `split.type` | Use `TemporalRatio` with anchors to keep later examples for evaluation. Use `HashRatio` without anchors for a static task. |
| `split.train`, `.validation`, `.test` | Fractions must sum to 1. Try `0.7`, `0.15`, `0.15`. Fit on train, choose settings on validation, then evaluate once on test. Reserve a positive test fraction for `ValidationOnly`. |

A seven-day prediction made every Monday uses `step: 7d`. If the product needs daily updates, use `1d` and keep the seven-day target in the query. For a post-order prediction, [use an event anchor](./predict-after-an-event.mdx#select-the-observations) instead. Check that the last training labels are available by the validation decision time. Use separate date ranges when labels would cross that boundary.

Use `anchors.event` with `IndependentTemporalV2` when an event triggers each prediction. Use `anchors.step` to score every eligible source on a schedule. The legacy `IndependentTemporalV1` family requires scheduled observations.

## Graph settings

Set `model.family` to `HeteroCountTimeV2` for graph learning. This is the default when you omit the field. It supports CPU and CUDA. For temporal links, you can also [fit independent experts](./tune-link-ranking.md#choose-a-model-family). New independent runs and studies in Web use `IndependentTemporalV2` by default. The shared schema still requires valid graph and optimization settings for independent experts. To tune them, [compare expert profiles](./tune-link-ranking.md#compare-expert-profiles).

The following fields are under `model`. The ranges show the standard workspace policy. The Web form can narrow these ranges. For example, it requires positive fanout counts. You must supply each field except `fanoutByEdge`.

| Field | Starting value and range | When to change it |
| --- | --- | --- |
| `hiddenDimension` | `32`, from 1 to 1024 | Width of each hidden representation. Try 64 if training and validation both plateau at poor scores. Reduce it to save memory. |
| `layers` | `2`, normally 1 or 2 | Number of graph hops. Start with one when direct neighbors carry the signal. Add another when neighbors of neighbors matter. The engine supports up to three if policy permits. |
| `fanout` | `[16, 4]`, normally 0–1024 per hop | Supply one count per layer. This example samples up to 16 neighbors at the first hop and four per expansion at the second. Reduce the later count first if expansion is expensive. Zero takes none. The engine also supports `-1` for all eligible neighbors where allowed. |
| `fanoutByEdge` | Omit for the common counts | Set a different sampling budget for each edge type. Keep `fanout` present. Use smaller counts on dense relations that crowd out rarer evidence. |
| `temporalStrategy` | `Last` or `Uniform` | Use `Last` when recent events matter most. Compare `Uniform` when older eligible events may carry information. Both respect the observation cutoff. |

For a graph with exactly two edge types, the following fragment belongs under `spec.model`.

```yaml
layers: 2
fanout: [16, 4]
fanoutByEdge:
  - {edgeTypeId: 0, fanout: [8, 2]}
  - {edgeTypeId: 1, fanout: [16, 4]}
```

Read `edgeTypeId` from the graph's edge type mapping. List every type in ascending order from zero, without gaps. Give each entry one count per layer. This example reduces the budget for type 0. Remove the override if the common counts work for both types.

For temporal links, [target visibility, negative sampling, pair features, loss, and expert strengths](./tune-link-ranking.md) control which history and alternatives the model can use.

## Optimization and checkpoints

An **epoch** is one pass over the training data. An **optimizer step** updates the weights. A **checkpoint** is a set of weights that can be selected for the final model.

| Required `model` field | Starting value and range | How to tune it |
| --- | --- | --- |
| `learningRate` | `0.001`, greater than 0 and at most 1 | AdamW step size. If loss oscillates or diverges, try `0.0003`. If loss falls very slowly, compare `0.003`. |
| `batchSize` | `256`, from 1 to 65,536 | Examples per update. Increase it while throughput improves and memory permits. Halve it after a memory failure. Pairwise loss must fit a complete observation. Recheck the learning rate after a large change. |
| `dropout` | `0.1`, from 0 up to but excluding 1 | Fraction of activations dropped during training. Try `0.2` when training improves while validation gets worse. Try zero if both scores are poor. |
| `maxEpochs` | `10`, from 1 to 1,000 | Upper limit on passes. Increase it when the selected checkpoint keeps landing at the end and validation is still improving. |
| `earlyStoppingPatience` | `3`, from 0 to 100 | Stop after this many consecutive checks without sufficient improvement. Zero disables early stopping. The best checkpoint still wins. |

### Select the metric

`model.validationMetric` chooses a checkpoint **within one run**. A [study objective](./tune-a-model.mdx#choose-an-objective) compares the resulting models **across runs**.

| Value | Direction | Use it for |
| --- | --- | --- |
| `TaskLoss` (default) | Lower | The task's training loss on validation examples. Use it when no other checkpoint metric fits the task. |
| `Mae` | Lower | Regression only. Checkpoint selection uses standardized targets. Use the report to assess prediction errors in the original units. |
| `NdcgAtK` | Higher | Category ranking or link prediction. Prefer relevant results near the top. Required for the independent family. |
| `RecallAtK` | Higher | Category ranking or link prediction. Reward finding more of the relevant items at the query's depth. |

For the graph family, binary classification, multilabel classification, category ranking, and link prediction use binary cross-entropy by default. Multiclass classification uses softmax cross-entropy. Regression uses mean squared error. Forecasts compute squared error over observed targets. [Pairwise loss](./tune-link-ranking.md#choose-negatives-and-loss) changes how temporal links are fitted.

| Optional `model` field | Effect of omission | When to set it |
| --- | --- | --- |
| `validationIntervalSteps` | Check at the end of each epoch. | Set a positive integer to check at multiples of that many optimizer steps across epochs. Epoch ends still count. Frequent full-catalog rankings can dominate training time. |
| `earlyStoppingMinDelta` | `0.000001` for loss or MAE, zero for ranking. | Set a nonnegative absolute threshold. A change must exceed it in the favorable direction. Tune it to the size of fluctuations on validation. |
| `reportRankingMetrics` | False. Ranking-based selection still computes rankings. | Set true to inspect NDCG and recall at each validation when selecting by loss on a ranking task. Final evaluation is unchanged. |

For example, with 1,000 steps per epoch and an interval of 250, there are four checks per epoch. A patience of three can stop the run inside one epoch. With a best NDCG of 0.600 and a delta of 0.002, a score of 0.603 qualifies. A score of 0.601 does not.

## Read the training curves

For a graph model, compare training and validation at the same checkpoint. If the task uses a loss, lower is better. For accuracy and ranking scores, higher is better.

| Observation | First check | Next experiment |
| --- | --- | --- |
| Both scores are poor | Compare with a simple baseline. Check labels, dates, and missing input features. | If loss still falls at the last epoch, increase `maxEpochs`. If it levels off early, try a larger `hiddenDimension`. |
| Training improves while validation gets worse | Check whether the last few epochs caused the gap. | Compare more dropout or a smaller model. Keep the best validation checkpoint. |
| Loss jumps or becomes nonfinite | Inspect extreme input and target values. | Lower `learningRate` and repeat with the same seed. |
| Accuracy is high but rare events are missed | Compare with always predicting the most common class. Count false negatives on validation data. | Compare by `ValidationLoss` and check recall for the rare class separately. |
| Validation takes longer than fitting | Check how often the trainer ranks the full catalog. | Remove `validationIntervalSteps` first. Keep the ranking depth fixed. |
| One seed accounts for the entire gain | Compare each candidate with the baseline at each seed. | Use more matched seeds or a later validation period before adopting the change. |

## Forecast settings

Use `spec.forecast` only for a `Forecast` task. These controls do not change a link prediction window.

| Field | How to choose it |
| --- | --- |
| `forecast.forecastLength` | Number of future steps to predict, from 1 to 10,000. Omit to use the query length. Match this to the decision horizon. |
| `forecast.lagTimesteps` | Positive count of earlier time steps used as inputs. The default is one [previous period](../../reference/pql/time.md#forecast-periods). Compare a full cycle of history if the observations have a regular rhythm. |
| `forecast.yearOverYear` | Enable to include annual history. Compare with it disabled when you have enough prior years. The default is off. |

For daily demand over the next week, try a length of 7. Compare 7 and 28 lag steps on the same dates. Inspect the error for day seven separately. An average can hide poor performance at the end of the horizon.

## Evaluation and compute

| Field | How to choose it |
| --- | --- |
| `seed` | Required on a run. Use an unsigned 64-bit integer in decimal string form, such as `"42"`. Avoid leading zeros. Compare candidates with the same seeds. |
| `evaluationMode` | `Full` includes the test partition. `ValidationOnly` reserves it without scoring it. Use the latter during tuning. |
| `cpuWorkers` | Defaults to 1. Use 1–64 for CPU training. Start within your CPU request. It does not cap every preparation or I/O thread. For CUDA, omit it or use 1. |
| `resources.requests` | Reserve CPU and memory per training pod. For example, `cpu: "2"` requests two CPU cores and `memory: 4Gi` requests four gibibytes. |
| `resources.limits` | Set the maximum resources available to the pod. Allow memory for the graph, sampled batches, and ranking. A low CPU limit can throttle work. Check workspace policy and quota. |
| `placementTemplateRef.name` | Select an approved trainer placement template for a particular worker pool. Ask the operator for a name available in your workspace. |
| `materializationPlacementTemplateRef.name` | Select an approved template for data preparation when its resource or placement needs differ from training. |

CPU is the default. To train `IndependentTemporalV2` on CUDA in Web, open **Model settings and compute budget** and select **Add NVIDIA GPU**. Check [workspace GPU support](../../operator/configuration/compute.md#check-gpu-support) first. For a run, replace the CPU budget under `spec` with the following fields. For a study, replace it under `spec.template`.

```yaml
cpuWorkers: 1
resources:
  requests: {cpu: "4", memory: 8Gi, nvidia.com/gpu: "1"}
  limits: {cpu: "4", memory: 16Gi, nvidia.com/gpu: "1"}
```

Request and limit one NVIDIA GPU per run. Set `cpuWorkers` to 1 or omit it. Keep CPU and memory available for graph preparation and evaluation. Independent experts require a positive `discovery` strength in every GPU trial. The general graph model also accepts this GPU budget. Omit both `nvidia.com/gpu` keys for CPU training.

Check the selected epoch, validation score, and elapsed time in the completed run. If the new setting costs more without a useful gain, keep the smaller configuration.
