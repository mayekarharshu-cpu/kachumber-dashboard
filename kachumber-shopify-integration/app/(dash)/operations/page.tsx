import { query } from "@/lib/db";
import { n, count, day, ageDays, pickRange, pickPage, searchTerm, PAYMENTS, PAGE_SIZE, type Params } from "@/lib/format";
import { prepare, PageHeader, Stage, Pager, Select, SearchBox, ErrorNotice, errText, withParams } from "../../ui";
import FilterBar from "../../filter-bar";

export const dynamic = "force-dynamic";

// Everything that needs someone to act: delayed (any stage), NDR and lost.
const BASE = "(delayed OR stage IN ('ndr','lost'))";
const STAGE_OPTIONS: Record<string, { label: string; sql: string | null }> = {
  all: { label: "All", sql: null },
  pending: { label: "Not shipped / not picked up", sql: "stage = 'pending'" },
  not_in_unitee: { label: "Not in Unitee", sql: "stage = 'not_in_unitee'" },
  in_transit: { label: "Stuck in transit", sql: "stage = 'in_transit'" },
  ndr: { label: "NDR (delivery failed)", sql: "stage = 'ndr'" },
  lost: { label: "Lost", sql: "stage = 'lost'" }
};
const SORTS: Record<string, { label: string; sql: string }> = {
  oldest: { label: "Oldest first", sql: "order_date ASC NULLS LAST, order_id" },
  newest: { label: "Newest first", sql: "order_date DESC NULLS LAST, order_id" }
};
const RANGE_OPTIONS: Record<string, string> = { "30d": "Last 30 days", "120d": "Last 120 days", all: "All time" };
// What the "Why" column shows; the reason filter matches the same text.
const WHY = "COALESCE(CASE WHEN stage = 'ndr' AND NOT delayed THEN COALESCE(tracking_status, 'Delivery failed') END, delay_reason, 'Delivery failed')";

type Row = {
  order_id: string; order_name: string; order_date: string | null; payment_method: string | null; stage: string; why: string;
  last_scan_status: string | null; last_scan_location: string | null; awb: string | null; courier: string | null;
};

export default async function OperationsPage({ searchParams = {} }: { searchParams?: Params }) {
  await prepare();
  const range = pickRange(searchParams.range, "120d", ["30d", "120d", "all"]);
  const stage = searchParams.stage && STAGE_OPTIONS[searchParams.stage] ? searchParams.stage : "all";
  const pay = searchParams.pay && PAYMENTS[searchParams.pay] ? searchParams.pay : "all";
  const sort = searchParams.sort && SORTS[searchParams.sort] ? searchParams.sort : "oldest";
  const reason = (searchParams.reason ?? "").slice(0, 200);
  const q = (searchParams.q ?? "").trim();
  const page = pickPage(searchParams.page);
  const params: Params = { range: range.key === "120d" ? undefined : range.key, stage: stage === "all" ? undefined : stage,
    pay: pay === "all" ? undefined : pay, sort: sort === "oldest" ? undefined : sort, reason: reason || undefined, q: q || undefined };

  // Filters shared by the list and the reason chips (everything except the reason itself).
  const where = [BASE, "order_date >= $1"]; // exchange shipments included: they can get stuck too
  const args: unknown[] = [range.since];
  if (STAGE_OPTIONS[stage].sql) where.push(`(${STAGE_OPTIONS[stage].sql})`);
  if (pay !== "all") { args.push(pay); where.push(`payment_method = $${args.length}`); }
  const term = searchTerm(q);
  if (term) { args.push(term); const i = args.length; where.push(`(order_name ILIKE $${i} OR order_id ILIKE $${i} OR awb ILIKE $${i} OR last_scan_location ILIKE $${i})`); }
  const baseSql = where.map((w) => `(${w})`).join(" AND ");
  const listArgs = [...args];
  let listSql = baseSql;
  if (reason) { listArgs.push(reason); listSql += ` AND ${WHY} = $${listArgs.length}`; }

  let rows: Row[] = [];
  let total = 0;
  let reasons: { why: string; c: number }[] = [];
  let error = "";
  try {
    const [r, c, rs] = await Promise.all([
      query<Row>(`SELECT order_id, order_name, order_date, payment_method, stage, ${WHY} AS why,
          last_scan_status, last_scan_location, awb, courier
        FROM order_profit WHERE ${listSql} ORDER BY ${SORTS[sort].sql}
        LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`, listArgs),
      query<{ c: number }>(`SELECT COUNT(*)::int AS c FROM order_profit WHERE ${listSql}`, listArgs),
      query<{ why: string; c: number }>(`SELECT ${WHY} AS why, COUNT(*)::int AS c FROM order_profit WHERE ${baseSql}
        GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 12`, args)
    ]);
    rows = r.rows; total = n(c.rows[0]?.c); reasons = rs.rows;
  } catch (e) { error = errText(e); }

  const hasFilters = stage !== "all" || pay !== "all" || !!q || !!reason || range.key !== "120d" || sort !== "oldest";

  return <>
    <PageHeader title="Operations" kicker="Delayed, NDR and lost orders · oldest first" />
    <FilterBar hasFilters={hasFilters}>
      <SearchBox value={q} placeholder="Order number, AWB, Unitee ID or hub" />
      <Select name="stage" label="Problem" value={stage} fallback="all" options={Object.fromEntries(Object.entries(STAGE_OPTIONS).map(([k, v]) => [k, v.label]))} />
      <Select name="pay" label="Payment" value={pay} fallback="all" options={PAYMENTS} />
      <Select name="range" label="Ordered" value={range.key} fallback="120d" options={RANGE_OPTIONS} />
      <Select name="sort" label="Sort" value={sort} fallback="oldest" options={Object.fromEntries(Object.entries(SORTS).map(([k, v]) => [k, v.label]))} />
      {reason && <input type="hidden" name="reason" value={reason} />}
    </FilterBar>
    <ErrorNotice error={error} />

    {reasons.length > 0 && <div className="chips" aria-label="Filter by reason">
      <span className="chipsLabel">Why</span>
      {reasons.map((x) => <a key={x.why} href={withParams("/operations", params, { reason: reason === x.why ? undefined : x.why })}
        className={`chip ${reason === x.why ? "on" : ""}`} aria-pressed={reason === x.why}>{x.why} <b>{count(x.c)}</b></a>)}
    </div>}

    <div className="tableWrap"><table><thead><tr>
      <th>Order</th><th>Ordered</th><th>Age</th><th>Payment</th><th>Stage</th><th>Why</th><th>Last scan</th><th>Courier · AWB</th>
    </tr></thead><tbody>
      {rows.map((o) => <tr key={o.order_id}>
        <td><b>{o.order_name}</b></td><td>{day(o.order_date)}</td><td>{ageDays(o.order_date) ?? "—"}d</td><td>{o.payment_method || "—"}</td>
        <td><Stage stage={o.stage} /></td><td className="wrap">{o.why}</td>
        <td className="wrap">{o.last_scan_status ? `${o.last_scan_status}${o.last_scan_location ? ` · ${o.last_scan_location}` : ""}` : "—"}</td>
        <td className="wrap">{[o.courier, o.awb].filter(Boolean).join(" · ") || "—"}</td>
      </tr>)}
      {!rows.length && <tr><td colSpan={8}>{hasFilters ? "Nothing matches these filters." : "Nothing needs attention right now."}</td></tr>}
    </tbody></table></div>
    <Pager path="/operations" params={params} page={page} total={total} />
    <p className="muted">Delayed means: not shipped 3+ days after ordering, in transit 8+ days, not in Unitee after 2 days, on Unitee&apos;s delayed list, or lost by the courier.</p>
  </>;
}
