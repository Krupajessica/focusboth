"""
Robustness checks for the reported model comparisons.

1. M1 second temporal fold: train on label quarter FY2026Q1 only, test on FY2026Q2
   (a non-cap-season quarter), so the result does not rest on a single test quarter.
2. Bootstrap 95% confidence intervals (1,000 resamples) on the main M1 test fold for
   ROC-AUC / PR-AUC of every model, and for the AUC gain of XGBoost over the best baseline.
3. Bootstrap CI for M3 XGBoost MAE; normal-approximation CI for M2 top-1 accuracy.

Run: python analytics/robustness.py   (after models.py)
"""
from __future__ import annotations

import json
import os
import sys

import numpy as np
import pandas as pd
from scipy import sparse
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, roc_auc_score
from sklearn.preprocessing import StandardScaler
import xgboost as xgb

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from models import SEED, build_panel, m1_features  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "outputs")
B = 1000
rng = np.random.default_rng(SEED)


def boot(y, scores: dict, fn) -> dict:
    n = len(y)
    stats = {k: [] for k in scores}
    for _ in range(B):
        i = rng.integers(0, n, n)
        if y[i].min() == y[i].max():
            continue
        for k, p in scores.items():
            stats[k].append(fn(y[i], p[i]))
    return {k: [float(np.percentile(v, 2.5)), float(np.percentile(v, 97.5))] for k, v in stats.items()}


def main():
    out = {}
    df = pd.read_parquet(os.path.join(ROOT, "data", "lca_clean.parquet"))
    panel = build_panel(df)
    ts = sorted(panel["t"].unique())

    # ---- 1. second fold
    tr, te = panel[panel["t"] == ts[0]], panel[panel["t"] == ts[1]]
    Xtr, Ctr, enc = m1_features(tr)
    Xte, Cte, _ = m1_features(te, enc)
    sc = StandardScaler().fit(Xtr)
    lr = LogisticRegression(max_iter=2000, class_weight="balanced", random_state=SEED).fit(
        sparse.hstack([sparse.csr_matrix(sc.transform(Xtr)), Ctr]).tocsr(), tr["y"])
    gb = xgb.XGBClassifier(n_estimators=400, max_depth=5, learning_rate=0.05, subsample=0.8,
                           colsample_bytree=0.8, eval_metric="logloss", random_state=SEED, n_jobs=2).fit(
        sparse.hstack([sparse.csr_matrix(Xtr.values), Ctr]).tocsr(), tr["y"])
    y2 = te["y"].values
    p2 = {
        "B0 Persistence": (te["new_filings_t"].values > 0).astype(float),
        "B1 Frequency": te["new_filings_hist"].values.astype(float),
        "Logistic regression": lr.predict_proba(sparse.hstack([sparse.csr_matrix(sc.transform(Xte)), Cte]).tocsr())[:, 1],
        "XGBoost": gb.predict_proba(sparse.hstack([sparse.csr_matrix(Xte.values), Cte]).tocsr())[:, 1],
    }
    out["M1_fold2"] = {
        "train_label_quarter": "FY2026Q1", "test_label_quarter": "FY2026Q2",
        "train_rows": len(tr), "test_rows": len(te), "positive_rate_test": float(y2.mean()),
        "results": [{"model": k, "roc_auc": float(roc_auc_score(y2, p)), "pr_auc": float(average_precision_score(y2, p))}
                    for k, p in p2.items()],
    }
    print("fold2 done", flush=True)

    # ---- 2. bootstrap CIs on the main M1 fold
    m1 = pd.read_parquet(os.path.join(OUT, "m1_test_predictions.parquet"))
    y = m1["y"].values
    p = {"B0 Persistence": (m1["new_filings_t"].values > 0).astype(float),
         "B1 Frequency": m1["new_filings_hist"].values.astype(float),
         "Logistic regression": m1["p_lr"].values, "XGBoost": m1["p_xgb"].values}
    out["M1_bootstrap_roc_auc"] = boot(y, p, roc_auc_score)
    out["M1_bootstrap_pr_auc"] = boot(y, p, average_precision_score)
    diffs = []
    n = len(y)
    for _ in range(B):
        i = rng.integers(0, n, n)
        diffs.append(roc_auc_score(y[i], p["XGBoost"][i]) - roc_auc_score(y[i], p["B1 Frequency"][i]))
    out["M1_auc_gain_xgb_vs_frequency_ci"] = [float(np.percentile(diffs, 2.5)), float(np.percentile(diffs, 97.5))]
    print("bootstrap M1 done", flush=True)

    # ---- 3. M3 MAE CI, M2 accuracy CI
    m3 = pd.read_parquet(os.path.join(OUT, "m3_test_predictions.parquet"))
    err = np.abs(m3["pred_xgb"].values - m3["wage_annual"].values)
    maes = [err[rng.integers(0, len(err), len(err))].mean() for _ in range(B)]
    out["M3_xgb_mae_ci"] = [float(np.percentile(maes, 2.5)), float(np.percentile(maes, 97.5))]
    met = json.load(open(os.path.join(OUT, "metrics.json")))
    n2 = met["M2_title_to_soc"]["test_rows"]
    out["M2_top1_ci"] = {}
    for r in met["M2_title_to_soc"]["results"]:
        a = r["top1_accuracy"]
        h = 1.96 * np.sqrt(a * (1 - a) / n2)
        out["M2_top1_ci"][r["model"]] = [a - h, a + h]

    with open(os.path.join(OUT, "robustness.json"), "w") as fh:
        json.dump(out, fh, indent=2)
    print(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()
