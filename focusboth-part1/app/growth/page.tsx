"use client";

import { FormEvent, useState } from "react";
import { useCompassStore, useLife } from "@/components/compass-store";
import { Buddy } from "@/components/buddy";
import { TodoCard } from "@/components/todo-card";
import { CheckInRow, Ring } from "@/components/life-ui";
import { checkIn, goalToToday, moodInfo, lifeTotals, logHours, personalInsight, todoScore, todosFor, weekPattern, wins, type LifeCategory, type LifeData } from "@/lib/life";

const tone = (c: LifeCategory) => (c === "Hobby" ? "#8ee6c8" : c === "Learning" ? "#a98bff" : "#f2d58a");

export default function GrowthPage() {
  const { data } = useCompassStore();
  const { day, life, updateLife } = useLife();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<LifeCategory>("Hobby");
  const [target, setTarget] = useState(2);

  if (!life || !day) return <div className="content"><p className="notice">Loading your week.</p></div>;

  const { profile, jobs } = data;
  const totals = lifeTotals(life);
  const today = todoScore(life, day);
  const onToday = new Set(todosFor(life, day).filter((todo) => todo.status !== "done").map((todo) => todo.goalId));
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

  return (
    <div className="content">
      <section className="weekhero">
        <div className="weektop">
          <div className="herotext">
            <h1>This week, outside the job search</h1>
            <p>{insight.facts} {insight.suggestion}</p>
          </div>
          <div className="liferings">
            <Ring title="Hobbies and me-time" percent={totals.percent} value={`${totals.done}/${totals.target} h`} label="hours on your weekly goals" />
            <Ring title="Today’s productivity" tone="day" percent={today.percent} value={`${today.done}/${today.total}`} label="of today's to-do done" />
          </div>
        </div>
      </section>

      <div className="life-cols">
        <div className="life-col">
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
        </div>
        <div className="life-col">
          <section className="card">
          <div className="card-head"><h2>Daily check-in</h2><span className="notice">Ten seconds</span></div>
          <CheckInRow life={life} day={day} onPick={(mood) => save(checkIn(life, day, mood))} />
          <div className="pattern" role="img" aria-label="Your check-ins and applications over the last seven days">
            {pattern.map((p) => (
              <div key={p.date}>
                {p.mood ? <b title={moodInfo(p.mood).label}>{moodInfo(p.mood).emoji}</b> : <i title="No check-in" />}
                <span>{p.weekday}</span>
                <small>{p.apps ? `${p.apps} app${p.apps === 1 ? "" : "s"}` : " "}</small>
              </div>
            ))}
          </div>
          <p className="notice" style={{ margin: "10px 0 0" }}>Each face is one day&apos;s check-in, with the applications you sent that day under it. Look for your own pattern.</p>
          </section>
        </div>
      </div>

      <TodoCard life={life} day={day} save={save} />

      <div className="life-cols">
        <div className="life-col">
          <section className="weeklist narrow">
            {life.goals.map((goal) => {
              const goalPercent = Math.round((goal.completed / goal.weeklyTarget) * 100);
              return (
                <article className="weekrow" key={goal.id}>
                  <span className="weektag" style={{ color: tone(goal.category), background: `color-mix(in srgb, ${tone(goal.category)} 16%, transparent)` }}>{goal.category}</span>
                  <strong>{goal.title}</strong>
                  <div className="goalbar" aria-hidden="true"><i style={{ width: `${Math.min(100, goalPercent)}%`, background: tone(goal.category) }} /></div>
                  <span className="hrs">
                {goal.completed} of{" "}
                <input className="target" type="number" min="0.5" max="40" step="0.5" aria-label={`Weekly target in hours for ${goal.title}`} value={goal.weeklyTarget}
                  onChange={(event) => { const hours = Number(event.target.value); if (hours >= 0.5 && hours <= 40) save({ ...life, goals: life.goals.map((item) => (item.id === goal.id ? { ...item, weeklyTarget: Math.round(hours * 2) / 2 } : item)) }); }} />{" "}h
              </span>
                  <div className="actions">
                    <button className="btn primary" onClick={() => save(logHours(life, goal.id, 0.5))}>+ 30 min</button>
                    <button className="btn secondary" onClick={() => save(logHours(life, goal.id, -0.5))} disabled={goal.completed === 0}>Undo</button>
                <button className="btn secondary" disabled={onToday.has(goal.id)} onClick={() => save(goalToToday(life, day, crypto.randomUUID(), goal))}>{onToday.has(goal.id) ? "On today\u2019s list" : "Add to today"}</button>
                    <button className="btn danger" aria-label={`Remove ${goal.title}`} onClick={() => save({ ...life, goals: life.goals.filter((item) => item.id !== goal.id) })}>Remove</button>
                  </div>
                </article>
              );
            })}
            {life.goals.length === 0 && <p className="notice" style={{ padding: "14px 0", margin: 0 }}>No goals yet. Add your first one above.</p>}
          </section>
        </div>
        <div className="life-col">
          <Buddy />
        </div>
      </div>

      <p className="notice" style={{ margin: 0 }}>
        {done.length ? `This week you did: ${done.join(", ")}. ` : ""}Hours reset every Monday. Your goals and check-ins are saved with your plan, so they follow your account to any device.
      </p>
    </div>
  );
}
