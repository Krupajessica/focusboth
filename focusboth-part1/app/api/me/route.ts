import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { accountsEnabled } from "@/lib/accounts";
import type { CompassData } from "@/lib/types";

const MAX_BYTES = 200_000;

/** One row per student. The id comes from the sign-in service; no email or password is stored here. */
async function db() {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  const { neon } = await import("@neondatabase/serverless");
  const sql = neon(url);
  await sql`create table if not exists student_data (
    user_id text primary key,
    data jsonb not null,
    updated_at timestamptz not null default now()
  )`;
  return sql;
}

/** The signed-in student's id, or a ready-made refusal. A student can only ever reach their own row. */
async function student() {
  if (!accountsEnabled()) return { error: NextResponse.json({ error: "Accounts are not switched on." }, { status: 503 }) };
  const { userId } = await auth();
  if (!userId) return { error: NextResponse.json({ error: "Log in first." }, { status: 401 }) };
  const sql = await db();
  if (!sql) return { error: NextResponse.json({ error: "No database is configured." }, { status: 503 }) };
  return { userId, sql };
}

function looksLikeCompassData(value: unknown): value is CompassData {
  const data = value as CompassData | null;
  return Boolean(data && typeof data === "object" && data.profile && typeof data.profile.eadEndDate === "string" && Array.isArray(data.jobs));
}

export async function GET() {
  const me = await student();
  if ("error" in me) return me.error;
  const rows = (await me.sql`select data, updated_at from student_data where user_id = ${me.userId}`) as Array<{ data: CompassData; updated_at: string }>;
  return NextResponse.json({ data: rows[0]?.data ?? null, updatedAt: rows[0]?.updated_at ?? null });
}

export async function PUT(request: Request) {
  const me = await student();
  if ("error" in me) return me.error;
  const text = await request.text();
  if (text.length > MAX_BYTES) return NextResponse.json({ error: "Too much data to save." }, { status: 413 });
  let body: { data?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!looksLikeCompassData(body.data)) return NextResponse.json({ error: "Unexpected data shape." }, { status: 400 });
  await me.sql`insert into student_data (user_id, data) values (${me.userId}, ${JSON.stringify(body.data)}::jsonb)
    on conflict (user_id) do update set data = excluded.data, updated_at = now()`;
  return NextResponse.json({ saved: true });
}

/** "Delete my saved data": removes the student's row. Their login itself is managed by the sign-in service. */
export async function DELETE() {
  const me = await student();
  if ("error" in me) return me.error;
  await me.sql`delete from student_data where user_id = ${me.userId}`;
  return NextResponse.json({ deleted: true });
}
