import { query } from "@/lib/db";
import { n, inr, count, when, pct, pickRange, pickPage, searchTerm, PAGE_SIZE, type Params } from "@/lib/format";
import { prepare, PageHeader, Pager, Select, SearchBox, RangeTabs, ErrorNotice, errText } from "../../ui";
import FilterBar from "../../filter-bar";

export const dynamic = "force-dynamic";

const KINDS: Record<string, { label: string; sql: string | null }> = {
  unlinked: { label: "Not tied to an order", sql: "kind IN ('adjustment','other')" },
  all: { label: "All wallet entries", sql: null },
  order_charge: { label: "Order charges", sql: "kind = 'order_charge'" },
  rto_fee: { label: "RTO fees", sql: "kind = 'rto_fee'" },
  return_fee: { label: "Return fees", sql: "kind = 'return_fee'" },
  exchange_charge: { label: "Exchange / replacement charges", sql: "kind = 'exchange_charge'" },
  credit_note: { label: "Credit notes & refunds", sql: "kind = 'credit_note'" },
  deposit: { label: "Wallet top-ups", sql: "kind = 'deposit'" }
};

type Totals = { settled: number; revenue: string | null; cost: string | null; profit: string | null; cod_pending: string | null; est_cost: number };
type ByPay = { payment_method: string | null; settled: number; revenue: string; cost: string; profit: string };
type Line = { txn_id: string; line_no: number; kind: string; occurred_at: string | null; raw_type: string | null; amount_signed: string; order_id: string | null; order_name: string | null };

export default async function FinancePage({ searchParams = {} }: { searchParams?: Params }) {
  await prepare();
  const range = pickRange(searchParams.range, "30d");
  const kind = searchParams.kind && KINDS[searchParams.kind] ? searchParams.kind : "unlinked";
  const q = (searchParams.q ?? "").trim();
  const page = pickPage(searchParams.page);
  const params: Params = { range: range.key === "30d" ? undefined : range.key, kind: kind === "unlinked" ? undefined : kind, q: q || undefined };

  const where = ["w.occurred_at >= $1"];
  const args: unknown[] = [range.since];
  if (KINDS[kind].sql) where.push(`w.${KINDS[kind].sql}`);
  const term = searchTerm(q);
  if (term) { args.push(term); const i = args.length; where.push(`(w.raw_type ILIKE $${i} OR w.order_id ILIKE $${i} OR o.order_name ILIKE $${i})`); }
  const whereSql = where.join(" AND ");
  const from = "FROM unitee_wallet_lines w LEFT JOIN order_overview o ON o.order_id = w.order_id";

  let totals: Totals | null = null;
  let byPay: ByPay[] = [];
  let lines: Line[] = [];
  let lineTotal = 0;
  let lineSum = 0;
  let error = "";
  try {
    const settled = "settled AND in_unitee AND NOT is_exchange AND order_date >= $1";
    const [t, bp, l, lc] = await Promise.all([
      query<Totals>(`SELECT COUNT(*) FILTER (WHERE ${settled})::int AS settled,
          SUM(revenue) FILTER (WHERE ${settled}) AS revenue,
          SUM(fulfilment_cost + return_cost - credits) FILTER (WHERE ${settled}) AS cost,
          SUM(profit) FILTER (WHERE ${settled}) AS profit,
          SUM(cod_pending) FILTER (WHERE NOT is_exchange AND order_date >= $1) AS cod_pending,
          COUNT(*) FILTER (WHERE ${settled} AND NOT cost_from_wallet)::int AS est_cost
        FROM order_profit`, [range.since]),
      query<ByPay>(`SELECT payment_method, COUNT(*)::int AS settled, SUM(revenue) AS revenue,
          SUM(fulfilment_cost + return_cost - credits) AS cost, SUM(profit) AS profit
        FROM order_profit WHERE ${settled} GROUP BY 1 ORDER BY 2 DESC`, [range.since]),
      query<Line>(`SELECT w.txn_id, w.line_no, w.kind, w.occurred_at, w.raw_type, w.amount_signed, w.order_id, o.order_name
        ${from} WHERE ${whereSql} ORDER BY w.occurred_at DESC NULLS LAST, w.txn_id, w.line_no
        LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`, args),
      query<{ c: number; s: string }>(`SELECT COUNT(*)::int AS c, COALESCE(SUM(w.amount_signed), 0) AS s ${from} WHERE ${whereSql}`, args)
    ]);
    totals = t.rows[0] ?? null; byPay = bp.rows; lines = l.rows;
    lineTotal = n(lc.rows[0]?.c); lineSum = n(lc.rows[0]?.s);
  } catch (e) { error = errText(e); }

  const margin = n(totals?.revenue) > 0 ? `${Math.round((n(totals?.profit) / n(totals?.revenue)) * 100)}% margin` : "on settled orders";
  const signed = (v: number) => `${v < 0 ? "−" : "+"}${inr(Math.abs(v))}`;
  const hasFilters = kind !== "unlinked" || !!q;

  return <>
    <PageHeader title="Finance" kicker="Profit on settled orders · Unitee wallet" />
    <RangeTabs path="/finance" params={params} current={range.key} fallback="30d" />
    <ErrorNotice error={error} />

    <div className="grid">
      <article className="card"><div className="label">Net profit</div><div className="value">{inr(totals?.profit)}</div><div className="sub">{margin}</div></article>
      <article className="card"><div className="label">Revenue collected</div><div className="value">{inr(totals?.revenue)}</div><div className="sub">{count(totals?.settled)} settled orders</div></article>
      <article className="card"><div className="label">Unitee costs</div><div className="value">{inr(totals?.cost)}</div><div className="sub">print + shipping + RTO/return fees − credit notes</div></article>
      <article className="card"><div className="label">COD still to collect</div><div className="value">{inr(totals?.cod_pending)}</div><div className="sub">COD orders not yet delivered</div></article>
      <article className="card"><div className="label">Loss-making orders</div><div className="value"><a href="/orders?sort=profit" className="cardLink">See list →</a></div><div className="sub">settled orders, lowest profit first</div></article>
    </div>
    {n(totals?.est_cost) > 0 && <p className="muted">{count(totals?.est_cost)} settled orders use Unitee&apos;s order price as cost because their wallet charge isn&apos;t synced yet.</p>}

    <section className="section">
      <h2>COD vs prepaid · {range.label}</h2>
      <div className="tableWrap narrow"><table><thead><tr><th>Payment</th><th className="num">Settled orders</th><th className="num">Revenue</th><th className="num">Unitee costs</th><th className="num">Profit</th><th className="num">Margin</th></tr></thead><tbody>
        {byPay.map((b) => <tr key={b.payment_method ?? "?"}><td>{b.payment_method || "Unknown"}</td><td className="num">{count(b.settled)}</td><td className="num">{inr(b.revenue)}</td><td className="num">{inr(b.cost)}</td>
          <td className={`num ${n(b.profit) < 0 ? "neg" : ""}`}>{inr(b.profit)}</td><td className="num">{pct(n(b.profit), n(b.revenue))}</td></tr>)}
        {!byPay.length && <tr><td colSpan={6}>No settled orders in this period.</td></tr>}
      </tbody></table></div>
      <p className="muted">COD orders that come back (RTO) earn nothing but still cost printing and shipping, which is why COD margins are lower.</p>
    </section>

    <section className="section">
      <h2>Unitee wallet · {range.label}</h2>
      <FilterBar hasFilters={hasFilters}>
        <SearchBox value={q} placeholder="Entry type or order number" />
        <Select name="kind" label="Show" value={kind} fallback="unlinked" options={Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, v.label]))} />
        {params.range && <input type="hidden" name="range" value={params.range} />}
      </FilterBar>
      <div className="summary"><span><b>{count(lineTotal)}</b> entries</span><span><b>{signed(lineSum)}</b> net</span></div>
      <div className="tableWrap"><table><thead><tr><th>Date</th><th>Unitee entry</th><th>Order</th><th>Type</th><th className="num">Amount</th></tr></thead><tbody>
        {lines.map((x) => <tr key={`${x.txn_id}-${x.line_no}`}><td>{when(x.occurred_at)}</td><td>{x.raw_type || "—"}</td><td>{x.order_name || x.order_id || "—"}</td>
          <td>{Object.values(KINDS).find((k) => k.sql === `kind = '${x.kind}'`)?.label ?? (x.kind === "adjustment" || x.kind === "other" ? "Not tied to an order" : x.kind)}</td>
          <td className={`num ${n(x.amount_signed) < 0 ? "neg" : ""}`}>{signed(n(x.amount_signed))}</td></tr>)}
        {!lines.length && <tr><td colSpan={5}>No wallet entries match.</td></tr>}
      </tbody></table></div>
      <Pager path="/finance" params={params} page={page} total={lineTotal} />
      {kind === "unlinked" && <p className="muted">Debit notes, neck-label charges, manual credits and reversals. Check these by hand; they are left out of profit because Unitee doesn&apos;t say which orders they belong to.</p>}
    </section>
  </>;
}
