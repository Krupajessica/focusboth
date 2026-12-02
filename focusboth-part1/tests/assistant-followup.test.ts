import { describe, expect, it } from "vitest";
import { askAgent, askAgentOpenAI, NO_SOURCE_ANSWER, stageLeaks, userText } from "../lib/agent";
import { demoData } from "../lib/demo-data";

const ctx = { profile: demoData.profile, jobs: demoData.jobs };
const QUERY = "unemployment days STEM OPT";

/** Fake OpenAI-style API: the first reply asks for search_policy, later replies are the given texts in order. */
function fakeChat(texts: string[], search = true) {
  const bodies: Array<{ messages: Array<{ role: string; content: string | null }> }> = [];
  let call = 0;
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    call += 1;
    const message = search && call === 1
      ? { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "search_policy", arguments: JSON.stringify({ query: QUERY }) } }] }
      : { role: "assistant", content: texts[Math.min(call - (search ? 2 : 1), texts.length - 1)] };
    return new Response(JSON.stringify({ choices: [{ message }] }), { status: 200 });
  }) as unknown as typeof fetch;
  return { fetchImpl, bodies };
}
const opts = { apiKey: "test", model: "test-model", baseUrl: "https://example.test" };

describe("follow-up questions", () => {
  it("sends a lone question unchanged", () => {
    expect(userText("How long is STEM OPT?")).toBe("How long is STEM OPT?");
    expect(userText("Can I volunteer?", [], "F-1 OPT")).toMatch(/^Student's current stage: regular post-completion OPT/);
    expect(userText("Can I volunteer?", [], "F-1 STEM OPT")).toMatch(/^Student's current stage: STEM OPT extension/);
  });
  it("puts up to three earlier turns in front of the new question", () => {
    const history = [1, 2, 3, 4].map((n) => ({ question: `q${n}`, answer: `a${n}` }));
    const text = userText("what can I do in this case", history);
    expect(text).toContain("Student: q2\nAssistant: a2");
    expect(text).not.toContain("q1");
    expect(text.endsWith("New question: what can I do in this case")).toBe(true);
  });
  it("includes the earlier turn in the request to the model", async () => {
    const { fetchImpl, bodies } = fakeChat(["You have 150 days [S1]. Confirm with your DSO."]);
    await askAgentOpenAI("what can I do in this case", ctx, { ...opts, fetchImpl, history: [{ question: "what if I get my EAD card late?", answer: "You may not start work before the EAD arrives." }] });
    expect(bodies[0].messages[1].content).toContain("what if I get my EAD card late?");
    expect(bodies[0].messages[1].content).toContain("New question: what can I do in this case");
  });
});

describe("citation retry", () => {
  it("asks once for citations when a policy answer has none, then accepts the cited rewrite", async () => {
    const { fetchImpl, bodies } = fakeChat(["You can be unemployed for 150 days. Confirm with your DSO.", "You can be unemployed for 150 days [S1]. Confirm with your DSO."]);
    const r = await askAgentOpenAI("unemployment?", ctx, { ...opts, fetchImpl });
    expect(bodies).toHaveLength(3);
    expect(bodies[2].messages.at(-1)?.content).toContain("cited no passage");
    expect(r.grounded).toBe(true);
    expect(r.citations.map((c) => c.tag)).toEqual(["S1"]);
  });
  it("falls back to the ask-your-DSO answer when the model then says NO_SOURCE", async () => {
    const { fetchImpl } = fakeChat(["You must wait for the card. Confirm with your DSO.", "NO_SOURCE"]);
    const r = await askAgentOpenAI("what if my EAD is late?", ctx, { ...opts, fetchImpl });
    expect(r.answer).toBe(NO_SOURCE_ANSWER);
  });
  it("recognises a citation wrapped in invisible zero-width characters", async () => {
    const { fetchImpl, bodies } = fakeChat(["You can be unemployed for 150 days [\u200bS1\u200b]. Confirm with your DSO."]);
    const r = await askAgentOpenAI("unemployment?", ctx, { ...opts, fetchImpl });
    expect(bodies).toHaveLength(2);
    expect(r.citations.map((c) => c.tag)).toEqual(["S1"]);
    expect(r.answer).toContain("[S1]");
  });
  it("retries only once", async () => {
    const { fetchImpl, bodies } = fakeChat(["Uncited one. Confirm with your DSO.", "Uncited two. Confirm with your DSO."]);
    const r = await askAgentOpenAI("unemployment?", ctx, { ...opts, fetchImpl });
    expect(bodies).toHaveLength(3);
    expect(r.grounded).toBe(false);
    expect(r.answer).toContain("Uncited two");
  });
  it("does not retry a reply that never searched the rules", async () => {
    const { fetchImpl, bodies } = fakeChat(["I can only help with OPT, STEM OPT and job-search questions."], false);
    await askAgentOpenAI("best pizza?", ctx, { ...opts, fetchImpl });
    expect(bodies).toHaveLength(1);
  });
  it("works the same way on the Gemini wire format", async () => {
    let call = 0;
    const fetchImpl = (async () => {
      call += 1;
      const parts = call === 1 ? [{ functionCall: { name: "search_policy", args: { query: QUERY } } }]
        : [{ text: call === 2 ? "150 days. Confirm with your DSO." : "150 days [S1]. Confirm with your DSO." }];
      return new Response(JSON.stringify({ candidates: [{ content: { role: "model", parts } }] }), { status: 200 });
    }) as typeof fetch;
    const r = await askAgent("unemployment?", ctx, { apiKey: "test", fetchImpl });
    expect(call).toBe(3);
    expect(r.grounded).toBe(true);
  });
});

describe("stage check for regular OPT answers", () => {
  it("flags a STEM-only requirement stated without naming STEM", () => {
    const leak = "Yes. You may start your own business [S2]. You must still be a bona\u2011fide employee and cannot sign the Form I-983 yourself [S1].";
    expect(stageLeaks(leak, "F-1 OPT")).toHaveLength(1);
  });
  it("accepts the same requirement when the sentence names the STEM extension", () => {
    const ok = "You may start your own business [S2]. On the STEM OPT extension you would need a bona fide employer-employee relationship [S1].";
    expect(stageLeaks(ok, "F-1 OPT")).toEqual([]);
  });
  it("does not run for STEM OPT students", () => {
    expect(stageLeaks("Your employer must use E-Verify [S1].", "F-1 STEM OPT")).toEqual([]);
  });
});
