import { redirect } from "next/navigation";
import { hasDashboardSession } from "@/lib/auth";
import { ensureSchema, query } from "@/lib/db";
import SyncButton from "./sync-button";
import SideNav from "./side-nav";
import StatusDonut, { type StatusPart } from "./status-donut";

export const dynamic = "force-dynamic";

const RANGES: Record<string, { label: string; days: number | null }> = {
  "7d": { label: "7 days", days: 7 },
  "30d": { label: "30 days", days: 30 },
  "90d": { label: "90 days", days: 90 },
  all: { label: "All time", days: null }
};

const STAGES: Record<string, { label: string; tone: string }> = {
  not_in_unitee: { label: "Not in Unitee", tone: "grey2" },
  pending: { label: "Not shipped", tone: "grey1" },
  in_transit: { label: "In transit", tone: "info" },
  ndr: { label: "NDR", tone: "warning" },
  lost: { label: "Lost", tone: "critical" },
  unknown: { label: "No status", tone: "grey3" },
  delivered: { label: "Delivered", tone: "good" },
  rto: { label: "RTO", tone: "serious" },
  returned: { label: "Returned", tone: "serious" },
  cancelled: { label: "Cancelled", tone: "grey4" }
};

type Kpi = {
  orders: number; not_in_unitee: number; pending: number; in_transit: number; ndr: number; lost: number; unknown: number; delivered: number;
  rto: number; returned: number; cancelled: number; delayed: number; settled: number; est_cost: number;
  revenue: string | null; cost: string | null; profit: string | null; cod_pending: string | null;
  sales: string | null; booked: number;
};
type Prev = { orders: number; sales: string | null; booked: number; delivered: number; rto: number; returned: number };
type OrderRow = {
  order_id: string; order_name: string; order_date: string | null; payment_method: string | null; stage: string;
  gross: string; fulfilment_cost: string; return_cost: string; credits: string; profit: string; settled: boolean;
  delayed: boolean; delay_reason: string | null; tracking_status: string | null; last_scan_status: string | null;
  last_scan_location: string | null; awb: string | null; cost_from_wallet: boolean; in_unitee: boolean;
};
type Ticket = {
  ticket_id: string; order_ref: string | null; order_name: string | null; category: string | null; status: string | null;
  expected_resolution: string | null; summary: string | null; created_at: string | null; has_admin_reply: boolean;
};
type TicketCat = { category: string; total: number; open: number };
type Adjustment = { occurred_at: string | null; raw_type: string | null; amount_signed: string; order_id: string | null };
type SyncRow = { source: string; finished_at: string; ok: boolean; detail: Record<string, unknown> };

const n = (v: unknown) => Number(v ?? 0);
const inr = (v: unknown) => "₹" + n(v).toLocaleString("en-IN", { maximumFractionDigits: 0 });
/** Headline tiles: crores shortened so the figure fits; the exact amount is in the tooltip. */
const inrShort = (v: unknown) => n(v) >= 1e7 ? `₹${(n(v) / 1e7).toFixed(2)} Cr` : inr(v);
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");
const when = (v: string | null) => v ? new Date(v).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
const day = (v: string | null) => v ? new Date(v).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "2-digit" }) : "—";
const ageDays = (v: string | null) => v ? Math.floor((Date.now() - new Date(v).getTime()) / 86_400_000) : null;

function Stage({ stage }: { stage: string }) {
  const s = STAGES[stage] ?? { label: stage, tone: "grey1" };
  return <span className="stage"><span className={`dot tone-${s.tone}`} aria-hidden="true" />{s.label}</span>;
}

/** Change vs the previous period of the same length. `upIsGood` picks the colour; the arrow carries direction. */
function Delta({ now, before, kind = "pct", upIsGood = true }: { now: number; before: number | null; kind?: "pct" | "pp"; upIsGood?: boolean }) {
  if (before === null || !isFinite(before) || (kind === "pct" && before === 0)) return null;
  const change = kind === "pct" ? ((now - before) / before) * 100 : now - before;
  const rounded = Math.round(change * 10) / 10;
  if (Math.abs(rounded) < 0.1) return <span className="delta flat" title="Same as previous period">→ 0{kind === "pp" ? " pp" : "%"}</span>;
  const up = rounded > 0;
  const good = up === upIsGood;
  const text = `${Math.abs(kind === "pct" ? Math.round(change) : rounded)}${kind === "pp" ? " pp" : "%"}`;
  return <span className={`delta ${good ? "good" : "bad"}`} title="vs previous period of the same length">{up ? "↑" : "↓"} {text}</span>;
}

const KPI_SQL = `SELECT
          COUNT(*)::int AS orders,
          COUNT(*) FILTER (WHERE stage <> 'cancelled')::int AS booked,
          SUM(gross) FILTER (WHERE stage <> 'cancelled') AS sales,
          COUNT(*) FILTER (WHERE stage = 'delivered')::int AS delivered,
          COUNT(*) FILTER (WHERE stage = 'rto')::int AS rto,
          COUNT(*) FILTER (WHERE stage = 'returned')::int AS returned
        FROM order_profit WHERE order_date >= $1 AND order_date < $2 AND NOT is_exchange`;

export default async function Home({ searchParams }: { searchParams?: { range?: string } }) {
  if (!await hasDashboardSession()) redirect("/login");
  const rangeKey = searchParams?.range && RANGES[searchParams.range] ? searchParams.range : "30d";
  const range = RANGES[rangeKey];
  const since = range.days ? new Date(Date.now() - range.days * 86_400_000).toISOString() : "1970-01-01T00:00:00Z";
  const prevSince = range.days ? new Date(Date.now() - 2 * range.days * 86_400_000).toISOString() : null;

  let kpi: Kpi | null = null;
  let prev: Prev | null = null;
  let attention: OrderRow[] = [];
  let recent: OrderRow[] = [];
  let tickets: Ticket[] = [];
  let ticketCats: TicketCat[] = [];
  let syncs: SyncRow[] = [];
  let sweep: { at: string } | null = null;
  let adjustments: Adjustment[] = [];
  let adjustmentTotal = 0;
  let dbError = "";
  try {
    await ensureSchema();
    const [k, a, r, t, tc, s, sw, adj, pv] = await Promise.all([
      query<Kpi>(`SELECT
          COUNT(*)::int AS orders,
          COUNT(*) FILTER (WHERE stage = 'not_in_unitee')::int AS not_in_unitee,
          COUNT(*) FILTER (WHERE stage = 'pending')::int AS pending,
          COUNT(*) FILTER (WHERE stage = 'in_transit')::int AS in_transit,
          COUNT(*) FILTER (WHERE stage = 'ndr')::int AS ndr,
          COUNT(*) FILTER (WHERE stage = 'lost')::int AS lost,
          COUNT(*) FILTER (WHERE stage = 'unknown')::int AS unknown,
          COUNT(*) FILTER (WHERE stage = 'delivered')::int AS delivered,
          COUNT(*) FILTER (WHERE stage = 'rto')::int AS rto,
          COUNT(*) FILTER (WHERE stage = 'returned')::int AS returned,
          COUNT(*) FILTER (WHERE stage = 'cancelled')::int AS cancelled,
          COUNT(*) FILTER (WHERE delayed)::int AS delayed,
          COUNT(*) FILTER (WHERE settled AND in_unitee)::int AS settled,
          COUNT(*) FILTER (WHERE settled AND in_unitee AND NOT cost_from_wallet)::int AS est_cost,
          SUM(revenue) FILTER (WHERE settled AND in_unitee) AS revenue,
          SUM(fulfilment_cost + return_cost - credits) FILTER (WHERE settled AND in_unitee) AS cost,
          SUM(profit) FILTER (WHERE settled AND in_unitee) AS profit,
          SUM(cod_pending) AS cod_pending,
          COUNT(*) FILTER (WHERE stage <> 'cancelled')::int AS booked,
          SUM(gross) FILTER (WHERE stage <> 'cancelled') AS sales
        FROM order_profit WHERE order_date >= $1 AND NOT is_exchange`, [since]),
      query<OrderRow>(`SELECT * FROM order_profit
        WHERE (delayed OR stage = 'ndr') AND order_date >= NOW() - INTERVAL '120 days'
        ORDER BY order_date ASC NULLS LAST LIMIT 150`),
      query<OrderRow>(`SELECT * FROM order_profit WHERE order_date >= $1 AND NOT is_exchange ORDER BY order_date DESC NULLS LAST LIMIT 100`, [since]),
      query<Ticket>(`SELECT t.ticket_id, t.order_ref, o.order_name, t.category, t.status, t.expected_resolution, t.summary,
          t.created_at, t.has_admin_reply
        FROM unitee_tickets t LEFT JOIN order_overview o ON o.order_id = t.order_ref
        WHERE LOWER(COALESCE(t.status, '')) NOT IN ('resolved', 'closed')
        ORDER BY t.created_at ASC LIMIT 100`),
      query<TicketCat>(`SELECT COALESCE(category, 'Other') AS category, COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE LOWER(COALESCE(status, '')) NOT IN ('resolved', 'closed'))::int AS open
        FROM unitee_tickets WHERE created_at >= $1 GROUP BY 1 ORDER BY 2 DESC`, [since]),
      query<SyncRow>(`SELECT DISTINCT ON (source) source, finished_at, ok, detail FROM sync_log ORDER BY source, id DESC`),
      query<{ value: { at: string } }>(`SELECT value FROM sync_state WHERE key = 'unitee_sweep_last_complete'`),
      query<Adjustment>(`SELECT occurred_at, raw_type, amount_signed, order_id FROM unitee_wallet_lines
        WHERE kind IN ('adjustment', 'other') AND occurred_at >= $1 ORDER BY occurred_at DESC`, [since]),
      prevSince ? query<Prev>(KPI_SQL, [prevSince, since]) : Promise.resolve({ rows: [] as Prev[] })
    ]);
    prev = pv.rows[0] ?? null;
    kpi = k.rows[0];
    attention = a.rows;
    recent = r.rows;
    tickets = t.rows;
    ticketCats = tc.rows;
    syncs = s.rows;
    sweep = sw.rows[0]?.value ?? null;
    adjustments = adj.rows;
    adjustmentTotal = adjustments.reduce((sum, x) => sum + n(x.amount_signed), 0);
  } catch (e) { dbError = e instanceof Error ? e.message : "Database error"; }

  const lastSyncAt = syncs.reduce<string | null>((latest, s) => {
    const at = s.finished_at ? new Date(s.finished_at).toISOString() : null;
    return at && (!latest || at > latest) ? at : latest;
  }, null);
  const shipped = n(kpi?.in_transit) + n(kpi?.ndr) + n(kpi?.lost) + n(kpi?.delivered) + n(kpi?.rto) + n(kpi?.returned);
  const closedShipments = n(kpi?.delivered) + n(kpi?.rto) + n(kpi?.returned);
  const margin = n(kpi?.revenue) > 0 ? `${Math.round((n(kpi?.profit) / n(kpi?.revenue)) * 100)}% margin` : "";
  const aov = n(kpi?.booked) ? n(kpi?.sales) / n(kpi?.booked) : 0;
  const rtoRate = closedShipments ? (n(kpi?.rto) / closedShipments) * 100 : 0;
  const prevClosed = prev ? n(prev.delivered) + n(prev.rto) + n(prev.returned) : 0;
  const prevAov = prev && n(prev.booked) ? n(prev.sales) / n(prev.booked) : null;
  const prevRto = prev && prevClosed ? (n(prev.rto) / prevClosed) * 100 : null;
  const vsLabel = range.days ? `vs previous ${range.label}` : "";

  const parts: StatusPart[] = [
    { key: "delivered", label: "Delivered", count: n(kpi?.delivered), tone: "good" },
    { key: "in_transit", label: "In transit", count: n(kpi?.in_transit), tone: "info" },
    { key: "ndr", label: "NDR (delivery failed)", count: n(kpi?.ndr), tone: "warning" },
    { key: "rto", label: "RTO + returns", count: n(kpi?.rto) + n(kpi?.returned), tone: "serious" },
    { key: "lost", label: "Lost", count: n(kpi?.lost), tone: "critical" },
    { key: "pending", label: "Not picked up", count: n(kpi?.pending), tone: "grey1" },
    { key: "not_in_unitee", label: "Not in Unitee", count: n(kpi?.not_in_unitee), tone: "grey2" },
    { key: "unknown", label: "No status", count: n(kpi?.unknown), tone: "grey3" },
    { key: "cancelled", label: "Cancelled", count: n(kpi?.cancelled), tone: "grey4" }
  ];

  const actions = [
    { label: "Delayed orders", count: n(kpi?.delayed), href: "#operations", urgent: true },
    { label: "NDR · delivery failed", count: n(kpi?.ndr), href: "#operations", urgent: true },
    { label: "Lost by courier", count: n(kpi?.lost), href: "#operations", urgent: true },
    { label: "Not picked up (Unitee)", count: n(kpi?.pending), href: "#operations", urgent: false },
    { label: "Not in Unitee yet", count: n(kpi?.not_in_unitee), href: "#operations", urgent: false },
    { label: "Open Unitee tickets", count: tickets.length, href: "#tickets", urgent: false },
    { label: "No status (old orders)", count: n(kpi?.unknown), href: "#orders", urgent: false }
  ];

  return <div className="app">
    <SideNav />
    <main className="main">
    <header className="head" id="overview">
      <div>
        <h1>Kachumber<br />Operations Panel</h1>
        <p className="kicker">Orders · Fulfilment · Operations · Finance</p>
      </div>
      <SyncButton lastSyncAt={lastSyncAt} />
    </header>

    <nav className="ranges" aria-label="Date range">
      {Object.entries(RANGES).map(([key, r]) => <a key={key} href={`?range=${key}`} aria-current={key === rangeKey ? "page" : undefined}>{r.label}</a>)}
    </nav>
    {dbError && <div className="notice">Database error: {dbError}</div>}

    <section className="kpis" aria-label={`Headline numbers · ${range.label}`}>
      <article className="kpi">
        <div className="kpiLabel">Total orders</div>
        <div className="kpiRow"><div className="kpiValue">{n(kpi?.orders).toLocaleString("en-IN")}</div><Delta now={n(kpi?.orders)} before={prev ? n(prev.orders) : null} /></div>
        <div className="kpiSub">{range.label}{vsLabel ? ` · ${vsLabel}` : ""}</div>
      </article>
      <article className="kpi">
        <div className="kpiLabel">Sales</div>
        <div className="kpiRow"><div className="kpiValue" title={inr(kpi?.sales)}>{inrShort(kpi?.sales)}</div><Delta now={n(kpi?.sales)} before={prev ? n(prev.sales) : null} /></div>
        <div className="kpiSub">order value, excl. cancelled</div>
      </article>
      <article className="kpi">
        <div className="kpiLabel">AOV</div>
        <div className="kpiRow"><div className="kpiValue">{inr(aov)}</div><Delta now={aov} before={prevAov} /></div>
        <div className="kpiSub">average order value</div>
      </article>
      <article className="kpi">
        <div className="kpiLabel">RTO rate</div>
        <div className="kpiRow"><div className="kpiValue">{closedShipments ? `${rtoRate.toFixed(1)}%` : "—"}</div><Delta now={rtoRate} before={prevRto} kind="pp" upIsGood={false} /></div>
        <div className="kpiSub">of delivered + RTO + returned</div>
      </article>
    </section>

    <div className="statusGrid">
      <section className="panel">
        <h2>Order status · {range.label}</h2>
        <StatusDonut parts={parts} total={n(kpi?.orders)} />
      </section>
      <div className="stack">
        <section className="panel">
          <h2>Fulfilment (shipped)</h2>
          <div className="ship">
            <div className="shipBig">{shipped.toLocaleString("en-IN")}</div>
            <dl className="shipList">
              <div><dt>Delivered</dt><dd>{n(kpi?.delivered).toLocaleString("en-IN")} <span className="muted">{pct(n(kpi?.delivered), closedShipments)}</span></dd></div>
              <div><dt>In transit</dt><dd>{n(kpi?.in_transit).toLocaleString("en-IN")}</dd></div>
              <div><dt>NDR</dt><dd>{n(kpi?.ndr).toLocaleString("en-IN")}</dd></div>
              <div><dt>RTO + returns</dt><dd>{(n(kpi?.rto) + n(kpi?.returned)).toLocaleString("en-IN")}</dd></div>
              {n(kpi?.lost) > 0 && <div><dt>Lost</dt><dd>{n(kpi?.lost).toLocaleString("en-IN")}</dd></div>}
            </dl>
          </div>
        </section>
        <section className="panel">
          <h2>Pending actions</h2>
          <ul className="actions">
            {actions.filter((a) => a.count > 0).map((a) => <li key={a.label}>
              <a href={a.href}><span className={`badge ${a.urgent ? "urgent" : ""}`}>{a.count.toLocaleString("en-IN")}</span><span>{a.label}</span><span className="arrow" aria-hidden="true">→</span></a>
            </li>)}
            {!actions.some((a) => a.count > 0) && <li className="muted">Nothing waiting.</li>}
          </ul>
        </section>
      </div>
    </div>

    <section className="section" id="operations">
      <h2>Needs attention · delayed &amp; NDR</h2>
      <div className="tableWrap"><table><thead><tr><th>Order</th><th>Ordered</th><th>Age</th><th>Payment</th><th>Stage</th><th>Why</th><th>Last scan</th><th>AWB</th></tr></thead><tbody>
        {attention.map((o) => <tr key={o.order_id}>
          <td>{o.order_name}</td><td>{day(o.order_date)}</td><td>{ageDays(o.order_date) ?? "—"}d</td><td>{o.payment_method || "—"}</td>
          <td><Stage stage={o.stage} /></td><td className="wrap">{o.stage === "ndr" && !o.delayed ? (o.tracking_status || "Delivery failed") : o.delay_reason || "—"}</td>
          <td className="wrap">{o.last_scan_status ? `${o.last_scan_status}${o.last_scan_location ? ` · ${o.last_scan_location}` : ""}` : "—"}</td><td>{o.awb || "—"}</td>
        </tr>)}
        {!attention.length && <tr><td colSpan={8}>Nothing delayed right now.</td></tr>}
      </tbody></table></div>
    </section>

    <section className="section" id="tickets">
      <h2>Open Unitee tickets</h2>
      <div className="tableWrap"><table><thead><tr><th>Ticket</th><th>Raised</th><th>Order</th><th>Category</th><th>Status</th><th>Asked for</th><th>Details</th></tr></thead><tbody>
        {tickets.map((t) => <tr key={t.ticket_id}>
          <td>{t.ticket_id}</td><td>{day(t.created_at)}</td><td>{t.order_name || t.order_ref || "—"}</td><td>{t.category || "—"}</td>
          <td>{t.status || "—"}{t.has_admin_reply ? " · replied" : ""}</td><td className="wrap">{t.expected_resolution || "—"}</td><td className="wrap">{t.summary || "—"}</td>
        </tr>)}
        {!tickets.length && <tr><td colSpan={7}>No open tickets.</td></tr>}
      </tbody></table></div>
      {ticketCats.length > 0 && <div className="tableWrap narrow"><table><thead><tr><th>Ticket category · {range.label}</th><th className="num">Raised</th><th className="num">Open</th></tr></thead><tbody>
        {ticketCats.map((c) => <tr key={c.category}><td>{c.category}</td><td className="num">{c.total}</td><td className="num">{c.open}</td></tr>)}
      </tbody></table></div>}
    </section>

    <section className="section" id="orders">
      <h2>Orders · {range.label} (latest 100)</h2>
      <div className="tableWrap"><table><thead><tr><th>Order</th><th>Ordered</th><th>Payment</th><th>Stage</th><th className="num">Order value</th><th className="num">Unitee cost</th><th className="num">Fees / credits</th><th className="num">Profit</th></tr></thead><tbody>
        {recent.map((o) => <tr key={o.order_id}>
          <td>{o.order_name}</td><td>{day(o.order_date)}</td><td>{o.payment_method || "—"}</td><td><Stage stage={o.stage} /></td>
          <td className="num">{inr(o.gross)}</td>
          <td className="num">{o.in_unitee ? inr(o.fulfilment_cost) + (o.cost_from_wallet ? "" : "*") : "—"}</td>
          <td className="num">{[n(o.return_cost) ? `−${inr(o.return_cost)} fees` : "", n(o.credits) ? `+${inr(o.credits)} credit` : ""].filter(Boolean).join(" · ") || "—"}</td>
          <td className="num">{o.settled && o.in_unitee ? inr(o.profit) : <span className="muted">pending</span>}</td>
        </tr>)}
        {!recent.length && <tr><td colSpan={8}>No orders yet. Use “Sync Shopify + Unitee”.</td></tr>}
      </tbody></table></div>
      <p className="muted">* cost taken from Unitee&apos;s order price; it switches to the exact wallet charge once wallet history is synced. Profit is shown once an order is settled (delivered, RTO, returned or cancelled). Payment-gateway fees, ad spend and COD remittance fees are not included.</p>
    </section>

    <section className="section" id="finance">
      <h2>Profit · {range.label}</h2>
      <div className="grid">
        <article className="card"><div className="label">Net profit</div><div className="value">{inr(kpi?.profit)}</div><div className="sub">{margin || "on settled orders"}</div></article>
        <article className="card"><div className="label">Revenue collected</div><div className="value">{inr(kpi?.revenue)}</div><div className="sub">{n(kpi?.settled)} settled orders</div></article>
        <article className="card"><div className="label">Unitee costs</div><div className="value">{inr(kpi?.cost)}</div><div className="sub">print + shipping + RTO/return fees − credit notes</div></article>
        <article className="card"><div className="label">COD still to collect</div><div className="value">{inr(kpi?.cod_pending)}</div><div className="sub">COD orders not yet delivered</div></article>
        <article className="card"><div className="label">Other wallet entries</div><div className="value">{adjustmentTotal < 0 ? "−" : ""}{inr(Math.abs(adjustmentTotal))}</div><div className="sub">{adjustments.length} not tied to an order · not in profit</div></article>
      </div>
      {n(kpi?.est_cost) > 0 && <p className="muted">{n(kpi?.est_cost)} settled orders use Unitee&apos;s order price as cost because their wallet charge isn&apos;t synced yet.</p>}
    </section>

    {adjustments.length > 0 && <section className="section">
      <h2>Unitee wallet entries not tied to an order · {range.label}</h2>
      <p className="muted">Debit notes, neck-label charges, manual credits and reversals. Check these by hand; they are left out of profit because Unitee doesn&apos;t say which orders they belong to.</p>
      <div className="tableWrap narrow"><table><thead><tr><th>Date</th><th>Unitee entry</th><th className="num">Amount</th></tr></thead><tbody>
        {adjustments.slice(0, 50).map((x, i) => <tr key={i}><td>{when(x.occurred_at)}</td><td>{x.raw_type || "—"}{x.order_id ? ` · ${x.order_id}` : ""}</td><td className="num">{n(x.amount_signed) < 0 ? "−" : "+"}{inr(Math.abs(n(x.amount_signed)))}</td></tr>)}
      </tbody></table></div>
    </section>}

    <section className="section" id="sync">
      <h2>Sync status</h2>
      <div className="tableWrap narrow"><table><thead><tr><th>Source</th><th>Last run</th><th>Result</th></tr></thead><tbody>
        {syncs.map((s) => <tr key={s.source}><td>{s.source}</td><td>{when(s.finished_at)}</td><td className="wrap">{s.ok ? ((s.detail as { complete?: boolean })?.complete === false ? "OK · more to fetch" : "OK") : `Error: ${String((s.detail as { error?: string })?.error ?? "")}`}</td></tr>)}
        {!syncs.length && <tr><td colSpan={3}>Never synced.</td></tr>}
      </tbody></table></div>
      <p className="muted">Full pass over all Unitee orders last completed: {sweep ? when(sweep.at) : "not yet"}. Syncs run every 30 minutes and whenever the dashboard is opened.</p>
    </section>
    </main>
  </div>;
}
