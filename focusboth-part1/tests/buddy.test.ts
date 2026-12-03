import { describe, expect, it } from "vitest";
import { CRISIS_REPLY, askBuddy, buddyActions, buddyFacts, buddySystem, isCrisis, tidyReply } from "../lib/buddy";
import { checkIn, defaultLife, logHours } from "../lib/life";
import type { Job, VisaProfile } from "../lib/types";

const DAY = "2026-12-02";
const profile: VisaProfile = { studentName: "Jessica Paul", visaStatus: "F-1 OPT", programEndDate: "2026-12-12", eadStartDate: "2027-01-11", eadEndDate: "2028-01-11", unemploymentDaysUsed: 0, nextReportingDate: "" };
const jobs = [{ id: "1", company: "Stripe", role: "Data Scientist", status: "Interview", appliedDate: "2026-12-01" }] as unknown as Job[];
const life = { ...defaultLife(DAY), interests: ["Painting", "Running"], city: "San Jose, CA" };
const ctx = { profile, jobs, life, day: DAY };
const okGroq = (content: string) => (async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 })) as unknown as typeof fetch;

describe("crisis messages never reach a model", () => {
  it.each(["i want to kill myself", "Sometimes I think about suicide", "I don't want to be here anymore", "thinking of hurting myself", "everyone is better off without me"])("catches %s", (text) => {
    expect(isCrisis(text)).toBe(true);
  });
  it.each(["this job search is killing me", "I am so stressed and tired", "I bombed the interview", "I cut my hours this week"])("does not flag %s", (text) => {
    expect(isCrisis(text)).toBe(false);
  });
  it("answers with the fixed 988 text and makes no network call", async () => {
    let called = 0;
    const fetchImpl = (async () => { called += 1; return new Response("{}"); }) as unknown as typeof fetch;
    const out = await askBuddy("I want to end my life", [], ctx, { groqKey: "k", geminiKey: "k", fetchImpl });
    expect(out).toMatchObject({ reply: CRISIS_REPLY, crisis: true, actions: [] });
    expect(out.reply).toMatch(/988/);
    expect(called).toBe(0);
  });
});

describe("what the buddy is told", () => {
  it("gives the student's own numbers", () => {
    const facts = buddyFacts(profile, jobs, checkIn(logHours(life, "walk", 1), DAY, 3), DAY).join("\n");
    expect(facts).toMatch(/First name: Jessica/);
    expect(facts).toMatch(/Work permit \(EAD\) starts in 40 days/);
    expect(facts).toMatch(/Applications sent this week: 1/);
    expect(facts).toMatch(/including Stripe \(interview stage\)/);
    expect(facts).toMatch(/Interests: Painting, Running\. City: San Jose, CA/);
    expect(facts).toMatch(/Today's check-in: stressed/);
  });
  it("puts the facts and the safety rules in the prompt", () => {
    const prompt = buddySystem(["Applications sent this week: 1"], buddyActions(life, DAY));
    expect(prompt).toMatch(/Applications sent this week: 1/);
    expect(prompt).toMatch(/not a therapist/);
    expect(prompt).toMatch(/988/);
    expect(prompt).toMatch(/Never invent/);
  });
});

describe("next steps come from rules", () => {
  it("offers a rest goal, an interest and the check-in", () => {
    const actions = buddyActions(life, DAY);
    expect(actions[0]).toMatchObject({ kind: "log", goalId: "walk" });
    expect(actions[1].kind).toBe("events");
    expect(["Painting", "Running"]).toContain((actions[1] as { hobby: string }).hobby);
    expect(actions[2].kind).toBe("checkin");
  });
  it("drops the check-in once it is done", () => {
    expect(buddyActions(checkIn(life, DAY, 2), DAY).some((a) => a.kind === "checkin")).toBe(false);
  });
});

describe("replies", () => {
  it("strips markdown and keeps replies short", () => {
    expect(tidyReply("**Hey** Jessica,\n\nthat sounds _hard_.")).toBe("Hey Jessica, that sounds hard.");
    expect(tidyReply(`${"A kind sentence. ".repeat(80)}`).length).toBeLessThanOrEqual(700);
    expect(tidyReply("That stings, and it is okay to be sad. One no is about one opening, it totally makes")).toBe("That stings, and it is okay to be sad.");
    expect(tidyReply("it totally makes")).toBe("");
  });
  it("returns the model's reply with the rule-based actions", async () => {
    const out = await askBuddy("I'm stressed", [], ctx, { groqKey: "k", fetchImpl: okGroq("That sounds heavy, Jessica.") });
    expect(out).toMatchObject({ reply: "That sounds heavy, Jessica.", crisis: false, model: "groq:openai/gpt-oss-120b" });
    expect(out.actions).toHaveLength(3);
  });
  it("falls back to the next model when one fails", async () => {
    let n = 0;
    const fetchImpl = (async () => { n += 1; return n === 1 ? new Response("busy", { status: 429 }) : new Response(JSON.stringify({ choices: [{ message: { content: "I'm here." } }] }), { status: 200 }); }) as unknown as typeof fetch;
    const out = await askBuddy("hi", [], ctx, { groqKey: "k", fetchImpl });
    expect(out.model).toBe("groq:llama-3.3-70b-versatile");
  });
});
