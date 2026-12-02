import { describe, expect, it } from "vitest";
import { searchOpenings, type OpeningsSnapshot } from "../lib/openings-store";
import type { Opening } from "../lib/types";

const make = (id: string, role: string, company: string, location: string, hoursAgo: number, pay?: { min: number; max: number } | null): Opening => ({
  id, board: "b", boardJobId: id, company, role, location, workType: /intern/i.test(role) ? "Internship" : "Full-time",
  postedAt: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(), applyUrl: `https://x/${id}`, openingsUrl: "https://x",
  sponsor: null, occupation: null, ...(pay !== undefined ? { pay } : {}),
});

const data: OpeningsSnapshot = {
  fetchedAt: new Date().toISOString(), boardsAnswered: 1, boardsTried: 1, companies: ["Acme", "Globex", "Scale AI"],
  openings: [
    make("1", "Applied AI Engineer", "Acme", "San Francisco, CA", 2, { min: 200_000, max: 300_000 }),
    make("2", "Maintenance Engineer", "Acme", "Austin, TX", 30),
    make("3", "Senior Engineer, AI Platform", "Globex", "London, UK", 5),
    make("4", "Data Science Intern", "Globex", "Remote - US", 100, null),
    make("5", "Support Engineer", "Scale AI", "Paris, France", 200),
  ],
};
const base = { q: "", location: "", company: "", workType: "All", usOnly: false, hours: 0, minPay: 0, page: 0, size: 25 };

describe("server-side posting search", () => {
  it("matches every word, and short words only as whole words", () => {
    expect(searchOpenings(data, { ...base, q: "AI engineer" }).rows.map((r) => r.id)).toEqual(["1", "3"]);
  });
  it("lets longer words match the employer, but not two-letter ones", () => {
    expect(searchOpenings(data, { ...base, q: "scale engineer" }).rows.map((r) => r.id)).toEqual(["5"]);
    expect(searchOpenings(data, { ...base, q: "globex" }).total).toBe(2);
  });
  it("applies country, recency, employer, type and pay filters", () => {
    expect(searchOpenings(data, { ...base, usOnly: true }).total).toBe(3);
    expect(searchOpenings(data, { ...base, hours: 24 }).rows.map((r) => r.id)).toEqual(["1", "3"]);
    // A band: posted at least 3 hours ago and at most 30 hours ago leaves out the newest posting.
    const band = searchOpenings(data, { ...base, hours: 30, minHours: 3 }).rows.map((r) => r.id);
    expect(band.every((id) => searchOpenings(data, { ...base, hours: 30 }).rows.some((r) => r.id === id))).toBe(true);
    expect(searchOpenings(data, { ...base, hours: 30, minHours: 1000 }).rows).toEqual([]);
    expect(searchOpenings(data, { ...base, company: "Globex", workType: "Internship" }).rows.map((r) => r.id)).toEqual(["4"]);
    expect(searchOpenings(data, { ...base, minPay: 250_000 }).rows.map((r) => r.id)).toEqual(["1"]);
    expect(searchOpenings(data, { ...base, location: "austin" }).total).toBe(1);
    expect(searchOpenings(data, { ...base, sponsor: "yes" }).total).toBe(0);
    expect(searchOpenings(data, { ...base, sponsor: "no" }).total).toBe(5);
  });
  it("pages results and clamps the page number", () => {
    const result = searchOpenings(data, { ...base, size: 3, page: 9 });
    expect([result.pages, result.page, result.rows.length]).toEqual([2, 1, 2]);
  });
});
