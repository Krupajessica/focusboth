"""
FocusBoth analytics — BI figures for the report (PNG, 200 dpi, light surface).
Reads data/warehouse.duckdb (star schema) and outputs/*.parquet from models.py.
Run: python analytics/charts.py
"""
from __future__ import annotations

import json
import os

import duckdb
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.calibration import calibration_curve
from sklearn.metrics import precision_recall_curve, roc_curve

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = os.path.join(ROOT, "data", "warehouse.duckdb")
OUT = os.path.join(ROOT, "outputs")
FIG = os.path.join(OUT, "figures")

# Validated reference palette (light mode)
S1, S2, S3, S4 = "#2a78d6", "#eb6834", "#1baf7a", "#6250d6"
INK, INK2, GRID = "#0b0b0b", "#52514e", "#e4e3df"

plt.rcParams.update({
    "font.family": "DejaVu Sans", "font.size": 10, "axes.edgecolor": GRID,
    "axes.labelcolor": INK2, "xtick.color": INK2, "ytick.color": INK2,
    "axes.spines.top": False, "axes.spines.right": False, "axes.grid": True,
    "grid.color": GRID, "grid.linewidth": 0.6, "axes.axisbelow": True,
    "axes.titlesize": 12, "axes.titleweight": "bold", "axes.titlecolor": INK,
    "figure.dpi": 200, "savefig.bbox": "tight", "legend.frameon": False,
})

FOCUS_KEYS = {"Databricks": "DATABRICKS", "Stripe": "STRIPE", "Anthropic": "ANTHROPIC", "Figma": "FIGMA",
              "Reddit": "REDDIT", "Coinbase": "COINBASE", "Brex": "BREX", "GitLab": "GITLAB", "Samsara": "SAMSARA",
              "Instacart": "MAPLEBEAR", "Robinhood": "ROBINHOOD MARKETS", "Discord": "DISCORD", "Duolingo": "DUOLINGO",
              "Asana": "ASANA", "Airtable": "FORMAGRID"}
_UNUSED = ["DATABRICKS", "STRIPE", "ANTHROPIC", "FIGMA", "REDDIT", "COINBASE", "BREX", "GITLAB",
         "SAMSARA", "INSTACART", "MAPLEBEAR", "ROBINHOOD", "DISCORD", "DUOLINGO", "ASANA", "AIRTABLE"]


def save(fig, name):
    os.makedirs(FIG, exist_ok=True)
    fig.savefig(os.path.join(FIG, name), facecolor="white")
    plt.close(fig)
    print("figure", name)


def hbar(ax, labels, values, color=S1, fmt="{:,.0f}"):
    y = np.arange(len(labels))[::-1]
    ax.barh(y, values, color=color, height=0.68)
    ax.set_yticks(y, labels)
    ax.grid(axis="y", visible=False)
    for yi, v in zip(y, values):
        ax.text(v, yi, " " + fmt.format(v), va="center", fontsize=8, color=INK2)
    ax.set_xlim(0, max(values) * 1.15)


def main():
    con = duckdb.connect(DB, read_only=True)
    q = lambda s: con.execute(s).df()

    # Fig: filings per fiscal quarter, all vs new-hire
    d = q("""SELECT d.fiscal_quarter, COUNT(*) AS filings,
                    SUM(CASE WHEN f.new_hire_positions>0 THEN 1 ELSE 0 END) AS new_hire
             FROM fact_lca f JOIN dim_date d USING(date_id)
             GROUP BY 1 ORDER BY 1""")
    fig, ax = plt.subplots(figsize=(7, 3.6))
    x = np.arange(len(d)); w = 0.38
    ax.bar(x - w / 2 - 0.01, d["filings"], w, color=S1, label="All H-1B LCAs")
    ax.bar(x + w / 2 + 0.01, d["new_hire"], w, color=S2, label="With new-employment positions")
    ax.set_xticks(x, d["fiscal_quarter"]); ax.grid(axis="x", visible=False)
    ax.yaxis.set_major_formatter(matplotlib.ticker.FuncFormatter(lambda v, _: f"{v/1000:.0f}k"))
    ax.set_ylabel("Applications decided"); ax.legend(loc="upper left", ncol=2, fontsize=8)
    ax.set_title("H-1B LCA filings by fiscal quarter decided")
    save(fig, "fig_filings_by_quarter.png")

    # Fig: top employers by new-hire filings
    d = q("""SELECT e.employer_name, SUM(CASE WHEN f.new_hire_positions>0 THEN 1 ELSE 0 END) n
             FROM fact_lca f JOIN dim_employer e USING(employer_id)
             GROUP BY 1 ORDER BY 2 DESC LIMIT 15""")
    fig, ax = plt.subplots(figsize=(7, 4.6))
    hbar(ax, [s[:38] for s in d["employer_name"]], d["n"])
    ax.set_xlabel("LCAs with new-employment positions"); ax.set_title("Top 15 employers hiring new H-1B workers")
    save(fig, "fig_top_employers.png")

    # Fig: top occupations
    d = q("""SELECT o.soc_title, COUNT(*) n FROM fact_lca f JOIN dim_occupation o USING(occupation_id)
             GROUP BY 1 ORDER BY 2 DESC LIMIT 12""")
    fig, ax = plt.subplots(figsize=(7, 4.0))
    hbar(ax, [s[:42] for s in d["soc_title"]], d["n"])
    ax.set_xlabel("H-1B LCAs"); ax.set_title("Top 12 occupations (SOC) in H-1B filings")
    save(fig, "fig_top_occupations.png")

    # Fig: top worksite states
    d = q("""SELECT l.state, COUNT(*) n FROM fact_lca f JOIN dim_location l USING(location_id)
             WHERE l.state<>'' GROUP BY 1 ORDER BY 2 DESC LIMIT 12""")
    fig, ax = plt.subplots(figsize=(7, 3.8))
    hbar(ax, d["state"], d["n"])
    ax.set_xlabel("H-1B LCAs"); ax.set_title("Top 12 worksite states")
    save(fig, "fig_top_states.png")

    # Fig: wage by prevailing-wage level for software developers
    d = q("""SELECT f.pw_level, f.wage_annual FROM fact_lca f JOIN dim_occupation o USING(occupation_id)
             WHERE o.soc_code='15-1252' AND f.certified AND f.wage_annual IS NOT NULL
               AND f.pw_level IN ('I','II','III','IV')""")
    if len(d):
        fig, ax = plt.subplots(figsize=(7, 3.6))
        lv = ["I", "II", "III", "IV"]
        data = [d.loc[d.pw_level == l, "wage_annual"] / 1000 for l in lv]
        bp = ax.boxplot(data, tick_labels=[f"Level {l}" for l in lv], showfliers=False, patch_artist=True,
                        widths=0.5, medianprops=dict(color=INK, linewidth=1.5))
        for b in bp["boxes"]:
            b.set_facecolor(S1); b.set_alpha(0.85); b.set_edgecolor(S1)
        for l, s in zip(lv, data):
            if len(s):
                ax.text(lv.index(l) + 1.3, s.median(), f"${s.median():,.0f}k", fontsize=8, color=INK2, va="center")
        ax.set_ylabel("Offered annual wage ($k)"); ax.grid(axis="x", visible=False)
        ax.set_title("Software Developers (15-1252): offered wage by wage level")
        save(fig, "fig_wage_by_level.png")

    # Fig: wage by state for software developers (median, n>=200)
    d = q("""SELECT l.state, median(f.wage_annual) med, COUNT(*) n
             FROM fact_lca f JOIN dim_occupation o USING(occupation_id) JOIN dim_location l USING(location_id)
             WHERE o.soc_code='15-1252' AND f.certified AND f.wage_annual IS NOT NULL AND l.state<>''
             GROUP BY 1 HAVING COUNT(*)>=200 ORDER BY 2 DESC LIMIT 12""")
    if len(d):
        fig, ax = plt.subplots(figsize=(7, 3.8))
        hbar(ax, d["state"], d["med"] / 1000, fmt="${:,.0f}k")
        ax.set_xlabel("Median offered wage ($k)"); ax.set_title("Software Developers: median offered wage by state")
        save(fig, "fig_wage_by_state.png")

    # ---- Model figures
    m1 = pd.read_parquet(os.path.join(OUT, "m1_test_predictions.parquet"))
    y = m1["y"].values
    fig, axes = plt.subplots(1, 2, figsize=(9, 3.8))
    series = [("XGBoost", m1["p_xgb"], S1), ("Logistic regression", m1["p_lr"], S2),
              ("Frequency baseline", m1["new_filings_hist"], S3)]
    for name, p, c in series:
        fpr, tpr, _ = roc_curve(y, p); axes[0].plot(fpr, tpr, color=c, lw=2, label=name)
        pr, rc, _ = precision_recall_curve(y, p); axes[1].plot(rc, pr, color=c, lw=2, label=name)
    axes[0].plot([0, 1], [0, 1], color=GRID, lw=1, ls="--")
    axes[0].set(xlabel="False positive rate", ylabel="True positive rate", title="ROC")
    axes[1].axhline(y.mean(), color=GRID, lw=1, ls="--")
    axes[1].set(xlabel="Recall", ylabel="Precision", title="Precision–recall")
    axes[1].legend(loc="upper right", fontsize=8)
    fig.suptitle("M1 sponsorship model, held-out quarter FY2026 Q3", fontweight="bold", color=INK, y=1.04)
    save(fig, "fig_m1_roc_pr.png")

    fig, ax = plt.subplots(figsize=(4.6, 4.2))
    for name, p, c in series[:2]:
        fr, mp = calibration_curve(y, p, n_bins=10, strategy="quantile")
        ax.plot(mp, fr, color=c, lw=2, marker="o", ms=4, label=name)
    ax.plot([0, 1], [0, 1], color=GRID, ls="--", lw=1)
    ax.set(xlabel="Predicted probability", ylabel="Observed rate", title="M1 calibration (held-out)")
    ax.legend(fontsize=8)
    save(fig, "fig_m1_calibration.png")

    metrics = json.load(open(os.path.join(OUT, "metrics.json")))
    nice = {"filings_hist": "Total past filings", "new_filings_hist": "Past new-hire filings",
            "n_soc_hist": "Distinct occupations filed", "quarters_active": "Quarters with any filing",
            "filings_t": "Filings this quarter", "h1b_dependent": "H-1B-dependent employer",
            "new_filings_t": "New-hire filings this quarter", "n_states_hist": "Worksite states",
            "recency_q": "Quarters since last filing", "computer_share_hist": "Share computer occupations",
            "cert_rate_hist": "Certification rate", "filings_tm1": "Filings last quarter"}
    imp = pd.Series(metrics["M1_sponsorship"]["xgb_importance"]).head(10)
    imp.index = [nice.get(k, k.replace("naics2=naics2_", "Industry NAICS ")) for k in imp.index]
    fig, ax = plt.subplots(figsize=(7, 3.8))
    hbar(ax, list(imp.index), imp.values, fmt="{:.3f}")
    ax.set_xlabel("XGBoost gain importance"); ax.set_title("M1: top 10 features")
    save(fig, "fig_m1_importance.png")

    # M2 and M3 comparison bars
    r2 = pd.DataFrame(metrics["M2_title_to_soc"]["results"])
    r3 = pd.DataFrame(metrics["M3_wage"]["results"])
    fig, axes = plt.subplots(1, 2, figsize=(9, 3.4))
    axes[0].bar(r2["model"], r2["top1_accuracy"] * 100, color=["#b9b8b2", S3, S1], width=0.6)
    for i, v in enumerate(r2["top1_accuracy"] * 100):
        axes[0].text(i, v + 1, f"{v:.1f}%", ha="center", fontsize=8, color=INK2)
    axes[0].set(ylabel="Top-1 accuracy (%)", title="M2 title → SOC", ylim=(0, 105))
    axes[1].bar(r3["model"], r3["mae_usd"] / 1000, color=["#b9b8b2", S3, S1], width=0.6)
    for i, v in enumerate(r3["mae_usd"] / 1000):
        axes[1].text(i, v + 0.3, f"${v:.1f}k", ha="center", fontsize=8, color=INK2)
    axes[1].set(ylabel="Mean absolute error ($k)", title="M3 wage (lower is better)")
    wrap = lambda t: t.replace(" + ", "\n+ ").replace(" regression", "\nregression").replace(" by ", "\nby ").replace("Exact-title", "Exact-title\n")
    axes[0].set_xticks(range(len(r2)), [wrap(t) for t in r2["model"]])
    axes[1].set_xticks(range(len(r3)), [wrap(t) for t in r3["model"]])
    for a in axes:
        a.grid(axis="x", visible=False); a.tick_params(axis="x", labelsize=8)
    save(fig, "fig_m2_m3_comparison.png")

    # Focus employers: exact DOL legal-name keys used by the app (lib/job-boards.ts)
    sc = pd.read_parquet(os.path.join(OUT, "employer_scores.parquet")).set_index("employer_key")
    cnt = q("SELECT e.employer_key, COUNT(*) n FROM fact_lca f JOIN dim_employer e USING(employer_id) GROUP BY 1").set_index("employer_key")["n"]
    rows = []
    for brand, key in FOCUS_KEYS.items():
        p = sc["p_sponsor_next_q"].get(key, np.nan)
        rows.append((brand, key, 0 if np.isnan(p) else p * 100, int(cnt.get(key, 0))))
    f = pd.DataFrame(rows, columns=["brand", "key", "p", "n"]).sort_values(["p", "n"], ascending=False)
    fig, ax = plt.subplots(figsize=(7, 5.2))
    y = np.arange(len(f))[::-1]
    ax.barh(y, f["p"], color=[S1 if n else "#b9b8b2" for n in f["n"]], height=0.68)
    ax.set_yticks(y, [b if b.upper() == k or k == "ROBINHOOD MARKETS" else f"{b} ({k.title()})" for b, k in zip(f["brand"], f["key"])])
    for yi, p, n in zip(y, f["p"], f["n"]):
        ax.text(p + 1, yi, f"{p:.0f}%  ·  {n:,} LCAs" if n else "no H-1B filings found", va="center", fontsize=8, color=INK2)
    ax.set_xlim(0, 135); ax.grid(axis="y", visible=False)
    ax.set_xlabel("Predicted probability of a new-hire H-1B filing next quarter (%)")
    ax.set_title("Sponsorship signal for FocusBoth's live-feed employers")
    save(fig, "fig_focus_employers.png")
    con.close()


if __name__ == "__main__":
    main()
