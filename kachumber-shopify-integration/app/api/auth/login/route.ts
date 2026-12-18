import { NextRequest, NextResponse } from "next/server";
import { createSessionValue, SESSION_COOKIE } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const { password } = await request.json().catch(() => ({ password: "" }));
  const expected = process.env.DASHBOARD_PASSWORD;
  if (!expected || !process.env.SESSION_SECRET) {
    return NextResponse.json({ error: "Dashboard authentication is not configured." }, { status: 503 });
  }
  if (typeof password !== "string" || password.length === 0 || password !== expected) {
    return NextResponse.json({ error: "Incorrect password." }, { status: 401 });
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, createSessionValue(), {
    httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 7 * 24 * 60 * 60
  });
  return response;
}
