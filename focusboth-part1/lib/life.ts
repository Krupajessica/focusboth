/**
 * The "life" half of FocusBoth: weekly goals outside the job search, a daily check-in, the student's
 * interests, and the rules that tie all of it to the visa clock.
 *
 * Everything here is plain, testable code, like the rules engine. There is no AI in it. It is a
 * planning helper, not counseling: it counts hours and dates the student entered and says what it sees.
 */
import type { Job, VisaProfile } from "./types";

export type LifeCategory = "Hobby" | "Learning" | "Wellbeing";
export type LifeGoal = { id: string; title: string; category: LifeCategory; weeklyTarget: number; completed: number };
/** 1 good, 2 okay, 3 stressed, 4 overwhelmed, 5 happy, 6 excited, 7 sad, 8 lazy. */
export type Mood = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type CheckIn = { date: string; mood: Mood };
export type LifeData = {
  goals: LifeGoal[];
  /** Monday (YYYY-MM-DD) of the week the logged hours belong to. Hours reset when a new week starts. */
  weekOf: string;
  /** Hours the student logged on the job search this week. */
  jobHours: number;
  checkins: CheckIn[];
  interests: string[];
  city: string;
  /** The daily to-do list. Each task belongs to one day. Kept for four weeks. */
  todos?: Todo[];
};

export const TODO_CATEGORIES = ["Work", "Applications", "Study", "Health", "Fitness", "Personal", "Home", "Family", "Errands", "Finance", "Hobbies"] as const;
export const TODO_PRIORITIES = ["High", "Medium", "Low"] as const;
export type TodoPriority = (typeof TODO_PRIORITIES)[number];
/** "partly" is a task that was started but not finished. It counts as half in the day's score. */
export type TodoStatus = "todo" | "partly" | "done";
/** `goalId` ties a task to a weekly goal: ticking it also logs 30 minutes on that goal, so nothing is entered twice. */
export type Todo = { id: string; date: string; title: string; category: string; priority: TodoPriority; status: TodoStatus; goalId?: string };

/** In the order shown, brightest first. The numbers are what is saved, so they never change meaning. */
export const MOODS: Array<{ mood: Mood; label: string; emoji: string }> = [
  { mood: 6, label: "Excited", emoji: "\u{1F929}" },
  { mood: 5, label: "Happy", emoji: "\u{1F604}" },
  { mood: 1, label: "Good", emoji: "\u{1F60A}" },
  { mood: 2, label: "Okay", emoji: "\u{1F642}" },
  { mood: 8, label: "Lazy", emoji: "\u{1F634}" },
  { mood: 7, label: "Sad", emoji: "\u{1F622}" },
  { mood: 3, label: "Stressed", emoji: "\u{1F61F}" },
  { mood: 4, label: "Overwhelmed", emoji: "\u{1F629}" },
];

export function moodInfo(mood: Mood) {
  return MOODS.find((m) => m.mood === mood) ?? MOODS[3];
}

const DAY = 86_400_000;
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const at = (day: string) => new Date(`${day}T00:00:00`);
const valid = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(at(day).getTime());
const round = (n: number) => Math.round(n * 10) / 10;

export function today(now = new Date()) {
  return iso(now);
}

/** The Monday of the week that `day` falls in. */
export function weekStart(day: string) {
  const d = at(day);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return iso(d);
}

export function addDays(day: string, n: number) {
  const d = at(day);
  d.setDate(d.getDate() + n);
  return iso(d);
}

export function daysFrom(from: string, to: string) {
  return Math.round((at(to).getTime() - at(from).getTime()) / DAY);
}

/** What a student starts with: example goals, clearly replaceable, and nothing logged. */
export function defaultLife(day: string): LifeData {
  return {
    goals: [
      { id: "walk", title: "Walk without a screen", category: "Wellbeing", weeklyTarget: 3.5, completed: 0 },
      { id: "hobby", title: "A hobby you enjoy", category: "Hobby", weeklyTarget: 3, completed: 0 },
      { id: "learn", title: "Learn something for yourself", category: "Learning", weeklyTarget: 3, completed: 0 },
    ],
    weekOf: weekStart(day),
    jobHours: 0,
    checkins: [],
    interests: [],
    city: "",
  };
}

/** Starts a fresh week when the saved hours belong to an earlier one. Goals, interests and check-ins are kept. */
export function rollWeek(life: LifeData, day: string): LifeData {
  const monday = weekStart(day);
  if (life.weekOf === monday) return life;
  return { ...life, weekOf: monday, jobHours: 0, goals: life.goals.map((g) => ({ ...g, completed: 0 })), checkins: life.checkins.filter((c) => daysFrom(c.date, day) <= 28) };
}

export function lifeTotals(life: LifeData) {
  const target = round(life.goals.reduce((s, g) => s + g.weeklyTarget, 0));
  const done = round(life.goals.reduce((s, g) => s + g.completed, 0));
  const rest = round(life.goals.filter((g) => g.category === "Wellbeing").reduce((s, g) => s + g.completed, 0));
  return { target, done, rest, percent: target ? Math.round((done / target) * 100) : 0 };
}

/** Applications sent since Monday of this week. */
export function appsThisWeek(jobs: Job[], day: string) {
  const monday = weekStart(day);
  return jobs.filter((j) => j.status !== "Saved" && valid(j.appliedDate) && j.appliedDate >= monday && j.appliedDate <= day).length;
}

export type Balance = { jobHours: number; lifeHours: number; jobShare: number; verdict: string };

/** The balance meter: job-search hours against life hours this week. */
export function balance(life: LifeData): Balance {
  const { done } = lifeTotals(life);
  const total = life.jobHours + done;
  const jobShare = total ? Math.round((life.jobHours / total) * 100) : 50;
  const verdict = total === 0
    ? "Nothing logged yet this week. Log job-search and life hours to see your balance."
    : done === 0
      ? "All job search so far this week. Nothing logged for the rest of your life yet."
      : life.jobHours === 0
        ? "Only life hours logged so far. Log your job-search hours too."
        : jobShare >= 85
          ? "This week is almost all job search."
          : jobShare >= 60
            ? "Mostly job search, with some time for yourself."
            : "Both sides are getting time this week.";
  return { jobHours: round(life.jobHours), lifeHours: done, jobShare, verdict };
}

/** Where the student stands on the work permit: not started, running, or ended. */
export function eadPhase(profile: VisaProfile, day: string) {
  if (valid(profile.eadStartDate) && profile.eadStartDate > day) return { phase: "before" as const, days: daysFrom(day, profile.eadStartDate) };
  if (valid(profile.eadEndDate) && profile.eadEndDate >= day) return { phase: "running" as const, days: daysFrom(day, profile.eadEndDate) };
  return { phase: "ended" as const, days: 0 };
}

/**
 * One or two sentences built from the student's own dates, applications and logged hours.
 * The first states the facts. The second is the suggestion that follows from them.
 */
export function personalInsight(profile: VisaProfile, jobs: Job[], life: LifeData, day: string): { facts: string; suggestion: string } {
  const ead = eadPhase(profile, day);
  const apps = appsThisWeek(jobs, day);
  const { rest, done, percent } = lifeTotals(life);
  const cap = profile.visaStatus === "F-1 STEM OPT" ? 150 : 90;
  const unemploymentLeft = Math.max(0, cap - profile.unemploymentDaysUsed);
  const clock = ead.phase === "before" ? `Your EAD starts in ${ead.days} day${ead.days === 1 ? "" : "s"}`
    : ead.phase === "running" ? `You have ${ead.days} day${ead.days === 1 ? "" : "s"} left on your EAD`
      : "Your EAD end date has passed";
  const facts = `${clock}. This week you sent ${apps} application${apps === 1 ? "" : "s"} and logged ${rest} rest hour${rest === 1 ? "" : "s"}.`;
  const overwhelmed = life.checkins.filter((c) => daysFrom(c.date, day) >= 0 && daysFrom(c.date, day) < 7 && c.mood === 4).length;
  let suggestion: string;
  if (overwhelmed >= 3) suggestion = "You marked overwhelmed on three or more days this week. Talk to someone you trust or your campus counseling service. In a crisis in the U.S., call or text 988.";
  else if (ead.phase === "running" && unemploymentLeft <= 30 && unemploymentLeft > 0) suggestion = `Only ${unemploymentLeft} unemployment days remain, which is a high-pressure stretch. Keep one protected block a day, and ask your DSO about your options.`;
  else if (rest === 0 && apps >= 5) suggestion = "That is a heavy week with no rest logged. Plan one evening off.";
  else if (done === 0) suggestion = "Nothing is logged for yourself yet this week. Start with 30 minutes of anything on your list.";
  else if (percent < 50) suggestion = "Your own hours are being squeezed. Protect one block before adding another application session.";
  else if (ead.phase === "before") suggestion = "You are keeping time for yourself before the clock starts. Hold on to that rhythm once it does.";
  else suggestion = "Work and life are both getting time. Keep the next block small enough to finish.";
  return { facts, suggestion };
}

export type StressPoint = { date: string; label: string; note: string; daysAway: number };

/**
 * Dates in the next year when pressure usually rises, from the student's own Visa Clock.
 * The H-1B entry is the usual season only: USCIS announces the exact registration dates each year.
 */
export function stressPoints(profile: VisaProfile, day: string): StressPoint[] {
  const out: StressPoint[] = [];
  const add = (date: string, label: string, note: string) => {
    if (!valid(date)) return;
    const daysAway = daysFrom(day, date);
    if (daysAway >= 0 && daysAway <= 365) out.push({ date, label, note, daysAway });
  };
  add(profile.programEndDate, "Program end date", "Graduation and the move to OPT land together. Keep the week around it light.");
  add(profile.eadStartDate, "EAD start date", "The unemployment count can begin from here. Plan rest before it, not only applications.");
  if (valid(profile.eadStartDate) && profile.visaStatus === "F-1 OPT") {
    const left = Math.max(0, 90 - profile.unemploymentDaysUsed);
    const from = profile.eadStartDate > day ? profile.eadStartDate : day;
    add(addDays(from, left), "Unemployment days would run out", `If you had no qualifying job from ${profile.eadStartDate > day ? "your EAD start" : "today"}, the 90-day allowance would end here. Confirm your count with your DSO.`);
  }
  add(profile.nextReportingDate, "Reporting reminder", "A date you set to check in with your DSO.");
  if (valid(profile.eadEndDate)) {
    add(addDays(profile.eadEndDate, -90), "90 days before your EAD ends", "Decide what comes next and start the paperwork. See the Paths tab.");
    add(profile.eadEndDate, "EAD end date", "The last day of this work permit.");
  }
  const year = at(day).getFullYear();
  for (const y of [year, year + 1]) add(`${y}-03-01`, "H-1B registration season", "Registration is usually in March. USCIS announces the exact dates each year.");
  return out.sort((a, b) => a.daysAway - b.daysAway);
}

export type LifeAction = { goalId: string | null; title: string; note: string };

/** One life action for today: the goal that is furthest behind, or a check-in if nothing is set up. */
export function lifeAction(life: LifeData, day: string): LifeAction {
  const behind = life.goals
    .filter((g) => g.completed < g.weeklyTarget)
    .sort((a, b) => a.completed / a.weeklyTarget - b.completed / b.weeklyTarget)[0];
  if (behind) return { goalId: behind.id, title: `30 minutes: ${behind.title}`, note: `${round(behind.completed)} of ${round(behind.weeklyTarget)} hours this week` };
  if (life.goals.length === 0) return { goalId: null, title: "Add one goal for yourself", note: "A hobby, a walk, a call home. Open Wellbeing to add it" };
  if (!life.checkins.some((c) => c.date === day)) return { goalId: null, title: "Do today's check-in", note: "Ten seconds: how are you today?" };
  return { goalId: null, title: "Weekly goals met", note: "Everything you planned for yourself this week is done" };
}

export function logHours(life: LifeData, goalId: string, hours: number): LifeData {
  return { ...life, goals: life.goals.map((g) => (g.id === goalId ? { ...g, completed: Math.max(0, round(g.completed + hours)) } : g)) };
}

export function logJobHours(life: LifeData, hours: number): LifeData {
  return { ...life, jobHours: Math.max(0, round(life.jobHours + hours)) };
}

export function checkIn(life: LifeData, day: string, mood: Mood): LifeData {
  return { ...life, checkins: [...life.checkins.filter((c) => c.date !== day), { date: day, mood }].sort((a, b) => a.date.localeCompare(b.date)).slice(-28) };
}

/** The last seven days, oldest first, with that day's mood (or null) and applications sent. */
export function weekPattern(life: LifeData, jobs: Job[], day: string) {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(day, i - 6);
    return {
      date,
      weekday: at(date).toLocaleDateString("en-US", { weekday: "short" }),
      mood: life.checkins.find((c) => c.date === date)?.mood ?? null,
      apps: jobs.filter((j) => j.status !== "Saved" && j.appliedDate === date).length,
    };
  });
}

/** "This week you did": what was actually done, not what is due. */
export function wins(life: LifeData, jobs: Job[], day: string): string[] {
  const out: string[] = [];
  const apps = appsThisWeek(jobs, day);
  const { done } = lifeTotals(life);
  const monday = weekStart(day);
  const checks = life.checkins.filter((c) => c.date >= monday && c.date <= day).length;
  const met = life.goals.filter((g) => g.weeklyTarget > 0 && g.completed >= g.weeklyTarget).length;
  if (apps) out.push(`${apps} application${apps === 1 ? "" : "s"} sent`);
  if (life.jobHours) out.push(`${round(life.jobHours)} job-search hour${life.jobHours === 1 ? "" : "s"}`);
  if (done) out.push(`${done} hour${done === 1 ? "" : "s"} for yourself`);
  if (met) out.push(`${met} weekly goal${met === 1 ? "" : "s"} met`);
  if (checks) out.push(`${checks} check-in${checks === 1 ? "" : "s"}`);
  return out;
}

const PRIORITY_ORDER: Record<TodoPriority, number> = { High: 0, Medium: 1, Low: 2 };

/** One day's tasks: unfinished first, then by priority, in the order they were added. */
export function todosFor(life: LifeData, day: string): Todo[] {
  return (life.todos ?? [])
    .map((todo, index) => ({ todo, index }))
    .filter(({ todo }) => todo.date === day)
    .sort((a, b) => Number(a.todo.status === "done") - Number(b.todo.status === "done") || PRIORITY_ORDER[a.todo.priority] - PRIORITY_ORDER[b.todo.priority] || a.index - b.index)
    .map(({ todo }) => todo);
}

export function addTodo(life: LifeData, day: string, id: string, title: string, category: string, priority: TodoPriority, goalId?: string): LifeData {
  const clean = title.trim().slice(0, 120);
  if (!clean) return life;
  const kept = (life.todos ?? []).filter((todo) => daysFrom(todo.date, day) <= 28);
  return { ...life, todos: [...kept, { id, date: day, title: clean, category, priority, status: "todo", ...(goalId ? { goalId } : {}) }] };
}

export function setTodoStatus(life: LifeData, id: string, status: TodoStatus): LifeData {
  return { ...life, todos: (life.todos ?? []).map((todo) => (todo.id === id ? { ...todo, status } : todo)) };
}

/**
 * Changes a task's status. For a task tied to a weekly goal, finishing it logs 30 minutes on the goal
 * and un-finishing it takes them back, so the list and the goal always agree.
 */
export function tickTodo(life: LifeData, id: string, status: TodoStatus): LifeData {
  const todo = (life.todos ?? []).find((item) => item.id === id);
  if (!todo || todo.status === status) return life;
  const next = setTodoStatus(life, id, status);
  if (!todo.goalId || !life.goals.some((goal) => goal.id === todo.goalId)) return next;
  if (status === "done") return logHours(next, todo.goalId, 0.5);
  return todo.status === "done" ? logHours(next, todo.goalId, -0.5) : next;
}

/** Puts 30 minutes of a weekly goal on today's list, once. */
export function goalToToday(life: LifeData, day: string, id: string, goal: LifeGoal): LifeData {
  if (todosFor(life, day).some((todo) => todo.goalId === goal.id && todo.status !== "done")) return life;
  return addTodo(life, day, id, `30 min: ${goal.title}`, goal.category === "Learning" ? "Study" : goal.category === "Wellbeing" ? "Health" : "Hobbies", "Medium", goal.id);
}

export function removeTodo(life: LifeData, id: string): LifeData {
  return { ...life, todos: (life.todos ?? []).filter((todo) => todo.id !== id) };
}

/** The day's score: a finished task counts 1, a partly done task counts half. */
export function todoScore(life: LifeData, day: string) {
  const list = todosFor(life, day);
  const done = list.filter((todo) => todo.status === "done").length;
  const partly = list.filter((todo) => todo.status === "partly").length;
  return { total: list.length, done, partly, percent: list.length ? Math.round(((done + partly / 2) / list.length) * 100) : 0 };
}

/** The last seven days, oldest first: how much of each day's list got done. `percent` is null on a day with no tasks. */
export function todoWeek(life: LifeData, day: string) {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(day, i - 6);
    const score = todoScore(life, date);
    return { date, weekday: at(date).toLocaleDateString("en-US", { weekday: "short" }), total: score.total, done: score.done, percent: score.total ? score.percent : null };
  });
}

/** Unfinished tasks from the most recent earlier day that has any, minus ones already on today's list. */
export function leftover(life: LifeData, day: string): Todo[] {
  const earlier = (life.todos ?? []).filter((todo) => todo.date < day && daysFrom(todo.date, day) <= 7);
  const last = earlier.map((todo) => todo.date).sort().at(-1);
  if (!last) return [];
  const today = new Set(todosFor(life, day).map((todo) => todo.title.toLowerCase()));
  return earlier.filter((todo) => todo.date === last && todo.status !== "done" && !today.has(todo.title.toLowerCase()));
}

/** Copies those unfinished tasks onto today's list as new, untouched tasks. The originals stay on their own day. */
export function carryOver(life: LifeData, day: string, newId: (todo: Todo) => string): LifeData {
  const copies = leftover(life, day).map((todo) => ({ ...todo, id: newId(todo), date: day, status: "todo" as const }));
  return copies.length ? { ...life, todos: [...(life.todos ?? []), ...copies] } : life;
}
