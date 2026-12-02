"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { useCompassStore } from "@/components/compass-store";
import { StagePicker, profileFor, stageLine, type StageChoice } from "@/components/stage-picker";
import { Status } from "@/components/ui";
import type { AgentResult } from "@/lib/agent";

const EXAMPLES = [
  "How many days can I be unemployed on STEM OPT?",
  "Does Stripe sponsor H-1B visas?",
  "Which of my tracked jobs fail the visa rules, and why?",
  "What occupation is a 'Senior Analytics Engineer' and what does it pay on H-1B?",
  "How often do I have to report to my DSO on STEM OPT?",
];

const TOOL_LABELS: Record<string, string> = {
  search_policy: "Searched the official rules",
  lookup_employer: "Looked up employer filings",
  check_my_visa_clock: "Checked your dates and tracked jobs",
  classify_job_title: "Matched the job title to an occupation",
};

type Turn = { question: string; result?: AgentResult; error?: string; basis?: string };

export default function AskPage() {
  const { data } = useCompassStore();
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<StageChoice>("saved");
  const endRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (turns.length > 0) endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns]);

  async function ask(q: string) {
    const text = q.trim();
    if (!text || busy) return;
    setBusy(true);
    setQuestion("");
    // The last three answered turns go along, so a follow-up like "what can I do in this case" is understood.
    const history = turns
      .filter((turn) => turn.result)
      .slice(-3)
      .map((turn) => ({ question: turn.question, answer: turn.result!.answer }));
    setTurns((t) => [...t, { question: text }]);
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text, profile: profileFor(data.profile, stage), jobs: data.jobs, history }),
      });
      const payload = await res.json();
      setTurns((t) => [...t.slice(0, -1), { question: text, basis: stageLine(data.profile, stage), ...(res.ok ? { result: payload as AgentResult } : { error: payload.error ?? "Request failed" }) }]);
    } catch {
      setTurns((t) => [...t.slice(0, -1), { question: text, error: "Network error. Try again." }]);
    } finally {
      setBusy(false);
    }
  }

  /** Bold (**text**) and source tags ([S1]) rendered as real elements instead of raw symbols. */
  function renderAnswer(result: AgentResult) {
    const order = new Map(result.citations.map((c, i) => [c.tag, i + 1]));
    return result.answer.split(/(\*\*[^*]+\*\*|\[S\d+\])/g).map((part, i) => {
      if (part.startsWith("**")) return <b key={i}>{part.slice(2, -2)}</b>;
      const tag = /^\[(S\d+)\]$/.exec(part)?.[1];
      if (tag) return order.has(tag) ? <sup className="cite" key={i}>{order.get(tag)}</sup> : null;
      return part;
    });
  }

  return (
    <div className="content askchat">
      <section className="askhead">
        <div className="eyebrow">Ask FocusBoth</div>
        <h1>Answers with sources, not guesses.</h1>
        {turns.length === 0 && (
          <p className="lead">Answers OPT, STEM OPT, cap-gap and H-1B questions only from official USCIS, DHS and ICE pages and the federal regulations (8 CFR), and uses FocusBoth&apos;s own data and rules for your dates and employers.</p>
        )}
      </section>

      {turns.map((t, i) => (
        <section className="askturn" key={`${t.question}-${i}`}>
          <div className="bubble-q">{t.question}</div>
          {!t.result && !t.error && <p className="askstatus thinking"><span>Searching official sources and FocusBoth data…</span></p>}
          {t.error && <div className="alert bubble-err"><strong>Unavailable</strong><span>{t.error}</span></div>}
          {t.result && t.result.tools.length > 0 && (
            <p className="askstatus">
              {t.result.tools.map((tool, k) => <span key={k}>{TOOL_LABELS[tool.name] ?? tool.name}: {tool.summary}</span>)}
            </p>
          )}
          {t.result && (
            <article className="bubble-a">
              <p className="answer">{renderAnswer(t.result)}</p>
              {t.result.citations.length > 0 && (
                <div className="srclist srcgrid">
                  {t.result.citations.map((c, k) => (
                    <a key={c.tag} href={c.url} target="_blank" rel="noopener noreferrer"><sup className="cite">{k + 1}</sup><span>{c.title}</span></a>
                  ))}
                </div>
              )}
              <div className="askmeta">
                <Status tone={t.result.grounded ? "good" : "warn"}>{t.result.grounded ? "Cited official sources" : "No policy citation"}</Status>
                <span>
                  {t.result.grounded
                    ? "Every source tag was checked."
                    : t.result.tools.some((tool) => tool.name !== "search_policy")
                      ? "Used FocusBoth's own data or rules, not a policy passage."
                      : t.result.tools.length > 0
                        ? "The official rules were searched, but this reply quotes no passage. Treat it as unverified."
                        : "No sources were used for this reply."}{" "}
                  {t.basis} Model: {t.result.model}
                </span>
              </div>
            </article>
          )}
        </section>
      ))}

      <div className="filter-row askchips">
        {EXAMPLES.map((q) => (
          <button key={q} type="button" className="filter" disabled={busy} onClick={() => void ask(q)}>{q}</button>
        ))}
      </div>
      <StagePicker profile={data.profile} value={stage} onChange={setStage} />
      <form className="searchbar" onSubmit={(e: FormEvent) => { e.preventDefault(); void ask(question); }}>
        <input placeholder="Ask about OPT, STEM OPT, an employer, or your tracked jobs…"
          value={question} maxLength={600} onChange={(e) => setQuestion(e.target.value)} aria-label="Your question" />
        <button className="btn primary" type="submit" disabled={busy || !question.trim()}>{busy ? "Thinking…" : "Ask"}</button>
      </form>
      <p className="notice asknote" ref={endRef}>
        Not legal advice. FocusBoth never predicts visa outcomes; confirm anything about your own case with your DSO. In a crisis in the U.S., call or text 988.
      </p>
    </div>
  );
}
