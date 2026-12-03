/**
 * "Ask FocusBoth": a guarded tool-calling agent with retrieval-augmented answers: the saved policy
 * library first, then a live search of official government sites when the library has no answer.
 *
 * Design rules (same as the rest of FocusBoth):
 *  - The rules engine decides; the model only explains. Visa-clock numbers come from
 *    lib/compass-engine.ts via a tool, never from the model's memory.
 *  - Policy statements must cite retrieved passages [S1], [S2]... from official sources.
 *    Citations that do not match a retrieved passage are removed; a policy question with no
 *    retrieved source gets a fixed "ask your DSO" answer instead of a model answer.
 *  - No predictions of visa outcomes, no legal advice, no therapy.
 */
import { daysUntil, jobFailures, unemploymentAllowance } from "./compass-engine";
import { searchPolicy, type Hit } from "./policy-search";
import { searchOfficialWeb, type LiveKeys } from "./live-search";
import { signalForName } from "./sponsorship";
import { wageBand } from "./soc-wages";
import { predictSoc } from "./title-model";
import type { Job, VisaProfile } from "./types";

export const NO_SOURCE_ANSWER =
  "I could not find this in the official USCIS, DHS and federal-regulation sources I search, so I won't guess. Please ask your Designated School Official (DSO). For a question about your own case, an immigration attorney is the right person.";

const SYSTEM = `You are "Ask FocusBoth", an assistant for F-1 international students on OPT or STEM OPT.
You MUST follow these rules:
1. For any question about visa, OPT, STEM OPT, CPT, unemployment days, reporting, E-Verify, changing employers, travel and re-entry, the grace period, H-1B (cap, registration, selection, fees, length of stay), cap-gap, volunteering or unpaid work, starting or owning a business, raising funding, the International Entrepreneur Rule, the O-1 visa, or green card routes such as EB-1A and the EB-2 National Interest Waiver, call search_policy first and answer ONLY from the passages it returns. Write the search query in the official wording (for example "unemployment" for "laid off", "new employer Form I-983" for "switching jobs"). If the passages do not answer the question, search ONE more time with different words before giving up. Cite every policy sentence with the passage tag, e.g. [S2]. Never cite a tag you were not given. If two passages disagree, follow the regulation (8 CFR) over a guidance page and say that the sources differ.
2. If search_policy returns no passages that answer the question, or the student asks for the latest or current information (for example current fees, this year's dates, processing times or a recent rule change), call search_official_web. It searches official U.S. government sites live and returns passages tagged like the others; cite them the same way and say "according to a live search of official sites" once. Only if both searches return nothing, reply exactly: NO_SOURCE.
3. For the student's own dates, remaining unemployment days, or whether a tracked job passes the FocusBoth rules, call check_my_visa_clock and report its numbers exactly. Do not compute dates yourself.
4. For an employer's H-1B sponsorship history, call lookup_employer. For what occupation or typical H-1B wage a job title maps to, call classify_job_title. Report numbers exactly as returned and name the source (U.S. DOL LCA data).
5. Never predict whether a visa, petition, or H-1B lottery will be approved, never give legal advice, and never say a person is or is not "in status". Say that the DSO or an immigration attorney must confirm.
6. If the question is unrelated to work authorization, ways to stay and work in the United States, starting a business as a student, job search, sponsorship, or the FocusBoth app (for example cooking, sports, investing, medical or mental-health treatment), politely say you can only help with OPT, STEM OPT and job-search questions. For anything about crisis or self-harm, give the U.S. 988 Suicide & Crisis Lifeline.
7. Be concise: at most 150 words, plain language, end visa answers with "Confirm with your DSO."
8. The message may begin with earlier turns of this conversation. Use them only to work out what a follow-up such as "this case" or "what can I do" refers to. Then handle the new question under rules 1-7: search again and cite the passages; never treat an earlier answer as a source.
9. Regular post-completion OPT (the first 12 months) and the STEM OPT extension have different rules. The message may state the student's current stage: answer for that stage first. Requirements that belong only to the STEM OPT extension (E-Verify employer, Form I-983 training plan, a bona fide employer-employee relationship, no volunteering, 150 unemployment days, 6-month validation reports) must never be stated as rules for regular OPT, and the 90-day limit must never be stated for the STEM extension. If you mention a rule for the other stage, name that stage in the same sentence. If no stage is given and the answer differs by stage, give both, each labelled.
10. When the answer depends on a condition (for example, the work must relate directly to the degree), state the condition first. Do not open with a bare "Yes" or "No" unless the passages support it without conditions.`;

/** Sent once when a policy answer comes back without a single valid citation. */
const CITE_REMINDER =
  "Your answer cited no passage. Rewrite it using only the passages search_policy returned, putting the passage tag (for example [S1]) after every policy sentence. If the passages do not answer the question, reply exactly: NO_SOURCE.";

export type PastTurn = { question: string; answer: string };

/** The user message: the new question, preceded by up to three earlier turns so follow-ups make sense. */
export function userText(question: string, history: PastTurn[] = [], visaStatus?: string) {
  // The stage goes first so the model answers for the right set of rules (see rule 9).
  const stage = visaStatus === "F-1 STEM OPT"
    ? "Student's current stage: STEM OPT extension.\n\n"
    : visaStatus === "F-1 OPT"
      ? "Student's current stage: regular post-completion OPT (the first 12 months, not the STEM extension).\n\n"
      : visaStatus === "Both"
        ? "The student asked for the answer for both stages. Give regular post-completion OPT and the STEM OPT extension separately, each labelled.\n\n"
        : "";
  const turns = history.filter((turn) => turn?.question && turn?.answer).slice(-3);
  if (turns.length === 0) return stage + question.slice(0, 600);
  const past = turns
    .map((turn) => `Student: ${turn.question.slice(0, 200)}\nAssistant: ${turn.answer.replace(/\s+/g, " ").slice(0, 400)}`)
    .join("\n");
  return `${stage}Earlier in this conversation (context only):\n${past}\n\nNew question: ${question.slice(0, 600)}`;
}

const TOOLS = [{
  functionDeclarations: [
    { name: "search_policy", description: "Search the official sources: 8 CFR 214.2(f) and 274a.12, the USCIS Policy Manual chapter on practical training, USCIS pages on OPT, STEM OPT, cap-gap, H-1B, entrepreneur pathways (International Entrepreneur Rule, B-1, business on OPT, O-1) and green card pathways (EB-1A, EB-2 NIW), DHS Study in the States STEM OPT pages, and the ICE SEVP travel FAQ. Returns tagged passages to cite.",
      parameters: { type: "OBJECT", properties: { query: { type: "STRING", description: "Search query using the official terms for the topic" } }, required: ["query"] } },
    { name: "search_official_web", description: "Live web search limited to official U.S. government sites (uscis.gov, ecfr.gov, dhs.gov, ice.gov). Use it only after search_policy did not answer the question, or when the student asks for the latest or current information. Returns short tagged passages to cite.",
      parameters: { type: "OBJECT", properties: { query: { type: "STRING", description: "Search query using the official terms for the topic" } }, required: ["query"] } },
    { name: "lookup_employer", description: "H-1B LCA filing history and FocusBoth sponsorship score for an employer name, from U.S. DOL data.",
      parameters: { type: "OBJECT", properties: { name: { type: "STRING", description: "Employer name, ideally the legal name" } }, required: ["name"] } },
    { name: "classify_job_title", description: "Map a job title to its most likely SOC occupation and the DOL entry-level (Level I) median H-1B wage.",
      parameters: { type: "OBJECT", properties: { title: { type: "STRING" } }, required: ["title"] } },
    { name: "check_my_visa_clock", description: "The student's own visa clock and rule checks from the FocusBoth rules engine: EAD end, days left, unemployment days left, reporting date, and which tracked jobs fail which rules.",
      parameters: { type: "OBJECT", properties: {} } },
  ],
}];

export type ToolTrace = { name: string; args: Record<string, unknown>; summary: string };
export type Citation = { tag: string; url: string; title: string; live?: boolean };
export type AgentResult = { answer: string; citations: Citation[]; tools: ToolTrace[]; model: string; grounded: boolean };
export type AgentContext = { profile: VisaProfile; jobs: Job[]; live?: LiveKeys };

type Part = { text?: string; functionCall?: { name: string; args: Record<string, unknown> }; functionResponse?: { name: string; response: unknown } };
type Content = { role: "user" | "model"; parts: Part[] };

/** Runs one tool. Pure except for reading the bundled data files. */
export function runTool(name: string, args: Record<string, unknown>, ctx: AgentContext, hits: Map<string, Hit>) {
  if (name === "search_policy") {
    const found = searchPolicy(String(args.query ?? ""), 6);
    const passages = found.map((h) => {
      const existing = [...hits.entries()].find(([, v]) => v.id === h.id);
      const tag = existing ? existing[0] : `S${hits.size + 1}`;
      hits.set(tag, h);
      return { tag, source: h.title, text: h.text };
    });
    return { result: passages.length ? { passages } : { passages: [], note: "NO RELEVANT OFFICIAL SOURCE FOUND" },
      summary: `${passages.length} passage(s) for “${String(args.query ?? "")}”` };
  }
  if (name === "lookup_employer") {
    const s = signalForName(String(args.name ?? ""));
    return { result: s ? { found: true, ...s, sponsorScoreMeaning: "model probability (x100) of a new-hire H-1B LCA next quarter; a ranking, not a promise" }
                       : { found: false, note: "No H-1B LCA filings under this exact legal name in FY2025Q4-FY2026Q3 DOL data. The employer may file under a different legal name." },
      summary: s ? `${s.legalName}: ${s.filings} LCAs, score ${s.score}` : `no DOL record for “${String(args.name ?? "")}”` };
  }
  if (name === "classify_job_title") {
    const top = predictSoc(String(args.title ?? ""), 3);
    const result = top.map((t) => ({ soc: t.soc, occupation: t.title, probability: Math.round(t.probability * 100) / 100, entryLevelMedianH1BWage: wageBand(t.soc, "I")?.p50 ?? null }));
    return { result: { predictions: result, source: "FocusBoth M2 model trained on DOL LCA titles; wages from certified DOL LCAs" },
      summary: `${top[0]?.soc} ${top[0]?.title}` };
  }
  if (name === "check_my_visa_clock") {
    const p = ctx.profile;
    const a = unemploymentAllowance(p);
    const result = {
      visaStatus: p.visaStatus, eadEndDate: p.eadEndDate, daysUntilEadEnd: daysUntil(p.eadEndDate),
      unemploymentCap: a.cap, unemploymentDaysUsed: p.unemploymentDaysUsed, unemploymentDaysRemaining: a.remaining,
      nextReportingDate: p.nextReportingDate || "not set (optional)", daysUntilReporting: p.nextReportingDate ? daysUntil(p.nextReportingDate) : null,
      trackedJobs: ctx.jobs.slice(0, 12).map((j) => ({ company: j.company, role: j.role, status: j.status, failures: jobFailures(j, p) })),
      note: "Computed by the FocusBoth rules engine from dates the student entered. Not a legal determination.",
    };
    return { result, summary: `${a.remaining} unemployment days left, EAD ends ${p.eadEndDate}` };
  }
  return { result: { error: "unknown tool" }, summary: "unknown tool" };
}

/** Removes citation tags the model was never given, and returns the valid citations in order. */
export function validateCitations(text: string, hits: Map<string, Hit>): { text: string; citations: Citation[] } {
  const used: Citation[] = [];
  // gpt-oss sometimes wraps the tag in invisible zero-width characters ("[\u200bS3\u200b]"), which hid real citations.
  text = text.replace(/[\u200B-\u200D\u2060\uFEFF]/g, "");
  // Some models (gpt-oss) cite with lenticular brackets, e.g. 【S1】 or 【S1†L3-L5】: normalize to [S1].
  text = text.replace(/【([^】]*)】/g, (_m, inner: string) => {
    const tags = inner.match(/S\d+/g);
    return tags ? `[${tags.join(", ")}]` : "";
  });
  // Models write single tags [S1] and grouped tags [S1, S2] / [S1; S2]; both are checked tag by tag.
  const clean = text.replace(/\[\s*(S\d+(?:\s*[,;]\s*S\d+)*)\s*\]/g, (_m, group: string) => {
    const valid = group.split(/\s*[,;]\s*/).filter((tag) => {
      const h = hits.get(tag);
      if (!h) return false;
      if (!used.find((c) => c.tag === tag)) used.push({ tag, url: h.url, title: h.title, ...(h.id.startsWith("live:") ? { live: true } : {}) });
      return true;
    });
    return valid.map((tag) => `[${tag}]`).join("");
  });
  return { text: clean.replace(/\s+([.,;])/g, "$1").trim(), citations: used };
}

type Finisher = { tools: ToolTrace[]; hits: Map<string, Hit>; policySearched: boolean; policyFound: boolean; model: string; citeRetried?: boolean; stageRetried?: boolean };

/** True once per question: official passages were found, yet the draft answer cites none of them. */
function needsCitations(raw: string, st: Finisher) {
  if (st.citeRetried || !st.policyFound || raw.startsWith("NO_SOURCE")) return false;
  if (validateCitations(raw, st.hits).citations.length > 0) return false;
  st.citeRetried = true;
  return true;
}

/** Sent once when an answer for a regular-OPT student states a STEM-only requirement without naming the STEM extension. */
const STAGE_REMINDER =
  "The student is on regular post-completion OPT, not the STEM OPT extension. Your answer states a requirement that belongs only to the STEM OPT extension (a bona fide employer-employee relationship, E-Verify, or the Form I-983 training plan) as if it applied to regular OPT. Rewrite the answer for regular OPT. If you keep a STEM-only requirement, say in the same sentence that it applies to the STEM OPT extension. Keep the passage tags.";

/**
 * Sentences that state a STEM-only requirement without the word STEM, in an answer for a regular-OPT student.
 * A check in code, because the model does not reliably follow the instruction alone.
 */
export function stageLeaks(answer: string, visaStatus?: string): string[] {
  if (visaStatus !== "F-1 OPT") return [];
  const plain = answer.replace(/[\u2010-\u2015]/g, "-").replace(/\*\*/g, "");
  return plain
    .split(/(?<=[.!?])\s+|\n+/)
    .filter((sentence) => /(bona[\s-]?fide|e-?verify|i-?983|training plan)/i.test(sentence) && !/stem/i.test(sentence));
}

/** The one follow-up to send before accepting a draft: citations first, then the stage check. Null when the draft is fine. */
function reviseNote(raw: string, st: Finisher, visaStatus?: string): string | null {
  if (needsCitations(raw, st)) return CITE_REMINDER;
  if (!st.stageRetried && !raw.startsWith("NO_SOURCE") && stageLeaks(raw, visaStatus).length > 0) {
    st.stageRetried = true;
    return STAGE_REMINDER;
  }
  return null;
}

/** Turns the model's final text into the answer: NO_SOURCE fallback, then the citation guard. */
function finish(raw: string, st: Finisher): AgentResult {
  const { tools, hits, model } = st;
  if (raw === "NO_SOURCE" || raw.startsWith("NO_SOURCE") || (st.policySearched && !st.policyFound && /\b(OPT|STEM|EAD|H-1B|cap-gap|unemploy)/i.test(raw) && !/DSO/.test(raw))) {
    return { answer: NO_SOURCE_ANSWER, citations: [], tools, model, grounded: false };
  }
  const { text, citations } = validateCitations(raw, hits);
  return { answer: text || NO_SOURCE_ANSWER, citations, tools, model, grounded: citations.length > 0 };
}

/** The live official-web search: results become tagged passages, exactly like library passages, but marked live. */
export async function runLiveSearch(args: Record<string, unknown>, ctx: AgentContext, hits: Map<string, Hit>) {
  const query = String(args.query ?? "");
  const found = await searchOfficialWeb(query, ctx.live ?? {});
  const passages = found.results.map((r) => {
    const id = `live:${r.url}`;
    const existing = [...hits.entries()].find(([, v]) => v.id === id);
    const tag = existing ? existing[0] : `S${hits.size + 1}`;
    hits.set(tag, { id, url: r.url, title: `Live search: ${r.title} (${r.domain})`, text: r.text, score: 0 });
    return { tag, source: `${r.domain} (live search result)`, text: r.text };
  });
  return { result: passages.length
      ? { passages, note: "Live search results from official sites. They are short excerpts, not full pages." }
      : { passages: [], note: "NO OFFICIAL PAGE FOUND BY LIVE SEARCH" },
    summary: passages.length ? `${passages.length} live result(s) via ${found.via} for “${query}”` : `no live result for “${query}”${found.note ? ` (${found.note})` : ""}` };
}

/** Runs one tool call and records it (shared by both providers). */
async function callTool(name: string, args: Record<string, unknown>, ctx: AgentContext, st: Finisher) {
  const out = name === "search_official_web" ? await runLiveSearch(args, ctx, st.hits) : runTool(name, args, ctx, st.hits);
  if (name === "search_policy" || name === "search_official_web") {
    st.policySearched = true;
    if ((out.result as { passages: unknown[] }).passages.length) st.policyFound = true;
  }
  st.tools.push({ name, args, summary: out.summary });
  return out.result;
}

export async function askAgent(question: string, ctx: AgentContext, opts: { apiKey: string; model?: string; fetchImpl?: typeof fetch; timeoutMs?: number; history?: PastTurn[] }): Promise<AgentResult> {
  const model = opts.model ?? "gemini-2.5-flash";
  const timeoutMs = opts.timeoutMs ?? 15_000;
  // Gemini 2.5 models "think" by default, which adds seconds per tool step; this task is
  // retrieval plus short synthesis, so thinking is switched off where the model allows it.
  const thinking = /^gemini-2\.5-flash/.test(model) ? { thinkingConfig: { thinkingBudget: 0 } } : {};
  const f = opts.fetchImpl ?? fetch;
  const contents: Content[] = [{ role: "user", parts: [{ text: userText(question, opts.history, ctx.profile?.visaStatus) }] }];
  const st: Finisher = { tools: [], hits: new Map<string, Hit>(), policySearched: false, policyFound: false, model };

  for (let step = 0; step < 5; step++) {
    const res = await f(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": opts.apiKey },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents, tools: TOOLS,
        generationConfig: { temperature: 0.1, maxOutputTokens: 700, ...thinking } }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = (await res.json()) as { candidates?: Array<{ content?: Content }> };
    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const calls = parts.filter((p) => p.functionCall);
    if (!calls.length) {
      const raw = parts.map((p) => p.text ?? "").join("").trim();
      const note = reviseNote(raw, st, ctx.profile?.visaStatus);
      if (note) {
        contents.push({ role: "model", parts: [{ text: raw }] }, { role: "user", parts: [{ text: note }] });
        continue;
      }
      return finish(raw, st);
    }
    contents.push({ role: "model", parts });
    const responses: Part[] = [];
    for (const c of calls) {
      const { name, args } = c.functionCall!;
      responses.push({ functionResponse: { name, response: await callTool(name, args ?? {}, ctx, st) } });
    }
    contents.push({ role: "user", parts: responses });
  }
  return { answer: NO_SOURCE_ANSWER, citations: [], tools: st.tools, model, grounded: false };
}

/** Gemini's schema types are upper case ("OBJECT"); OpenAI-style JSON Schema wants lower case. */
function toJsonSchema(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(toJsonSchema);
  if (x && typeof x === "object") {
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === "type" && typeof v === "string" ? v.toLowerCase() : toJsonSchema(v)]));
  }
  return x;
}
const OPENAI_TOOLS = TOOLS[0].functionDeclarations.map((d) => ({
  type: "function" as const,
  function: { name: d.name, description: d.description, parameters: toJsonSchema(d.parameters) },
}));

type ChatMsg = { role: "system" | "user" | "assistant" | "tool"; content: string | null; tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>; tool_call_id?: string };

/**
 * The same agent over any OpenAI-compatible chat API (used with Groq). Same system prompt, same
 * five tools, same citation guard; only the wire format differs from Gemini's.
 */
export async function askAgentOpenAI(question: string, ctx: AgentContext,
  opts: { apiKey: string; model: string; baseUrl: string; label?: string; fetchImpl?: typeof fetch; timeoutMs?: number; history?: PastTurn[] }): Promise<AgentResult> {
  const f = opts.fetchImpl ?? fetch;
  const model = opts.model;
  const messages: ChatMsg[] = [{ role: "system", content: SYSTEM }, { role: "user", content: userText(question, opts.history, ctx.profile?.visaStatus) }];
  const st: Finisher = { tools: [], hits: new Map<string, Hit>(), policySearched: false, policyFound: false, model };
  const label = opts.label ?? "LLM";

  for (let step = 0; step < 5; step++) {
    const res = await f(`${opts.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${opts.apiKey}` },
      body: JSON.stringify({ model, messages, tools: OPENAI_TOOLS, tool_choice: "auto", temperature: 0.1, max_tokens: 700 }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
    });
    if (!res.ok) throw new Error(`${label} ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = (await res.json()) as { choices?: Array<{ message?: ChatMsg }> };
    const msg = data.choices?.[0]?.message;
    const calls = msg?.tool_calls ?? [];
    if (!calls.length) {
      const raw = (msg?.content ?? "").trim();
      const note = reviseNote(raw, st, ctx.profile?.visaStatus);
      if (note) {
        messages.push({ role: "assistant", content: raw }, { role: "user", content: note });
        continue;
      }
      return finish(raw, st);
    }
    messages.push({ role: "assistant", content: msg?.content ?? null, tool_calls: calls });
    for (const c of calls) {
      let args: Record<string, unknown> = {};
      try { args = c.function.arguments ? JSON.parse(c.function.arguments) : {}; } catch { args = {}; }
      const result = await callTool(c.function.name, args, ctx, st);
      messages.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(result) });
    }
  }
  return { answer: NO_SOURCE_ANSWER, citations: [], tools: st.tools, model, grounded: false };
}
