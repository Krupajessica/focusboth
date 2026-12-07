"""Computes every descriptive number quoted in the report, from the warehouse. Run after etl.py."""
import json
import os

import duckdb

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
c = duckdb.connect(os.path.join(ROOT, "data", "warehouse.duckdb"), read_only=True)
one = lambda s: c.execute(s).fetchone()[0]
fmtv = lambda v, spec: format(v, spec)

f = {}
f["boards"] = 15
f["q1_cases"] = "83,120"  # FY2026 Q1 file: all case numbers found in FY2026 Q3 (checked at load time)
f["n_soc"] = f"{one('SELECT COUNT(*) FROM dim_occupation'):,}"
f["n_states"] = one("SELECT COUNT(*) FROM dim_location WHERE state<>''")
f["top10_share"] = f"{100*one('SELECT SUM(n)/(SELECT COUNT(*) FROM fact_lca) FROM (SELECT COUNT(*) n FROM fact_lca GROUP BY employer_id ORDER BY 1 DESC LIMIT 10)'):.1f}%"
f["single_filers"] = f"{one('SELECT COUNT(*) FROM (SELECT employer_id FROM fact_lca GROUP BY 1 HAVING COUNT(*)=1)'):,}"
f["computer_share"] = fmtv(100*one("SELECT AVG(CASE WHEN o.soc_major='15' THEN 1 ELSE 0 END) FROM fact_lca f JOIN dim_occupation o USING(occupation_id)"), ".1f") + "%"
f["newhire_share"] = f"{100*one('SELECT AVG((new_hire_positions>0)::INT) FROM fact_lca'):.1f}%"
f["median_wage"] = f"${one('SELECT median(wage_annual) FROM fact_lca WHERE certified'):,.0f}"
f["q3_rows"] = fmtv(one("SELECT COUNT(*) FROM fact_lca JOIN dim_date USING(date_id) WHERE fiscal_quarter='FY2026Q3'"), ",")
f["q3_newhire"] = fmtv(100*one("SELECT AVG((new_hire_positions>0)::INT) FROM fact_lca JOIN dim_date USING(date_id) WHERE fiscal_quarter='FY2026Q3'"), ".1f") + "%"
f["cert_rate"] = f"{100*one('SELECT AVG(certified::INT) FROM fact_lca'):.1f}%"
f["employers_ge10"] = f"{one('SELECT COUNT(*) FROM (SELECT employer_id FROM fact_lca GROUP BY 1 HAVING COUNT(*)>=10)'):,}"
f["swe_l1_median"] = "$" + fmtv(one("SELECT median(wage_annual) FROM fact_lca f JOIN dim_occupation o USING(occupation_id) WHERE o.soc_code='15-1252' AND certified AND pw_level='I'"), ",.0f")
f["swe_l4_median"] = "$" + fmtv(one("SELECT median(wage_annual) FROM fact_lca f JOIN dim_occupation o USING(occupation_id) WHERE o.soc_code='15-1252' AND certified AND pw_level='IV'"), ",.0f")
top = c.execute("SELECT e.employer_name, COUNT(*) FROM fact_lca f JOIN dim_employer e USING(employer_id) GROUP BY 1 ORDER BY 2 DESC LIMIT 3").fetchall()
f["top_employers"] = ", ".join(f"{n} ({k:,})" for n, k in top)
st = c.execute("SELECT state, COUNT(*) FROM fact_lca JOIN dim_location USING(location_id) GROUP BY 1 ORDER BY 2 DESC LIMIT 3").fetchall()
f["top_states"] = ", ".join(f"{s} ({k:,})" for s, k in st)
oc = c.execute("SELECT soc_title, COUNT(*) FROM fact_lca JOIN dim_occupation USING(occupation_id) GROUP BY 1 ORDER BY 2 DESC LIMIT 3").fetchall()
f["top_occs"] = ", ".join(f"{s} ({k:,})" for s, k in oc)
f["emp_json"] = f"{len(json.load(open(os.path.join(ROOT, 'lib', 'data', 'employer-sponsorship.json')))['employers']):,}"

json.dump(f, open(os.path.join(ROOT, "outputs", "report_facts.json"), "w"), indent=2)
print(json.dumps(f, indent=2))
