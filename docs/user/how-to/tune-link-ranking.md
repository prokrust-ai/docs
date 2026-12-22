---
title: Tune repeat and discovery for temporal links
sidebar_label: Tune link ranking
description: Set ranking depth, choose historical evidence, tune the temporal experts, and change the mix for one prediction request.
---

Use a temporal link query to rank the destinations a source will connect to next. A member can revisit a project or visit another project for the first time. A **repeat** predicts a familiar destination. A **discovery** predicts a new one for that source.

Start with a [temporal link query and a training run](./train-a-model.mdx#configure-one-run). Use a compatible prediction service to override expert strengths.

## Set the ranking depth

**`RANK TOP 5` sets K to 5.** Select `model.validationMetric: NdcgAtK` to choose checkpoints by NDCG@5. Select `spec.objective: ValidationNdcgAtK` to compare them in a study. The default graph checkpoint metric is `TaskLoss`. Changing the query depth alone leaves that choice in place.

NDCG stands for normalized discounted cumulative gain. It gives more credit to relevant results near the top. Use the number of items the user sees. Suppose one item is relevant. A hit at rank 1 gives NDCG@5 of 1. A hit at rank 5 gives about 0.387. Both give recall@5 of 1. A hit at rank 8 contributes nothing at five, but counts at ten.

If you change K, run a new comparison at that depth. The independent model can allocate the available places differently. Taking the first five items of a top-ten list can give a different result.

## Choose what the model can see

The **cutoff** is the observation time. A pair is a repeat if the source and candidate already had a link by that cutoff. Otherwise it is a first-time pair. A product can be new to one customer and familiar to another.

Set `model.relationVisibility.targetRelation` according to the evidence available when you make a prediction.

| Value | Effect and use |
| --- | --- |
| `Masked` (default) | Hide the target relation in both directions, including older links. Start here to measure what the rest of the graph contributes. |
| `HistoricalOnly` | Allow target links known by the cutoff. Use it for a temporal link query with anchors and a strictly future target window. Choose it when past interactions will also be available in production. |

Visibility controls input evidence. It does not exclude previously linked candidates. To measure the value of history, change only visibility first. Keep the same dates, candidates, sampling policy, and seeds.

To use an event before it reaches the snapshot, [send request-time graph context](./predict-after-an-event.mdx#rank-links-from-one-event-table).

## Choose a model family

In Web, select **Fit independent temporal experts** for a new run or study. **Discovery model** defaults to **IndependentTemporalV2 · Factorized**. Leave independent experts off to use the general graph model.

| Family | When to choose it |
| --- | --- |
| `IndependentTemporalV2` | Rank links from the history of the target relation. Use scheduled observations or [predict after an event](./predict-after-an-event.mdx#rank-links-from-one-event-table). |
| `IndependentTemporalV1` | Reproduce a legacy run with dense discovery. Select **IndependentTemporalV1 · Legacy** explicitly. Use scheduled observations with every eligible source at each cutoff. |
| `HeteroCountTimeV2` | Learn from other relations or attributes. This remains the default when you omit `model.family`. To use a mixture with the [graph model](./train-a-model.mdx#configure-one-run), add only `relationVisibility` and `linkTraining` from the example below. |

### Fit independent experts

Replace the entire `model` block under `TrainingRun.spec` or `TrainingStudy.spec.template`. Set the family explicitly in the manifest.

```yaml
model:
  family: IndependentTemporalV2
  hiddenDimension: 32
  layers: 2
  fanout: [16, 4]
  temporalStrategy: Last
  dropout: 0.1
  learningRate: 0.001
  batchSize: 256
  maxEpochs: 10
  earlyStoppingPatience: 3
  validationMetric: NdcgAtK
  relationVisibility:
    targetRelation: HistoricalOnly
  linkTraining:
    experts: {repeat: 1, discovery: 1, seasonality: 1}
```

- `family` selects the independent model. The shared schema requires the [graph fields](./set-model-parameters.md#graph-settings) and [optimizer fields](./set-model-parameters.md#optimization-and-checkpoints) from `hiddenDimension` through `earlyStoppingPatience`. Keep valid values. Changing them does not tune the independent specialists.
- `validationMetric` must be `NdcgAtK`. Use `HistoricalOnly` and set [expert strengths](#set-the-expert-strengths) under `linkTraining.experts`. This example keeps every expert available at prediction time.
- Use an unfiltered `LIST_DISTINCT` target with a strictly future window. Keep the lead time and window length fixed. Use durations such as days or hours. Set `split.type` to `TemporalRatio`. Omit hard negative mining, pairwise loss and `validationIntervalSteps`.
- For `anchors.step`, include every eligible source at each cutoff. For `anchors.event`, V2 learns from the sources that triggered the observation. A source with an event and no later links still contributes an empty outcome. Other sources can supply history.
- Start with the CPU budget from the example run. For [CUDA training](./set-model-parameters.md#evaluation-and-compute), keep discovery positive in every profile. Choose the device separately for [batch scoring](./run-batch-predictions.mdx#choose-the-scoring-device) and [online serving](./serve-a-model.mdx#choose-the-serving-device).

The last training observation calibrates how many places go to repeats and discoveries. At least one earlier training window must finish by that observation. Earlier windows that extend past it cannot train the specialists. For example, with a seven-day horizon and calibration on April 15, a window ending April 14 can train them. A window ending April 17 cannot.

Expect one selection step. The training loss is one minus calibration NDCG. Validation and test losses use their respective held-out NDCG values. Compare families with the same ranking metric. Their loss values measure different things.

### How V2 ranks links

The repeat expert uses the source's past links, their frequency and their timing. The discovery expert learns from paths through shared destinations. For example, if two members visited project A, visits by the second member to project B can help rank B for the first. A separate activity score lets the model rank destinations even when the source has no shared neighbors. The allocator learns how to divide the K places between the two lists.

For discovery training, include at least one observation with both a first-time link and an eligible unseen destination outside the target set. V2 keeps all first-time positives and the eligible negatives among the 64 destinations with the most distinct sources. It samples up to 256 other eligible negatives uniformly without replacement. Their weights account for the chance of selection. At prediction time V2 considers every eligible destination.

The index for a cutoff grows linearly with the numbers of sources, destinations and observed pairs. As the cutoff advances, V2 updates which events are visible and recomputes activity from that history. A destination's period of validity must overlap the prediction window for it to appear in the result. Older links can still inform the ranking.

### Move a legacy model to V2

1. Keep the existing V1 model and its snapshot. An upgrade preserves the family of an existing model. V1 uses CPU for batch and online predictions.
2. Create a new run or study with `family: IndependentTemporalV2`. Reuse the same snapshot, scheduled observations, split, seeds, expert settings and K. Train a new model.
3. Compare [validation NDCG, repeat recall and discovery precision](#read-the-ranking-report) on the same observations. Evaluate the chosen configuration on the held-out test dates.
4. Create a batch or endpoint with the new model and its **exact training snapshot**. Check representative rankings before switching callers. If you need to revert, select the original model and snapshot.

## Choose negatives and loss

For the graph family, a **negative** is a training example where a candidate is treated as absent from the target window. Check data coverage first. An incomplete window can turn an unobserved purchase into a false negative.

Set the following fields under `model.linkTraining` for temporal links. Start with one change at a time.

| `negativeSampling` | When to use it |
| --- | --- |
| `Uniform` (default) | Start here for a graph baseline. It excludes prior links from the negative sample unless you enable the mixture. |
| `UniformEligible` | Use when links can recur. Sample eligible candidates outside the target set, including familiar items that did not recur. Requires `HistoricalOnly` and a fully observed future window. |
| `Stratified` | Use the same prerequisites as `UniformEligible`. Aim for half familiar and half unseen negatives. Spare places go to the other group if one runs out. Try this when one group dominates. |
| `MixedHard` | Try when uniform negatives are too easy. Set `hardPoolSize` to 2–32, starting with 4. Omit that field for every other sampler. |

`MixedHard` starts with one uniform epoch. Before later epochs, the previous epoch's weights score alternatives on CPU for about half the negative places in rows with positives. A larger pool costs more. Check that training reached a second epoch. Mining leaves validation, test, and prediction unchanged.

| Other field | How to choose it |
| --- | --- |
| `pairFeatures` | Set `HistoryV1` to add the pair's past interaction count and time since the last interaction. Use `UniformEligible` or `Stratified`. Omit this field for a baseline without the correction. Mixtures already include history. |
| `loss` | Start with `BinaryCrossEntropyWithLogits`. Try `BprWithBce` to add a penalty when negatives outrank positives for the same observation. Select `NdcgAtK` or `RecallAtK`. Set `model.batchSize` large enough for the largest observation, including negatives. |
| `excludeSeen` | For a graph model without a mixture, set this legacy option to `true` for first-time links only during training, evaluation, and prediction. Use `HistoricalOnly` with `Uniform` or `UniformEligible`. Choose `UniformEligible` with `HistoryV1`. Omit this field for a mixture. |

## Set the expert strengths

Supplying any of `repeat`, `discovery`, or `seasonality` under `model.linkTraining.experts` enables the mixture. Omitted strengths then default to 1. Use values from 0 to 1. They need not sum to 1. Use `HistoricalOnly` and omit `negativeSampling`. The graph mixture uses uniform eligible sampling even if you specify `Uniform`. It also accepts `UniformEligible`. Independent experts use their own training rules.

| Goal | `repeat` | `discovery` | `seasonality` | What changes |
| --- | ---: | ---: | ---: | --- |
| Learn the mix | 1 | 1 | 1 | Let the model allocate places for each source and cutoff. |
| Favor new items | 0.5 | 1 | 1 | Increase the relative preference for new items. Both groups remain eligible. |
| Try something new | 0 | 1 | 1 | Include only previously unseen pairs. |
| Revisit favorites | 1 | 0 | 1 | Include only familiar pairs. Recent favorites still qualify. |
| Measure the seasonal effect | 1 | 1 | 0 | Disable the seasonal signal. Keep both groups eligible. |

Positive strengths express preferences. They do not guarantee a number of places or a gain in quality. For example, the graph mixture multiplies the learned discovery odds by `discovery / repeat`. Changing both from 1 to 0.5 preserves the ratio. The independent allocator weighs each extra discovery against the repeat it would displace.

**Zero changes what is possible.** At least one of `repeat` and `discovery` must be positive. Setting either to zero during training restricts targets, evaluation, and predictions. A signal disabled during training cannot be enabled later. To offer multiple experiences with one model, train with all three strengths positive.

`seasonality` controls how strongly timing affects scores. On the graph mixture it can affect either group. On the independent model it affects repeats only. Set it to zero to test whether timing helps. It does not create a third group of eligible items.

### Adjust graph feature scales

The graph model also accepts integer scales under `model.linkTraining.experts`. Each defaults to `1000`. A value of `500` halves the scale. If you supply only these scales, use `pairFeatures: HistoryV1` and a compatible sampler. The integer fields alone do not enable the mixture.

| Field | Range | What to test |
| --- | --- | --- |
| `repeatWeight` | 0–4000 | Reduce the feature adjustment for known pairs if familiar items dominate. |
| `discoveryWeight` | 0–4000 | Change the adjustment for unseen pairs. Keep at least one of these two weights positive. |
| `contextWeight` | 0–4000 | Test whether the source's usual tendency to try new items and recent changes in that tendency help. |
| `peerWeight` | 0–4000 | Set to zero to measure the contribution of similar sources. |
| `recencyScale` | 1–4000 | Set the memory timescale relative to the target horizon. Try `2000` for longer memory or `500` for shorter memory. |

For example, `repeatWeight: 0` removes a feature adjustment. To exclude all familiar results, use `repeat: 0`.

## Compare expert profiles

Start from the [study example](./tune-a-model.mdx#compare-two-model-widths). Enable all three strengths at 1 in the template, as above. Replace the width grid and `maxTrials` under `spec` with the following fields.

```yaml
grid:
  expertPlans:
    - {repeat: 0.5, discovery: 1, seasonality: 1}
    - {repeat: 1, discovery: 0.5, seasonality: 1}
    - {repeat: 1, discovery: 1, seasonality: 0}
maxTrials: 8
```

`grid.expertPlans` adds three profiles to the template. Each entry replaces the full expert configuration. Omitted values take their defaults. The template plus three profiles, each with two seeds, requires eight trials. Use separate studies when changing which pairs are eligible. A first-time-only score has a different target population.

In the Web form, select **Fit independent temporal experts** and check **Discovery model**. For the graph family, select **Include historical links on the target relation** and **Use temporal link experts**. To reproduce the eight trials, use only width 32 for the graph and clear **Include a trial without experts for each model and seed**. Set the first profile to all ones. Use **Add expert profile** for each of the three alternatives. Check the trial count before submission.

## Read the ranking report

Compare final validation results at the same K on the same observations. Each observation is one source at one cutoff. A returning customer can contribute several observations. Older reports can lack these counts. A missing value means the report cannot answer that question.

**Why is overall NDCG low?** An observation with no relevant items contributes zero. The positive-label rate is the fraction of observations with at least one relevant item in the target window. Divide overall NDCG by that rate to get NDCG on positive observations. If 125 of 1,000 observations are positive, overall NDCG of 0.04 gives 0.32 on those 125 observations. If none are positive, the conditional score is unavailable.

For an unfiltered temporal link target with `HistoricalOnly` visibility, the report separates repeat and discovery results. A repeat has a previous link visible at the cutoff. A discovery has none. This classification depends on history, regardless of which expert scored the item. Count each distinct item once per observation.

| Question | Metric | Calculation across the split |
| --- | --- | --- |
| How many relevant repeat items did we find? | Repeat recall@K | Repeat hits divided by relevant repeat items |
| How often were first-time recommendations correct? | Discovery precision@K | Discovery hits divided by first-time recommendations |
| How much of the list was new? | Discovery share@K | First-time recommendations divided by all returned recommendations |

Use the same calculations for either group. Sum the counts before dividing. A zero denominator makes the rate unavailable. A group with relevant items and no hits has zero recall.

**Does the model beat personal frequency?** This baseline ranks eligible items by the source's visible event count. Ties favor the most recent event, then the smaller item key. It fills remaining places with unseen items by global popularity using the same ordering. It uses the same cutoff, eligible items and K as the model.

For example, NDCG@5 of 0.042 against 0.035 gives a difference of 0.007 and a relative lift of 20%. Divide the difference by the baseline score to get relative lift. If the baseline is zero, use the difference alone. Compare with the study template separately to measure what tuning changed.

For example, a move from 500 to 460 first-time hits is a loss of 40, or 8%, even if overall NDCG improves. Use [study constraints](./tune-a-model.mdx#set-optional-constraints) to protect a metric while improving another. Check the result again on later dates and at each horizon that matters for your product.

## Override one prediction

Use a model trained with the mixture. Omitted values inherit the trained settings. A filter may leave fewer than K results, including none. For the independent model, use an observation at or after the end of calibration.

### Batch prediction

To return only new items in one batch, replace the model and snapshot names below. Choose a time covered by the snapshot.

```yaml
apiVersion: ml.prokrust.ai/v1beta1
kind: PredictionRun
metadata:
  name: discover-products
spec:
  modelSource: {kind: Model, name: next-products-mixture}
  graphSnapshotSource: {kind: GraphSnapshot, name: purchase-history}
  anchorTime: "2025-01-01T00:00:00Z"
  expertOverrides: {repeat: 0}
  output: {format: Parquet, partitionCount: 4}
  resources:
    requests: {cpu: "2", memory: 4Gi}
    limits: {cpu: "2", memory: 8Gi}
```

- `apiVersion` and `kind` select the batch API. Give this `PredictionRun` a new `metadata.name`.
- `modelSource.kind` and `.name` select a published `Model`. Use its actual name from the winning run. `graphSnapshotSource` selects the scoring snapshot by kind and name. For `IndependentTemporalV2`, use the exact training snapshot. The general graph model can use a newer compatible snapshot of the same graph. `anchorTime` is the decision cutoff in UTC.
- `expertOverrides.repeat` filters out known pairs for this batch. Remove `expertOverrides` to use the trained profile.
- `output.format` selects Parquet files. `partitionCount` divides the output for parallel reading. Adjust it for the result size. Size the [CPU and memory requests and limits](./set-model-parameters.md#evaluation-and-compute) for this job.

Check a sample of returned keys against each source's history through the cutoff. A previously linked key should never appear in this batch.

### Online prediction

For online link prediction, [deploy the model with its exact training snapshot](../../operator/configuration/model-serving.md#choose-the-endpoint-snapshot). Replace `{name}` with the endpoint name.

Read `GET /v2/models/{name}` on the serving endpoint. Check for `parameters.expert_overrides_contract` equal to `prokrust.expert-overrides/v1`. Read the trained defaults in `parameters.expert_strengths`. Send the following body to `POST /v2/models/{name}/infer` using your endpoint's authentication.

```json
{
  "id": "discover-42",
  "parameters": {"expert_overrides": "{\"repeat\":0}"},
  "inputs": [
    {"name":"entity_id","datatype":"INT64","shape":[1],"data":[42]},
    {"name":"timestamp_ns","datatype":"INT64","shape":[1],"data":["1735689600000000000"]}
  ]
}
```

- `id` identifies the request. `parameters.expert_overrides` is a JSON **string** because the serving protocol accepts scalar parameters. The override applies to every input row in this request.
- Match each input `name` and `datatype` to the model metadata. Here `shape: [1]` gives one value per input. The `data` arrays specify entity 42 and January 1, 2025 at midnight UTC in Unix nanoseconds.
- Decode `parameters.expert_strengths` in the response. Check that `repeat` is zero. Repeat the request without `parameters` to verify that the trained defaults still apply.
