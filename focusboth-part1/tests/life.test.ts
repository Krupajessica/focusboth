import { describe, expect, it } from "vitest";
import { MOODS, moodInfo, goalToToday, tickTodo, addTodo, carryOver, leftover, removeTodo, setTodoStatus, todoScore, todoWeek, todosFor, appsThisWeek, balance, checkIn, defaultLife, eadPhase, lifeAction, lifeTotals, logHours, logJobHours, personalInsight, rollWeek, stressPoints, weekPattern, weekStart, wins, type LifeData } from "../lib/life";
import type { Job, VisaProfile } from "../lib/types";

const DAY = "2026-12-02"; // a Wednesday
const profile: VisaProfile = { studentName: "Test Student", visaStatus: "F-1 OPT", programEndDate: "2026-12-12", eadStartDate: "2027-01-11", eadEndDate: "2028-01-11", unemploymentDaysUsed: 0, nextReportingDate: "" };
const job = (appliedDate: string, status: Job["status"] = "Applied") => ({ id: appliedDate + status, company: "Acme", role: "Analyst", status, appliedDate, startDate: "2027-02-01", sponsorScore: 70, resumeFit: 70 }) as unknown as Job;
const life = (over: Partial<LifeData> = {}): LifeData => ({ ...defaultLife(DAY), ...over });

describe("weeks", () => {
  it("finds the Monday of a week", () => {
    expect(weekStart("2026-12-02")).toBe("2026-11-30");
    expect(weekStart("2026-11-30")).toBe("2026-11-30");
    expect(weekStart("2026-12-06")).toBe("2026-11-30");
  });
  it("resets logged hours in a new week and keeps goals", () => {
    const old = logJobHours(logHours(life({ weekOf: "2026-11-23" }), "walk", 2), 5);
    const rolled = rollWeek(old, DAY);
    expect(rolled.weekOf).toBe("2026-11-30");
    expect(rolled.jobHours).toBe(0);
    expect(rolled.goals.map((g) => g.completed)).toEqual([0, 0, 0]);
    expect(rolled.goals).toHaveLength(3);
    expect(rollWeek(rolled, DAY)).toBe(rolled);
  });
});

describe("balance meter", () => {
  it("says so when the week is all job search", () => {
    const b = balance(logJobHours(life(), 12));
    expect(b.jobShare).toBe(100);
    expect(b.verdict).toMatch(/All job search/);
  });
  it("splits hours between the two sides", () => {
    const b = balance(logHours(logJobHours(life(), 6), "walk", 6));
    expect(b).toMatchObject({ jobHours: 6, lifeHours: 6, jobShare: 50 });
    expect(b.verdict).toMatch(/Both sides/);
  });
  it("asks for hours when nothing is logged", () => {
    expect(balance(life()).verdict).toMatch(/Nothing logged yet/);
  });
});

describe("personal insight tied to the visa clock", () => {
  it("counts days to the EAD start before it begins", () => {
    expect(eadPhase(profile, DAY)).toEqual({ phase: "before", days: 40 });
    expect(personalInsight(profile, [], life(), DAY).facts).toMatch(/Your EAD starts in 40 days/);
  });
  it("counts days left once the EAD is running", () => {
    const running = { ...profile, eadStartDate: "2026-06-01", eadEndDate: "2027-06-01" };
    expect(personalInsight(running, [], life(), DAY).facts).toMatch(/You have 181 days left on your EAD/);
  });
  it("suggests an evening off after a heavy week with no rest", () => {
    const jobs = ["2026-11-30", "2026-11-30", "2026-12-01", "2026-12-01", "2026-12-02"].map((d, i) => ({ ...job(d), id: String(i) }));
    const out = personalInsight(profile, jobs, life(), DAY);
    expect(out.facts).toMatch(/5 applications and logged 0 rest hours/);
    expect(out.suggestion).toMatch(/Plan one evening off/);
  });
  it("flags a low unemployment allowance and points to the DSO", () => {
    const running = { ...profile, eadStartDate: "2026-06-01", eadEndDate: "2027-06-01", unemploymentDaysUsed: 70 };
    expect(personalInsight(running, [], logHours(life(), "walk", 3), DAY).suggestion).toMatch(/Only 20 unemployment days remain.*DSO/);
  });
  it("gives the 988 line after three overwhelmed days", () => {
    let l = life();
    for (const d of ["2026-11-30", "2026-12-01", "2026-12-02"]) l = checkIn(l, d, 4);
    expect(personalInsight(profile, [], l, DAY).suggestion).toMatch(/988/);
  });
});

describe("applications this week", () => {
  it("counts sent applications since Monday and ignores saved ones", () => {
    expect(appsThisWeek([job("2026-11-30"), job("2026-12-02"), job("2026-11-29"), job("2026-12-01", "Saved")], DAY)).toBe(2);
  });
});

describe("stress points", () => {
  it("lists the student's own dates in order, within a year", () => {
    const points = stressPoints(profile, DAY);
    expect(points.map((p) => p.label)).toEqual(["Program end date", "EAD start date", "H-1B registration season", "Unemployment days would run out", "90 days before your EAD ends"]);
    expect(points[0]).toMatchObject({ date: "2026-12-12", daysAway: 10 });
    expect(points[3].date).toBe("2027-04-11");
  });
  it("leaves out the 90-day entry for STEM OPT and past dates", () => {
    const stem = { ...profile, visaStatus: "F-1 STEM OPT" as const, programEndDate: "2025-05-01", eadStartDate: "2026-06-01", eadEndDate: "2027-02-15" };
    const labels = stressPoints(stem, DAY).map((p) => p.label);
    expect(labels).not.toContain("Unemployment days would run out");
    expect(labels).not.toContain("Program end date");
    expect(labels).toContain("EAD end date");
  });
});

describe("life actions, check-ins and wins", () => {
  it("picks the goal that is furthest behind", () => {
    const l = logHours(logHours(life(), "walk", 3), "hobby", 1);
    expect(lifeAction(l, DAY)).toMatchObject({ goalId: "learn", title: "30 minutes: Learn something for yourself" });
  });
  it("keeps one check-in per day", () => {
    const l = checkIn(checkIn(life(), DAY, 3), DAY, 1);
    expect(l.checkins).toEqual([{ date: DAY, mood: 1 }]);
    expect(weekPattern(l, [job(DAY)], DAY).at(-1)).toMatchObject({ date: DAY, mood: 1, apps: 1 });
  });
  it("offers eight moods and keeps the saved numbers stable", () => {
    expect(MOODS.map((m) => m.label)).toEqual(["Excited", "Happy", "Good", "Okay", "Lazy", "Sad", "Stressed", "Overwhelmed"]);
    expect(new Set(MOODS.map((m) => m.mood)).size).toBe(8);
    expect(moodInfo(4).label).toBe("Overwhelmed");
    expect(moodInfo(7)).toMatchObject({ label: "Sad" });
    expect(checkIn(life(), DAY, 8).checkins).toEqual([{ date: DAY, mood: 8 }]);
  });
  it("lists what was done this week", () => {
    const l = checkIn(logJobHours(logHours(life(), "walk", 3.5), 4), DAY, 2);
    expect(wins(l, [job("2026-12-01")], DAY)).toEqual(["1 application sent", "4 job-search hours", "3.5 hours for yourself", "1 weekly goal met", "1 check-in"]);
    expect(lifeTotals(l)).toMatchObject({ done: 3.5, rest: 3.5 });
    expect(wins(life(), [], DAY)).toEqual([]);
  });
});

describe("daily to-do list", () => {
  const withTasks = () => {
    let l = addTodo(life(), DAY, "a", "25 applications", "Applications", "High");
    l = addTodo(l, DAY, "b", "Gym for an hour", "Fitness", "Medium");
    l = addTodo(l, DAY, "c", "  Call parents  ", "Family", "High");
    return addTodo(l, DAY, "d", "Water the plants", "Home", "Low");
  };
  it("adds tasks to one day and ignores an empty title", () => {
    const l = withTasks();
    expect(todosFor(l, DAY).map((t) => t.title)).toEqual(["25 applications", "Call parents", "Gym for an hour", "Water the plants"]);
    expect(addTodo(l, DAY, "e", "   ", "Work", "Low").todos).toHaveLength(4);
    expect(todosFor(l, "2026-12-03")).toEqual([]);
  });
  it("scores the day, counting a partly done task as half", () => {
    let l = setTodoStatus(withTasks(), "a", "done");
    l = setTodoStatus(l, "b", "partly");
    expect(todoScore(l, DAY)).toEqual({ total: 4, done: 1, partly: 1, percent: 38 });
    expect(todosFor(l, DAY).at(-1)?.id).toBe("a");
    expect(todoScore(removeTodo(l, "d"), DAY)).toMatchObject({ total: 3, percent: 50 });
    expect(todoScore(life(), DAY)).toEqual({ total: 0, done: 0, partly: 0, percent: 0 });
  });
  it("shows the last seven days, with no score on a day without tasks", () => {
    const week = todoWeek(setTodoStatus(withTasks(), "a", "done"), DAY);
    expect(week).toHaveLength(7);
    expect(week.at(-1)).toMatchObject({ date: DAY, total: 4, done: 1, percent: 25 });
    expect(week[0]).toMatchObject({ date: "2026-11-26", percent: null });
  });
  it("brings unfinished tasks over to the next day once", () => {
    const yesterday = setTodoStatus(withTasks(), "a", "done");
    const next = "2026-12-03";
    expect(leftover(yesterday, next).map((t) => t.id)).toEqual(["b", "c", "d"]);
    const carried = carryOver(yesterday, next, (t) => `${t.id}-2`);
    expect(todosFor(carried, next).map((t) => [t.title, t.status])).toEqual([["Call parents", "todo"], ["Gym for an hour", "todo"], ["Water the plants", "todo"]]);
    expect(todosFor(carried, DAY)).toHaveLength(4);
    expect(leftover(carried, next)).toEqual([]);
  });
  it("ties a task to a weekly goal so ticking it logs the time once", () => {
    const start = life();
    const walk = start.goals.find((g) => g.id === "walk")!;
    const l = goalToToday(start, DAY, "t1", walk);
    expect(todosFor(l, DAY)[0]).toMatchObject({ title: "30 min: Walk without a screen", goalId: "walk", category: "Health" });
    expect(goalToToday(l, DAY, "t2", walk)).toBe(l);
    const done = tickTodo(l, "t1", "done");
    expect(done.goals.find((g) => g.id === "walk")?.completed).toBe(0.5);
    expect(tickTodo(done, "t1", "done")).toBe(done);
    const undone = tickTodo(done, "t1", "todo");
    expect(undone.goals.find((g) => g.id === "walk")?.completed).toBe(0);
    expect(tickTodo(l, "t1", "partly").goals.find((g) => g.id === "walk")?.completed).toBe(0);
    const plain = addTodo(start, DAY, "p", "Laundry", "Home", "Low");
    expect(tickTodo(plain, "p", "done").goals).toEqual(start.goals);
  });
  it("keeps plans saved before to-dos existed working", () => {
    const old = { ...life() };
    delete (old as { todos?: unknown }).todos;
    expect(todosFor(old, DAY)).toEqual([]);
    expect(todoScore(old, DAY).total).toBe(0);
  });
});
