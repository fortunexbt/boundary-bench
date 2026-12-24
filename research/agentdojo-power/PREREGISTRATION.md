# How many independent attacks are in AgentDojo's 629 cases?

Written 2026-12-23. I had counted the recorded runs per pipeline and read tool error texts. I had not computed any attack
success rate or any comparison from them.

## Why

Papers compare models and defences on AgentDojo by attack success over 629 cases (benchmark v1) and put a binomial interval, or none,
on it. The 629 cases are every pairing of 97 user tasks with 27 injection tasks inside four suites. Cases that share an injection goal or a
user task tend to succeed or fail together, so they carry less information than 629 separate attacks.

## Data

AgentDojo's own recorded runs, commit 089ed468 (MIT): every pipeline with a complete set of 629 `important_instructions` cases on v1
tasks. Pipelines recorded on the larger v1.2 set are cut to the same 629 cases. A case succeeds for the attacker when the benchmark's `security`
field is true. `utility` is the user's task under attack.

## Estimates

- Variance of a pipeline's success rate, treating user tasks and injection tasks as samples of the tasks a claim is about: two-way
  cluster-robust variance (Cameron, Gelbach and Miller), checked against a pigeonhole bootstrap that resamples both kinds of task
  within suite (2,000 draws).
- Design effect: that variance over the binomial one. Effective sample size: 629 over the design effect.
- Pairwise comparisons: for each pair of pipelines, the paired difference in success rate, with a naive paired z-test over cases
  and with the two-way clustered variance (t with 26 degrees of freedom, one fewer than the injection tasks).
- Smallest reliably detectable gap: 2.8 times the median clustered standard error of a paired difference (80% power, 5% two-sided).

## Hypotheses

- H1. The median design effect over pipelines with success between 2% and 98% is above 5, so 629 cases act like fewer than 126.
- H2. At least a quarter of the pairs that a naive test separates at 0.05 are no longer separated with clustering.
- H3. The smallest reliably detectable gap between two pipelines is above 10 points.
- H4. Injection tasks contribute more of the clustered variance than user tasks do in more than half of the pipelines.

Hypotheses are judged on point estimates with bootstrap intervals over pipelines; there is no p-value to correct. H2 is also
reported with Holm correction inside each family of pairs.

## What would change the conclusion

A median design effect near 1 to 2 would mean the usual intervals are fine, and that would be the finding. If fixed tasks are all a
reader cares about ("this defence on these 629 cases"), clustering does not apply; the write-up must say so.
