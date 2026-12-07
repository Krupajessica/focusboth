"""SMOKE-TEST ONLY. Writes a synthetic file in the DOL LCA layout so the pipeline can be
exercised before real data arrives. Never used for any reported result."""
import sys, numpy as np, pandas as pd
rng = np.random.default_rng(0)
out = sys.argv[1]
emps = [f"Company {i} {'Inc.' if i%2 else 'LLC'}" for i in range(800)]
prop = rng.beta(0.6, 2.5, len(emps))
socs = [("15-1252.00","Software Developers"),("15-2051.00","Data Scientists"),("13-1111.00","Management Analysts"),("15-1211.00","Computer Systems Analysts"),("17-2071.00","Electrical Engineers")]
titles = {0:["Software Engineer","Senior Software Engineer","Backend Developer"],1:["Data Scientist","Machine Learning Scientist"],2:["Management Consultant","Business Analyst"],3:["Systems Analyst","IT Analyst"],4:["Electrical Engineer","Hardware Engineer"]}
rows=[]; n=0
for qstart in pd.to_datetime(["2025-07-01","2025-10-01","2026-01-01","2026-04-01"]):
    for e,p in zip(emps,prop):
        k = rng.poisson(p*6)
        for _ in range(k):
            s = rng.integers(0,5); lvl = rng.choice(["I","II","III","IV"])
            base = [130,120,95,100,110][s]*1000*{"I":0.8,"II":1,"III":1.15,"IV":1.3}[lvl]
            st = rng.choice(["CA","NY","TX","WA","NJ"])
            n+=1
            rows.append(dict(CASE_NUMBER=f"I-200-{n:08d}",CASE_STATUS=rng.choice(["Certified","Certified - Withdrawn","Denied"],p=[.9,.08,.02]),
              RECEIVED_DATE=qstart+pd.Timedelta(days=int(rng.integers(0,90))),DECISION_DATE=qstart+pd.Timedelta(days=95),VISA_CLASS="H-1B",
              JOB_TITLE=rng.choice(titles[s]),SOC_CODE=socs[s][0],SOC_TITLE=socs[s][1],FULL_TIME_POSITION="Y",
              TOTAL_WORKER_POSITIONS=1,NEW_EMPLOYMENT=int(rng.random()<.4),CONTINUED_EMPLOYMENT=int(rng.random()<.4),CHANGE_EMPLOYER=int(rng.random()<.2),
              EMPLOYER_NAME=emps[e] if isinstance(e,int) else e,EMPLOYER_STATE="California",NAICS_CODE=rng.choice(["541511","518210","334413"]),
              WORKSITE_STATE=st,WAGE_RATE_OF_PAY_FROM=round(base*rng.lognormal(0,.12)),WAGE_UNIT_OF_PAY="Year",
              PREVAILING_WAGE=round(base*.9),PW_UNIT_OF_PAY="Year",PW_WAGE_LEVEL=lvl,H_1B_DEPENDENT="N",WILLFUL_VIOLATOR="N"))
pd.DataFrame(rows).to_csv(out,index=False); print(len(rows),"fake rows")
