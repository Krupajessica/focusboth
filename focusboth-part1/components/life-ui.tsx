"use client";

import { MOODS, balance, type LifeData, type Mood, type StressPoint } from "@/lib/life";

const hours = (n: number) => `${n} h`;
const shortDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** Job-search hours against life hours this week, as one bar split in two. */
export function BalanceMeter({ life, onJobHours }: { life: LifeData; onJobHours?: (delta: number) => void }) {
  const b = balance(life);
  const empty = b.jobHours + b.lifeHours === 0;
  return (
    <div className="meter">
      <div className="meter-top">
        <span><b>Job search</b> {hours(b.jobHours)}</span>
        <span className="meter-title">This week&apos;s balance</span>
        <span><b>Life</b> {hours(b.lifeHours)}</span>
      </div>
      <div className={`meter-bar${empty ? " empty" : ""}`} role="img" aria-label={empty ? "No hours logged this week" : `${b.jobShare}% job search, ${100 - b.jobShare}% life`}>
        <i className="job" style={{ width: `${empty ? 50 : b.jobShare}%` }} />
        <i className="life" style={{ width: `${empty ? 50 : 100 - b.jobShare}%` }} />
      </div>
      <div className="meter-foot">
        <span>{b.verdict}</span>
        {onJobHours && (
          <span className="meter-log">
            <button className="btn secondary" onClick={() => onJobHours(1)}>+ 1 h job search</button>
            <button className="btn secondary" onClick={() => onJobHours(-1)} disabled={life.jobHours === 0} aria-label="Remove 1 hour of job search">Undo</button>
          </span>
        )}
      </div>
    </div>
  );
}

/** The daily check-in: one tap. */
export function CheckInRow({ life, day, onPick }: { life: LifeData; day: string; onPick: (mood: Mood) => void }) {
  const current = life.checkins.find((c) => c.date === day)?.mood;
  return (
    <div className="checkin">
      <span id="checkin-label">How are you today?</span>
      <div className="moods" role="group" aria-labelledby="checkin-label">
        {MOODS.map((m) => (
          <button key={m.mood} className={`mood m${m.mood}`} aria-pressed={current === m.mood} onClick={() => onPick(m.mood)}><span aria-hidden="true">{m.emoji}</span> {m.label}</button>
        ))}
      </div>
    </div>
  );
}

export function StressList({ points, limit = 5 }: { points: StressPoint[]; limit?: number }) {
  if (points.length === 0) return <p className="notice" style={{ margin: 0 }}>No dated pressure points in the next year. Add your dates on Visa Clock.</p>;
  return (
    <ol className="stress">
      {points.slice(0, limit).map((p) => (
        <li key={p.label + p.date}>
          <span className="when"><b>{p.daysAway === 0 ? "Today" : `${p.daysAway} d`}</b>{shortDate(p.date)}</span>
          <span><strong>{p.label}</strong><small>{p.note}</small></span>
        </li>
      ))}
    </ol>
  );
}

/** A circular meter: how full the ring is shows the share done. */
export function Ring({ title, percent, value, label, tone = "life" }: { title: string; percent: number; value: string; label: string; tone?: "life" | "day" }) {
  const r = 52;
  const around = 2 * Math.PI * r;
  const share = Math.max(0, Math.min(100, percent));
  return (
    <div className={`lifering ${tone}`} role="img" aria-label={`${title}: ${value} ${label}, ${share}%`}>
      <h2>{title}</h2>
      <div className="lifering-dial">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle className="track" cx="60" cy="60" r={r} />
          <circle className="fill" cx="60" cy="60" r={r} strokeDasharray={`${(share / 100) * around} ${around}`} transform="rotate(-90 60 60)" />
        </svg>
        <div className="lifering-text"><b>{value}</b><span>{share}%</span></div>
      </div>
    </div>
  );
}
