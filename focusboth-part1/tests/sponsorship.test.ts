import { describe, expect, it } from "vitest";
import { JOB_BOARDS } from "../lib/job-boards";
import { normalizeEmployer, signalForKey, signalForName } from "../lib/sponsorship";

describe("normalizeEmployer matches analytics/etl.py", () => {
  // Same cases as analytics/tests/test_etl.py
  it.each([
    ["Stripe, Inc.", "STRIPE"],
    ["STRIPE INC", "STRIPE"],
    ["Robinhood Markets, Inc.", "ROBINHOOD MARKETS"],
    ["Anthropic, PBC", "ANTHROPIC"],
    ["Formagrid, Inc. (d/b/a Airtable)", "FORMAGRID"],
    ["Formagrid, Inc. ", "FORMAGRID"],
    ["Acme LLC DBA Widgets", "ACME"],
  ])("%s -> %s", (raw, key) => expect(normalizeEmployer(raw)).toBe(key));
});

describe("sponsorship lookup", () => {
  it("every board key is either found or deliberately absent", () => {
    for (const board of JOB_BOARDS) {
      const s = signalForKey(board.dolEmployerKey);
      if (s) {
        expect(s.filings).toBeGreaterThan(0);
        if (s.score !== null) expect(s.score).toBeGreaterThanOrEqual(0);
        if (s.score !== null) expect(s.score).toBeLessThanOrEqual(100);
      }
    }
  });
  it("legal-name lookup works for a typed name", () => {
    expect(signalForName("Stripe, Inc.")?.employerKey).toBe("STRIPE");
  });
  it("unknown employer returns null, never a guess", () => {
    expect(signalForName("Definitely Not A Real Employer Zzzq")).toBeNull();
  });
});

describe("possibleMatch only suggests, and only when the choice is unambiguous", () => {
  it("suggests a legal name that adds one common tail word", async () => {
    const { possibleMatch } = await import("../lib/sponsorship");
    expect(possibleMatch("Aleph")?.legalName).toBe("Aleph Labs, Inc.");
  });
  it("suggests the same letters with different spacing", async () => {
    const { possibleMatch } = await import("../lib/sponsorship");
    expect(possibleMatch("ElevenLabs")?.employerKey).toBe("ELEVEN LABS");
  });
  it("suggests nothing when several filers start with the name", async () => {
    const { possibleMatch } = await import("../lib/sponsorship");
    for (const name of ["Pure", "Magic", "Titan", "Artisan", "Tempo"]) expect(possibleMatch(name)).toBeNull();
  });
  it("suggests nothing when the only filer adds an unrelated word", async () => {
    const { possibleMatch } = await import("../lib/sponsorship");
    for (const name of ["Outset", "Linear", "Coast", "Promise"]) expect(possibleMatch(name)).toBeNull();
  });
  it("suggests nothing when there is an exact record, or the name is very short", async () => {
    const { possibleMatch } = await import("../lib/sponsorship");
    expect(possibleMatch("Stripe, Inc.")).toBeNull();
    expect(possibleMatch("Sim")).toBeNull();
  });
  it("every board key set by hand resolves to a DOL record, except the known none", () => {
    const missing = JOB_BOARDS.filter((b) => b.dolEmployerKey && !signalForKey(b.dolEmployerKey)).map((b) => b.company);
    expect(missing).toEqual(["GitLab"]);
  });
});
