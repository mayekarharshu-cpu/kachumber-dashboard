import { cookies } from "next/headers";
import { createHmac, timingSafeEqual } from "crypto";

const COOKIE = "kachumber_session";

function signature(expiry: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters");
  return createHmac("sha256", secret).update(expiry).digest("hex");
}

export function createSessionValue() {
  const expiry = String(Date.now() + 7 * 24 * 60 * 60 * 1000);
  return `${expiry}.${signature(expiry)}`;
}

export function isValidSession(value?: string) {
  if (!value) return false;
  const [expiry, supplied] = value.split(".");
  if (!expiry || !supplied || Number(expiry) < Date.now()) return false;
  try {
    const expected = signature(expiry);
    const a = Buffer.from(supplied, "hex");
    const b = Buffer.from(expected, "hex");
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export async function hasDashboardSession() {
  const jar = await cookies();
  return isValidSession(jar.get(COOKIE)?.value);
}

export const SESSION_COOKIE = COOKIE;
