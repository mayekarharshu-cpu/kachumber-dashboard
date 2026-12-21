import { query } from "@/lib/db";
import { n, count, day, pickRange, pickPage, searchTerm, PAGE_SIZE, type Params } from "@/lib/format";
import { prepare, PageHeader, Pager, Select, SearchBox, ErrorNotice, errText } from "../../ui";
import FilterBar from "../../filter-bar";

export const dynamic = "force-dynamic";

const OPEN = "LOWER(COALESCE(t.status, '')) NOT IN ('resolved', 'closed')";
const STATUS: Record<string, { label: string; sql: string | null }> = {
  open: { label: "Open", sql: OPEN },
  resolved: { label: "Resolved / closed", sql: `NOT (${OPEN})` },
  all: { label: "All", sql: null }
};
const SORTS: Record<string, { label: string; sql: string }> = {
  newest: { label: "Newest first", sql: "t.created_at DESC NULLS LAST" },
  oldest: { label: "Oldest first", sql: "t.created_at ASC NULLS LAST" }
};
const RANGE_OPTIONS: Record<string, string> = { "30d": "Last 30 days", "90d": "Last 90 days", all: "All time" };

type Row = {
  ticket_id: string; order_ref: string | null; order_name: string | null; category: string | null; status: string | null;
  expected_resolution: string | null; summary: string | null; created_at: string | null; resolved_at: string | null; has_admin_reply: boolean;
};

export default async function TicketsPage({ searchParams = {} }: { searchParams?: Params }) {
  await prepare();
  const range = pickRange(searchParams.range, "all", ["30d", "90d", "all"]);
  const status = searchParams.status && STATUS[searchParams.status] ? searchParams.status : "open";
  const sort = searchParams.sort && SORTS[searchParams.sort] ? searchParams.sort : "newest";
  const cat = (searchParams.cat ?? "").slice(0, 120);
  const q = (searchParams.q ?? "").trim();
  const page = pickPage(searchParams.page);
  const params: Params = { range: range.key === "all" ? undefined : range.key, status: status === "open" ? undefined : status,
    sort: sort === "newest" ? undefined : sort, cat: cat || undefined, q: q || undefined };

  const where = ["t.created_at >= $1"];
  const args: unknown[] = [range.since];
  if (STATUS[status].sql) where.push(`(${STATUS[status].sql})`);
  if (cat) { args.push(cat); where.push(`COALESCE(t.category, 'Other') = $${args.length}`); }
  const term = searchTerm(q);
  if (term) {
    args.push(term); const i = args.length;
    where.push(`(t.ticket_id ILIKE $${i} OR t.order_ref ILIKE $${i} OR o.order_name ILIKE $${i} OR t.summary ILIKE $${i} OR t.expected_resolution ILIKE $${i})`);
  }
  const whereSql = where.join(" AND ");
  const from = "FROM unitee_tickets t LEFT JOIN order_overview o ON o.order_id = t.order_ref";

  let rows: Row[] = [];
  let total = 0;
  let cats: { category: string; total: number; open: number }[] = [];
  let error = "";
  try {
    const [r, c, cs] = await Promise.all([
      query<Row>(`SELECT t.ticket_id, t.order_ref, o.order_name, t.category, t.status, t.expected_resolution, t.summary,
          t.created_at, t.resolved_at, t.has_admin_reply ${from} WHERE ${whereSql} ORDER BY ${SORTS[sort].sql}
        LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`, args),
      query<{ c: number }>(`SELECT COUNT(*)::int AS c ${from} WHERE ${whereSql}`, args),
      query<{ category: string; total: number; open: number }>(`SELECT COALESCE(t.category, 'Other') AS category, COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE ${OPEN})::int AS open
        FROM unitee_tickets t WHERE t.created_at >= $1 GROUP BY 1 ORDER BY 2 DESC`, [range.since])
    ]);
    rows = r.rows; total = n(c.rows[0]?.c); cats = cs.rows;
  } catch (e) { error = errText(e); }

  const hasFilters = status !== "open" || !!cat || !!q || range.key !== "all" || sort !== "newest";
  const catOptions: Record<string, string> = { "": "All categories", ...Object.fromEntries(cats.map((c) => [c.category, c.category])) };
  if (cat && !catOptions[cat]) catOptions[cat] = cat;

  return <>
    <PageHeader title="Tickets" kicker="Unitee tickets · replacements, returns and delivery issues" />
    <FilterBar hasFilters={hasFilters}>
      <SearchBox value={q} placeholder="Ticket ID, order number or text" />
      <Select name="status" label="Status" value={status} fallback="open" options={Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [k, v.label]))} />
      <Select name="cat" label="Category" value={cat} fallback="" options={catOptions} />
      <Select name="range" label="Raised" value={range.key} fallback="all" options={RANGE_OPTIONS} />
      <Select name="sort" label="Sort" value={sort} fallback="newest" options={Object.fromEntries(Object.entries(SORTS).map(([k, v]) => [k, v.label]))} />
    </FilterBar>
    <ErrorNotice error={error} />

    <div className="tableWrap"><table><thead><tr>
      <th>Ticket</th><th>Raised</th><th>Order</th><th>Category</th><th>Status</th><th>Asked for</th><th>Details</th>
    </tr></thead><tbody>
      {rows.map((t) => <tr key={t.ticket_id}>
        <td>{t.ticket_id}</td><td>{day(t.created_at)}</td><td><b>{t.order_name || t.order_ref || "—"}</b></td><td>{t.category || "—"}</td>
        <td>{t.status || "—"}{t.has_admin_reply ? " · replied" : ""}{t.resolved_at ? <span className="muted"> · {day(t.resolved_at)}</span> : null}</td>
        <td className="wrap">{t.expected_resolution || "—"}</td><td className="wrap">{t.summary || "—"}</td>
      </tr>)}
      {!rows.length && <tr><td colSpan={7}>{hasFilters ? "No tickets match these filters." : "No open tickets."}</td></tr>}
    </tbody></table></div>
    <Pager path="/tickets" params={params} page={page} total={total} />

    {cats.length > 0 && <section className="section">
      <h2>By category · {range.label}</h2>
      <div className="tableWrap narrow"><table><thead><tr><th>Category</th><th className="num">Raised</th><th className="num">Open</th></tr></thead><tbody>
        {cats.map((c) => <tr key={c.category}><td>{c.category}</td><td className="num">{count(c.total)}</td><td className="num">{count(c.open)}</td></tr>)}
      </tbody></table></div>
    </section>}
  </>;
}
