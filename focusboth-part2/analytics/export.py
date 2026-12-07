"""
FocusBoth analytics — export model outputs for the web app and the cloud database.

1. lib/data/employer-sponsorship.json : per-employer DOL facts + M1 probability, keyed by
   normalised employer name. The Next.js app reads this instead of mock sponsorScore.
2. lib/data/soc-wages.json            : median certified wage by SOC x wage level (M3 context).
3. data/postgres/star_schema.sql      : DDL for the same star schema in cloud Postgres.
   Load with:  psql "$DATABASE_URL" -f data/postgres/star_schema.sql
               then \\copy each table from data/star/*.csv

Run: python analytics/export.py
"""
from __future__ import annotations

import json
import os

import duckdb
import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "outputs")
APPDATA = os.path.join(ROOT, "lib", "data")
PG = os.path.join(ROOT, "data", "postgres")

DDL = """
DROP TABLE IF EXISTS fact_lca, dim_employer, dim_occupation, dim_location, dim_date CASCADE;
CREATE TABLE dim_employer (employer_id INT PRIMARY KEY, employer_key TEXT UNIQUE NOT NULL,
  employer_name TEXT, hq_state TEXT, naics2 TEXT, h1b_dependent BOOLEAN, willful_violator BOOLEAN);
CREATE TABLE dim_occupation (occupation_id INT PRIMARY KEY, soc_code TEXT UNIQUE NOT NULL,
  soc_title TEXT, soc_major TEXT);
CREATE TABLE dim_location (location_id INT PRIMARY KEY, state TEXT);
CREATE TABLE dim_date (date_id INT PRIMARY KEY, date DATE, year INT, month INT, fiscal_quarter TEXT);
CREATE TABLE fact_lca (case_number TEXT PRIMARY KEY,
  employer_id INT REFERENCES dim_employer, occupation_id INT REFERENCES dim_occupation,
  location_id INT REFERENCES dim_location, date_id INT REFERENCES dim_date,
  job_title TEXT, pw_level TEXT, full_time BOOLEAN, certified BOOLEAN, withdrawn BOOLEAN,
  denied BOOLEAN, total_positions REAL, new_hire_positions REAL, continued_positions REAL,
  wage_annual REAL, pw_annual REAL, received_date TIMESTAMP, begin_date TIMESTAMP);
CREATE INDEX ON fact_lca (employer_id); CREATE INDEX ON fact_lca (occupation_id);
CREATE INDEX ON fact_lca (date_id);
"""


def main() -> None:
    os.makedirs(APPDATA, exist_ok=True)
    os.makedirs(PG, exist_ok=True)
    con = duckdb.connect(os.path.join(ROOT, "data", "warehouse.duckdb"), read_only=True)

    facts = con.execute("""
        SELECT e.employer_key, e.employer_name,
               COUNT(*) AS filings,
               SUM(CASE WHEN f.new_hire_positions>0 THEN 1 ELSE 0 END) AS new_hire_filings,
               AVG(CASE WHEN f.certified THEN 1.0 ELSE 0 END) AS cert_rate,
               median(f.wage_annual) FILTER (WHERE f.certified) AS median_wage,
               MAX(d.fiscal_quarter) AS last_quarter
        FROM fact_lca f JOIN dim_employer e USING(employer_id) JOIN dim_date d USING(date_id)
        GROUP BY 1,2""").df()
    sc = pd.read_parquet(os.path.join(OUT, "employer_scores.parquet"))[["employer_key", "p_sponsor_next_q"]]
    emp = facts.merge(sc, on="employer_key", how="left")
    quarters = con.execute("SELECT DISTINCT fiscal_quarter FROM dim_date ORDER BY 1").df()["fiscal_quarter"].tolist()

    # Keep the file small: employers with >= 3 filings (covers the long tail poorly by design).
    emp = emp[emp["filings"] >= 3].sort_values("filings", ascending=False)
    payload = {
        "source": "U.S. DOL OFLC LCA disclosure data (H-1B)",
        "quarters": quarters,
        "employers": {
            r.employer_key: {
                "name": r.employer_name, "filings": int(r.filings),
                "newHireFilings": int(r.new_hire_filings), "certRate": round(float(r.cert_rate), 3),
                "medianWage": None if pd.isna(r.median_wage) else int(r.median_wage),
                "pNextQuarter": None if pd.isna(r.p_sponsor_next_q) else round(float(r.p_sponsor_next_q), 3),
                "lastQuarter": r.last_quarter,
            } for r in emp.itertuples()
        },
    }
    with open(os.path.join(APPDATA, "employer-sponsorship.json"), "w") as fh:
        json.dump(payload, fh, separators=(",", ":"))
    print(f"employer-sponsorship.json: {len(payload['employers']):,} employers")

    wages = con.execute("""
        SELECT o.soc_code, o.soc_title, f.pw_level, COUNT(*) n,
               quantile_cont(f.wage_annual, 0.25) p25, median(f.wage_annual) p50,
               quantile_cont(f.wage_annual, 0.75) p75
        FROM fact_lca f JOIN dim_occupation o USING(occupation_id)
        WHERE f.certified AND f.wage_annual IS NOT NULL AND f.pw_level IN ('I','II','III','IV')
        GROUP BY 1,2,3 HAVING COUNT(*) >= 30""").df()
    out = {}
    for r in wages.itertuples():
        out.setdefault(r.soc_code, {"title": r.soc_title, "levels": {}})["levels"][r.pw_level] = {
            "n": int(r.n), "p25": int(r.p25), "p50": int(r.p50), "p75": int(r.p75)}
    with open(os.path.join(APPDATA, "soc-wages.json"), "w") as fh:
        json.dump(out, fh, separators=(",", ":"))
    print(f"soc-wages.json: {len(out)} occupations")

    with open(os.path.join(PG, "star_schema.sql"), "w") as fh:
        fh.write(DDL)
    for t in ["dim_employer", "dim_occupation", "dim_location", "dim_date", "fact_lca"]:
        con.execute(f"COPY {t} TO '{os.path.join(PG, t + '.csv')}' (HEADER, DELIMITER ',')")
    print("postgres DDL + CSVs written")
    con.close()


if __name__ == "__main__":
    main()
