import { query } from "@/lib/db";
import { n, inr, count, day, pickPage, PAYMENTS, PAGE_SIZE, type Params } from "@/lib/format";
import { productDetail } from "@/lib/product-detail";
import { prepare, PageHeader, Pager, Select, Stage, ErrorNotice, errText } from "../../../ui";
import FilterBar from "../../../filter-bar";

export const dynamic = "force-dynamic";

const RANGE_OPTIONS: Record<string, string> = { all: "All time", "90d": "Last 90 days", "30d": "Last 30 days" };

type Summary = {
  name: string; skus: string | null; shopify_id: string | null; units: string; orders: string; settled_units: string;
  revenue: string; cost: string; profit: string; returned_units: string; closed_units: string;
  avg_price: string | null; blank_cost: string | null; print_cost: string | null; make_cost: string | null;
};
type Line = { order_id: string; order_name: string; order_date: string | null; payment_method: string | null; stage: string; size: string | null;
  units: string; unit_price: string | null; revenue: string; cost: string; settled: boolean };

const money = (v: number | null | undefined) => (v === null || v === undefined || !isFinite(v) ? "—" : (v < 0 ? "−" : "") + inr(Math.abs(v)));
const pctOf = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");

function shopifyLink(id: string | null) {
  const shop = (process.env.SHOPIFY_STORE_DOMAIN ?? "").replace(/\.myshopify\.com$/, "");
  return id && /^\d+$/.test(id) && /^[a-z0-9-]+$/i.test(shop) ? `https://admin.shopify.com/store/${shop}/products/${id}` : null;
}

export default async function ProductPage({ searchParams = {} }: { searchParams?: Params }) {
  await prepare();
  const d = productDetail(searchParams);
  const page = pickPage(searchParams.page);

  let s: Summary | null = null;
  let stages: { stage: string; units: number }[] = [];
  let sizes: { size_label: string; units: number; returned: number; closed: number }[] = [];
  let months: { month: string; units: number; revenue: string; profit: string; settled_units: number }[] = [];
  let lines: Line[] = [];
  let lineCount = 0;
  let picker: { product_key: string; name: string; units: number }[] = [];
  let error = "";
  try {
    const [pk, sm, st, sz, mo, li, lc] = await Promise.all([
      query<{ product_key: string; name: string; units: number }>(d.picker.sql, d.picker.args),
      d.id ? query<Summary>(d.summary, d.args) : Promise.resolve({ rows: [] as Summary[] }),
      d.id ? query<{ stage: string; units: number }>(d.stages, d.args) : Promise.resolve({ rows: [] }),
      d.id ? query<{ size_label: string; units: number; returned: number; closed: number }>(d.sizes, d.args) : Promise.resolve({ rows: [] }),
      d.id ? query<{ month: string; units: number; revenue: string; profit: string; settled_units: number }>(d.months, d.args) : Promise.resolve({ rows: [] }),
      d.id ? query<Line>(d.orders(PAGE_SIZE, (page - 1) * PAGE_SIZE), d.args) : Promise.resolve({ rows: [] as Line[] }),
      d.id ? query<{ c: number }>(d.orderCount, d.args) : Promise.resolve({ rows: [{ c: 0 }] })
    ]);
    picker = pk.rows; s = sm.rows[0] ?? null; stages = st.rows as typeof stages; sizes = sz.rows as typeof sizes;
    months = mo.rows as typeof months; lines = li.rows; lineCount = n(lc.rows[0]?.c);
  } catch (e) { error = errText(e); }

  const pickerOptions: Record<string, string> = { "": "Choose a product…" };
  for (const p of picker) pickerOptions[p.product_key] = `${p.name} (${count(p.units)} sold)`;
  if (d.id && !pickerOptions[d.id]) pickerOptions[d.id] = s?.name ?? d.id;

  const settled = n(s?.settled_units);
  const perPiece = settled > 0 ? { revenue: n(s?.revenue) / settled, cost: n(s?.cost) / settled, profit: n(s?.profit) / settled } : null;
  const shipping = perPiece && s?.make_cost ? perPiece.cost - n(s.make_cost) : null;
  const margin = n(s?.revenue) > 0 ? n(s?.profit) / n(s?.revenue) : null;
  const unitsBy = (...keys: string[]) => stages.filter((x) => keys.includes(x.stage)).reduce((t, x) => t + n(x.units), 0);
  const shopify = shopifyLink(s?.shopify_id ?? null);

  return <>
    <PageHeader title={s?.name ?? "Product"} kicker={s?.skus ? `Unitee SKU ${s.skus}` : "One product: pieces sold, revenue, profit and margin"} />
    <p className="crumbs"><a href="/products">← All products</a>{shopify && <> · <a href={shopify} target="_blank" rel="noreferrer">Open in Shopify ↗</a></>}</p>
    <FilterBar hasFilters={!!d.params.range || !!d.params.pay}>
      <Select name="id" label="Product" value={d.id} fallback="" options={pickerOptions} />
      <Select name="range" label="Ordered" value={d.range.key} fallback="all" options={RANGE_OPTIONS} />
      <Select name="pay" label="Payment" value={d.pay} fallback="all" options={PAYMENTS} />
    </FilterBar>
    <ErrorNotice error={error} />

    {!d.id && !error && <p className="muted">Pick a product above, or click a product name on the Products page.</p>}
    {d.id && !s && !error && <p className="muted">No sales of this product in this period.</p>}

    {s && <>
      <section className="kpis" aria-label={`${s.name} · ${d.range.label}`}>
        <article className="kpi">
          <div className="kpiLabel">Pieces sold</div>
          <div className="kpiRow"><div className="kpiValue">{count(s.units)}</div></div>
          <div className="kpiSub">in {count(s.orders)} orders · {d.range.label.toLowerCase()} · excl. cancelled</div>
        </article>
        <article className="kpi">
          <div className="kpiLabel">Revenue</div>
          <div className="kpiRow"><div className="kpiValue">{inr(s.revenue)}</div></div>
          <div className="kpiSub">collected on {count(settled)} settled pieces</div>
        </article>
        <article className="kpi">
          <div className="kpiLabel">Profit</div>
          <div className="kpiRow"><div className="kpiValue">{money(n(s.profit))}</div></div>
          <div className="kpiSub">{perPiece ? `${money(perPiece.profit)} per piece` : "after Unitee costs"}</div>
        </article>
        <article className="kpi">
          <div className="kpiLabel">Margin</div>
          <div className="kpiRow"><div className="kpiValue">{margin === null ? "—" : `${Math.round(margin * 100)}%`}</div></div>
          <div className="kpiSub">RTO + returns {pctOf(n(s.returned_units), n(s.closed_units))} of pieces</div>
        </article>
      </section>

      <div className="statusGrid">
        <section className="panel">
          <h2>One piece</h2>
          <dl className="shipList">
            <div><dt>Selling price (store)</dt><dd>{s.avg_price ? inr(s.avg_price) : "—"}</dd></div>
            <div><dt>Blank (Unitee)</dt><dd>{s.blank_cost ? inr(s.blank_cost) : "—"}</dd></div>
            <div><dt>Print (Unitee)</dt><dd>{s.print_cost ? inr(s.print_cost) : "—"}</dd></div>
            <div><dt>Unitee making cost <span className="muted">incl. label &amp; packing</span></dt><dd>{s.make_cost ? inr(s.make_cost) : "—"}</dd></div>
            <div><dt>Shipping &amp; returns</dt><dd>{money(shipping)}</dd></div>
            <div><dt>Total cost</dt><dd>{money(perPiece?.cost)}</dd></div>
            <div><dt>Collected <span className="muted">after RTO losses</span></dt><dd>{money(perPiece?.revenue)}</dd></div>
            <div><dt><b>Profit per piece</b></dt><dd>{money(perPiece?.profit)}</dd></div>
          </dl>
        </section>
        <div className="stack">
          <section className="panel">
            <h2>Where the pieces are</h2>
            <dl className="shipList">
              {[["Delivered", ["delivered"]], ["In transit", ["in_transit"]], ["NDR (delivery failed)", ["ndr"]], ["Lost", ["lost"]],
                ["Not shipped yet", ["pending", "unknown"]], ["RTO + returns", ["rto", "returned"]], ["Cancelled", ["cancelled"]]]
                .map(([label, keys]) => ({ label: label as string, v: unitsBy(...(keys as string[])) }))
                .filter((x) => x.v > 0)
                .map((x) => <div key={x.label}><dt>{x.label}</dt><dd>{count(x.v)}</dd></div>)}
            </dl>
          </section>
          <section className="panel">
            <h2>By size</h2>
            <dl className="shipList">
              {sizes.map((z) => <div key={z.size_label}><dt>{z.size_label}</dt><dd>{count(z.units)} <span className="muted">{pctOf(z.units, n(s!.units))} · RTO {pctOf(z.returned, z.closed)}</span></dd></div>)}
            </dl>
          </section>
        </div>
      </div>

      <section className="section">
        <h2>By month</h2>
        <div className="tableWrap narrow"><table><thead><tr>
          <th>Month</th><th className="num">Pieces sold</th><th className="num">Revenue</th><th className="num">Profit</th><th className="num">Margin</th>
        </tr></thead><tbody>
          {months.map((m) => <tr key={m.month}><td>{m.month}</td><td className="num">{count(m.units)}</td><td className="num">{inr(m.revenue)}</td>
            <td className={`num ${n(m.profit) < 0 ? "neg" : ""}`}>{money(n(m.profit))}</td><td className="num">{n(m.revenue) > 0 ? pctOf(n(m.profit), n(m.revenue)) : "—"}</td></tr>)}
        </tbody></table></div>
        <p className="muted">Revenue and profit count orders once they are settled (delivered, RTO, returned or cancelled), so the latest month fills in as orders arrive.</p>
      </section>

      <section className="section">
        <h2>Orders with this product</h2>
        <div className="tableWrap"><table><thead><tr>
          <th>Order</th><th>Ordered</th><th>Payment</th><th>Stage</th><th>Size</th><th className="num">Pieces</th><th className="num">Price</th>
          <th className="num">Revenue</th><th className="num">Unitee cost</th><th className="num">Profit</th>
        </tr></thead><tbody>
          {lines.map((l, i) => <tr key={`${l.order_id}-${i}`}>
            <td><b>{l.order_name}</b></td><td>{day(l.order_date)}</td><td>{l.payment_method || "—"}</td><td><Stage stage={l.stage} /></td>
            <td>{l.size || "—"}</td><td className="num">{count(l.units)}</td><td className="num">{l.unit_price ? inr(l.unit_price) : "—"}</td>
            <td className="num">{l.settled ? inr(l.revenue) : <span className="muted">pending</span>}</td><td className="num">{inr(l.cost)}</td>
            <td className={`num ${l.settled && n(l.revenue) - n(l.cost) < 0 ? "neg" : ""}`}>{l.settled ? money(n(l.revenue) - n(l.cost)) : <span className="muted">pending</span>}</td>
          </tr>)}
        </tbody></table></div>
        <Pager path="/products/item" params={d.params} page={page} total={lineCount} />
        <p className="muted">Revenue and cost here are this product&apos;s share of each order (split by selling price and Unitee&apos;s per-piece cost when an order has several products).</p>
      </section>
    </>}
  </>;
}

