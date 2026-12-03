"use client";

import { UserButton, useAuth, useUser } from "@clerk/nextjs";
import { useEffect, useRef, useState } from "react";
import { useCompassStore } from "./compass-store";
import { demoData } from "@/lib/demo-data";
import type { CompassData } from "@/lib/types";

/** Which account the data kept in this browser belongs to. Another account never gets to see it. */
const OWNER_KEY = "focusboth-owner";

/** Saved data that is still the untouched built-in sample (accounts created before samples were labelled). */
function untouchedSample(data: CompassData) {
  // Compared field by field: the database returns the fields in a different order than they were saved.
  const saved = data.profile as Record<string, unknown>;
  const sample = demoData.profile as Record<string, unknown>;
  return Object.keys(sample).every((key) => key === "studentName" || saved[key] === sample[key]);
}

/** The placeholder name the sample carried before it was replaced. An account that still shows it, and is not that person's, gets its own name. */
const OLD_SAMPLE_NAME = "Jessica";

/**
 * Keeps the signed-in student's visa dates and tracked applications in their account.
 * First login: the account starts with the built-in sample, labelled as a sample and under the student's own name.
 * Later logins, on any device: the account's saved data replaces what the browser shows.
 * Data left in this browser by a different account is never shown to, or saved into, another account.
 */
export function AccountSync() {
  const { isLoaded, userId } = useAuth();
  const { isLoaded: userLoaded, user } = useUser();
  const { data, hydrated, replaceAll, resetDemo } = useCompassStore();
  const [ready, setReady] = useState(false);
  const lastSaved = useRef("");
  const wasSignedIn = useRef(false);

  useEffect(() => {
    if (!isLoaded || !userLoaded || !hydrated) return;
    if (!userId) {
      // Signed out on this device: do not leave one student's data in this browser for the next person.
      if (wasSignedIn.current || window.localStorage.getItem(OWNER_KEY)) resetDemo("");
      window.localStorage.removeItem(OWNER_KEY);
      wasSignedIn.current = false;
      queueMicrotask(() => setReady(false));
      return;
    }
    wasSignedIn.current = true;
    const firstName = user?.firstName?.trim() || "";
    // Whatever this browser holds belongs to someone else (or to nobody) unless it is marked as this account's.
    const mine = window.localStorage.getItem(OWNER_KEY) === userId;
    if (!mine) {
      window.localStorage.removeItem("focusboth-growth-goals-v1"); // goals an earlier version kept per browser, not per account
      resetDemo(firstName);
      window.localStorage.setItem(OWNER_KEY, userId);
    }
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/me");
        if (!response.ok || cancelled) return;
        const payload = (await response.json()) as { data: CompassData | null };
        if (cancelled) return;
        const ownName = new RegExp(OLD_SAMPLE_NAME, "i").test(`${user?.fullName ?? ""} ${user?.primaryEmailAddress?.emailAddress ?? ""}`);
        if (payload.data && untouchedSample(payload.data)) {
          // Saved before samples were labelled: show it as the sample it is, under this student's own name.
          replaceAll({ ...payload.data, sample: true, profile: { ...payload.data.profile, studentName: firstName || "Student" } });
        } else if (payload.data && payload.data.profile.studentName === OLD_SAMPLE_NAME && !ownName) {
          // Their own dates, but still under the old placeholder name: put their own name on it.
          replaceAll({ ...payload.data, profile: { ...payload.data.profile, studentName: firstName || "Student" } });
        } else if (payload.data) {
          lastSaved.current = JSON.stringify(payload.data);
          replaceAll(payload.data);
        }
        setReady(true);
      } catch {
        // Offline or database unreachable: keep working from this browser; nothing is overwritten.
      }
    })();
    return () => {
      cancelled = true;
    };
    // Runs when the signed-in student changes, not on every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded, userLoaded, hydrated, userId]);

  useEffect(() => {
    if (!ready || !userId) return;
    const text = JSON.stringify(data);
    if (text === lastSaved.current) return;
    const timer = setTimeout(() => {
      void fetch("/api/me", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data }) })
        .then((response) => {
          if (response.ok) lastSaved.current = text;
        })
        .catch(() => undefined);
    }, 800);
    return () => clearTimeout(timer);
  }, [data, ready, userId]);

  return null;
}

/** Account menu in the top bar (profile, log out). */
export function AccountButton() {
  const { isLoaded, userId } = useAuth();
  if (!isLoaded || !userId) return null;
  return <UserButton />;
}

/** Footer control: removes the student's saved row from the database, then resets this browser. */
export function DeleteMyData() {
  const { userId } = useAuth();
  const { resetDemo } = useCompassStore();
  const [state, setState] = useState<"idle" | "confirm" | "busy" | "done" | "failed">("idle");
  if (!userId) return null;

  async function remove() {
    setState("busy");
    try {
      const response = await fetch("/api/me", { method: "DELETE" });
      if (!response.ok) throw new Error("failed");
      resetDemo(undefined);
      setState("done");
    } catch {
      setState("failed");
    }
  }

  if (state === "confirm") {
    return (
      <span className="actions">
        <span>Delete your saved dates and applications? This cannot be undone.</span>
        <button className="btn danger" onClick={() => void remove()}>Yes, delete</button>
        <button className="btn secondary" onClick={() => setState("idle")}>Keep</button>
      </span>
    );
  }
  return (
    <button className="btn secondary" disabled={state === "busy"} onClick={() => setState("confirm")}>
      {state === "busy" ? "Deleting…" : state === "done" ? "Saved data deleted" : state === "failed" ? "Could not delete, try again" : "Delete my saved data"}
    </button>
  );
}
