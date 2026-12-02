"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useCompassStore } from "@/components/compass-store";
import { StagePicker, profileFor, stageLine, type StageChoice } from "@/components/stage-picker";
import type { AgentResult } from "@/lib/agent";
import { CAREER_PATHS, addDays, fmtDay, parseDay } from "@/lib/paths-catalog";

type Turn = { question: string; result?: AgentResult; error?: string; basis?: string; usedTicks?: boolean };

export default function PathsPage() {
  const { data, setPathCheck } = useCompassStore();
  const profile = data.profile;
  const [pathId, setPathId] = useState(CAREER_PATHS[0].id);
  const [chats, setChats] = useState<Record<string, Turn[]>>({});
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<StageChoice>("saved");
  // "Today" is read once in the browser, after loading, so the server and the browser never disagree about the date.
  const [today, setToday] = useState<Date | null>(null);
  useEffect(() => {
    queueMicrotask(() => setToday(new Date()));
  }, []);

  const path = CAREER_PATHS.find((item) => item.id === pathId) ?? CAREER_PATHS[0];
  const ticks = data.pathChecks ?? {};
  const marked = ticks[path.id] ?? [];
  const markedCount = path.check.items.filter((_, index) => marked[index]).length;
  const turns = chats[path.id] ?? [];
  const stem = profile.visaStatus === "F-1 STEM OPT";

  /** The student's own dates, in order, placed along one line. */
  const timeline = useMemo(() => {
    if (!today) return null;
    const limit = stem ? 150 : 90;
    const year = today.getMonth() >= 3 ? today.getFullYear() + 1 : today.getFullYear();
    const points = [
      { label: "Graduate", note: "Program end date", date: parseDay(profile.programEndDate), tone: "" },
      { label: "OPT starts", note: "EAD start date", date: parseDay(profile.eadStartDate), tone: "" },
      { label: `${limit} unemployed days`, note: "would run out if you had no job from the start", date: addDays(profile.eadStartDate, limit - profile.unemploymentDaysUsed), tone: "warn" },
      { label: "H-1B registration", note: "typically early March; an employer registers", date: new Date(year, 2, 1), tone: "" },
      { label: "OPT ends", note: "EAD end date", date: parseDay(profile.eadEndDate), tone: "" },
      { label: "Grace period ends", note: "60 days after OPT ends", date: addDays(profile.eadEndDate, 60), tone: "warn" },
    ].filter((point) => !Number.isNaN(point.date.getTime())).sort((a, b) => a.date.getTime() - b.date.getTime());
    const all = [...points.map((point) => point.date.getTime()), today.getTime()];
    const start = Math.min(...all), span = Math.max(1, Math.max(...all) - start);
    const at = (d: Date) => Math.max(0, Math.min(100, ((d.getTime() - start) / span) * 100));
    return { points: points.map((point, index) => ({ ...point, n: index + 1, pct: at(point.date) })), todayPct: at(today) };
  }, [profile, stem, today]);

  function toggle(index: number) {
    const next = path.check.items.map((_, i) => Boolean(marked[i]));
    next[index] = !next[index];
    setPathCheck(path.id, next);
  }

  /** `detail` is an extra instruction for the assistant that is sent but not shown in the chat. */
  async function ask(text: string, detail = "") {
    const q = text.trim();
    if (!q || busy) return;
    const id = path.id;
    const before = chats[id] ?? [];
    setBusy(true);
    setQuestion("");
    setChats((all) => ({ ...all, [id]: [...before, { question: q }] }));
    const history = before.filter((turn) => turn.result).slice(-3).map((turn) => ({ question: turn.question, answer: turn.result!.answer }));
    let turn: Turn = { question: q, error: "Network error. Try again." };
    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: `About the path "${path.name}". ${selfCheckNote} Question: ${q.slice(0, 200)}${detail}`, profile: profileFor(profile, stage), jobs: data.jobs, history }),
      });
      const payload = await response.json();
      turn = response.ok ? { question: q, basis: stageLine(profile, stage), usedTicks: selfCheckNote !== "", result: payload as AgentResult } : { question: q, error: payload.error ?? "Request failed" };
    } catch {
      // keeps the network-error turn
    }
    setChats((all) => ({ ...all, [id]: [...before, turn] }));
    setBusy(false);
  }

  function renderAnswer(result: AgentResult) {
    const order = new Map(result.citations.map((c, i) => [c.tag, i + 1]));
    return result.answer.split(/(\*\*[^*]+\*\*|\[S\d+\])/g).map((part, i) => {
      if (part.startsWith("**")) return <b key={i}>{part.slice(2, -2)}</b>;
      const tag = /^\[(S\d+)\]$/.exec(part)?.[1];
      if (tag) return order.has(tag) ? <sup className="cite" key={i}>{order.get(tag)}</sup> : null;
      return part;
    });
  }

  const check = path.check;
  const total = check.items.length;
  const missing = check.short.filter((_, index) => !marked[index]);
  const advisor = ["opt", "stem", "startup", "degree", "employers", "grace"].includes(path.id) ? "your DSO" : "an immigration attorney";
  /** What the ticks add up to, and the next step. Always the student's own answers, never a verdict. */
  const standing =
    check.kind === "count"
      ? markedCount >= (check.min ?? 0)
        ? `You marked ${markedCount} of ${total}, which reaches the official minimum of ${check.min}. That is not approval: USCIS weighs how strong all the evidence is together. Next step: collect the proof listed under each item you ticked and have ${advisor} review it.`
        : `You marked ${markedCount} of ${total}. The official minimum is ${check.min}, so by your own answers you would need ${(check.min ?? 0) - markedCount} more. The items you have not ticked show what each would take.`
      : markedCount === total
        ? `By your own answers all ${total} are true. Next step: gather the proof listed under each item and confirm with ${advisor}. This is still your self-check, not a decision.`
        : `By your own answers ${total - markedCount} of ${total} ${total - markedCount === 1 ? "is" : "are"} still needed: ${missing.join("; ")}. This route is not open until every one is true.`;
  /** A short summary of the self-check, sent with questions so the assistant can speak to what is missing. */
  const selfCheckNote = markedCount === 0
    ? ""
    : `${check.kind === "count"
        ? `This path needs at least ${check.min} of ${total} criteria, not all of them${markedCount >= (check.min ?? 0) ? "; the student's ticks reach that minimum" : `; the student needs ${(check.min ?? 0) - markedCount} more, of their choice`}.`
        : `This path needs all ${total} conditions.`} The student's own self-check (not verified): ticked ${markedCount} of ${total}${missing.length ? `; not ticked: ${missing.join("; ")}` : ""}.`.slice(0, 330);
  const tally = (id: string, n: number) => (ticks[id] ?? []).slice(0, n).filter(Boolean).length;

  return (
    <div className="content pathsx">
      <div className="eyebrow">Path navigator</div>
      <h1>Your options, on your dates.</h1>
      <p className="lead">The routes open to an F-1 graduate, with the dates worked out from what you entered in Visa Clock. Pick a path to see what it needs, what can go wrong, and where you stand.</p>

      <section className="card px-timeline" aria-label="Your timeline">
        <h2>Your timeline</h2>
        <div className="px-line">
          {timeline && <span className="px-today" style={{ left: `${timeline.todayPct}%` }}>Today</span>}
          {timeline?.points.map((point) => (
            <i key={point.label} className={`px-dot ${point.tone}`} style={{ left: `${point.pct}%` }}>{point.n}</i>
          ))}
        </div>
        <ol className="px-legend">
          {timeline?.points.map((point) => (
            <li key={point.label} className={point.tone}>
              <i>{point.n}</i>
              <span><b>{point.label}</b>{fmtDay(point.date)}<small>{point.note}</small></span>
            </li>
          ))}
        </ol>
      </section>

      <div className="filter-row px-paths" role="tablist" aria-label="Paths">
        {CAREER_PATHS.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={item.id === path.id} className={`filter ${item.id === path.id ? "active" : ""}`} onClick={() => setPathId(item.id)}>
            {item.name}<small>{item.tag}</small>
            {tally(item.id, item.check.items.length) > 0 && <em className="px-tally">{tally(item.id, item.check.items.length)} of {item.check.items.length}</em>}
          </button>
        ))}
      </div>

      <div className="px-detail">
        <section className="card px-main">
          <h2>{path.name}</h2>
          <p className="px-sum">{path.summary}</p>
          <div className="px-cols">
            <div><h3>What you need</h3><ul className="px-list">{path.needs.map((item) => <li key={item}>{item}</li>)}</ul></div>
            <div><h3>What can go wrong</h3><ul className="px-list risk">{path.risks.map((item) => <li key={item}>{item}</li>)}</ul></div>
          </div>
          <div className="px-facts">
            {today && path.facts(profile, today).map((fact) => <div key={fact.label}><b>{fact.value}</b><span>{fact.label}</span></div>)}
          </div>

          <div className="px-check">
            <h3>Check where I stand</h3>
            <p className="notice">A quick way to see how close this route is for you. {check.intro} Your ticks are saved with your account and show on the path buttons above.</p>
            {check.items.map((item, index) => (
              <label key={item} className={`px-tick ${marked[index] ? "on" : ""}`}>
                <input type="checkbox" checked={Boolean(marked[index])} onChange={() => toggle(index)} />
                <span>{item}<small>What would show it: {check.proof[index]}</small></span>
              </label>
            ))}
            <p className="px-standing" aria-live="polite">{standing}</p>
            <p className="notice">This is your own self-check against the official criteria. It is not a decision on eligibility; take it to your DSO or an immigration attorney.</p>
          </div>

          <div className="px-src">
            <h3>Official sources</h3>
            {path.sources.map((source) => <a key={source.url} href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a>)}
          </div>
        </section>

        <section className="card px-ask">
          <h2>Ask about this path</h2>
          <p className="notice">Answers come only from official sources and cite them. The assistant knows you are looking at “{path.name}”{markedCount > 0 ? " and which self-check items you have not ticked" : ""}.</p>
          <div className="px-chat">
            {turns.map((turn, index) => (
              <div key={`${turn.question}-${index}`} className="px-turn">
                <div className="bubble-q">{turn.question}</div>
                {!turn.result && !turn.error && <p className="askstatus thinking"><span>Searching official sources…</span></p>}
                {turn.error && <div className="alert"><strong>Unavailable</strong><span>{turn.error}</span></div>}
                {turn.result && (
                  <article className="bubble-a">
                    <p className="answer">{renderAnswer(turn.result)}</p>
                    {turn.result.citations.length > 0 && (
                      <div className="srclist">
                        {turn.result.citations.map((c, k) => (
                          <a key={c.tag} href={c.url} target="_blank" rel="noopener noreferrer"><sup className="cite">{k + 1}</sup><span>{c.title}</span></a>
                        ))}
                      </div>
                    )}
                    {turn.basis && <p className="notice">{turn.basis}</p>}
                    {turn.usedTicks && <p className="notice">This answer used your own self-check ticks. They are not verified, so “meet” here only means “ticked”.</p>}
                    {!turn.result.grounded && <p className="notice">No official passage is cited in this reply. Treat it as unverified.</p>}
                  </article>
                )}
              </div>
            ))}
          </div>
          <div className="filter-row px-sug">
            {markedCount > 0 && missing.length > 0 && <button type="button" className="filter" disabled={busy} onClick={() => void ask("What would it take to meet the items I have not ticked?", " Start with how many more are needed, then say for each unticked item what evidence would meet it.")}>What would it take to meet the ones I am missing?</button>}
            {path.asks.map((item) => <button key={item} type="button" className="filter" disabled={busy} onClick={() => void ask(item)}>{item}</button>)}
          </div>
          <StagePicker profile={profile} value={stage} onChange={setStage} />
          <form className="searchbar" onSubmit={(event: FormEvent) => { event.preventDefault(); void ask(question); }}>
            <input aria-label={`Ask about ${path.name}`} placeholder={`Ask about ${path.name.toLowerCase()}…`} value={question} maxLength={500} onChange={(event) => setQuestion(event.target.value)} />
            <button className="btn primary" type="submit" disabled={busy || !question.trim()}>{busy ? "Thinking…" : "Ask"}</button>
          </form>
        </section>
      </div>

      <p className="notice px-foot">FocusBoth explains options and rules. It does not recommend a path, predict an outcome or decide eligibility. Confirm anything about your own case with your DSO or an immigration attorney.</p>
    </div>
  );
}
