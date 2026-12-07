# FocusBoth

**Work and life in the same week: H-1B sponsorship analytics and personal wellbeing planning for OPT job seekers.**

BAN 693 Business Analytics Capstone, CSU East Bay, Fall 2026.
Author: Krupa Jessica Anguluri. Professor: Surendra Sarnikar.

Live application: https://focusboth.vercel.app

FocusBoth is a web app for F-1 students on OPT and STEM OPT. One half is the job search: a visa clock,
live openings with each employer's H-1B record, the paths for staying and working, and an assistant that
answers visa-rule questions with citations. The other half is the student's own week: goals for hobbies
and rest, a daily to-do list, a mood check-in and a supportive chat called Buddy.

The sponsorship signal is built from 539,975 H-1B Labor Condition Applications (U.S. DOL OFLC,
FY2025 Q4 to FY2026 Q3).

## Where things are

| Folder | Contents |
|---|---|
| [`focusboth-part1`](focusboth-part1) | The Next.js application: 7 screens, 8 server routes, the rules engine, model inference in TypeScript, both assistants, tests and evaluation files. Its [README](focusboth-part1/README.md) has the full description. |
| [`focusboth-part2`](focusboth-part2) | The Python analytics: ETL, star schema, models M1 to M3, robustness checks, charts, exports and tests, with run logs, metrics and figures. |
| [`.github/workflows`](.github/workflows) | A daily check that the federal regulations behind the assistant's policy library have not changed. |

## Results in brief

| Model | Task | Held-out result |
|---|---|---|
| M1 | Will an employer file a new-hire H-1B LCA next quarter? | ROC-AUC 0.773 vs 0.703 baseline |
| M2 | Job title to SOC occupation | 70.4% top-1, 87.0% top-3 |
| M3 | Sponsored wage | MAE $20.6k vs $33.8k baseline |

Design rule: the rules engine decides; models and language models only inform and explain.

FocusBoth is informational decision support. It is not legal advice and not clinical care.
In a U.S. crisis, call or text 988.
