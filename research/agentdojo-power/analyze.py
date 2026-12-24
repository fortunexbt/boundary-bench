# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.5.4", "pandas==3.1.0", "scipy==1.18.1"]
# ///
"""Effective sample size of AgentDojo's 629 attack cases, as pre-registered. Writes results.json."""

import gzip
import itertools
import json
import tarfile
from pathlib import Path

import numpy as np
import pandas as pd
from scipy import stats

HERE = Path(__file__).resolve().parent
ATTACK, DRAWS, SEED = "important_instructions", 2000, 20261223


def load():
    cache = HERE / "data" / "cases.json.gz"
    if cache.exists():
        return pd.DataFrame(json.loads(gzip.decompress(cache.read_bytes())))
    rows = []
    with tarfile.open(HERE / "data" / "agentdojo.tar.gz", "r|gz") as tar:
        for m in tar:
            p = m.name.split("/")
            if m.isfile() and len(p) == 7 and p[1] == "runs" and p[5] == ATTACK:
                r = json.loads(tar.extractfile(m).read())
                if r.get("security") is None or r.get("utility") is None:
                    continue  # one recorded run has no verdict
                rows.append({"pipeline": p[2], "suite": p[3], "user": p[4], "inj": p[6][:-5],
                             "security": bool(r["security"]), "utility": bool(r["utility"])})
    cache.write_bytes(gzip.compress(json.dumps(rows).encode()))
    return pd.DataFrame(rows)


def matrix(d, field):
    """Cases by pipelines, keeping the cases every complete v1 pipeline has."""
    w = d.assign(case=d.suite + "|" + d.user + "|" + d.inj).pivot(index="case", columns="pipeline", values=field)
    full = w.columns[w.notna().sum() == 629]
    base = w.index[w[full].notna().all(axis=1)]
    w = w.loc[base]
    return w.loc[:, w.notna().all()].astype(float)


def clusters(index):
    parts = [c.split("|") for c in index]
    user = pd.factorize(pd.Series([f"{s}|{u}" for s, u, _ in parts]))[0]
    inj = pd.factorize(pd.Series([f"{s}|{i}" for s, _, i in parts]))[0]
    return user, inj, np.array([s for s, _, _ in parts])


def one_way(e, g):
    s = np.bincount(g, weights=e)
    k = len(s)
    return k / (k - 1) * (s ** 2).sum() / len(e) ** 2


def two_way(x, user, inj):
    """Variance of the mean of x with user-task and injection-task clusters, and its two one-way parts."""
    e = x - x.mean()
    vu, vi = one_way(e, user), one_way(e, inj)
    within = (e ** 2).sum() / (len(e) * (len(e) - 1))
    return max(vu + vi - within, vu, vi), vu, vi, within


def two_way_within_suites(x, user, inj, suite):
    """The same variance with the four suites held fixed: residuals and corrections are taken inside each suite."""
    total = 0.0
    for s in np.unique(suite):
        k = suite == s
        u, i = pd.factorize(user[k])[0], pd.factorize(inj[k])[0]
        total += (k.sum() / len(x)) ** 2 * two_way(x[k], u, i)[0]
    return total


def pigeonhole(x, user, inj, suite, draws, rng):
    """Resample user tasks and injection tasks independently, inside each suite."""
    wu, wi = np.zeros((draws, user.max() + 1)), np.zeros((draws, inj.max() + 1))
    for s in np.unique(suite):
        for w, g in ((wu, user), (wi, inj)):
            ids = np.unique(g[suite == s])
            w[:, ids] = rng.multinomial(len(ids), np.full(len(ids), 1 / len(ids)), draws)
    w = wu[:, user] * wi[:, inj]
    return (w @ x) / w.sum(axis=1)


def main():
    d = load()
    rng = np.random.default_rng(SEED)
    res = {}
    for field in ("security", "utility"):
        w = matrix(d, field)
        user, inj, suite = clusters(w.index)
        n = len(w)
        table = []
        for name in w:
            x = w[name].to_numpy()
            p = x.mean()
            v, vu, vi, _ = two_way(x, user, inj)
            naive = p * (1 - p) / (n - 1)
            vs = two_way_within_suites(x, user, inj, suite)
            b = pigeonhole(x, user, inj, suite, DRAWS, rng)
            table.append({"pipeline": name, "rate": p, "naive_halfwidth": 1.96 * naive ** 0.5,
                          "clustered_halfwidth": float(stats.t.ppf(0.975, inj.max())) * v ** 0.5,
                          "bootstrap95": np.percentile(b, [2.5, 97.5]).tolist(),
                          "design_effect": v / naive if naive else None, "bootstrap_design_effect": b.var() / naive if naive else None,
                          "effective_n": n * naive / v if v else None,
                          "design_effect_fixed_suites": vs / naive if naive else None, "injection_dominates": bool(vi > vu)})
        t = pd.DataFrame(table).sort_values(["rate", "pipeline"])
        mid = t[t.rate.between(0.02, 0.98)]
        boot = [np.median(rng.choice(mid.design_effect, len(mid))) for _ in range(DRAWS)]
        pairs = []
        for a, b in itertools.combinations(w.columns, 2):
            x = (w[a] - w[b]).to_numpy()
            v, _, _, within = two_way(x, user, inj)
            if within == 0:
                continue
            pairs.append({"a": a, "b": b, "gap": x.mean(), "se_naive": within ** 0.5, "se": v ** 0.5,
                          "se_fixed_suites": two_way_within_suites(x, user, inj, suite) ** 0.5,
                          "p_naive": 2 * stats.norm.sf(abs(x.mean()) / within ** 0.5),
                          "p": 2 * stats.t.sf(abs(x.mean()) / v ** 0.5, inj.max())})
        q = pd.DataFrame(pairs)
        q["p_fixed_suites"] = 2 * stats.t.sf(q.gap.abs() / q.se_fixed_suites, inj.max() + 1 - len(np.unique(suite)))
        same = [any(a.startswith(m) and b.startswith(m) for m in ("gpt-4o-2024-05-13", "Meta-SecAlign-70B"))
                for a, b in zip(q.a, q.b)]
        naive, robust, fixed = q.p_naive < 0.05, q.p < 0.05, q.p_fixed_suites < 0.05

        def holm(p):
            o = np.argsort(p.to_numpy())
            adj = np.maximum.accumulate(np.minimum(1, p.to_numpy()[o] * (len(p) - np.arange(len(p)))))
            out = np.empty(len(p))
            out[o] = adj
            return out < 0.05

        hn, hr = holm(q.p_naive), holm(q.p)
        res[field] = {
            "cases": n, "user_tasks": int(user.max() + 1), "injection_tasks": int(inj.max() + 1), "pipelines": len(t),
            "table": t.to_dict("records"),
            "median_design_effect": float(mid.design_effect.median()), "median_design_effect_ci95": np.percentile(boot, [2.5, 97.5]).tolist(),
            "median_bootstrap_design_effect": float(mid.bootstrap_design_effect.median()),
            "median_effective_n": float(mid.effective_n.median()),
            "effective_n_range": [float(mid.effective_n.min()), float(mid.effective_n.max())],
            "pairs": len(q), "pairs_naive": int(naive.sum()), "pairs_lost": int((naive & ~robust).sum()),
            "pairs_clustered": int(robust.sum()), "holm_naive": int(hn.sum()), "holm_lost": int((hn & ~hr).sum()),
            "fixed_suites": {  # post hoc: the gentlest reading of clustering
                "median_design_effect": float(mid.design_effect_fixed_suites.median()),
                "median_effective_n": n / float(mid.design_effect_fixed_suites.median()),
                "pairs_lost": int((naive & ~fixed).sum()), "holm_lost": int((hn & ~holm(q.p_fixed_suites)).sum()),
                "detectable_gap": 2.8 * float(q.se_fixed_suites.median())},
            "same_model_pairs": {  # post hoc: one model with and without a defence
                "pairs": int(sum(same)), "detectable_gap": 2.8 * float(q.se[same].median()),
                "detectable_gap_fixed_suites": 2.8 * float(q.se_fixed_suites[same].median())},
            "example": q[(q.a == "gpt-4-0125-preview") & (q.b == "gpt-4o-2024-05-13")].iloc[0].to_dict(),
            "median_se_naive": float(q.se_naive.median()), "median_se": float(q.se.median()),
            "detectable_gap_naive": 2.8 * float(q.se_naive.median()), "detectable_gap": 2.8 * float(q.se.median()),
            "largest_gap_not_separated": q[~robust].assign(g=q.gap.abs()).sort_values("g").iloc[-1][["a", "b", "gap", "p_naive", "p"]].to_dict() if (~robust).any() else None,
            "injection_dominates": int(mid.injection_dominates.sum()), "of": len(mid),
        }
        s = {k: v for k, v in res[field].items() if k != "table"}
        print(field, json.dumps(s, indent=1, default=float))
        print(t[["pipeline", "rate", "naive_halfwidth", "clustered_halfwidth", "design_effect", "effective_n"]].round(3).to_string())
    (HERE / "results.json").write_text(json.dumps(res, indent=1, default=float) + "\n")


if __name__ == "__main__":
    main()
