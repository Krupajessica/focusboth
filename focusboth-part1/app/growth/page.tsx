"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useCompassStore, useLife } from "@/components/compass-store";
import { Buddy } from "@/components/buddy";
import { BalanceMeter, CheckInRow, StressList } from "@/components/life-ui";
import { MOODS, checkIn, lifeTotals, logHours, logJobHours, personalInsight, stressPoints, weekPattern, wins, type LifeCategory, type LifeData } from "@/lib/life";

const tone = (c: LifeCategory) => (c === "Hobby" ? "#8ee6c8" : c === "Learning" ? "#a98bff" : "#f2d58a");

export default function GrowthPage() {
  const { data } = useCompassStore();
  const { day, life, updateLife } = useLife();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<LifeCategory>("Hobby");
  const [target, setTarget] = useState(2);
  const [interest, setInterest] = useState("");

  if (!life || !day) return <div className="content"><p className="notice">Loading your week.</p></div>;

  const { profile, jobs } = data;
  const totals = lifeTotals(life);
  const open = Math.max(0, Math.round((totals.target - totals.done) * 10) / 10);
  const insight = personalInsight(profile, jobs, life, day);
  const pattern = weekPattern(life, jobs, day);
  const done = wins(life, jobs, day);
  const save = (next: LifeData) => updateLife(next);

  function addGoal(event: FormEvent) {
    event.preventDefault();
    if (!title.trim() || !life) return;
    save({ ...life, goals: [...life.goals, { id: crypto.randomUUID(), title: title.trim(), category, weeklyTarget: Math.max(0.5, target), completed: 0 }] });
    setTitle("");
  }

  function addInterest(event: FormEvent) {
    event.preventDefault();
    const value = interest.trim();
    if (!value || !life) return;
    if (!life.interests.some((i) => i.toLowerCase() === value.toLowerCase())) save({ ...life, interests: [...life.interests, value].slice(0, 8) });
    setInterest("");
  }

  return (
    <div className="content">
      <section className="weekhero">
        <div className="weektop">
          <div>
            <h1>This week, outside the job search</h1>
            <div className="weeknum">{totals.done} <span>of {totals.target} hours</span></div>
          </div>
          <p>{insight.facts} {insight.suggestion}</p>
        </div>
        <div className="weekbar" role="img" aria-label={`${totals.percent}% of the weekly plan done`}><i style={{ width: `${Math.min(100, totals.percent)}%` }} /></div>
        <div className="weekfoot"><span>{totals.percent}% of the weekly plan</span><span>{open} hours still open</span></div>
      </section>

      <Buddy />

      <div className="grid grid-2" style={{ marginBottom: 20 }}>
        <section className="card">
          <div className="card-head"><h2>Balance</h2><span className="notice">Hours you log, nothing estimated</span></div>
          <BalanceMeter life={life} onJobHours={(delta) => save(logJobHours(life, delta))} />
        </section>

        <section className="card">
          <div className="card-head"><h2>Daily check-in</h2><span className="notice">Ten seconds</span></div>
          <CheckInRow life={life} day={day} onPick={(mood) => save(checkIn(life, day, mood))} />
          <div className="pattern" role="img" aria-label="Your check-ins and applications over the last seven days">
            {pattern.map((p) => (
              <div key={p.date}>
                <i className={p.mood ? `m${p.mood}` : ""} title={p.mood ? MOODS[p.mood - 1].label : "No check-in"} />
                <span>{p.weekday}</span>
                <small>{p.apps ? `${p.apps} app${p.apps === 1 ? "" : "s"}` : " "}</small>
              </div>
            ))}
          </div>
          <p className="notice" style={{ margin: "10px 0 0" }}>Each dot is one day&apos;s check-in, with the applications you sent that day under it. Look for your own pattern.</p>
        </section>
      </div>

      <section className="weeklist">
        {life.goals.map((goal) => {
          const goalPercent = Math.round((goal.completed / goal.weeklyTarget) * 100);
          return (
            <article className="weekrow" key={goal.id}>
              <span className="weektag" style={{ color: tone(goal.category), background: `color-mix(in srgb, ${tone(goal.category)} 16%, transparent)` }}>{goal.category}</span>
              <strong>{goal.title}</strong>
              <div className="goalbar" aria-hidden="true"><i style={{ width: `${Math.min(100, goalPercent)}%`, background: tone(goal.category) }} /></div>
              <span className="hrs">{goal.completed} of {goal.weeklyTarget} h</span>
              <div className="actions">
                <button className="btn primary" onClick={() => save(logHours(life, goal.id, 0.5))}>+ 30 min</button>
                <button className="btn secondary" onClick={() => save(logHours(life, goal.id, -0.5))} disabled={goal.completed === 0}>Undo</button>
                <button className="btn danger" aria-label={`Remove ${goal.title}`} onClick={() => save({ ...life, goals: life.goals.filter((item) => item.id !== goal.id) })}>Remove</button>
              </div>
            </article>
          );
        })}
        {life.goals.length === 0 && <p className="notice" style={{ padding: "14px 0", margin: 0 }}>No goals yet. Add one below.</p>}
      </section>
      <p className="notice" style={{ marginBottom: 22 }}>
        {done.length ? `This week you did: ${done.join(", ")}. ` : ""}Hours reset every Monday. Your goals, check-ins and interests are saved with your plan, so they follow your account to any device.
      </p>

      <div className="grid grid-2" style={{ marginBottom: 20 }}>
        <form className="card" onSubmit={addGoal}>
          <div className="card-head"><h2>Add a weekly goal</h2><span className="notice">Hobbies count too</span></div>
          <div className="form-grid">
            <div className="field span-2">
              <label htmlFor="goalTitle">Goal</label>
              <input id="goalTitle" className="input" placeholder="Photography walk, call home, AWS course…" value={title} onChange={(event) => setTitle(event.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="goalCategory">Category</label>
              <select id="goalCategory" className="input" value={category} onChange={(event) => setCategory(event.target.value as LifeCategory)}>
                <option>Hobby</option>
                <option>Learning</option>
                <option>Wellbeing</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="goalTarget">Weekly target (hours)</label>
              <input id="goalTarget" type="number" min="0.5" max="40" step="0.5" className="input" value={target} onChange={(event) => setTarget(Number(event.target.value))} />
            </div>
          </div>
          <button className="btn primary" style={{ marginTop: 14 }} type="submit">Add goal</button>
        </form>

        <section className="card">
          <div className="card-head"><h2>Your interests</h2><Link href="/discover" className="btn secondary">Find events</Link></div>
          <div className="chips" style={{ marginTop: 0 }}>
            {life.interests.map((item) => (
              <button key={item} className="chip tappable" aria-label={`Remove ${item}`} onClick={() => save({ ...life, interests: life.interests.filter((i) => i !== item) })}>{item} ×</button>
            ))}
            {life.interests.length === 0 && <span className="notice">None yet. Add what you enjoy and Discover will search for it first.</span>}
          </div>
          <form className="form-grid" style={{ marginTop: 14 }} onSubmit={addInterest}>
            <div className="field">
              <label htmlFor="interest">Add an interest</label>
              <input id="interest" className="input" placeholder="Running, photography, cricket…" value={interest} onChange={(event) => setInterest(event.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="lifeCity">Your city</label>
              <input id="lifeCity" className="input" placeholder="San Francisco, CA" value={life.city} onChange={(event) => save({ ...life, city: event.target.value.slice(0, 60) })} />
            </div>
            <button className="btn primary" type="submit" style={{ justifySelf: "start" }}>Add interest</button>
          </form>
        </section>
      </div>

      <section className="card">
        <div className="card-head"><h2>Pressure points ahead</h2><Link href="/visa" className="btn secondary">Visa Clock</Link></div>
        <StressList points={stressPoints(profile, day)} limit={6} />
        <p className="notice" style={{ marginTop: 12 }}>
          Built from the dates on your Visa Clock, so you can plan lighter weeks around them. FocusBoth is a planning helper, not a mental-health service.
          If you are in crisis in the U.S., call or text 988. For visa questions, ask your DSO.
        </p>
      </section>
    </div>
  );
}
