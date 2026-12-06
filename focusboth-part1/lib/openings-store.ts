/**
 * Live postings from employers' own public job boards (Greenhouse, Lever, Ashby).
 * The combined list is too large to send to the browser, so it is held on the server
 * for 30 minutes and searched there; the browser only receives one page of results.
 */
import { classifyWorkType, isUnitedStates, parseSalary } from "./job-feed";
import { JOB_BOARDS, type JobBoard } from "./job-boards";
import { functionFor, levelFor, matchesLevel, withinYears, yearsAsked } from "./job-tags";
import { possibleMatch, signalForKey } from "./sponsorship";
import { wageBand } from "./soc-wages";
import { predictSoc } from "./title-model";
import type { Opening, SalaryRange } from "./types";

const TTL_MS = 30 * 60 * 1000;
const REVALIDATE_SECONDS = 1800;
const CONCURRENCY = 16;

type Raw = { id: string; title: string; location: string; postedAt: string; url: string; pay?: SalaryRange | null; years?: number | null };

function saneRange(min?: number | null, max?: number | null): SalaryRange | null {
  if (!min || !max) return null;
  return min >= 25_000 && max <= 1_500_000 && max >= min ? { min, max } : null;
}

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, { next: { revalidate: REVALIDATE_SECONDS }, signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`${response.status}`);
  return response.json();
}

type GreenhouseJob = {
  id: number; title: string; absolute_url: string; location?: { name?: string };
  first_published?: string; updated_at?: string;
  pay_input_ranges?: Array<{ min_cents?: number; max_cents?: number; currency_type?: string }>;
};

async function greenhouse(token: string): Promise<Raw[]> {
  const payload = (await getJson(`https://boards-api.greenhouse.io/v1/boards/${token}/jobs?content=false&pay_transparency=true`)) as { jobs?: GreenhouseJob[] };
  return (payload.jobs ?? []).map((job) => ({
    id: String(job.id),
    title: job.title,
    location: job.location?.name?.trim() || "Not specified",
    postedAt: job.first_published ?? job.updated_at ?? "",
    url: job.absolute_url,
    // Structured pay when the employer fills it in; otherwise left undefined so the posting body is read on demand.
    ...payFromGreenhouse(job),
  }));
}

function payFromGreenhouse(job: GreenhouseJob): { pay?: SalaryRange } {
  const usd = (job.pay_input_ranges ?? []).filter((range) => (range.currency_type ?? "USD") === "USD" && range.min_cents && range.max_cents);
  if (usd.length === 0) return {};
  const range = saneRange(Math.min(...usd.map((r) => r.min_cents! / 100)), Math.max(...usd.map((r) => r.max_cents! / 100)));
  return range ? { pay: range } : {};
}

const K_RANGE = /\$\s*(\d{2,3}(?:\.\d+)?)\s*K\s*(?:-|–|—|to)\s*\$?\s*(\d{2,3}(?:\.\d+)?)\s*K/i;

/** "$236K – $339.2K" style summaries, which the shared parser does not read because of the decimal. */
function payFromSummary(summary: string): SalaryRange | null {
  const match = K_RANGE.exec(summary);
  if (match) return saneRange(Math.round(Number(match[1]) * 1000), Math.round(Number(match[2]) * 1000));
  return parseSalary(summary);
}

type LeverJob = {
  id: string; text: string; hostedUrl: string; createdAt?: number; country?: string; workplaceType?: string;
  descriptionPlain?: string; additionalPlain?: string; lists?: Array<{ text?: string; content?: string }>;
  categories?: { location?: string; allLocations?: string[] };
  salaryRange?: { min?: number; max?: number; currency?: string; interval?: string };
};

async function lever(token: string): Promise<Raw[]> {
  const payload = (await getJson(`https://api.lever.co/v0/postings/${token}?mode=json`)) as LeverJob[];
  return (Array.isArray(payload) ? payload : []).map((job) => {
    const place = job.categories?.location?.trim() || "Not specified";
    const annualUsd = job.salaryRange?.currency === "USD" && /year|annual/i.test(job.salaryRange.interval ?? "");
    return {
      id: job.id,
      title: job.text,
      location: job.country === "US" && !isUnitedStates(place) ? `${place}, United States` : place,
      postedAt: job.createdAt ? new Date(job.createdAt).toISOString() : "",
      url: job.hostedUrl,
      pay: annualUsd ? saneRange(job.salaryRange?.min, job.salaryRange?.max) : null,
      years: yearsAsked([job.descriptionPlain, ...(job.lists ?? []).map((list) => (list.content ?? "").replace(/<[^>]+>/g, " ")), job.additionalPlain].join(" ")),
    };
  });
}

type AshbyJob = {
  id: string; title: string; location?: string; publishedAt?: string; jobUrl: string; isListed?: boolean; descriptionPlain?: string;
  address?: { postalAddress?: { addressCountry?: string } };
  compensation?: { scrapeableCompensationSalarySummary?: string | null; compensationTierSummary?: string | null };
};

async function ashby(token: string): Promise<Raw[]> {
  const payload = (await getJson(`https://api.ashbyhq.com/posting-api/job-board/${token}?includeCompensation=true`)) as { jobs?: AshbyJob[] };
  return (payload.jobs ?? []).filter((job) => job.isListed !== false).map((job) => {
    const place = job.location?.trim() || "Not specified";
    const country = job.address?.postalAddress?.addressCountry ?? "";
    const summary = job.compensation?.scrapeableCompensationSalarySummary || job.compensation?.compensationTierSummary || "";
    return {
      id: job.id,
      title: job.title,
      location: /^(US|USA|United States)/i.test(country) && !isUnitedStates(place) ? `${place}, United States` : place,
      postedAt: job.publishedAt ?? "",
      url: job.jobUrl,
      pay: summary ? payFromSummary(summary) : null,
      years: yearsAsked(job.descriptionPlain ?? ""),
    };
  });
}

const READERS = { greenhouse, lever, ashby } as const;

async function readBoard(board: JobBoard): Promise<Opening[]> {
  try {
    const jobs = await READERS[board.ats](board.token);
    const sponsor = board.dolEmployerKey ? signalForKey(board.dolEmployerKey) : null;
    const possible = board.dolEmployerKey ? null : possibleMatch(board.company);
    return jobs.filter((job) => job.postedAt && job.title && job.url).map((job) => {
      const [top] = predictSoc(job.title, 1);
      const band = top ? wageBand(top.soc, "I") : null;
      return {
        id: `${board.token}:${job.id}`,
        board: board.token,
        boardJobId: job.id,
        ats: board.ats,
        company: board.company,
        role: job.title,
        location: job.location,
        workType: classifyWorkType(job.title),
        level: levelFor(job.title),
        jobFunction: functionFor(job.title),
        postedAt: job.postedAt,
        applyUrl: job.url,
        openingsUrl: board.openingsUrl,
        sponsor,
        occupation: top
          ? { soc: top.soc, title: top.title, probability: Math.round(top.probability * 100) / 100,
              entryWageP50: band?.p50 ?? null, entryWageN: band?.n ?? 0 }
          : null,
        ...(job.pay !== undefined ? { pay: job.pay } : {}),
        ...(job.years !== undefined ? { years: job.years } : {}),
        ...(board.dolEmployerKey ? {} : { unmatched: true, possible: possible }),
      } satisfies Opening;
    });
  } catch {
    return [];
  }
}

export type OpeningsSnapshot = { openings: Opening[]; fetchedAt: string; boardsAnswered: number; boardsTried: number; companies: string[] };

let snapshot: { at: number; data: OpeningsSnapshot } | null = null;
let loading: Promise<OpeningsSnapshot> | null = null;

async function build(): Promise<OpeningsSnapshot> {
  const results: Opening[][] = new Array(JOB_BOARDS.length);
  let next = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < JOB_BOARDS.length) {
      const index = next++;
      results[index] = await readBoard(JOB_BOARDS[index]);
    }
  }));
  const openings = results.flat().sort((a, b) => new Date(b.postedAt).getTime() - new Date(a.postedAt).getTime());
  return {
    openings,
    fetchedAt: new Date().toISOString(),
    boardsAnswered: results.filter((list) => list.length > 0).length,
    boardsTried: JOB_BOARDS.length,
    companies: Array.from(new Set(openings.map((opening) => opening.company))).sort((a, b) => a.localeCompare(b)),
  };
}

export async function loadOpenings(): Promise<OpeningsSnapshot> {
  if (snapshot && Date.now() - snapshot.at < TTL_MS) return snapshot.data;
  loading ??= build()
    .then((data) => {
      // Keep the previous list if a refresh comes back empty (boards unreachable).
      if (data.openings.length > 0 || !snapshot) snapshot = { at: Date.now(), data };
      return snapshot!.data;
    })
    .finally(() => { loading = null; });
  return loading;
}

export type OpeningQuery = {
  q: string; location: string; company: string; workType: string; usOnly: boolean; hours: number; minPay: number;
  /** Posted at least this many hours ago, so the posted filter can be a band such as "3 to 4 hours ago". */
  minHours?: number;
  /** "yes" = employers with H-1B filings on record, "no" = employers with none found, anything else = both. */
  sponsor?: string;
  /** Experience level and job function labels from lib/job-tags; empty = any. */
  level?: string;
  jobFunction?: string;
  /** Keep jobs whose posting asks for this many years or fewer, or states none. 0 = any. */
  maxYears?: number;
  page: number; size: number;
};

/**
 * Every word must appear in the role; longer words may match the employer instead ("stripe engineer").
 * Two-letter words (AI, ML, QA) must be whole words in the role, so "AI" does not match "Scale AI" or "maintain".
 */
function matcher(q: string) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  const tests = words.map((word) => {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return word.length <= 2
      ? { role: new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`), company: null }
      : { role: new RegExp(escaped), company: new RegExp(escaped) };
  });
  return (opening: Opening) => {
    const role = opening.role.toLowerCase();
    const company = opening.company.toLowerCase();
    return tests.every((test) => test.role.test(role) || (test.company?.test(company) ?? false));
  };
}

export function searchOpenings(data: OpeningsSnapshot, query: OpeningQuery) {
  const matches = matcher(query.q);
  const place = query.location.trim().toLowerCase();
  const cutoff = query.hours ? Date.now() - query.hours * 3_600_000 : 0;
  const newest = query.minHours ? Date.now() - query.minHours * 3_600_000 : 0;
  const found = data.openings.filter((opening) =>
    (query.workType === "All" || opening.workType === query.workType) &&
    (!query.usOnly || isUnitedStates(opening.location)) &&
    (!cutoff || new Date(opening.postedAt).getTime() >= cutoff) &&
    (!newest || new Date(opening.postedAt).getTime() < newest) &&
    (!query.company || opening.company === query.company) &&
    matchesLevel(opening.level, opening.years, query.level ?? "") &&
    withinYears(opening.years, query.maxYears ?? 0, opening.level) &&
    (!query.jobFunction || opening.jobFunction === query.jobFunction) &&
    (query.sponsor === "yes" ? opening.sponsor !== null : query.sponsor === "no" ? opening.sponsor === null : true) &&
    (!place || opening.location.toLowerCase().includes(place)) &&
    (!query.minPay || (opening.pay ? opening.pay.max >= query.minPay : false)) &&
    matches(opening));
  const size = Math.min(100, Math.max(1, query.size));
  const pages = Math.max(1, Math.ceil(found.length / size));
  const page = Math.min(Math.max(0, query.page), pages - 1);
  return { rows: found.slice(page * size, page * size + size), total: found.length, page, pages, size };
}
