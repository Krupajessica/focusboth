import { NextResponse } from "next/server";
import { askBuddy, type BuddyTurn } from "@/lib/buddy";
import { defaultLife, rollWeek, type LifeData } from "@/lib/life";
import type { Job, VisaProfile } from "@/lib/types";

export const maxDuration = 45;

/**
 * POST /api/buddy  { message, history?, profile, jobs?, life?, day } -> { reply, actions, crisis, model }
 * Nothing is stored: the message is used to write one reply and then dropped.
 */
export async function POST(request: Request) {
  let body: { message?: unknown; history?: unknown; profile?: VisaProfile; jobs?: Job[]; life?: LifeData; day?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message || message.length > 1000) return NextResponse.json({ error: "Write 1 to 1000 characters." }, { status: 400 });
  if (!body.profile || typeof body.profile.eadEndDate !== "string" || typeof body.profile.studentName !== "string") {
    return NextResponse.json({ error: "profile is required" }, { status: 400 });
  }
  const day = typeof body.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.day) ? body.day : new Date().toISOString().slice(0, 10);
  const given = body.life && Array.isArray(body.life.goals) && Array.isArray(body.life.checkins) && Array.isArray(body.life.interests) ? body.life : defaultLife(day);
  const life = rollWeek({ ...given, city: typeof given.city === "string" ? given.city : "" }, day);
  const history: BuddyTurn[] = (Array.isArray(body.history) ? body.history : [])
    .filter((t): t is BuddyTurn => (t?.role === "user" || t?.role === "buddy") && typeof t?.text === "string")
    .map((t) => ({ role: t.role, text: t.text.slice(0, 1000) }))
    .slice(-8);
  try {
    const result = await askBuddy(message, history, { profile: body.profile, jobs: Array.isArray(body.jobs) ? body.jobs : [], life, day }, {
      groqKey: process.env.GROQ_API_KEY?.trim(),
      geminiKey: process.env.GEMINI_API_KEY?.trim(),
    });
    return NextResponse.json(result);
  } catch (err) {
    console.error("buddy failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Buddy could not reply right now.", detail: err instanceof Error ? err.message.slice(0, 400) : "" }, { status: 502 });
  }
}
