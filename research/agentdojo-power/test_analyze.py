"""Simulated benchmarks with known answers. Run: uv run --with pytest --with numpy --with pandas --with scipy pytest -q"""

import numpy as np

from analyze import pigeonhole, two_way, two_way_within_suites

USERS, INJ = 24, 7
U, I = (g.ravel() for g in np.meshgrid(np.arange(USERS), np.arange(INJ), indexing="ij"))


def outcomes(rng, sd_user, sd_inj):
    z = rng.normal(0, 1, len(U)) + rng.normal(0, sd_user, USERS)[U] + rng.normal(0, sd_inj, INJ)[I]
    return (z > 0).astype(float)


def test_independent_cases_have_no_design_effect():
    rng = np.random.default_rng(1)
    ratio = []
    for _ in range(300):
        x = outcomes(rng, 0, 0)
        ratio.append(two_way(x, U, I)[0] / (x.mean() * (1 - x.mean()) / (len(x) - 1)))
    # two_way never reports less than the larger one-way part, so it errs slightly upward.
    assert 0.9 < np.mean(ratio) < 1.7


def test_clustered_variance_tracks_the_true_variance_of_the_rate():
    rng = np.random.default_rng(2)
    rates, est, naive = [], [], []
    for _ in range(600):
        x = outcomes(rng, 0.5, 1.0)
        rates.append(x.mean())
        est.append(two_way(x, U, I)[0])
        naive.append(x.var() / len(x))
    true = np.var(rates)
    assert true > 8 * np.mean(naive)
    assert 0.6 < np.mean(est) / true < 1.3


def test_identical_columns_count_once():
    """If every case with one injection task ends the same way, only the injection tasks carry information."""
    x = np.isin(I, [0, 1, 2]).astype(float)
    p = 3 / 7
    v, _, vi, _ = two_way(x, U, I)
    assert np.isclose(vi, p * (1 - p) / (INJ - 1))
    assert v >= vi


def test_fixed_suites_ignore_differences_between_suites():
    suite = np.where(U < 12, "a", "b")
    x = (suite == "a").astype(float)
    inj = np.where(suite == "a", I, I + INJ)
    assert two_way_within_suites(x, U, inj, suite) == 0
    assert two_way(x, U, inj)[0] > 0


def test_pigeonhole_is_centred_on_the_rate():
    rng = np.random.default_rng(3)
    x = outcomes(rng, 0.5, 1.0)
    b = pigeonhole(x, U, I, np.zeros(len(U)), 4000, rng)
    assert abs(b.mean() - x.mean()) < 0.02
