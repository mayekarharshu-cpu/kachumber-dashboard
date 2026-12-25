// Server-side building blocks shared by the dashboard pages.
import { redirect } from "next/navigation";
import { hasDashboardSession } from "@/lib/auth";
import { ensureSchema, query } from "@/lib/db";
import { STAGES, PAGE_SIZE, RANGES, count, type Params } from "@/lib/format";
import SyncButton from "./sync-button";

/** Every page: signed in, schema ready. */
export async function prepare() {
  if (!await hasDashboardSession()) redirect("/login");
  await ensureSchema();
}

export function Stage({ stage }: { stage: string }) {
  const s = STAGES[stage] ?? { label: stage, tone: "grey1" };
  return <span className="stage"><span className={`dot tone-${s.tone}`} aria-hidden="true" />{s.label}</span>;
}

export async function PageHeader({ title, kicker, big = false }: { title: React.ReactNode; kicker?: string; big?: boolean }) {
  let lastSyncAt: string | null = null;
  try {
    const r = await query<{ at: string | null }>("SELECT MAX(finished_at) AS at FROM sync_log");
    lastSyncAt = r.rows[0]?.at ? new Date(r.rows[0].at).toISOString() : null;
  } catch { /* shown as "Never synced" */ }
  return <header className={`head ${big ? "big" : ""}`}>
    <div>
      <h1>{title}</h1>
      {kicker && <p className="kicker">{kicker}</p>}
    </div>
    <SyncButton lastSyncAt={lastSyncAt} />
  </header>;
}

/** Link to the same page with some params changed (others kept, page reset unless given). */
export function withParams(path: string, params: Params, changes: Params) {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...params, page: undefined, ...changes })) if (v) next.set(k, v);
  const qs = next.toString();
  return qs ? `${path}?${qs}` : path;
}

export function RangeTabs({ path, params, current, fallback, options = ["today", "7d", "30d", "90d", "all"] }: { path: string; params: Params; current: string; fallback: string; options?: string[] }) {
  return <nav className="ranges" aria-label="Date range">
    {options.map((key) => <a key={key} href={withParams(path, params, { range: key === fallback ? undefined : key })} aria-current={key === current ? "page" : undefined}>{RANGES[key].label}</a>)}
  </nav>;
}

export function Pager({ path, params, page, total }: { path: string; params: Params; page: number; total: number }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (total === 0) return null;
  const from = (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);
  const link = (p: number) => withParams(path, params, { page: p > 1 ? String(p) : undefined });
  const nums = Array.from(new Set([1, page - 1, page, page + 1, pages].filter((p) => p >= 1 && p <= pages))).sort((a, b) => a - b);
  return <nav className="pager" aria-label="Pages">
    <span className="muted">{count(from)}–{count(to)} of {count(total)}</span>
    <div className="pageLinks">
      {page > 1 ? <a href={link(page - 1)} rel="prev">← Prev</a> : <span className="disabled">← Prev</span>}
      {nums.map((p, i) => <span key={p} className="pageNum">
        {i > 0 && p - nums[i - 1] > 1 && <span className="gap">…</span>}
        {p === page ? <span aria-current="page" className="current">{p}</span> : <a href={link(p)}>{p}</a>}
      </span>)}
      {page < pages ? <a href={link(page + 1)} rel="next">Next →</a> : <span className="disabled">Next →</span>}
    </div>
  </nav>;
}

export function Select({ name, value, options, label, fallback }: { name: string; value: string; options: Record<string, string>; label: string; fallback: string }) {
  return <label className="field"><span>{label}</span>
    <select name={name} defaultValue={value} data-default={fallback}>
      {Object.entries(options).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
    </select>
  </label>;
}

export function SearchBox({ value, placeholder }: { value: string; placeholder: string }) {
  return <label className="field grow"><span>Search</span>
    <input type="search" name="q" defaultValue={value} placeholder={placeholder} autoComplete="off" />
  </label>;
}

export function ErrorNotice({ error }: { error: string }) {
  return error ? <div className="notice">Database error: {error}</div> : null;
}

export const errText = (e: unknown) => (e instanceof Error ? e.message : "Database error");
