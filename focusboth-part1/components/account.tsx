"use client";

import { UserButton, useAuth } from "@clerk/nextjs";
import { useEffect, useRef, useState } from "react";
import { useCompassStore } from "./compass-store";
import type { CompassData } from "@/lib/types";

/**
 * Keeps the signed-in student's visa dates and tracked applications in their account.
 * First login: whatever is in this browser becomes the account's starting data.
 * Later logins, on any device: the account's saved data replaces what the browser shows.
 */
export function AccountSync() {
  const { isLoaded, userId } = useAuth();
  const { data, hydrated, replaceAll, resetDemo } = useCompassStore();
  const [ready, setReady] = useState(false);
  const lastSaved = useRef("");
  const wasSignedIn = useRef(false);

  useEffect(() => {
    if (!isLoaded || !hydrated) return;
    if (!userId) {
      // Signed out on this device: do not leave one student's data on screen for the next person.
      if (wasSignedIn.current) resetDemo();
      wasSignedIn.current = false;
      queueMicrotask(() => setReady(false));
      return;
    }
    wasSignedIn.current = true;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/me");
        if (!response.ok || cancelled) return;
        const payload = (await response.json()) as { data: CompassData | null };
        if (cancelled) return;
        if (payload.data) {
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
  }, [isLoaded, hydrated, userId]);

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
      resetDemo();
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
