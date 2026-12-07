# FocusBoth

**Work and life in the same week: H-1B sponsorship analytics and personal wellbeing planning for OPT job seekers.**

BAN 693 Business Analytics Capstone, CSU East Bay, Fall 2026.
Author: Krupa Jessica Anguluri. Professor: Surendra Sarnikar.

Live application: https://focusboth.vercel.app

FocusBoth is a web app for F-1 students on OPT and STEM OPT. One half is the job search: a visa clock,
live openings with each employer's H-1B record, the paths for staying and working, and an assistant that
answers visa-rule questions with citations. The other half is the student's own week: goals for hobbies
and rest, a daily to-do list, a mood check-in and a supportive chat called Buddy.

Its sponsorship signal is built from **539,975 H-1B Labor Condition Applications** (U.S. DOL OFLC,
FY2025 Q4 to FY2026 Q3).

**Design rule: the rules engine decides; models and language models only inform and explain.**

## Screens

| Screen | What it does |
|---|---|
| Today | Work and life side by side: visa clock, next actions, balance, check-in, wins |
| Visa Clock | The student's dates, days left on the EAD, unemployment days left |
| Job Hunt | Live openings from 411 employer boards with the DOL record, filters and an application tracker |
| Paths | Eleven paths for staying and working, on the student's own dates, with official sources |
| Wellbeing | Weekly goals, today's to-do and productivity, mood check-in, Buddy |
| Discover | Hobby events, hackathons and conferences near the student |
| Ask | Visa-rule answers written only from 426 passages of official text, each with a citation |

## What is in this repository

| Folder | Contents |
|---|---|
| `focusboth-part1/app`, `components`, `lib` | Next.js 16 app: 7 screens, 8 server routes, rules engine, model inference in TypeScript |
| `focusboth-part1/lib/data` | Model outputs used by the app (employer signal, title model, wages) and the policy corpus |
| `focusboth-part1/tests` | TypeScript tests (vitest), including the retrieval evaluation |
| `focusboth-part1/eval` | Question sets and the assistant evaluation script |
| `focusboth-part1/analytics` | Daily check of the policy sources (`check_policy_changes.py`) |
| `focusboth-part1/scripts` | `load-neon.mjs`, which loads the star schema into Neon |
| `focusboth-part2/analytics` | Python ETL, star schema, models M1 to M3, robustness checks, charts, exports, tests |
| `focusboth-part2/data`, `outputs`, `report` | Run logs, model metrics, figures and the report builder |
| `.github/workflows` | Scheduled run of the policy source check |

## Models

| Model | Task | Held-out result |
|---|---|---|
| M1 | Will an employer file a new-hire H-1B LCA next quarter? (XGBoost vs logistic regression vs baselines) | ROC-AUC 0.773 vs 0.703 baseline |
| M2 | Job title to SOC occupation (TF-IDF + logistic regression) | 70.4% top-1, 87.0% top-3 |
| M3 | Sponsored wage regression (XGBoost) | MAE $20.6k vs $33.8k baseline |

## Assistants

| Assistant | How it works |
|---|---|
| Ask FocusBoth | Tool-calling agent. BM25 retrieval over 426 passages of 8 CFR and USCIS, DHS and ICE pages; four tools that return numbers computed by the app; a citation guard in code. Runs on gpt-oss-120b (Groq) with Google Gemini as fallback. |
| Buddy | Fixed crisis check first (a match returns a fixed 988 reply and no model is called), then one model call with a fact sheet built by rules from the student's own week. |

## Data sources

U.S. DOL OFLC LCA disclosure files; public job boards on Greenhouse, Lever and Ashby; Adzuna and Google
Jobs (through SerpApi) for listings from other sites; Devpost, confs.tech, Google Events and Eventbrite
(through SerpApi) for events; eCFR, USCIS, DHS Study in the States and ICE SEVP for the policy corpus.
LinkedIn, Indeed and Instagram are not scraped.

## Reproduce the analytics

1. Download the LCA disclosure files from https://www.dol.gov/agencies/eta/foreign-labor/performance into `data/raw/`.
2. `pip install -r focusboth-part2/analytics/requirements.txt`
3. Run in order: `etl.py`, `models.py`, `robustness.py`, `export.py`, `export_title_model.py`, `charts.py`, `report_facts.py`
4. Policy corpus: `parse_ecfr.py`, then `build_policy_corpus.py`

## Run the app

```bash
cd focusboth-part1
npm install
npm run dev
```

Every key is optional and is read only on the server. Without a key, that feature is switched off and
the rest of the app works: `GROQ_API_KEY`, `GEMINI_API_KEY`, `SERPAPI_KEY`, `ADZUNA_APP_ID`,
`ADZUNA_APP_KEY`, `TICKETMASTER_API_KEY`, `DATABASE_URL`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`,
`CLERK_SECRET_KEY`. Never commit keys; set them as environment variables.

Checks: `npm run lint && npm test`

## Boundaries

FocusBoth is informational decision support. It does not provide legal advice, determine immigration
status, predict visa outcomes, submit job applications, or offer clinical care. In a U.S. crisis, call
or text 988.

## Use of generative AI

Built with Cursor (prototype app) and Claude (analytics, models, application features, assistants, tests,
report drafting). All outputs were reviewed and verified by the author; see Section 7 of the report.
