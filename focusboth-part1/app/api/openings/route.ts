import { NextRequest, NextResponse } from "next/server";
import { loadOpenings, searchOpenings } from "@/lib/openings-store";

export const maxDuration = 60;

/** One page of live postings. Filtering happens here because the full list is too large for the browser. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const data = await loadOpenings();
  const result = searchOpenings(data, {
    q: params.get("q") ?? "",
    location: params.get("location") ?? "",
    company: params.get("company") ?? "",
    workType: params.get("type") ?? "All",
    usOnly: params.get("us") !== "0",
    hours: Number(params.get("hours")) || 0,
    minHours: Number(params.get("minHours")) || 0,
    minPay: Number(params.get("minPay")) || 0,
    sponsor: params.get("sponsor") ?? "any",
    level: params.get("level") ?? "",
    maxYears: Number(params.get("maxYears")) || 0,
    jobFunction: params.get("function") ?? "",
    page: Number(params.get("page")) || 0,
    size: Number(params.get("size")) || 25,
  });

  return NextResponse.json({
    openings: result.rows,
    total: result.total,
    page: result.page,
    pages: result.pages,
    live: data.openings.length,
    employers: data.companies.length,
    companies: data.companies,
    boardsAnswered: data.boardsAnswered,
    boardsTried: data.boardsTried,
    fetchedAt: data.fetchedAt,
  });
}
