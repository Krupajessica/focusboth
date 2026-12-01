import { NextRequest, NextResponse } from "next/server";
import { classifyWorkType, parseSalary } from "@/lib/job-feed";
import { signalForName } from "@/lib/sponsorship";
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

const UNIT_HOURS: Record<string, number> = { hour: 1, day: 24, week: 168, month: 720 };

/** "3 days ago" -> an approximate timestamp. Google gives no exact posting time. */
function postedAt(text = "") {
  const match = /(\d+)\+?\s*(hour|day|week|month)/i.exec(text);
  if (!match) return "";
  return new Date(Date.now() - Number(match[1]) * UNIT_HOURS[match[2].toLowerCase()] * 3_600_000).toISOString();
}

/** Listings from many job sites, as gathered by Google Jobs and read through SerpApi. Off unless SERPAPI_KEY is set. */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q")?.trim().slice(0, 120) ?? "";
  const location = request.nextUrl.searchParams.get("location")?.trim().slice(0, 80) || "United States";
  const apiKey = process.env.SERPAPI_KEY?.trim();
  if (!q) return NextResponse.json({ openings: [], note: "Type a role to search for." });
  if (!apiKey) return NextResponse.json({ openings: [], note: "The wider-web search is not switched on for this site." });

  try {
    const params = new URLSearchParams({ engine: "google_jobs", q: `${q} ${location}`, gl: "us", hl: "en", api_key: apiKey });
    const response = await fetch(`https://serpapi.com/search.json?${params}`, {
      next: { revalidate: 1800 },
      signal: AbortSignal.timeout(15_000),
    });
    const payload = (await response.json().catch(() => ({}))) as { jobs_results?: GoogleJob[]; error?: string };
    if (!response.ok || !payload.jobs_results?.length) {
      const reason = payload.error ? payload.error.slice(0, 140) : `the search service answered ${response.status}`;
      return NextResponse.json({ openings: [], note: `No listings came back: ${reason}` });
    }

    const openings = payload.jobs_results.flatMap((job, index) => {
      const url = job.apply_options?.find((option) => option.link)?.link || job.share_link;
      if (!job.title || !job.company_name || !url) return [];
      const [top] = predictSoc(job.title, 1);
      const band = top ? wageBand(top.soc, "I") : null;
      const salary = job.detected_extensions?.salary ?? "";
      return [{
        id: `web:${job.job_id ?? index}`,
        board: "web",
        boardJobId: job.job_id ?? String(index),
        ats: "web",
        company: job.company_name,
        role: job.title,
        location: job.location?.trim() || "Not specified",
        workType: classifyWorkType(job.title),
        postedAt: postedAt(job.detected_extensions?.posted_at),
        applyUrl: url,
        openingsUrl: url,
        via: (job.via ?? job.apply_options?.[0]?.title ?? "another job site").replace(/^via\s+/i, ""),
        pay: /year|annual/i.test(salary) ? parseSalary(salary) : null,
        sponsor: signalForName(job.company_name),
        occupation: top
          ? { soc: top.soc, title: top.title, probability: Math.round(top.probability * 100) / 100,
              entryWageP50: band?.p50 ?? null, entryWageN: band?.n ?? 0 }
          : null,
      } satisfies Opening];
    });
    return NextResponse.json({ openings, note: openings.length ? "" : "No usable listings came back for this search." });
  } catch {
    return NextResponse.json({ openings: [], note: "The wider-web search timed out. Try again in a moment." });
  }
}
