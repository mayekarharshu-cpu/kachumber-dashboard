import { query } from "@/lib/db";
import { n, inr, inrShort, count, pct, pickRange, type Params } from "@/lib/format";
import { prepare, PageHeader, RangeTabs, ErrorNotice, errText } from "../ui";
import StatusDonut, { type StatusPart } from "../status-donut";

export const dynamic = "force-dynamic";

type Kpi = {
  orders: number; booked: number; sales: string | null; not_in_unitee: number; pending: number; in_transit: number; ndr: number;
  lost: number; unknown: number; delivered: number; rto: number; returned: number; cancelled: number; delayed: number;
};
type Prev = { orders: number; booked: number; sales: string | null; delivered: number; rto: number; returned: number };

const KPI_SQL = `SELECT
    COUNT(*)::int AS orders,
    COUNT(*) FILTER (WHERE stage <> 'cancelled')::int AS booked,
    SUM(gross) FILTER (WHERE stage <> 'cancelled') AS sales,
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
    COUNT(*) FILTER (WHERE delayed)::int AS delayed
  FROM order_facts WHERE order_date >= $1 AND order_date < $2 AND NOT is_exchange`;

/** Change vs the previous period of the same length. `upIsGood` picks the colour; the arrow carries direction. */
function Delta({ now, before, kind = "pct", upIsGood = true }: { now: number; before: number | null; kind?: "pct" | "pp"; upIsGood?: boolean }) {
  if (before === null || !isFinite(before) || (kind === "pct" && before === 0)) return null;
  const change = kind === "pct" ? ((now - before) / before) * 100 : now - before;
  const rounded = Math.round(change * 10) / 10;
  if (Math.abs(rounded) < 0.1) return <span className="delta flat" title="Same as previous period">→ 0{kind === "pp" ? " pp" : "%"}</span>;
  const up = rounded > 0;
  const text = `${Math.abs(kind === "pct" ? Math.round(change) : rounded)}${kind === "pp" ? " pp" : "%"}`;
  return <span className={`delta ${up === upIsGood ? "good" : "bad"}`} title="vs previous period of the same length">{up ? "↑" : "↓"} {text}</span>;
}

export default async function Overview({ searchParams = {} }: { searchParams?: Params }) {
  await prepare();
  const range = pickRange(searchParams.range, "30d");
  const params: Params = { range: range.key === "30d" ? undefined : range.key };
  const until = new Date(Date.now() + 86_400_000).toISOString();
  const prevSince = range.days ? new Date(Date.now() - 2 * range.days * 86_400_000).toISOString() : null;

  let kpi: Kpi | null = null;
  let prev: Prev | null = null;
  let openTickets = 0;
  let pickup = { total: 0, overdue: 0 };
  let newReturns = 0;
  let error = "";
  try {
    const [k, p, t, pk] = await Promise.all([
      query<Kpi>(KPI_SQL, [range.since, until]),
      prevSince ? query<Prev>(KPI_SQL, [prevSince, range.since]) : Promise.resolve({ rows: [] as Prev[] }),
      query<{ c: number }>(`SELECT COUNT(*)::int AS c FROM unitee_tickets WHERE LOWER(COALESCE(status, '')) NOT IN ('resolved', 'closed')`),
      // Every pickup-pending order, whatever the period: the same list as the Pickup pending page.
      query<{ total: number; overdue: number }>(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE pickup_deadline < NOW())::int AS overdue
        FROM order_facts WHERE stage = 'pending'`)
    ]);
    kpi = k.rows[0] ?? null; prev = p.rows[0] ?? null; openTickets = n(t.rows[0]?.c);
    newReturns = n((await query<{ c: number }>("SELECT COUNT(*)::int AS c FROM return_requests WHERE status = 'requested'")).rows[0]?.c);
    pickup = { total: n(pk.rows[0]?.total), overdue: n(pk.rows[0]?.overdue) };
  } catch (e) { error = errText(e); }

  const shipped = n(kpi?.in_transit) + n(kpi?.ndr) + n(kpi?.lost) + n(kpi?.delivered) + n(kpi?.rto) + n(kpi?.returned);
  const closed = n(kpi?.delivered) + n(kpi?.rto) + n(kpi?.returned);
  const aov = n(kpi?.booked) ? n(kpi?.sales) / n(kpi?.booked) : 0;
  const rtoRate = closed ? (n(kpi?.rto) / closed) * 100 : 0;
  const prevClosed = prev ? n(prev.delivered) + n(prev.rto) + n(prev.returned) : 0;
  const prevAov = prev && n(prev.booked) ? n(prev.sales) / n(prev.booked) : null;
  const prevRto = prev && prevClosed ? (n(prev.rto) / prevClosed) * 100 : null;

  // Links open the Orders page with the same period, so the counts match.
  const orders = (stage: string) => `/orders?stage=${stage}${range.key !== "30d" ? `&range=${range.key}` : ""}`;

  const parts: StatusPart[] = [
    { key: "delivered", label: "Delivered", count: n(kpi?.delivered), tone: "good", href: orders("delivered") },
    { key: "in_transit", label: "In transit", count: n(kpi?.in_transit), tone: "info", href: orders("in_transit") },
    { key: "ndr", label: "NDR (delivery failed)", count: n(kpi?.ndr), tone: "warning", href: orders("ndr") },
    { key: "rto", label: "RTO + returns", count: n(kpi?.rto) + n(kpi?.returned), tone: "serious", href: orders("rto") },
    { key: "lost", label: "Lost", count: n(kpi?.lost), tone: "critical", href: orders("lost") },
    { key: "pending", label: "Pickup pending", count: n(kpi?.pending), tone: "grey1", href: orders("pending") },
    { key: "not_in_unitee", label: "Not in Unitee", count: n(kpi?.not_in_unitee), tone: "grey2", href: orders("not_in_unitee") },
    { key: "unknown", label: "No status", count: n(kpi?.unknown), tone: "grey3", href: orders("unknown") },
    { key: "cancelled", label: "Cancelled", count: n(kpi?.cancelled), tone: "grey4", href: orders("cancelled") }
  ];

  const actions = [
    { label: "Delayed orders", count: n(kpi?.delayed), href: orders("delayed"), urgent: true },
    { label: "NDR · delivery failed", count: n(kpi?.ndr), href: orders("ndr"), urgent: true },
    { label: "Lost by courier", count: n(kpi?.lost), href: orders("lost"), urgent: true },
    { label: pickup.overdue ? `Pickup pending · ${pickup.overdue} past deadline` : "Pickup pending (all dates)", count: pickup.total, href: "/pickup", urgent: pickup.overdue > 0 },
    { label: "Not in Unitee yet", count: n(kpi?.not_in_unitee), href: orders("not_in_unitee"), urgent: false },
    { label: "Exchange / return requests to review", count: newReturns, href: "/returns", urgent: true },
    { label: "Open Unitee tickets", count: openTickets, href: "/tickets", urgent: false }
  ];

  return <>
    <PageHeader big title={<>Kachumber<br />Operations Panel</>} kicker="Orders · Fulfilment · Operations · Finance" />
    <RangeTabs path="/" params={params} current={range.key} fallback="30d" />
    <ErrorNotice error={error} />

    <section className="kpis" aria-label={`Headline numbers · ${range.label}`}>
      <article className="kpi">
        <div className="kpiLabel">Total orders</div>
        <div className="kpiRow"><div className="kpiValue">{count(kpi?.orders)}</div><Delta now={n(kpi?.orders)} before={prev ? n(prev.orders) : null} /></div>
        <div className="kpiSub">{range.label}{range.days ? ` · vs previous ${range.label}` : ""}</div>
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
        <div className="kpiRow"><div className="kpiValue">{closed ? `${rtoRate.toFixed(1)}%` : "—"}</div><Delta now={rtoRate} before={prevRto} kind="pp" upIsGood={false} /></div>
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
            <div className="shipBig">{count(shipped)}</div>
            <dl className="shipList">
              <div><dt>Delivered</dt><dd>{count(kpi?.delivered)} <span className="muted">{pct(n(kpi?.delivered), closed)}</span></dd></div>
              <div><dt>In transit</dt><dd>{count(kpi?.in_transit)}</dd></div>
              <div><dt>NDR</dt><dd>{count(kpi?.ndr)}</dd></div>
              <div><dt>RTO + returns</dt><dd>{count(n(kpi?.rto) + n(kpi?.returned))}</dd></div>
              {n(kpi?.lost) > 0 && <div><dt>Lost</dt><dd>{count(kpi?.lost)}</dd></div>}
            </dl>
          </div>
        </section>
        <section className="panel">
          <h2>Pending actions</h2>
          <ul className="actions">
            {actions.filter((a) => a.count > 0).map((a) => <li key={a.label}>
              <a href={a.href}><span className={`badge ${a.urgent ? "urgent" : ""}`}>{count(a.count)}</span><span>{a.label}</span><span className="arrow" aria-hidden="true">→</span></a>
            </li>)}
            {!actions.some((a) => a.count > 0) && <li className="muted">Nothing waiting.</li>}
          </ul>
        </section>
      </div>
    </div>
  </>;
}
