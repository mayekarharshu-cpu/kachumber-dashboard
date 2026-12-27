import { query } from "@/lib/db";
import { n, count, day, pickPage, searchTerm, PAGE_SIZE, type Params } from "@/lib/format";
import { DEFAULT_SETTINGS, getSettings, STATUSES } from "@/lib/returns";
import { setupProblems } from "@/lib/returns-admin";
import { prepare, PageHeader, Pager, Select, SearchBox, ErrorNotice, errText, withParams } from "../../ui";
import FilterBar from "../../filter-bar";
import { settingsAction } from "./actions";

export const dynamic = "force-dynamic";

const OPEN = ["requested", "approved", "pickup_scheduled", "picked_up", "received"];
type Row = { id: string; ref: string; order_name: string; type: string; status: string; created_at: string; pickup_date: string | null; charge: number; charge_status: string; items: string | null };

export default async function ReturnsPage({ searchParams = {} }: { searchParams?: Params }) {
  await prepare();
  const status = searchParams.status && (STATUSES[searchParams.status] || searchParams.status === "all") ? searchParams.status : "open";
  const type = ["exchange", "return"].includes(searchParams.type ?? "") ? searchParams.type! : "";
  const q = (searchParams.q ?? "").trim();
  const page = pickPage(searchParams.page);
  const params: Params = { status: status === "open" ? undefined : status, type: type || undefined, q: q || undefined };
  const where = ["TRUE"]; const args: unknown[] = [];
  if (status !== "all") { args.push(status === "open" ? OPEN : [status]); where.push(`r.status = ANY($${args.length})`); }
  if (type) { args.push(type); where.push(`r.type = $${args.length}`); }
  const term = searchTerm(q);
  if (term) { args.push(term); where.push(`(r.ref ILIKE $${args.length} OR r.order_name ILIKE $${args.length} OR r.order_id ILIKE $${args.length})`); }

  let rows: Row[] = [], total = 0, error = "", settings = DEFAULT_SETTINGS;
  let counts: Record<string, number> = {};
  let problems: string[] = [];
  try {
    const [r, c, cs, st, pr] = await Promise.all([
      query<Row>(`SELECT r.id, r.ref, r.order_name, r.type, r.status, r.created_at, to_char(r.pickup_date, 'YYYY-MM-DD') AS pickup_date, r.charge::float AS charge, r.charge_status,
          (SELECT STRING_AGG(i.title || COALESCE(' · ' || i.variant_title, '') || COALESCE(' → ' || i.new_variant_title, ''), ', ' ORDER BY i.id) FROM return_items i WHERE i.request_id = r.id) AS items
        FROM return_requests r WHERE ${where.join(" AND ")} ORDER BY (r.status = 'requested') DESC, r.created_at ${status === "open" ? "ASC" : "DESC"} LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`, args),
      query<{ c: number }>(`SELECT COUNT(*)::int AS c FROM return_requests r WHERE ${where.join(" AND ")}`, args),
      query<{ status: string; c: number }>("SELECT status, COUNT(*)::int AS c FROM return_requests GROUP BY 1"),
      getSettings(), setupProblems()
    ]);
    rows = r.rows; total = n(c.rows[0]?.c); counts = Object.fromEntries(cs.rows.map((x) => [x.status, x.c])); settings = st; problems = pr;
  } catch (e) { error = errText(e); }
  const open = OPEN.reduce((t, k) => t + (counts[k] ?? 0), 0);

  return <>
    <PageHeader title="Returns" kicker="Exchange and store credit requests from kachumber.in/apps/returns" />
    {searchParams.problem && <div className="notice" role="alert">{searchParams.problem.slice(0, 300)}</div>}
    {searchParams.ok && <div className="notice soft" role="status">{searchParams.ok.slice(0, 200)}</div>}
    {problems.map((p) => <div key={p} className="notice soft"><b>Customers can't use the portal yet.</b> {p} See README_RETURNS.md.</div>)}
    <FilterBar hasFilters={status !== "open" || !!type || !!q}>
      <SearchBox value={q} placeholder="Request, order number or ID" />
      <Select name="status" label="Status" value={status} fallback="open" options={{ open: "Open", ...Object.fromEntries(Object.entries(STATUSES).map(([k, v]) => [k, v.label])), all: "All" }} />
      <Select name="type" label="Type" value={type} fallback="" options={{ "": "All types", exchange: "Exchange", return: "Store credit" }} />
    </FilterBar>
    <ErrorNotice error={error} />
    <div className="chips">
      {[["open", "Open", open], ...OPEN.map((k) => [k, STATUSES[k].label, counts[k] ?? 0])].map(([k, label, c]) =>
        <a key={k} className={`chip ${status === k ? "on" : ""}`} href={withParams("/returns", params, { status: k === "open" ? undefined : String(k) })}>{label} <b>{count(Number(c))}</b></a>)}
    </div>
    <div className="tableWrap"><table className="pinFirst"><thead><tr><th>Request</th><th>Order</th><th>Type</th><th>Status</th><th>Asked</th><th>Items</th><th>Pickup</th><th>Charge</th></tr></thead><tbody>
      {rows.map((r) => <tr key={r.id}>
        <td><a className="productLink" href={`/returns/${r.id}`}>{r.ref}</a></td><td>{r.order_name}</td><td>{r.type === "exchange" ? "Exchange" : "Store credit"}</td>
        <td><span className="stage"><span className={`dot tone-${STATUSES[r.status].tone}`} aria-hidden="true" />{STATUSES[r.status].label}</span></td>
        <td>{day(r.created_at)}</td><td className="wrap">{r.items}</td><td>{r.pickup_date ? day(r.pickup_date) : "—"}</td>
        <td>{r.charge > 0 ? `₹${r.charge} · ${r.charge_status}` : "—"}</td>
      </tr>)}
      {!rows.length && <tr><td colSpan={8}>{status === "open" && !q && !type ? "No open requests." : "No requests match these filters."}</td></tr>}
    </tbody></table></div>
    <Pager path="/returns" params={params} page={page} total={total} />

    <section className="section"><h2>Portal rules</h2>
      <form action={settingsAction} className="filters returnForm">
        <label className="field"><span>Hours after delivery</span><input name="windowHours" type="number" min="1" max="2160" required defaultValue={settings.windowHours} /></label>
        <label className="field"><span>Exchange charge, per item ₹</span><input name="exchangeCharge" type="number" min="0" required defaultValue={settings.exchangeCharge} /></label>
        <label className="field"><span>Credit deduction, prepaid ₹</span><input name="returnDeductionPrepaid" type="number" min="0" required defaultValue={settings.returnDeductionPrepaid} /></label>
        <label className="field"><span>Credit deduction, COD ₹</span><input name="returnDeductionCod" type="number" min="0" required defaultValue={settings.returnDeductionCod} /></label>
        <label className="field"><span>WhatsApp number</span><input name="whatsapp" inputMode="numeric" required defaultValue={settings.whatsapp} /></label>
        <button className="filterButton">Save rules</button>
      </form>
      <p className="muted">Customers see these right away. Requests already made keep the amounts they were sent with. Damaged or wrong items are always free. Keep these the same as the store's refund policy.</p>
    </section>
  </>;
}
