import { NextRequest, NextResponse } from "next/server";
import { classifyWorkType, parseSalary } from "@/lib/job-feed";
import { functionFor, levelFor } from "@/lib/job-tags";
import { possibleMatch, signalForName } from "@/lib/sponsorship";
import { wageBand } from "@/lib/soc-wages";
import { predictSoc } from "@/lib/title-model";
import type { Opening } from "@/lib/types";

export const maxDuration = 30;

type GoogleJob = {
  title?: string;
  company_name?: string;
  location?: string;
  via?: string;
  share_link?: string;
  job_id?: string;
  detected_extensions?: { posted_at?: string; salary?: string };
  apply_options?: Array<{ title?: string; link?: string }>;
};

type AdzunaJob = {
  id?: string | number;
  title?: string;
  company?: { display_name?: string };
  location?: { display_name?: string };
  created?: string;
  redirect_url?: string;
  salary_min?: number;
  salary_max?: number;
  salary_is_predicted?: string | number;
};

type SourceResult = { openings: Opening[]; status: string };

const UNIT_HOURS: Record<string, number> = { hour: 1, day: 24, week: 168, month: 720 };

/** "3 days ago" -> an approximate timestamp. Google gives no exact posting time. */
function postedAt(text = "") {
  const match = /(\d+)\+?\s*(hour|day|week|month)/i.exec(text);
  if (!match) return "";
  return new Date(Date.now() - Number(match[1]) * UNIT_HOURS[match[2].toLowerCase()] * 3_600_000).toISOString();
}

/** Everything FocusBoth adds to a listing from another site: H-1B record, occupation, level and function. */
function enrich(base: Pick<Opening, "id" | "boardJobId" | "company" | "role" | "location" | "postedAt" | "applyUrl" | "via" | "pay">): Opening {
  const [top] = predictSoc(base.role, 1);
  const band = top ? wageBand(top.soc, "I") : null;
  const sponsor = signalForName(base.company);
  return {
    ...base,
    board: "web",
    ats: "web",
    openingsUrl: base.applyUrl,
    workType: classifyWorkType(base.role),
    level: levelFor(base.role),
    jobFunction: functionFor(base.role),
    sponsor,
    ...(sponsor ? {} : { possible: possibleMatch(base.company) }),
    occupation: top
      ? { soc: top.soc, title: top.title, probability: Math.round(top.probability * 100) / 100,
          entryWageP50: band?.p50 ?? null, entryWageN: band?.n ?? 0 }
      : null,
  };
}

/** Listings gathered by Google Jobs, read through SerpApi. Off unless SERPAPI_KEY is set. */
async function fromGoogle(q: string, location: string): Promise<SourceResult> {
  const apiKey = process.env.SERPAPI_KEY?.trim();
  if (!apiKey) return { openings: [], status: "off" };
  try {
    const params = new URLSearchParams({ engine: "google_jobs", q: `${q} ${location}`, gl: "us", hl: "en", api_key: apiKey });
    const response = await fetch(`https://serpapi.com/search.json?${params}`, { next: { revalidate: 1800 }, signal: AbortSignal.timeout(15_000) });
    const payload = (await response.json().catch(() => ({}))) as { jobs_results?: GoogleJob[]; error?: string };
    if (!response.ok || !payload.jobs_results?.length) {
      return { openings: [], status: payload.error ? payload.error.slice(0, 140) : `answered ${response.status}` };
    }
    const openings = payload.jobs_results.flatMap((job, index) => {
      const url = job.apply_options?.find((option) => option.link)?.link || job.share_link;
      if (!job.title || !job.company_name || !url) return [];
      const salary = job.detected_extensions?.salary ?? "";
      return [enrich({
        id: `web:${job.job_id ?? index}`,
        boardJobId: job.job_id ?? String(index),
        company: job.company_name,
        role: job.title,
        location: job.location?.trim() || "Not specified",
        postedAt: postedAt(job.detected_extensions?.posted_at),
        applyUrl: url,
        via: (job.via ?? job.apply_options?.[0]?.title ?? "another job site").replace(/^via\s+/i, ""),
        pay: /year|annual/i.test(salary) ? parseSalary(salary) : null,
      })];
    });
    return { openings, status: "ok" };
  } catch {
    return { openings: [], status: "timed out" };
  }
}

/** Listings gathered by Adzuna from many job sites, newest first. Off unless both Adzuna keys are set. */
async function fromAdzuna(q: string, location: string): Promise<SourceResult> {
  const appId = process.env.ADZUNA_APP_ID?.trim();
  const appKey = process.env.ADZUNA_APP_KEY?.trim();
  if (!appId || !appKey) return { openings: [], status: "off" };
  try {
    type Payload = { results?: AdzunaJob[]; count?: number; display?: string };
    const ask = async (field: "title_only" | "what") => {
      const params = new URLSearchParams({ app_id: appId, app_key: appKey, results_per_page: "50", [field]: q, sort_by: "date", max_days_old: "30" });
      if (location && !/^united states$/i.test(location)) params.set("where", location);
      const response = await fetch(`https://api.adzuna.com/v1/api/jobs/us/search/1?${params}`, {
        headers: { Accept: "application/json" },
        next: { revalidate: 3600 },
        signal: AbortSignal.timeout(12_000),
      });
      return { response, payload: (await response.json().catch(() => ({}))) as Payload };
    };
    // Match the words against the job title first; only if nothing comes back, match them anywhere in the ad.
    let { response, payload } = await ask("title_only");
    if (response.ok && !payload.results?.length) ({ response, payload } = await ask("what"));
    if (!response.ok) return { openings: [], status: `answered ${response.status}${payload.display ? `: ${payload.display.slice(0, 120)}` : ""}` };
    const openings = (payload.results ?? []).flatMap((job) => {
      const company = job.company?.display_name?.trim();
      const role = job.title?.replace(/<[^>]+>/g, "").trim();
      if (!role || !company || !job.redirect_url) return [];
      // Adzuna estimates a salary when the ad gives none; only pay stated in the ad is shown.
      const stated = String(job.salary_is_predicted ?? "0") === "0" && Number(job.salary_min) >= 20_000;
      return [enrich({
        id: `adzuna:${job.id}`,
        boardJobId: String(job.id),
        company,
        role,
        location: job.location?.display_name?.trim() || "Not specified",
        postedAt: job.created ?? "",
        applyUrl: job.redirect_url,
        via: "Adzuna",
        pay: stated ? { min: Number(job.salary_min), max: Number(job.salary_max ?? job.salary_min) } : null,
      })];
    });
    return { openings, status: `ok, ${payload.count ?? openings.length} matches` };
  } catch {
    return { openings: [], status: "timed out" };
  }
}

/** Listings from other job sites. ?source=adzuna or ?source=google asks one source only; the default asks both. */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q")?.trim().slice(0, 120) ?? "";
  const location = request.nextUrl.searchParams.get("location")?.trim().slice(0, 80) || "United States";
  const source = request.nextUrl.searchParams.get("source");
  if (!q) return NextResponse.json({ openings: [], note: "Type a role to search for." });

  const off: SourceResult = { openings: [], status: "not asked" };
  const [adzuna, google] = await Promise.all([
    source === "google" ? off : fromAdzuna(q, location),
    source === "adzuna" ? off : fromGoogle(q, location),
  ]);
  // The same job often appears on both; keep the first copy of each employer + title + place.
  const seen = new Set<string>();
  const openings = [...adzuna.openings, ...google.openings]
    .filter((o) => {
      const key = `${o.company}|${o.role}|${o.location}`.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => (b.postedAt || "").localeCompare(a.postedAt || ""));

  const sources = { adzuna: adzuna.status, google: google.status };
  const allOff = adzuna.status === "off" && google.status === "off";
  const note = openings.length ? "" : allOff ? "The wider-web search is not switched on for this site." : "No listings came back for this search.";
  return NextResponse.json({ openings, note, sources });
}
