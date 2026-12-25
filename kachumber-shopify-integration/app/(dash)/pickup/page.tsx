import { query } from "@/lib/db";
import { n, inr, count, day, when, ageDays, pickPage, PAYMENTS, PAGE_SIZE, type Params } from "@/lib/format";
import { pickupFilter, PICKUP_DUE, PICKUP_SORTS } from "@/lib/filters";
import { prepare, PageHeader, Pager, Select, SearchBox, ErrorNotice, errText, withParams } from "../../ui";
import FilterBar from "../../filter-bar";

export const dynamic = "force-dynamic";

const RANGE_OPTIONS: Record<string, string> = { all: "All dates", today: "Today", "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days" };

type Row = {
  order_id: string; order_name: string; order_date: string | null; payment_method: string | null; gross: string;
  awb: string | null; courier: string | null; pickup_deadline: string | null; is_exchange: boolean;
  reason: string | null; tracking_status: string | null; products: string | null;
};
type Summary = { total: number; overdue: number; today: number; no_courier: number; cod_value: string; cod: number; dropped: number };

/** Shopify admin link for an order: Unitee's order ID is Shopify's own order ID. */
function shopifyOrderLink(id: string) {
  const shop = (process.env.SHOPIFY_STORE_DOMAIN ?? "").replace(/\.myshopify\.com$/, "");
  return /^\d{10,}$/.test(id) && /^[a-z0-9-]+$/i.test(shop) ? `https://admin.shopify.com/store/${shop}/orders/${id}` : null;
}

function Deadline({ at }: { at: string | null }) {
  if (!at) return <span className="muted">—</span>;
  const ms = new Date(at).getTime() - Date.now();
  const days = Math.floor(Math.abs(ms) / 86_400_000);
  if (ms < 0) return <span className="flag">{day(at)} · {days ? `${days}d late` : "passed"}</span>;
  return <>{day(at)}{days === 0 ? <span className="muted"> · today</span> : null}</>;
}

export default async function PickupPage({ searchParams = {} }: { searchParams?: Params }) {
  await prepare();
  const f = pickupFilter(searchParams);
  const page = pickPage(searchParams.page);

  let rows: Row[] = [];
  let s: Summary = { total: 0, overdue: 0, today: 0, no_courier: 0, cod_value: "0", cod: 0, dropped: 0 };
  let listed = 0;
  let syncedAt: string | null = null;
  let error = "";
  try {
    const [r, c, sm, sy] = await Promise.all([
      query<Row>(`${f.select} WHERE ${f.whereSql} ORDER BY ${f.orderBy} LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`, f.args),
      query<{ c: number }>(`SELECT COUNT(*)::int AS c FROM order_facts o WHERE ${f.whereSql}`, f.args),
      query<Summary>(f.summarySql, f.args),
      query<{ at: string | null }>(`SELECT MAX(finished_at) AS at FROM sync_log WHERE source = 'unitee_active' AND ok`)
    ]);
    rows = r.rows; listed = n(c.rows[0]?.c); s = sm.rows[0] ?? s; syncedAt = sy.rows[0]?.at ?? null;
  } catch (e) { error = errText(e); }

  const chip = (key: string, label: string, v: number) =>
    <a className={`chip${f.due === key ? " on" : ""}`} href={withParams("/pickup", f.params, { due: key === "all" ? undefined : key, page: undefined })} aria-current={f.due === key ? "page" : undefined}>
      {label} <b>{count(v)}</b></a>;

  return <>
    <PageHeader title="Pickup pending" kicker="Orders on Unitee's pending list: no courier pickup yet" />
    <FilterBar hasFilters={f.hasFilters}>
      <SearchBox value={f.q} placeholder="Order number, Unitee ID or AWB" />
      <Select name="due" label="Deadline" value={f.due} fallback="all" options={Object.fromEntries(Object.entries(PICKUP_DUE).map(([k, v]) => [k, v.label]))} />
      <Select name="pay" label="Payment" value={f.pay} fallback="all" options={PAYMENTS} />
      <Select name="range" label="Ordered" value={f.range.key} fallback="all" options={RANGE_OPTIONS} />
      <Select name="sort" label="Sort" value={f.sort} fallback="deadline" options={Object.fromEntries(Object.entries(PICKUP_SORTS).map(([k, v]) => [k, v.label]))} />
    </FilterBar>
    <ErrorNotice error={error} />

    <nav className="chips" aria-label="Pickup deadline">
      {chip("all", "All", s.total)}
      {chip("overdue", "Deadline passed", s.overdue)}
      {chip("today", "Due today", s.today)}
      {chip("no_courier", "No courier yet", s.no_courier)}
      {s.dropped > 0 && chip("dropped", "Dropped from Unitee's list", s.dropped)}
    </nav>
    {f.due === "dropped" && <p className="notice soft">Unitee still shows these as &ldquo;Pickup Pending&rdquo;, but they are no longer on its pending list and nothing has moved for weeks: the courier never picked them up. They are not part of today&apos;s pickups; raise a Unitee ticket for any that still need to go out, or cancel them.</p>}
    <div className="summary">
      <span><b>{count(listed)}</b> {f.due === "all" ? "orders waiting for pickup" : f.due === "dropped" ? "dropped orders" : "shown"}</span>
      <span><b>{inr(s.cod_value)}</b> COD value in {count(s.cod)} orders</span>
      <span className="muted">Unitee&apos;s list as of {when(syncedAt)}</span>
      {listed > 0 && <a className="csvLink" href={withParams("/pickup/export", f.params, {})} download>Download CSV ↓</a>}
    </div>

    <div className="tableWrap"><table className="pinFirst"><thead><tr>
      <th>Shopify order</th><th>Unitee order ID</th><th>Ordered</th><th>Payment</th><th className="num">Value</th><th>Products</th>
      <th>AWB</th><th>Courier</th><th>Pickup deadline</th><th>Reason</th>
    </tr></thead><tbody>
      {rows.map((o) => <tr key={o.order_id}>
        <td>{(() => { const link = o.is_exchange ? null : shopifyOrderLink(o.order_id);
          return link ? <a href={link} target="_blank" rel="noreferrer"><b>{o.order_name}</b></a> : <b>{o.order_name}</b>; })()}
          {o.is_exchange && <span className="sku">exchange</span>}</td>
        <td className="mono">{o.order_id}</td>
        <td>{day(o.order_date)}<span className="sku">{ageDays(o.order_date) ?? "—"} days ago</span></td>
        <td>{o.payment_method || "—"}</td>
        <td className="num">{inr(o.gross)}</td>
        <td className="wrap">{o.products || <span className="muted">—</span>}</td>
        <td>{o.awb || <span className="flag">No AWB</span>}</td>
        <td>{o.courier || "—"}</td>
        <td><Deadline at={o.pickup_deadline} /></td>
        <td className="wrap">{o.reason || o.tracking_status || <span className="muted">—</span>}</td>
      </tr>)}
      {!rows.length && !error && <tr><td colSpan={10}>{f.hasFilters ? "No pickup-pending orders match these filters." : "Nothing waiting for pickup."}</td></tr>}
    </tbody></table></div>
    <Pager path="/pickup" params={f.params} page={page} total={listed} />
    <p className="muted">Shopify order is the store&apos;s order number (Unitee calls it the store order ID; click it to open the order in Shopify). Unitee order ID is the long number Unitee shows, which is also Shopify&apos;s own ID for the order. These are the orders on Unitee&apos;s pending list (printed or being printed, no courier scan yet), from every date unless you pick one. The deadline is Unitee&apos;s pickup deadline; &ldquo;No AWB&rdquo; means Unitee couldn&apos;t assign a courier yet. The list refreshes with every sync (the bar at the top syncs now).</p>
  </>;
}
