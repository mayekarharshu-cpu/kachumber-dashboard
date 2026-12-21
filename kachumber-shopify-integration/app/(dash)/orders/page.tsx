import { query } from "@/lib/db";
import { n, inr, count, day, pickRange, pickPage, searchTerm, STAGE_FILTERS, PAYMENTS, PAGE_SIZE, type Params } from "@/lib/format";
import { prepare, PageHeader, Stage, Pager, Select, SearchBox, ErrorNotice, errText } from "../../ui";
import FilterBar from "../../filter-bar";

export const dynamic = "force-dynamic";

const SORTS: Record<string, { label: string; sql: string }> = {
  newest: { label: "Newest first", sql: "order_date DESC NULLS LAST, order_id" },
  oldest: { label: "Oldest first", sql: "order_date ASC NULLS LAST, order_id" },
  value: { label: "Highest value", sql: "gross DESC, order_date DESC" },
  profit: { label: "Lowest profit (settled)", sql: "CASE WHEN settled AND in_unitee THEN profit END ASC NULLS LAST, order_date DESC" }
};
const RANGE_OPTIONS: Record<string, string> = { "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", all: "All time" };

type Row = {
  order_id: string; order_name: string; order_date: string | null; payment_method: string | null; stage: string;
  gross: string; fulfilment_cost: string; return_cost: string; credits: string; profit: string; settled: boolean;
  in_unitee: boolean; cost_from_wallet: boolean; delayed: boolean; delay_reason: string | null; tracking_status: string | null; awb: string | null;
};

export default async function OrdersPage({ searchParams = {} }: { searchParams?: Params }) {
  await prepare();
  const range = pickRange(searchParams.range, "30d");
  const stage = searchParams.stage && STAGE_FILTERS[searchParams.stage] ? searchParams.stage : "all";
  const pay = searchParams.pay && PAYMENTS[searchParams.pay] ? searchParams.pay : "all";
  const sort = searchParams.sort && SORTS[searchParams.sort] ? searchParams.sort : "newest";
  const q = (searchParams.q ?? "").trim();
  const page = pickPage(searchParams.page);
  const params: Params = { range: range.key === "30d" ? undefined : range.key, stage: stage === "all" ? undefined : stage,
    pay: pay === "all" ? undefined : pay, sort: sort === "newest" ? undefined : sort, q: q || undefined };

  const where = ["NOT is_exchange", "order_date >= $1"];
  const args: unknown[] = [range.since];
  if (STAGE_FILTERS[stage].sql) where.push(`(${STAGE_FILTERS[stage].sql})`);
  if (pay !== "all") { args.push(pay); where.push(`payment_method = $${args.length}`); }
  const term = searchTerm(q);
  if (term) { args.push(term); const i = args.length; where.push(`(order_name ILIKE $${i} OR order_id ILIKE $${i} OR awb ILIKE $${i})`); }
  const whereSql = where.join(" AND ");

  let rows: Row[] = [];
  let summary = { total: 0, value: 0, profit: 0, settled: 0 };
  let error = "";
  try {
    const [r, s] = await Promise.all([
      query<Row>(`SELECT order_id, order_name, order_date, payment_method, stage, gross, fulfilment_cost, return_cost, credits,
          profit, settled, in_unitee, cost_from_wallet, delayed, delay_reason, tracking_status, awb
        FROM order_profit WHERE ${whereSql} ORDER BY ${SORTS[sort].sql}
        LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`, args),
      query<{ total: number; value: string; profit: string; settled: number }>(`SELECT COUNT(*)::int AS total,
          COALESCE(SUM(gross) FILTER (WHERE stage <> 'cancelled'), 0) AS value,
          COALESCE(SUM(profit) FILTER (WHERE settled AND in_unitee), 0) AS profit,
          COUNT(*) FILTER (WHERE settled AND in_unitee)::int AS settled
        FROM order_profit WHERE ${whereSql}`, args)
    ]);
    rows = r.rows;
    const t = s.rows[0];
    summary = { total: n(t?.total), value: n(t?.value), profit: n(t?.profit), settled: n(t?.settled) };
  } catch (e) { error = errText(e); }

  const hasFilters = stage !== "all" || pay !== "all" || !!q || range.key !== "30d" || sort !== "newest";

  return <>
    <PageHeader title="Orders" kicker="Every Shopify + Unitee order · search, filter and profit" />
    <FilterBar hasFilters={hasFilters}>
      <SearchBox value={q} placeholder="Order number, AWB or Unitee ID" />
      <Select name="stage" label="Stage" value={stage} fallback="all" options={Object.fromEntries(Object.entries(STAGE_FILTERS).map(([k, v]) => [k, v.label]))} />
      <Select name="pay" label="Payment" value={pay} fallback="all" options={PAYMENTS} />
      <Select name="range" label="Ordered" value={range.key} fallback="30d" options={RANGE_OPTIONS} />
      <Select name="sort" label="Sort" value={sort} fallback="newest" options={Object.fromEntries(Object.entries(SORTS).map(([k, v]) => [k, v.label]))} />
    </FilterBar>
    <ErrorNotice error={error} />

    <div className="summary">
      <span><b>{count(summary.total)}</b> orders</span>
      <span><b>{inr(summary.value)}</b> order value</span>
      <span><b>{inr(summary.profit)}</b> profit on {count(summary.settled)} settled</span>
    </div>

    <div className="tableWrap"><table><thead><tr>
      <th>Order</th><th>Ordered</th><th>Payment</th><th>Stage</th><th>Status / reason</th><th>AWB</th>
      <th className="num">Order value</th><th className="num">Unitee cost</th><th className="num">Fees / credits</th><th className="num">Profit</th>
    </tr></thead><tbody>
      {rows.map((o) => <tr key={o.order_id}>
        <td><b>{o.order_name}</b></td><td>{day(o.order_date)}</td><td>{o.payment_method || "—"}</td><td><Stage stage={o.stage} /></td>
        <td className="wrap">{o.delayed && o.delay_reason ? <span className="flag">{o.delay_reason}</span> : o.tracking_status || "—"}</td>
        <td>{o.awb || "—"}</td>
        <td className="num">{inr(o.gross)}</td>
        <td className="num">{o.in_unitee ? inr(o.fulfilment_cost) + (o.cost_from_wallet ? "" : "*") : "—"}</td>
        <td className="num">{[n(o.return_cost) ? `−${inr(o.return_cost)}` : "", n(o.credits) ? `+${inr(o.credits)}` : ""].filter(Boolean).join(" · ") || "—"}</td>
        <td className={`num ${o.settled && o.in_unitee && n(o.profit) < 0 ? "neg" : ""}`}>{o.settled && o.in_unitee ? inr(o.profit) : <span className="muted">pending</span>}</td>
      </tr>)}
      {!rows.length && <tr><td colSpan={10}>{hasFilters ? "No orders match these filters." : "No orders yet. Use “Sync Shopify + Unitee”."}</td></tr>}
    </tbody></table></div>
    <Pager path="/orders" params={params} page={page} total={summary.total} />
    <p className="muted">* cost from Unitee&apos;s order price until the exact wallet charge is synced. Fees / credits: RTO and return fees (−) and Unitee credit notes (+). Profit appears once an order is settled (delivered, RTO, returned or cancelled); it leaves out payment-gateway fees, ad spend and COD remittance fees.</p>
  </>;
}
