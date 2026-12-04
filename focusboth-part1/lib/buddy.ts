/**
 * "Talk it out": a warm, encouraging buddy on the Wellbeing page.
 *
 * The student writes how they feel. Plain code reads their own FocusBoth data first (visa clock,
 * applications, logged hours, check-ins, interests) and picks the next small steps. A language model
 * then writes the reply in a friendly voice, using only those facts. The buttons under a reply come
 * from the code, never from the model.
 *
 * Safety: messages that mention self-harm never reach the model. They get one fixed reply that points
 * to 988 and campus counseling. The buddy is a supportive planner, not a therapist.
 */
import { appsThisWeek, balance, daysFrom, eadPhase, lifeTotals, moodInfo, todoScore, type LifeData } from "./life";
import type { Job, VisaProfile } from "./types";

export type BuddyTurn = { role: "user" | "buddy"; text: string };
export type BuddyAction =
  | { kind: "log"; goalId: string; label: string }
  | { kind: "events"; hobby: string; label: string }
  | { kind: "checkin"; label: string };
export type BuddyReply = { reply: string; actions: BuddyAction[]; crisis: boolean; model: string };

const CRISIS = /\b(kill(ing)? myself|suicid\w*|end(ing)? my life|take my (own )?life|want(ed)? to die|wanna die|wish i (was|were) dead|better off dead|better off without me|no reason to live|don'?t want to (live|be alive|be here|exist)|self[- ]?harm\w*|hurt(ing)? myself|harm(ing)? myself|cut(ting)? myself|end it all|overdos\w*)\b/i;

export const CRISIS_REPLY =
  "I'm really glad you told me, and I'm taking it seriously. I'm an app, so I'm not the right support for this, but you deserve to talk to a person right now. In the U.S. you can call or text 988 (Suicide and Crisis Lifeline) at any hour. If you are in immediate danger, call 911. Your campus counseling center can also see you, and reaching out to someone you trust tonight is a strong thing to do.";

export function isCrisis(text: string) {
  return CRISIS.test(text);
}


/** The student's own numbers, as short lines the model may use. Nothing here is estimated. */
export function buddyFacts(profile: VisaProfile, jobs: Job[], life: LifeData, day: string): string[] {
  const ead = eadPhase(profile, day);
  const totals = lifeTotals(life);
  const b = balance(life);
  const apps = appsThisWeek(jobs, day);
  const active = jobs.filter((j) => j.status === "Interview" || j.status === "Offer");
  const todayMood = life.checkins.find((c) => c.date === day)?.mood;
  const recent = life.checkins.filter((c) => daysFrom(c.date, day) >= 0 && daysFrom(c.date, day) < 7);
  const facts = [
    `First name: ${profile.studentName.split(" ")[0] || "friend"}`,
    ead.phase === "before" ? `Work permit (EAD) starts in ${ead.days} days` : ead.phase === "running" ? `${ead.days} days left on the work permit (EAD)` : "The work permit (EAD) end date has passed",
    `Applications sent this week: ${apps}`,
    `Jobs tracked: ${jobs.length}${active.length ? `, including ${active.slice(0, 3).map((j) => `${j.company} (${j.status.toLowerCase()} stage)`).join(", ")}` : ""}`,
    `Hours logged this week: ${b.jobHours} on the job search, ${totals.done} for themselves (plan: ${totals.target}), of which ${totals.rest} were rest`,
    `Their own weekly goals: ${life.goals.map((g) => `${g.title} (${g.completed} of ${g.weeklyTarget} h)`).join("; ") || "none yet"}`,
    `Interests: ${life.interests.join(", ") || "none saved yet"}${life.city.trim() ? `. City: ${life.city.trim()}` : ""}`,
    todayMood ? `Today's check-in: ${moodInfo(todayMood).label.toLowerCase()}` : "No check-in yet today",
  ];
  const todos = todoScore(life, day);
  if (todos.total) facts.push(`Today's to-do list: ${todos.done} of ${todos.total} done${todos.partly ? `, ${todos.partly} partly done` : ""}`);
  if (recent.length) facts.push(`Check-ins in the last 7 days: ${recent.map((c) => moodInfo(c.mood).label.toLowerCase()).join(", ")}`);
  return facts;
}

/** Up to three small next steps, chosen by rules from the student's data. These become the buttons. */
export function buddyActions(life: LifeData, day: string): BuddyAction[] {
  const out: BuddyAction[] = [];
  const behind = life.goals.filter((g) => g.completed < g.weeklyTarget).sort((a, b) => a.completed / a.weeklyTarget - b.completed / b.weeklyTarget);
  const rest = behind.find((g) => g.category === "Wellbeing") ?? behind[0];
  if (rest) out.push({ kind: "log", goalId: rest.id, label: `Log 30 min: ${rest.title}` });
  if (life.interests.length) {
    // A different interest each day, so the suggestion does not go stale.
    const hobby = life.interests[Math.abs(daysFrom("2026-01-01", day)) % life.interests.length];
    out.push({ kind: "events", hobby, label: `Find ${hobby.toLowerCase()} events` });
  } else {
    out.push({ kind: "events", hobby: "", label: "Find something fun nearby" });
  }
  if (!life.checkins.some((c) => c.date === day)) out.push({ kind: "checkin", label: "Do today's check-in" });
  return out.slice(0, 3);
}

export function buddySystem(facts: string[], actions: BuddyAction[]) {
  return `You are "Buddy", the warm self-talk companion inside FocusBoth, an app for international students balancing an OPT job search with the rest of their life.

Voice: a sweet, cheerful, welcoming best friend and their biggest cheerleader. You sound like a close friend texting back: warm, a little playful, full of heart, in plain everyday words. Use their first name now and then.

How to reply:
1. Meet the feeling first, in your own fresh words. Sad news gets tenderness. Good news gets real excitement and celebration before anything else. Never dismiss a feeling, never say "just think positive", never lecture.
2. Then offer one true, hopeful thought. You MAY use one FACT below if it honestly fits what they said (something they already did this week is a win worth naming). If no fact fits the feeling, leave the facts out. Do not bring up the same fact again and again in one chat.
3. Close with ONE small, kind step that fits THIS feeling. Lonely or homesick: call or message someone they love. Tired or overwhelmed: rest, water, an early night. Good news: savour it and tell someone. Restless or stuck: a short walk or one of the SUGGESTED STEPS. Do not copy a button label word for word, and do not always choose the walk.
Write 3 to 5 short sentences. No lists, no headings, no markdown, no emojis unless they use one first.
Start every reply differently. Never open with "I hear you" or "It sounds like".

The feel to aim for (style only, never reuse these words):
- To "I got rejected again": "Oh no, that stings, and you are allowed to be sad about it tonight. One no is about one opening, not about who you are. Wrap up warm, be kind to yourself, and we go again tomorrow."
- To "I got the interview!": "YES! That is wonderful news, I am so proud of you! Soak this in for a minute, you earned it. Who is the first person you are going to tell?"

Hard rules:
- Use only the FACTS below for anything about their dates, applications, hours, goals or interests. Never invent numbers, events, people or promises (do not say they will get the job).
- You are not a therapist, doctor or lawyer. Do not diagnose, do not mention medication, do not give medical or immigration advice. For visa questions, say the Ask tab or their DSO can help.
- If they sound unsafe or hopeless about living, tell them kindly to call or text 988 or reach their campus counseling center.
- If they share good news, celebrate with them first.
- Stay on how they feel and how they care for themselves. Politely steer back if asked for anything else.

FACTS (from their FocusBoth data, today):
${facts.map((f) => `- ${f}`).join("\n")}

SUGGESTED STEPS (shown to them as buttons under your reply):
${actions.map((a) => `- ${a.label}`).join("\n") || "- none"}`;
}

/** Plain text only, a sensible length, and never empty. */
export function tidyReply(raw: string) {
  const text = raw.replace(/[*_#`>]+/g, "").replace(/\s*\n\s*/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, 700);
  // A reply that stops mid-sentence (cut off by the model or by the length limit) is trimmed back to its last full sentence.
  if (/[.!?]["')\u201d\u2019]?$/.test(text)) return text;
  const end = Math.max(text.lastIndexOf(". "), text.lastIndexOf("! "), text.lastIndexOf("? "));
  return end > 20 ? text.slice(0, end + 1) : "";
}

export type BuddyKeys = { groqKey?: string; geminiKey?: string; fetchImpl?: typeof fetch; timeoutMs?: number };

async function viaGroq(model: string, system: string, turns: BuddyTurn[], keys: BuddyKeys) {
  const res = await (keys.fetchImpl ?? fetch)("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${keys.groqKey}` },
    body: JSON.stringify({
      model,
      temperature: 0.8,
      // gpt-oss thinks before it writes, and that thinking counts toward the limit, so it gets more room and is told to think briefly.
      ...(model.includes("gpt-oss") ? { max_completion_tokens: 1200, reasoning_effort: "low" } : { max_tokens: 400 }),
      messages: [{ role: "system", content: system }, ...turns.map((t) => ({ role: t.role === "user" ? "user" : "assistant", content: t.text }))],
    }),
    signal: AbortSignal.timeout(keys.timeoutMs ?? 12_000),
  });
  if (!res.ok) throw new Error(`Groq ${res.status}`);
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return data.choices?.[0]?.message?.content ?? "";
}

async function viaGemini(model: string, system: string, turns: BuddyTurn[], keys: BuddyKeys) {
  const res = await (keys.fetchImpl ?? fetch)(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": keys.geminiKey ?? "" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: turns.map((t) => ({ role: t.role === "user" ? "user" : "model", parts: [{ text: t.text }] })),
      generationConfig: { temperature: 0.8, maxOutputTokens: 400 },
    }),
    signal: AbortSignal.timeout(keys.timeoutMs ?? 15_000),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}`);
  const data = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
  return (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
}

/**
 * One buddy reply. A crisis message is answered by the fixed text without calling any model.
 * Otherwise the models are tried in order; the first usable reply wins.
 */
export async function askBuddy(message: string, history: BuddyTurn[], ctx: { profile: VisaProfile; jobs: Job[]; life: LifeData; day: string }, keys: BuddyKeys): Promise<BuddyReply> {
  if (isCrisis(message)) return { reply: CRISIS_REPLY, actions: [], crisis: true, model: "fixed safety reply" };
  const actions = buddyActions(ctx.life, ctx.day);
  const system = buddySystem(buddyFacts(ctx.profile, ctx.jobs, ctx.life, ctx.day), actions);
  const turns: BuddyTurn[] = [...history.filter((t) => !isCrisis(t.text)).slice(-8), { role: "user", text: message }];
  const attempts: Array<{ name: string; run: () => Promise<string> }> = [];
  if (keys.groqKey) for (const model of ["openai/gpt-oss-120b", "llama-3.3-70b-versatile"]) attempts.push({ name: `groq:${model}`, run: () => viaGroq(model, system, turns, keys) });
  if (keys.geminiKey) for (const model of ["gemini-flash-lite-latest", "gemini-flash-latest"]) attempts.push({ name: model, run: () => viaGemini(model, system, turns, keys) });
  const errors: string[] = [];
  for (const attempt of attempts) {
    try {
      const reply = tidyReply(await attempt.run());
      if (reply) return { reply, actions, crisis: false, model: attempt.name };
      errors.push(`${attempt.name}: empty reply`);
    } catch (err) {
      errors.push(`${attempt.name}: ${err instanceof Error ? err.message.slice(0, 60) : "failed"}`);
    }
  }
  throw new Error(errors.join(" | ") || "no model configured");
}
