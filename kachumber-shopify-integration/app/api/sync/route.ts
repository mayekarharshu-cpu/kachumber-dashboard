import { NextResponse } from "next/server";
import { hasDashboardSession } from "@/lib/auth";
import { runSync } from "@/lib/sync";

export const runtime = "nodejs";
export const maxDuration = 60;

// Manual "Sync now" from the dashboard. Each call does up to ~50s of work; the
// button calls again while `more` is true (first backfill of ~12k orders).
export async function POST() {
  if (!await hasDashboardSession()) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await runSync(50_000));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown sync error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
