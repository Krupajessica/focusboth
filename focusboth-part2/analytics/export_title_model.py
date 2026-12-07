"""
Export the M2 job-title -> SOC model to JSON so the Next.js server can run it (lib/title-model.ts).

The deployed model is a compact refit of the evaluated one (all quarters, 3,000 n-gram features)
so the file stays small. Its own held-out accuracy is reported too, so the compact version is not
assumed to be as good as the evaluated one. A parity file of 200 titles lets the TypeScript test
check that TS inference returns the same SOC as Python.

Run: python analytics/export_title_model.py   (after etl.py)
"""
from __future__ import annotations

import json
import os
import sys

import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from models import clean_title, qindex  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOP_N, MAX_FEAT = 60, 3000


def fit(tr):
    vec = TfidfVectorizer(ngram_range=(1, 2), min_df=3, max_features=MAX_FEAT, sublinear_tf=True)
    X = vec.fit_transform(tr["title"])
    clf = LogisticRegression(max_iter=3000, C=5.0, random_state=42).fit(X, tr["soc_code"])
    return vec, clf


def main():
    df = pd.read_parquet(os.path.join(ROOT, "data", "lca_clean.parquet"),
                         columns=["job_title", "soc_code", "SOC_TITLE", "fiscal_quarter"])
    df = df[(df["soc_code"] != "") & (df["job_title"].str.len() > 1)].copy()
    df["title"] = clean_title(df["job_title"])
    top = df["soc_code"].value_counts().head(TOP_N).index
    d = df[df["soc_code"].isin(top)]

    # Held-out check of the compact configuration (same temporal split as models.py)
    qi = qindex(d["fiscal_quarter"])
    tr, te = d[qi < qi.max()], d[qi == qi.max()]
    v, c = fit(tr)
    compact_acc = float((c.predict(v.transform(te["title"])) == te["soc_code"]).mean())
    print(f"compact model held-out top-1 accuracy: {compact_acc:.3f}")

    vec, clf = fit(d)
    vocab = {term: int(i) for term, i in vec.vocabulary_.items()}
    soc_titles = d.groupby("soc_code")["SOC_TITLE"].agg(lambda s: s.mode().iat[0]).to_dict()
    payload = {
        "source": "Trained on U.S. DOL LCA job titles and employer-assigned SOC codes",
        "heldOutTop1Accuracy": round(compact_acc, 4),
        "classes": [str(x) for x in clf.classes_],
        "socTitles": {k: soc_titles[k] for k in clf.classes_},
        "vocab": vocab,
        "idf": [round(float(x), 5) for x in vec.idf_],
        "coef": [[round(float(x), 4) for x in row] for row in clf.coef_],
        "intercept": [round(float(x), 5) for x in clf.intercept_],
    }
    out = os.path.join(ROOT, "lib", "data", "title-model.json")
    with open(out, "w") as fh:
        json.dump(payload, fh, separators=(",", ":"))
    print(f"{out}: {os.path.getsize(out)/1e6:.2f} MB")

    sample = te.drop_duplicates("title").sample(200, random_state=1)
    preds = clf.predict(vec.transform(sample["title"]))
    parity = [{"title": t, "soc": p} for t, p in zip(sample["job_title"], preds)]
    with open(os.path.join(ROOT, "tests", "title-parity.json"), "w") as fh:
        json.dump(parity, fh, indent=0)
    print("parity cases written:", len(parity))


if __name__ == "__main__":
    main()
