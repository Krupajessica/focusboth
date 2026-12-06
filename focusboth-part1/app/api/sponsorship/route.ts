import { NextResponse } from "next/server";
import { dataQuarters, normalizeEmployer, possibleMatch, signalForNameDb } from "@/lib/sponsorship";

/** GET /api/sponsorship?company=Stripe, Inc.  ->  DOL LCA record + model probability, or null. */
export async function GET(request: Request) {
  const company = new URL(request.url).searchParams.get("company")?.slice(0, 200) ?? "";
  if (!company.trim()) {
    return NextResponse.json({ error: "company is required" }, { status: 400 });
  }
  const { signal, servedBy } = await signalForNameDb(company);
  return NextResponse.json({
    query: company,
    employerKey: normalizeEmployer(company),
    signal,
    // Only a suggestion: a legal name that may be this employer, for the student to confirm.
    possible: signal ? null : possibleMatch(company),
    servedBy,
    source: `U.S. DOL OFLC LCA disclosure data, ${dataQuarters}`,
  });
}
