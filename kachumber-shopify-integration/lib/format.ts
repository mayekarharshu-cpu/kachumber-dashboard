// Shared formatting and filter definitions for the dashboard pages.

export const n = (v: unknown) => Number(v ?? 0);
export const inr = (v: unknown) => "₹" + n(v).toLocaleString("en-IN", { maximumFractionDigits: 0 });
/** Headline tiles: crores shortened so the figure fits; the exact amount goes in a tooltip. */
export const inrShort = (v: unknown) => (n(v) >= 1e7 ? `₹${(n(v) / 1e7).toFixed(2)} Cr` : inr(v));
export const count = (v: unknown) => n(v).toLocaleString("en-IN");
export const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");
export const when = (v: string | null) => v ? new Date(v).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
export const day = (v: string | null) => v ? new Date(v).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "2-digit" }) : "—";
export const ageDays = (v: string | null) => v ? Math.floor((Date.now() - new Date(v).getTime()) / 86_400_000) : null;

export const RANGES: Record<string, { label: string; days: number | null }> = {
  today: { label: "Today", days: null },
  "7d": { label: "7 days", days: 7 },
  "30d": { label: "30 days", days: 30 },
  "90d": { label: "90 days", days: 90 },
  "120d": { label: "120 days", days: 120 },
  all: { label: "All time", days: null }
};

/** Midnight today in India (the store's day), as an ISO time. */
export function istMidnight(now = new Date()) {
  return new Date(`${now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })}T00:00:00+05:30`).toISOString();
}

export function pickRange(value: string | undefined, fallback: string, allowed = ["today", "7d", "30d", "90d", "all"]) {
  const key = value && allowed.includes(value) ? value : fallback;
  const r = RANGES[key];
  const since = key === "today" ? istMidnight() : r.days ? new Date(Date.now() - r.days * 86_400_000).toISOString() : "1970-01-01T00:00:00Z";
  return { key, label: r.label, days: r.days, since };
}

export const STAGES: Record<string, { label: string; tone: string }> = {
  delivered: { label: "Delivered", tone: "good" },
  in_transit: { label: "In transit", tone: "info" },
  ndr: { label: "NDR", tone: "warning" },
  rto: { label: "RTO", tone: "serious" },
  returned: { label: "Returned", tone: "serious" },
  lost: { label: "Lost", tone: "critical" },
  pending: { label: "Pickup pending", tone: "grey1" },
  not_in_unitee: { label: "Not in Unitee", tone: "grey2" },
  unknown: { label: "No status", tone: "grey3" },
  cancelled: { label: "Cancelled", tone: "grey4" }
};

/** Stage filter options. Each maps to a fixed SQL condition (never user text). */
export const STAGE_FILTERS: Record<string, { label: string; sql: string | null }> = {
  all: { label: "All stages", sql: null },
  delayed: { label: "Delayed", sql: "delayed" },
  unfulfilled: { label: "Unfulfilled (pickup pending + not in Unitee)", sql: "stage IN ('pending','not_in_unitee')" },
  pending: { label: "Pickup pending (not picked up)", sql: "stage = 'pending'" },
  not_in_unitee: { label: "Not in Unitee", sql: "stage = 'not_in_unitee'" },
  shipped: { label: "Shipped (all)", sql: "stage IN ('in_transit','ndr','lost','delivered','rto','returned')" },
  in_transit: { label: "In transit", sql: "stage = 'in_transit'" },
  ndr: { label: "NDR", sql: "stage = 'ndr'" },
  lost: { label: "Lost", sql: "stage = 'lost'" },
  delivered: { label: "Delivered", sql: "stage = 'delivered'" },
  rto: { label: "RTO + returns", sql: "stage IN ('rto','returned')" },
  unknown: { label: "No status", sql: "stage = 'unknown'" },
  cancelled: { label: "Cancelled", sql: "stage = 'cancelled'" }
};

export const PAYMENTS: Record<string, string> = { all: "All payments", COD: "COD", PREPAID: "Prepaid" };

export const PAGE_SIZE = 50;
export function pickPage(value: string | undefined) {
  const p = Math.floor(Number(value));
  return Number.isFinite(p) && p >= 1 && p <= 10_000 ? p : 1;
}

/** Search text for ILIKE: trimmed, capped, with LIKE wildcards escaped. */
export function searchTerm(value: string | undefined) {
  const t = (value ?? "").trim().slice(0, 80);
  return t ? `%${t.replace(/[\\%_]/g, (c) => "\\" + c)}%` : null;
}

export type Params = Record<string, string | undefined>;

/** Where the server code runs and where the database is (for the Sync page and /api/health). */
export function regions() {
  let db: string | null = null;
  try {
    const host = new URL(process.env.DATABASE_URL ?? "").hostname;
    const m = host.match(/\.([a-z0-9-]+)\.(aws|azure)\.neon\.tech$/);
    db = m ? `${m[2]} ${m[1]}` : /^(localhost|127\.0\.0\.1)$/.test(host) ? "local" : null;
  } catch { /* not configured */ }
  return { server: process.env.VERCEL_REGION ?? "local", database: db };
}
