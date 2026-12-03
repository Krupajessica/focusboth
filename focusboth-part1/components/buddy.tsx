"use client";

import Link from "next/link";
import { FormEvent, useEffect, useRef, useState } from "react";
import { useCompassStore, useLife } from "@/components/compass-store";
import { CheckInRow } from "@/components/life-ui";
import type { BuddyAction, BuddyReply, BuddyTurn } from "@/lib/buddy";
import { checkIn, logHours } from "@/lib/life";

type Shown = BuddyTurn & { actions?: BuddyAction[]; crisis?: boolean };
const STARTERS = ["I'm stressed about the job search", "I feel like I'm falling behind", "Something good happened today"];

/** "Talk it out": write how you feel, get a kind reply that knows your week. Nothing is saved. */
export function Buddy() {
  const { data } = useCompassStore();
  const { day, life, updateLife } = useLife();
  const [turns, setTurns] = useState<Shown[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [logged, setLogged] = useState<string[]>([]);
  const end = useRef<HTMLDivElement>(null);
  const name = data.profile.studentName.split(" ")[0] || "there";

  useEffect(() => {
    if (turns.length) end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [turns.length, busy]);

  if (!life || !day) return null;

  async function send(message: string) {
    const clean = message.trim().slice(0, 1000);
    if (!clean || busy || !life || !day) return;
    const history = turns.map(({ role, text: t }) => ({ role, text: t }));
    setTurns((current) => [...current, { role: "user", text: clean }]);
    setText("");
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/buddy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: clean, history, profile: data.profile, jobs: data.jobs, life, day }),
      });
      const payload = (await response.json().catch(() => ({}))) as Partial<BuddyReply> & { error?: string };
      if (!response.ok || !payload.reply) throw new Error(payload.error || "Buddy could not reply right now.");
      setTurns((current) => [...current, { role: "buddy", text: payload.reply as string, actions: payload.actions ?? [], crisis: Boolean(payload.crisis) }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Buddy could not reply right now.");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void send(text);
  }

  const last = turns.length - 1;

  return (
    <section className="card buddy" aria-label="Talk it out">
      <div className="card-head"><h2>Talk it out</h2><span className="notice">Not saved by FocusBoth</span></div>
      <div className="buddy-log" aria-live="polite">
        <div className="bubble bot">Hey {name}, I&apos;m here. How are you really doing today? Say it however it comes out.</div>
        {turns.map((turn, index) => (
          <div key={index} className="buddy-turn">
            <div className={`bubble ${turn.role === "user" ? "me" : "bot"}${turn.crisis ? " care" : ""}`}>{turn.text}</div>
            {turn.role === "buddy" && index === last && (turn.actions?.length ?? 0) > 0 && (
              <div className="buddy-actions">
                {turn.actions?.map((action) =>
                  action.kind === "log" ? (
                    <button key={action.label} className="btn secondary" disabled={logged.includes(action.goalId + index)}
                      onClick={() => { updateLife(logHours(life, action.goalId, 0.5)); setLogged((current) => [...current, action.goalId + index]); }}>
                      {logged.includes(action.goalId + index) ? "Logged. Nice one" : action.label}
                    </button>
                  ) : action.kind === "events" ? (
                    <Link key={action.label} className="btn secondary" href="/discover">{action.label}</Link>
                  ) : (
                    <CheckInRow key={action.label} life={life} day={day} onPick={(mood) => updateLife(checkIn(life, day, mood))} />
                  ),
                )}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="bubble bot typing" aria-label="Buddy is writing">…</div>}
        <div ref={end} />
      </div>
      {error && <p className="notice" role="alert" style={{ margin: "0 0 10px" }}>{error} Try again in a moment.</p>}
      {turns.length === 0 && (
        <div className="chips" style={{ margin: "0 0 12px" }}>
          {STARTERS.map((starter) => <button key={starter} className="chip tappable" onClick={() => void send(starter)}>{starter}</button>)}
        </div>
      )}
      <form className="buddy-form" onSubmit={submit}>
        <label htmlFor="buddyText" className="sr-only">Write how you feel</label>
        <textarea id="buddyText" className="input" rows={2} maxLength={1000} placeholder="Write how you feel…" value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(text); } }} />
        <button className="btn primary" type="submit" disabled={busy || !text.trim()}>{busy ? "Listening" : "Send"}</button>
      </form>
      <p className="notice" style={{ margin: "12px 0 0" }}>
        Buddy is an AI that reads your FocusBoth week to reply. Your message goes to the AI model to write the reply, and FocusBoth does not store it. It is a supportive planner, not a therapist.
        If you are in crisis in the U.S., call or text 988.
      </p>
    </section>
  );
}
