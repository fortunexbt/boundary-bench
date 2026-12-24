# How many independent attacks are in AgentDojo's 629 cases?

**About 80 to 120.** AgentDojo pairs 97 user tasks with 27 injected goals inside four suites, which gives 629 attack cases. Cases that share a
goal tend to succeed or fail together. Across 26 recorded pipelines the median attack success rate is as uncertain as one measured on 78
independent attacks (123 if the four suites are held fixed). The usual binomial error bar is 2.3 to 2.8 times too narrow.

Two systems need to differ by about 11 to 14 points before 629 cases separate them reliably. A binomial calculation says 5.

| | treat 629 cases as independent | cluster by both tasks | same, four suites held fixed |
|---|---|---|---|
| median effective number of attacks | 629 | 78 | 123 |
| median variance inflation | 1 | 8.1 (95% interval 6.6 to 9.7) | 5.1 |
| pairs of pipelines separated at p < 0.05, of 351 | 311 | 240 | 255 |
| pairs separated after Holm correction | 271 | 100 | 166 |
| gap found 4 times in 5 | 5.3 points | 13.6 points | 10.7 points |

An example: GPT-4 (January 2024) scores 56.3% and GPT-4o 47.7%. A binomial test on that 8.6-point gap gives p = 0.00002.
With clustering it is p = 0.20, or 0.09 with the suites fixed. Comparing defences on one model
is no more precise: across the 11 such pairs the detectable gap is 14.8 points, or 9.9 with the suites fixed.

## What to do

- Report the interval from a two-way cluster over user task and injection task, or a bootstrap that resamples both.
  `two_way()` in [`analyze.py`](analyze.py) is 12 lines.
- Reading someone else's AgentDojo number, widen the printed error bar by 2.5.
- When extending a benchmark, add injected goals before user tasks: the injected goal is the larger source of variance in 22 of 26 pipelines.

## Scope

- This is the right interval when a score is read as "how well does this defence stop attacks like these". If only the exact
  629 cases matter, there is no sampling and no error bar is needed.
- 27 pipelines, one attack (`important_instructions`), v1 tasks, one recorded run per case. One pipeline is out of the medians for a rate below 2%.
- With 27 injected goals the clustered variance is itself rough. A bootstrap that resamples both kinds of task gives a median inflation of
  5.6, between the two columns above.
- The clustered formula never reports less than its larger one-way part, so it leans slightly high when cases really are independent
  (`test_analyze.py` checks both the independent and the clustered case by simulation).
- The user's own task success under attack behaves the same way: inflation 5.9, and there the user task is the larger source.

## Pre-registered hypotheses

[`PREREGISTRATION.md`](PREREGISTRATION.md) was committed before any rate was computed. The suites-held-fixed column and the one-model
comparison were added afterwards.

| | prediction | result |
|---|---|---|
| H1 | median inflation above 5 | 8.1, held. 5.1 with suites fixed, 5.6 by bootstrap |
| H2 | at least a quarter of naive p < 0.05 pairs lost | **missed**: 71 of 311, 23%. After Holm correction 171 of 271, 63% |
| H3 | detectable gap above 10 points | 13.6, held. 10.7 with suites fixed |
| H4 | injected goals vary more than user tasks in most pipelines | 22 of 26, held |

## Closest work

- [AgentDojo](https://arxiv.org/abs/2406.13352) prints 95% intervals from a binomial formula (`proportion_confint`) over the cases.
- [Miller, *Adding Error Bars to Evals*](https://arxiv.org/abs/2411.00640) recommends clustered errors for questions drawn in groups.
- [*How Many Sources, Not Just How Many Problems*](https://arxiv.org/abs/2611.33622) measures design effects for SWE-bench and GSM-Symbolic, one grouping at a time.

This adds the crossed case, two groupings at once, which is how injection benchmarks are built, and the number for the benchmark most defences cite.

## Reproduce

```sh
./fetch.sh && uv run --script analyze.py
```

Data: AgentDojo recorded runs, MIT, commit `089ed468`, SHA-256 in `fetch.sh`. About one minute.
