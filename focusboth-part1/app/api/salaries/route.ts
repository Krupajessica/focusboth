import { NextResponse } from "next/server";
import { descriptionToText, parseSalary } from "@/lib/job-feed";
import { yearsAsked } from "@/lib/job-tags";
import type { SalaryRange } from "@/lib/types";

/** Pay and the experience asked for live in the posting body, so they are read only for rows the student is looking at. */
const MAX_LOOKUPS = 60;

type LookupRequest = { jobs?: Array<{ board: string; boardJobId: string }> };

type Found = { pay: SalaryRange | null; years: number | null };

async function lookup(board: string, boardJobId: string): Promise<Found> {
  try {
    const response = await fetch(
      `https://boards-api.greenhouse.io/v1/boards/${board}/jobs/${boardJobId}`,
      { next: { revalidate: 86_400 }, signal: AbortSignal.timeout(12_000) },
    );
    if (!response.ok) return { pay: null, years: null };
    const payload = (await response.json()) as { content?: string };
    if (!payload.content) return { pay: null, years: null };
    return { pay: parseSalary(payload.content), years: yearsAsked(descriptionToText(payload.content)) };
  } catch {
    return { pay: null, years: null };
  }
}

export async function POST(request: Request) {
  const body = (await request.json()) as LookupRequest;
  const requested = (body.jobs ?? []).slice(0, MAX_LOOKUPS);

  const entries = await Promise.all(
    requested.map(async ({ board, boardJobId }) => {
      const found = await lookup(board, boardJobId);
      return [`${board}:${boardJobId}`, found] as const;
    }),
  );

  return NextResponse.json({
    salaries: Object.fromEntries(entries.map(([id, found]) => [id, found.pay])),
    years: Object.fromEntries(entries.map(([id, found]) => [id, found.years])),
  });
}
