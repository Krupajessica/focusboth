import { describe, expect, it } from "vitest";
import { officialDomain, searchOfficialWeb, viaGemini, viaSerpApi } from "../lib/live-search";
import { runLiveSearch, validateCitations } from "../lib/agent";
import type { Hit } from "../lib/policy-search";

const json = (body: unknown, ok = true, status = 200) => ({ ok, status, json: async () => body, text: async () => JSON.stringify(body) }) as unknown as Response;

describe("official domain filter", () => {
  it("accepts official hosts and their subdomains only", () => {
    expect(officialDomain("https://www.uscis.gov/opt")).toBe("uscis.gov");
    expect(officialDomain("studyinthestates.dhs.gov")).toBe("dhs.gov");
    expect(officialDomain("https://www.ecfr.gov/current/title-8")).toBe("ecfr.gov");
    expect(officialDomain("https://uscis.gov.evil.com/opt")).toBeNull();
    expect(officialDomain("https://www.reddit.com/r/f1visa")).toBeNull();
    expect(officialDomain("https://myuscis.gov-help.org")).toBeNull();
  });
});

describe("live search routes", () => {
  it("SerpApi keeps official results and drops everything else", async () => {
    const fetchImpl = (async () => json({ organic_results: [
      { title: "OPT for F-1 Students", link: "https://www.uscis.gov/opt", snippet: "Official excerpt." },
      { title: "Forum thread", link: "https://www.reddit.com/r/f1visa/1", snippet: "Someone said." },
      { title: "No snippet", link: "https://www.ice.gov/sevis" },
    ] })) as unknown as typeof fetch;
    const out = await viaSerpApi("opt fee", { serpKey: "k", fetchImpl });
    expect(out).toEqual([{ title: "OPT for F-1 Students", url: "https://www.uscis.gov/opt", text: "Official excerpt.", domain: "uscis.gov" }]);
  });

  it("Gemini keeps only sentences grounded in an official page", async () => {
    const fetchImpl = (async () => json({ candidates: [{ groundingMetadata: {
      groundingChunks: [{ web: { uri: "https://redirect.example/a", title: "uscis.gov" } }, { web: { uri: "https://redirect.example/b", title: "somelawfirm.com" } }],
      groundingSupports: [
        { segment: { text: "The fee is stated on the form page." }, groundingChunkIndices: [0] },
        { segment: { text: "A law firm says otherwise." }, groundingChunkIndices: [1] },
      ] } }] })) as unknown as typeof fetch;
    const out = await viaGemini("opt fee", { geminiKey: "k", fetchImpl });
    expect(out).toHaveLength(1);
    expect(out[0].domain).toBe("uscis.gov");
    expect(out[0].text).toBe("The fee is stated on the form page.");
  });

  it("falls back to SerpApi when Gemini fails, and never throws", async () => {
    const fetchImpl = (async (url: string) => String(url).includes("generativelanguage")
      ? json({ error: "busy" }, false, 503)
      : json({ organic_results: [{ title: "T", link: "https://www.ecfr.gov/x", snippet: "Rule text." }] })) as unknown as typeof fetch;
    const out = await searchOfficialWeb("cap gap", { geminiKey: "g", serpKey: "s", fetchImpl });
    expect(out.via).toBe("serpapi");
    expect(out.results[0].domain).toBe("ecfr.gov");
    const none = await searchOfficialWeb("cap gap", {});
    expect(none).toMatchObject({ results: [], via: "none" });
  });
});

describe("live results in the agent", () => {
  it("tags live results like passages and marks their citations as live", async () => {
    const fetchImpl = (async () => json({ organic_results: [{ title: "H-1B Cap Season", link: "https://www.uscis.gov/h1b-cap", snippet: "Registration dates." }] })) as unknown as typeof fetch;
    const hits = new Map<string, Hit>();
    hits.set("S1", { id: "lib-1", url: "https://www.ecfr.gov/a", title: "8 CFR", text: "x", score: 9 });
    const out = await runLiveSearch({ query: "h-1b registration dates" }, { profile: {} as never, jobs: [], live: { serpKey: "s", fetchImpl } }, hits);
    expect((out.result as { passages: Array<{ tag: string }> }).passages[0].tag).toBe("S2");
    const checked = validateCitations("Library rule [S1]. Live fact [S2]. Invented [S9].", hits);
    expect(checked.citations).toEqual([
      { tag: "S1", url: "https://www.ecfr.gov/a", title: "8 CFR" },
      { tag: "S2", url: "https://www.uscis.gov/h1b-cap", title: "Live search: H-1B Cap Season (uscis.gov)", live: true },
    ]);
    expect(checked.text).not.toContain("S9");
  });
});
