import { query } from "@/lib/db";
import { when, regions } from "@/lib/format";
import { prepare, PageHeader, ErrorNotice, errText } from "../../ui";

export const dynamic = "force-dynamic";

const NAMES: Record<string, string> = {
  shopify: "Shopify orders",
  unitee_active: "Unitee live orders",
  unitee_tickets: "Unitee tickets",
  unitee_wallet: "Unitee wallet",
  unitee_all_orders: "Unitee full pass (all orders)"
};

type SyncRow = { source: string; finished_at: string; ok: boolean; detail: Record<string, unknown> };
type LogRow = { id: number; source: string; finished_at: string; ok: boolean; detail: Record<string, unknown> };

export default async function SyncPage() {
  await prepare();
  const reg = regions();
  let latest: SyncRow[] = [];
  let recentErrors: LogRow[] = [];
  let sweep: { at: string } | null = null;
  let facts: { at: string } | null = null;
  let error = "";
  // One tiny query, timed: the round trip between the server code and the database.
  let pingMs: number | null = null;
  try {
    const t0 = Date.now();
    await query("SELECT 1");
    pingMs = Date.now() - t0;
  } catch { /* shown as unknown */ }
  try {
    const [s, e, sw, fr] = await Promise.all([
      query<SyncRow>(`SELECT DISTINCT ON (source) source, finished_at, ok, detail FROM sync_log ORDER BY source, id DESC`),
      query<LogRow>(`SELECT id, source, finished_at, ok, detail FROM sync_log WHERE NOT ok ORDER BY id DESC LIMIT 20`),
      query<{ value: { at: string } }>(`SELECT value FROM sync_state WHERE key = 'unitee_sweep_last_complete'`),
      query<{ value: { at: string } }>(`SELECT value FROM sync_state WHERE key = 'facts_refreshed_at'`)
    ]);
    latest = s.rows; recentErrors = e.rows; sweep = sw.rows[0]?.value ?? null; facts = fr.rows[0]?.value ?? null;
  } catch (e) { error = errText(e); }

  const result = (s: { ok: boolean; detail: Record<string, unknown> }) => s.ok
    ? ((s.detail as { complete?: boolean })?.complete === false ? "OK · more to fetch" : "OK")
    : `Error: ${String((s.detail as { error?: string })?.error ?? "")}`;

  return <>
    <PageHeader title="Sync status" kicker="Shopify + Unitee · runs every 30 minutes" />
    <ErrorNotice error={error} />
    <div className="tableWrap narrow"><table><thead><tr><th>Source</th><th>Last run</th><th>Result</th></tr></thead><tbody>
      {latest.map((s) => <tr key={s.source}><td>{NAMES[s.source] ?? s.source}</td><td>{when(s.finished_at)}</td><td className="wrap">{result(s)}</td></tr>)}
      {!latest.length && <tr><td colSpan={3}>Never synced.</td></tr>}
    </tbody></table></div>
    <p className="muted">Full pass over all Unitee orders last completed: {sweep ? when(sweep.at) : "not yet"}. Dashboard figures last rebuilt: {facts ? when(facts.at) : "not yet"}.</p>

    <section className="section">
      <h2>Speed</h2>
      <div className="tableWrap narrow"><table><tbody>
        <tr><td>Server code runs in</td><td>{reg.server}</td></tr>
        <tr><td>Database is in</td><td>{reg.database ?? "unknown"}</td></tr>
        <tr><td>One database round trip</td><td>{pingMs === null ? "—" : `${pingMs} ms`}{pingMs !== null && pingMs > 60 && reg.server !== "local" ? " · slow: the server and database are far apart" : ""}</td></tr>
      </tbody></table></div>
      <p className="muted">Each page asks the database a few questions, so the round trip matters. It should be under ~20 ms when the server runs in the same region as the database (Vercel → Settings → Functions → Function Region).</p>
    </section>

    <section className="section">
      <h2>How syncing works</h2>
      <ul className="plain">
        <li><b>Every 30 minutes</b> a GitHub timer runs the sync. If it fails, GitHub emails the repo owner.</li>
        <li><b>When the dashboard is opened</b> and the data is over 10 minutes old, it syncs by itself.</li>
        <li><b>Every day at 03:00 IST</b> Vercel runs it as a backup, and the full re-read of every Unitee order happens about once a day.</li>
        <li>Unitee has no official API: the sync signs in as the Kachumber account and only reads. If Unitee changes its website, errors show up here.</li>
      </ul>
    </section>

    {recentErrors.length > 0 && <section className="section">
      <h2>Recent errors</h2>
      <div className="tableWrap"><table><thead><tr><th>When</th><th>Source</th><th>Error</th></tr></thead><tbody>
        {recentErrors.map((x) => <tr key={x.id}><td>{when(x.finished_at)}</td><td>{NAMES[x.source] ?? x.source}</td><td className="wrap">{String((x.detail as { error?: string })?.error ?? "")}</td></tr>)}
      </tbody></table></div>
    </section>}
  </>;
}
