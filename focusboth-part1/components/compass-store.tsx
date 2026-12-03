"use client";

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { SAMPLE_NAME, demoData } from "@/lib/demo-data";
import { defaultLife, rollWeek, today, type LifeData, type LifeGoal } from "@/lib/life";
import type { CompassData, Job, VisaProfile } from "@/lib/types";

function normalizeJob(job: Job): Job {
  return {
    ...job,
    workType: job.workType ?? "Full-time",
    applyUrl: job.applyUrl ?? "",
    openingsUrl: job.openingsUrl ?? "",
  };
}

/** Goals saved by the earlier Wellbeing page, which kept them in this browser only. Read once so nothing is lost. */
const LEGACY_GOALS_KEY = "focusboth-growth-goals-v1";
function legacyLife(): LifeData | undefined {
  try {
    const saved = window.localStorage.getItem(LEGACY_GOALS_KEY);
    if (!saved) return undefined;
    const goals = (JSON.parse(saved) as LifeGoal[]).filter((g) => g && typeof g.title === "string" && g.weeklyTarget > 0);
    return goals.length ? { ...defaultLife(today()), goals: goals.map((g) => ({ ...g, completed: Math.max(0, Number(g.completed) || 0) })) } : undefined;
  } catch {
    return undefined;
  }
}

function normalizeData(value: CompassData): CompassData {
  return {
    ...value,
    jobs: value.jobs.map(normalizeJob),
    life: value.life ?? legacyLife(),
  };
}

type StoreValue = {
  data: CompassData;
  hydrated: boolean;
  updateProfile: (profile: VisaProfile) => void;
  addJob: (job: Job) => void;
  updateJob: (job: Job) => void;
  removeJob: (id: string) => void;
  /** Saves the ticks for one path's self-check. */
  setPathCheck: (pathId: string, ticks: boolean[]) => void;
  /** Saves the life half (goals, hours, check-ins, interests). */
  updateLife: (life: LifeData) => void;
  /** Replaces everything at once, used when a signed-in student's saved data arrives. */
  replaceAll: (data: CompassData) => void;
  /** Loads the built-in sample data, labelled as a sample, under the given first name. */
  resetDemo: (name?: string) => void;
};

const STORAGE_KEY = "focusboth-data-v2"; // v2: demo uses real employers + DOL scores
const StoreContext = createContext<StoreValue | null>(null);

export function CompassStoreProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<CompassData>(demoData);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let restored: CompassData | null = null;
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) restored = normalizeData(JSON.parse(saved) as CompassData);
    } catch {
      window.localStorage.removeItem(STORAGE_KEY);
    }
    queueMicrotask(() => {
      if (restored) setData(restored);
      setHydrated(true);
    });
  }, []);

  useEffect(() => {
    if (hydrated) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }, [data, hydrated]);

  const value = useMemo<StoreValue>(
    () => ({
      data,
      hydrated,
      // Saving your own dates is what turns the sample into your plan.
      updateProfile: (profile) => setData((current) => ({ ...current, profile, sample: false })),
      addJob: (job) => setData((current) => ({ ...current, jobs: [normalizeJob(job), ...current.jobs] })),
      updateJob: (job) =>
        setData((current) => ({
          ...current,
          jobs: current.jobs.map((item) => (item.id === job.id ? normalizeJob(job) : item)),
        })),
      removeJob: (id) =>
        setData((current) => ({ ...current, jobs: current.jobs.filter((job) => job.id !== id) })),
      setPathCheck: (pathId, ticks) =>
        setData((current) => ({ ...current, pathChecks: { ...(current.pathChecks ?? {}), [pathId]: ticks } })),
      updateLife: (life) => setData((current) => ({ ...current, life })),
      replaceAll: (next) => setData(normalizeData(next)),
      resetDemo: (name) => setData((current) => {
        const sample = structuredClone(demoData);
        return { ...sample, profile: { ...sample.profile, studentName: (name ?? current.profile.studentName).trim() || SAMPLE_NAME } };
      }),
    }),
    [data, hydrated],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useCompassStore() {
  const value = useContext(StoreContext);
  if (!value) throw new Error("useCompassStore must be used inside CompassStoreProvider");
  return value;
}

const noopSubscribe = () => () => {};

/**
 * The life half for today. `day` is null until the page is running in the browser, so prerendered
 * HTML never carries a build-time date. Hours from an earlier week are shown as zero and are reset
 * in the saved data the next time the student changes something.
 */
export function useLife() {
  const { data, hydrated, updateLife } = useCompassStore();
  const clientDay = useSyncExternalStore(noopSubscribe, today, () => null);
  const day = hydrated ? clientDay : null;
  const life = useMemo(() => (day ? rollWeek(data.life ?? defaultLife(day), day) : null), [data.life, day]);
  return { day, life, updateLife };
}
