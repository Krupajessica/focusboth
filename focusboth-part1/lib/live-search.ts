/**
 * Live search of official U.S. government sites, for questions the saved policy library cannot answer
 * or where the student asks for the latest information.
 *
 * Two routes, tried in order: Gemini with Google Search grounding (uses GEMINI_API_KEY), then Google
 * results through SerpApi (uses SERPAPI_KEY, which is capped and shared with job search, so it is the
 * backup). Results from any other site are dropped: only the official domains below may be cited.
 *
 * A live result is a short excerpt or summary, not the full page. The agent labels it as live.
 */
export const OFFICIAL_DOMAINS = ["uscis.gov", "ecfr.gov", "dhs.gov", "ice.gov"];
/** Model names are retired over time, so the search tries the rolling aliases in turn. */
const SEARCH_MODELS = ["gemini-flash-latest", "gemini-flash-lite-latest", "gemini-2.5-flash"];

export type LiveResult = { title: string; url: string; text: string; domain: string };
export type LiveSearch = { results: LiveResult[]; via: "gemini" | "serpapi" | "none"; note?: string };
export type LiveKeys = { geminiKey?: string; serpKey?: string; fetchImpl?: typeof fetch; timeoutMs?: number };

/** The official domain a host or title belongs to, or null. "www.uscis.gov" and "studyinthestates.dhs.gov" both count. */
export function officialDomain(hostOrTitle: string): string | null {
  const h = hostOrTitle.trim().toLowerCase().replace(/^https?:\/\//, "").split(/[/?#\s]/)[0];
  return OFFICIAL_DOMAINS.find((d) => h === d || h.endsWith(`.${d}`)) ?? null;
}

const SITE_FILTER = OFFICIAL_DOMAINS.map((d) => `site:${d}`).join(" OR ");

type GroundingChunk = { web?: { uri?: string; title?: string } };
type GroundingSupport = { segment?: { text?: string }; groundingChunkIndices?: number[] };

/** Gemini with Google Search grounding. Keeps only sentences that Google tied to an official page. */
export async function viaGemini(query: string, keys: LiveKeys): Promise<LiveResult[]> {
  const f = keys.fetchImpl ?? fetch;
  const call = (model: string) => f(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": keys.geminiKey ?? "" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: `Search only official U.S. government pages (${SITE_FILTER}) for: ${query}\nReport what those pages say in at most six short factual sentences. Do not add advice or anything the pages do not state.` }] }],
      tools: [{ google_search: {} }],
      generationConfig: { temperature: 0, maxOutputTokens: 500 },
    }),
    signal: AbortSignal.timeout(keys.timeoutMs ?? 12_000),
  });
  let res = await call(SEARCH_MODELS[0]);
  for (const model of SEARCH_MODELS.slice(1)) { if (res.status !== 404 && res.status !== 429) break; res = await call(model); }
  if (!res.ok) throw new Error(`Gemini search ${res.status}: ${(await res.text()).replace(/\s+/g, " ").slice(0, 400)}`);
  const data = (await res.json()) as { candidates?: Array<{ groundingMetadata?: { groundingChunks?: GroundingChunk[]; groundingSupports?: GroundingSupport[] } }> };
  const meta = data.candidates?.[0]?.groundingMetadata;
  const chunks = meta?.groundingChunks ?? [];
  const byUrl = new Map<string, LiveResult>();
  for (const support of meta?.groundingSupports ?? []) {
    const text = support.segment?.text?.trim();
    if (!text) continue;
    for (const index of support.groundingChunkIndices ?? []) {
      const web = chunks[index]?.web;
      // Gemini returns a redirect link; the page's own domain is in the title.
      const domain = officialDomain(web?.title ?? "") ?? officialDomain(web?.uri ?? "");
      if (!web?.uri || !domain) continue;
      const seen = byUrl.get(web.uri);
      if (seen) { if (!seen.text.includes(text)) seen.text = `${seen.text} ${text}`.slice(0, 700); }
      else byUrl.set(web.uri, { title: web.title ?? domain, url: web.uri, text: text.slice(0, 700), domain });
    }
  }
  return [...byUrl.values()].slice(0, 5);
}

/** Google results through SerpApi, limited to the official domains. The text is Google's own excerpt of the page. */
export async function viaSerpApi(query: string, keys: LiveKeys): Promise<LiveResult[]> {
  const f = keys.fetchImpl ?? fetch;
  const params = new URLSearchParams({ engine: "google", q: `${query} ${SITE_FILTER}`, num: "8", hl: "en", gl: "us", api_key: keys.serpKey ?? "" });
  const res = await f(`https://serpapi.com/search.json?${params}`, { signal: AbortSignal.timeout(keys.timeoutMs ?? 12_000) });
  if (!res.ok) throw new Error(`SerpApi ${res.status}`);
  const data = (await res.json()) as { organic_results?: Array<{ title?: string; link?: string; snippet?: string }> };
  const out: LiveResult[] = [];
  for (const r of data.organic_results ?? []) {
    const domain = officialDomain(r.link ?? "");
    if (!domain || !r.link || !r.snippet) continue;
    out.push({ title: r.title ?? domain, url: r.link, text: r.snippet.slice(0, 700), domain });
  }
  return out.slice(0, 5);
}

/** Gemini first, SerpApi if Gemini fails or finds nothing official. Never throws: a failed search is an empty one. */
export async function searchOfficialWeb(query: string, keys: LiveKeys): Promise<LiveSearch> {
  const q = query.trim().slice(0, 200);
  if (!q) return { results: [], via: "none", note: "empty query" };
  const notes: string[] = [];
  if (keys.geminiKey) {
    try {
      const results = await viaGemini(q, keys);
      if (results.length) return { results, via: "gemini" };
      notes.push("Gemini search found no official page");
    } catch (err) {
      notes.push(err instanceof Error ? err.message.slice(0, 330) : "Gemini search failed");
    }
  }
  if (keys.serpKey) {
    try {
      const results = await viaSerpApi(q, keys);
      if (results.length) return { results, via: "serpapi" };
      notes.push("SerpApi found no official page");
    } catch (err) {
      notes.push(err instanceof Error ? err.message.slice(0, 80) : "SerpApi failed");
    }
  }
  if (!keys.geminiKey && !keys.serpKey) notes.push("live search is not configured");
  return { results: [], via: "none", note: notes.join("; ") };
}
