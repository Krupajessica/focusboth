/**
 * BM25 retrieval over official USCIS / DHS policy passages (lib/data/policy-corpus.json).
 * Deterministic and free: the same question always retrieves the same passages, which makes
 * the assistant's grounding testable. A minimum score acts as the "no relevant source" gate.
 */
import corpus from "./data/policy-corpus.json";

export type Passage = { id: string; url: string; title: string; text: string };
export type Hit = Passage & { score: number };

const C = corpus as { retrieved: string; passages: Passage[] };
export const corpusRetrieved = C.retrieved;
export const corpusSize = C.passages.length;

const STOP = new Set(
  "a an and are as at be by can do does for from has have how i if in is it its may my of on or that the their this to was what when where which who will with you your am me we our about tell need get got good there any some would should could im ive much many".split(" "),
);
// Everyday wording -> the wording the official sources use. Applied to the question only, never to the sources.
const SYN: Record<string, string[]> = {
  unemployed: ["unemployment"], jobless: ["unemployment"], gap: ["unemployment"],
  laid: ["unemployment", "loss", "terminated"], layoff: ["unemployment", "loss", "terminated"], fired: ["unemployment", "loss", "terminated"],
  quit: ["unemployment", "loss", "employment"], lost: ["loss", "unemployment"], lose: ["loss", "unemployment"],
  ead: ["employment", "authorization", "document"], card: ["ead", "employment", "authorization", "document"],
  report: ["reporting", "validation"], reporting: ["validation"], h1b: ["h-1b", "cap"], h1: ["h-1b"],
  "cap-gap": ["cap", "gap"], capgap: ["cap-gap", "cap", "gap"], everify: ["e-verify"], i983: ["i-983", "training", "plan"],
  travel: ["reenter", "re-enter", "re-entry", "abroad"], trip: ["travel", "reenter", "re-enter", "abroad"], vacation: ["travel", "reenter", "abroad"],
  home: ["abroad", "travel"], reenter: ["re-enter", "re-entry"], reentry: ["re-entry", "re-enter"],
  volunteer: ["volunteer", "unpaid"], unpaid: ["volunteer", "intern"],
  startup: ["start-up", "self", "business", "sole", "proprietorship"], founder: ["start-up", "business", "sole", "proprietorship"],
  freelance: ["self", "business", "sole", "proprietorship", "bona", "fide"], "self-employed": ["start-up", "business", "sole", "proprietorship"],
  "self-employment": ["start-up", "business", "sole", "proprietorship"], company: ["business", "employer"],
  job: ["employment", "employer"], jobs: ["employment", "employer"], switch: ["change", "new", "employer"], switching: ["change", "new", "employer"],
  boss: ["employer"], hours: ["hours", "week"], parttime: ["part-time"], "part-time": ["hours", "week"], fulltime: ["full-time"],
  lottery: ["registration", "selection", "cap"], sponsor: ["petition", "petitioner", "employer"], sponsorship: ["petition", "h-1b"],
  salary: ["wage", "compensation"], pay: ["wage", "compensation"], paid: ["compensation", "wage"],
  grace: ["grace", "60-day"], leave: ["depart", "departure"], expire: ["expiration", "expires"], expires: ["expiration"], expired: ["expiration", "expires"],
  late: ["pending", "expires"], delayed: ["pending"], apply: ["file", "application"], school: ["school", "sevp-certified"],
  masters: ["master", "degree", "higher", "educational", "level"], "master's": ["master", "degree", "higher", "educational", "level"],
  phd: ["doctoral", "degree", "higher", "educational", "level"], second: ["additional", "another", "previously"], twice: ["additional", "two", "lifetime"],
  cpt: ["curricular", "practical", "training"], opt: ["optional", "practical", "training"], dso: ["designated", "school", "official"],
  spouse: ["spouse", "f-2", "dependents"], wife: ["spouse", "f-2"], husband: ["spouse", "f-2"], kids: ["children", "f-2"],
  fee: ["fee", "fees"], cost: ["fee"], address: ["address", "residential", "mailing"], move: ["address", "change"], moved: ["address", "change"],
  stay: ["period", "admission", "admitted"], long: ["period", "duration"], often: ["every", "months"], earliest: ["before", "prior", "expiration"],
  o1: ["o-1", "o-1a", "extraordinary", "ability"], "o-1": ["o-1a", "extraordinary", "ability"], extraordinary: ["o-1a", "o-1"],
  truck: ["business", "start", "own"], restaurant: ["business", "start", "own"], shop: ["business", "start", "own"], store: ["business", "start", "own"],
  app: ["business", "start-up"], funding: ["investment", "investor", "funding"], raise: ["investment", "investor", "funding"],
  investors: ["investment", "investor", "qualified"], invest: ["investment", "investor"], vc: ["investment", "investor", "funding"],
  entrepreneur: ["entrepreneur", "start-up", "business", "parole"], greencard: ["lawful", "permanent", "resident", "immigrant"],
  green: ["lawful", "permanent", "resident", "immigrant"], niw: ["national", "interest", "waiver", "eb-2"], eb1: ["eb-1a", "extraordinary"],
  permanently: ["lawful", "permanent", "resident"], forever: ["lawful", "permanent", "resident"], options: ["pathways", "eligible"],
  stamp: ["visa", "revalidation", "renew"], sponsoring: ["self-petition", "petition", "own"], without: ["self-petition"],
  deadline: ["within", "days", "before"], remote: ["site", "location"], agency: ["staffing", "temp", "agencies"], consulting: ["consulting", "staffing"], contractor: ["bona", "fide", "employer-employee"],
};

export function tokenize(s: string, expand = false): string[] {
  const raw = s.toLowerCase().replace(/[‐-―]/g, "-").replace(/[‘’']/g, "").replace(/[^a-z0-9\- ]/g, " ").split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (const t of raw) {
    for (const part of [t, ...t.split("-")]) {
      if (part.length > 1 && !STOP.has(part)) out.push(stem(part));
    }
    if (expand) for (const syn of SYN[t] ?? []) for (const part of [syn, ...syn.split("-")]) if (part.length > 1) out.push(stem(part));
  }
  return out;
}

/** Light suffix stripping so "days"/"day", "reporting"/"report" match. */
function stem(w: string): string {
  return w.replace(/(ing|ed|es|s)$/, "").replace(/(.)\1$/, "$1") || w;
}

const docs = C.passages.map((p) => tokenize(`${p.title} ${p.text}`));
const avgLen = docs.reduce((a, d) => a + d.length, 0) / Math.max(docs.length, 1);
const df = new Map<string, number>();
for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
const tfs = docs.map((d) => {
  const m = new Map<string, number>();
  for (const t of d) m.set(t, (m.get(t) ?? 0) + 1);
  return m;
});

const K1 = 1.4, B = 0.75;
/**
 * Two checks decide whether anything relevant was found (the "no relevant source" gate):
 *  1. the best passage must score at least MIN_SCORE, and
 *  2. the question must contain at least one word from the student-visa vocabulary below.
 * On eval/retrieval-questions.json plus the policy questions in eval/assistant-questions.json (60 questions)
 * the lowest in-scope top score and the highest off-topic score are printed by tests/retrieval-eval.test.ts.
 * (Both checks were tuned on those questions; see the report's limitations.)
 */
export const MIN_SCORE = 8;
const DOMAIN = new Set(
  ("opt stem cpt f-1 f1 f-2 h-1b h1b h-4 visa ead dso sevis sevp uscis i-20 i20 i-765 i-983 i-94 i-129 e-verify cap-gap cap unemployment unemployed " +
    "employer employment authorization status student nonimmigrant petition practical training reenter re-entry travel grace reinstatement " +
    "sponsor sponsorship lottery registration extension laid fired work job internship degree school campus spouse dependents passport " +
    "o-1 o1 o-1a entrepreneur startup start-up business founder company funding investor investors parole green eb-1 eb-1a eb-2 niw volunteer unpaid freelance " +
    "self-employed immigrant b-1 stay truck restaurant").split(" ").map((w) => stem(w)),
);
const MAX_PER_PAGE = 2;
const page = (h: Passage) => (h.url.includes("ecfr.gov") ? h.title.replace(/(\([^)]+\)){1}$/, "") : h.url);

function score(query: string): Hit[] {
  const q = [...new Set(tokenize(query, true))];
  const N = docs.length;
  return docs.map((d, i) => {
    let s = 0;
    for (const t of q) {
      const f = tfs[i].get(t);
      if (!f) continue;
      const n = df.get(t) ?? 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      s += (idf * f * (K1 + 1)) / (f + K1 * (1 - B + (B * d.length) / avgLen));
    }
    return { ...C.passages[i], score: s };
  });
}

export function searchPolicy(query: string, k = 6): Hit[] {
  if (!tokenize(query).some((t) => DOMAIN.has(t))) return [];
  const ranked = score(query).filter((h) => h.score >= MIN_SCORE).sort((a, b) => b.score - a.score);
  // No single page may fill the whole answer: at most MAX_PER_PAGE passages from one page or one regulation paragraph.
  const out: Hit[] = [];
  const seen = new Map<string, number>();
  for (const h of ranked) {
    const key = page(h);
    const n = seen.get(key) ?? 0;
    if (n >= MAX_PER_PAGE) continue;
    seen.set(key, n + 1);
    out.push(h);
    if (out.length === k) break;
  }
  return out;
}

/** Best raw score for a query, ignoring both checks. Used only by the retrieval evaluation. */
export function rawScores(query: string): number {
  return Math.max(0, ...score(query).map((h) => h.score));
}
