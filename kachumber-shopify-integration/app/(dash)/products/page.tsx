import { query } from "@/lib/db";
import { n, inr, count, pct, pickPage, PAYMENTS, PAGE_SIZE, type Params } from "@/lib/format";
import { productsFilter, PRODUCT_SORTS, PRODUCT_AGG } from "@/lib/filters";
import { productHref } from "@/lib/product-detail";
import { prepare, PageHeader, Pager, Select, SearchBox, ErrorNotice, errText, withParams } from "../../ui";
import FilterBar from "../../filter-bar";

export const dynamic = "force-dynamic";

const RANGE_OPTIONS: Record<string, string> = { "30d": "Last 30 days", "90d": "Last 90 days", all: "All time" };
const TOP_N = 10; // "best sellers" = the 10 products with the most units sold in the period

type Product = {
  product_key: string; name: string; skus: string | null; shopify_id: string | null; units: string; orders: string; settled_units: string;
  revenue: string; cost: string; profit: string; returned_units: string; closed_units: string; avg_price: string | null;
  blank_cost: string | null; print_cost: string | null; make_cost: string | null;
};
const VIEWS: Record<string, string> = { piece: "Per piece", totals: "Totals" };

/** Per settled piece: what was collected, what Unitee charged in all, and what's left. */
function perPiece(p: Product) {
  const s = n(p.settled_units);
  if (s < 1) return null;
  const cost = n(p.cost) / s;
  return { revenue: n(p.revenue) / s, cost, profit: n(p.profit) / s,
    shipping: p.make_cost !== null ? cost - n(p.make_cost) : null };
}
const money = (v: number | null | undefined) => (v === null || v === undefined ? "—" : (v < 0 ? "−" : "") + inr(Math.abs(v)));

const margin = (p: Product) => (n(p.revenue) > 0 && n(p.settled_units) >= 3 ? n(p.profit) / n(p.revenue) : null);
const returnRate = (p: Product) => (n(p.closed_units) >= 5 ? n(p.returned_units) / n(p.closed_units) : null);
const pctText = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);

function shopifyLink(id: string | null) {
  const shop = (process.env.SHOPIFY_STORE_DOMAIN ?? "").replace(/\.myshopify\.com$/, "");
  return id && /^\d+$/.test(id) && /^[a-z0-9-]+$/i.test(shop) ? `https://admin.shopify.com/store/${shop}/products/${id}` : null;
}

function Name({ p }: { p: Product }) {
  const shop = shopifyLink(p.shopify_id);
  return <><a href={productHref(p.product_key)} className="productLink">{p.name}</a>
    {shop && <a href={shop} target="_blank" rel="noreferrer" className="shopLink" title="Open in Shopify" aria-label={`Open ${p.name} in Shopify`}>↗</a>}
    {p.skus && p.skus !== p.name && <span className="muted sku">{p.skus.length > 70 ? p.skus.slice(0, 70) + "…" : p.skus}</span>}</>;
}

function Highlight({ label, p, value, note }: { label: string; p?: Product; value: string; note: string }) {
  return <article className="card highlight">
    <div className="label">{label}</div>
    {p ? <>
      <div className="hlName"><Name p={p} /></div>
      <div className="value">{value}</div>
      <div className="sub">{note}</div>
    </> : <div className="sub">Not enough sales yet in this period.</div>}
  </article>;
}

export default async function ProductsPage({ searchParams = {} }: { searchParams?: Params }) {
  await prepare();
  const { range, pay, sort, q, view, params, sql, lineWhere, args, orderBy, hasFilters } = productsFilter(searchParams);
  const page = pickPage(searchParams.page);
  const lineArgs = args.slice(0, pay !== "all" ? 2 : 1); // the line filters only (no search text)

  let rows: Product[] = [];
  let total = 0;
  let top: Product[] = [];
  let coverage = { lines: 0, priced: 0 };
  let error = "";
  try {
    const [r, c, t, cov] = await Promise.all([
      query<Product>(`${sql} ORDER BY ${orderBy} LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`, args),
      query<{ c: number }>(`SELECT COUNT(*)::int AS c FROM (${sql}) x`, args),
      query<Product>(`${PRODUCT_AGG} WHERE ${lineWhere} GROUP BY product_key ORDER BY units DESC, revenue DESC LIMIT ${TOP_N}`, lineArgs),
      query<{ lines: number; priced: number }>(`SELECT COUNT(*)::int AS lines,
          COUNT(*) FILTER (WHERE unit_price IS NOT NULL AND unit_cost IS NOT NULL)::int AS priced
        FROM product_lines WHERE ${lineWhere}`, lineArgs)
    ]);
    rows = r.rows; total = n(c.rows[0]?.c); top = t.rows; coverage = cov.rows[0] ?? coverage;
  } catch (e) { error = errText(e); }

  // Highlights come from the best sellers, so a product that sold twice can't win "highest margin".
  const withMargin = top.filter((p) => margin(p) !== null);
  const best = top[0];
  const highMargin = [...withMargin].sort((a, b) => margin(b)! - margin(a)!)[0];
  const lowMargin = [...withMargin].sort((a, b) => margin(a)! - margin(b)!)[0];
  const withReturns = top.filter((p) => returnRate(p) !== null);
  const mostReturned = [...withReturns].sort((a, b) => returnRate(b)! - returnRate(a)!)[0];
  const coveragePct = coverage.lines ? coverage.priced / coverage.lines : 1;

  return <>
    <PageHeader title="Products" kicker="Best sellers, margins and returns per design" />
    <FilterBar hasFilters={hasFilters}>
      <SearchBox value={q} placeholder="Product name or SKU" />
      <Select name="sort" label="Sort" value={sort} fallback="units" options={Object.fromEntries(Object.entries(PRODUCT_SORTS).map(([k, v]) => [k, v.label]))} />
      <Select name="pay" label="Payment" value={pay} fallback="all" options={PAYMENTS} />
      <Select name="range" label="Ordered" value={range.key} fallback="90d" options={RANGE_OPTIONS} />
      <Select name="view" label="Show" value={view} fallback="piece" options={VIEWS} />
    </FilterBar>
    <ErrorNotice error={error} />

    <div className="grid four">
      <Highlight label="Best seller" p={best} value={best ? `${count(best.units)} sold` : ""}
        note={best ? `${pctText(margin(best))} margin · ${money(perPiece(best)?.profit)} profit per piece` : ""} />
      <Highlight label="Best seller · highest margin" p={highMargin} value={highMargin ? `${pctText(margin(highMargin))} margin` : ""}
        note={highMargin ? `${count(highMargin.units)} sold · ${money(perPiece(highMargin)?.profit)} profit per piece` : ""} />
      <Highlight label="Best seller · lowest margin" p={lowMargin} value={lowMargin ? `${pctText(margin(lowMargin))} margin` : ""}
        note={lowMargin ? `${count(lowMargin.units)} sold · ${money(perPiece(lowMargin)?.profit)} profit per piece` : ""} />
      <Highlight label="Best seller · most returned" p={mostReturned} value={mostReturned ? `${pctText(returnRate(mostReturned))} RTO + returns` : ""}
        note={mostReturned ? `${count(mostReturned.returned_units)} of ${count(mostReturned.closed_units)} came back` : ""} />
    </div>
    <p className="muted">Best sellers are the {TOP_N} products with the most units sold in this period ({range.label.toLowerCase()}). Margin = profit ÷ revenue collected, on settled orders.</p>
    {coveragePct < 0.9 && <div className="notice soft">Product prices are still coming in from Unitee: {pct(coverage.priced, coverage.lines)} of order lines have them. Totals are right; in orders with several products, the split between them is by units until the next full pass over all Unitee orders finishes (within a day).</div>}

    <div className="summary">
      <span><b>{count(total)}</b> products</span>
      {total > 0 && <a className="csvLink" href={withParams("/products/export", params, {})} download>Download CSV ↓</a>}
    </div>
    {view === "piece" ? <div className="tableWrap"><table className="pinFirst"><thead><tr>
      <th>Product</th><th className="num">Sold</th><th className="num">Selling price</th><th className="num">Blank</th><th className="num">Print</th>
      <th className="num">Unitee making cost</th><th className="num">Shipping &amp; returns</th><th className="num">Total cost</th>
      <th className="num">Collected</th><th className="num">Profit</th><th className="num">Margin</th><th className="num">RTO + returns</th>
    </tr></thead><tbody>
      {rows.map((p) => { const pp = perPiece(p); return <tr key={p.product_key}>
        <td className="wrap"><Name p={p} /></td>
        <td className="num"><b>{count(p.units)}</b></td>
        <td className="num">{p.avg_price ? inr(p.avg_price) : "—"}</td>
        <td className="num">{p.blank_cost ? inr(p.blank_cost) : "—"}</td>
        <td className="num">{p.print_cost ? inr(p.print_cost) : "—"}</td>
        <td className="num">{p.make_cost ? inr(p.make_cost) : "—"}</td>
        <td className="num">{money(pp?.shipping)}</td>
        <td className="num">{money(pp?.cost)}</td>
        <td className="num">{money(pp?.revenue)}</td>
        <td className={`num ${(pp?.profit ?? 0) < 0 ? "neg" : ""}`}><b>{money(pp?.profit)}</b></td>
        <td className={`num ${(margin(p) ?? 0) < 0 ? "neg" : ""}`}>{pctText(margin(p))}</td>
        <td className="num">{pctText(returnRate(p))}</td>
      </tr>; })}
      {!rows.length && <tr><td colSpan={12}>{hasFilters ? "No products match these filters." : "No product sales in this period yet."}</td></tr>}
    </tbody></table></div> : <div className="tableWrap"><table className="pinFirst"><thead><tr>
      <th>Product</th><th className="num">Units sold</th><th className="num">Orders</th><th className="num">Avg price</th>
      <th className="num">Revenue</th><th className="num">Unitee cost</th><th className="num">Profit</th><th className="num">Margin</th><th className="num">RTO + returns</th>
    </tr></thead><tbody>
      {rows.map((p) => <tr key={p.product_key}>
        <td className="wrap"><Name p={p} /></td>
        <td className="num"><b>{count(p.units)}</b></td><td className="num">{count(p.orders)}</td>
        <td className="num">{p.avg_price ? inr(p.avg_price) : "—"}</td>
        <td className="num">{inr(p.revenue)}</td><td className="num">{inr(p.cost)}</td>
        <td className={`num ${n(p.profit) < 0 ? "neg" : ""}`}>{inr(p.profit)}</td>
        <td className={`num ${(margin(p) ?? 0) < 0 ? "neg" : ""}`}>{pctText(margin(p))}</td>
        <td className="num">{pctText(returnRate(p))}</td>
      </tr>)}
      {!rows.length && <tr><td colSpan={9}>{hasFilters ? "No products match these filters." : "No product sales in this period yet."}</td></tr>}
    </tbody></table></div>}
    <Pager path="/products" params={params} page={page} total={total} />
    {view === "piece" && <p className="muted"><b>Per piece:</b> selling price is the store price; blank, print and making cost are what Unitee charges to make one (making cost also includes neck label and packaging). Shipping &amp; returns = the rest of what Unitee charged (shipping, RTO and return fees, minus credit notes) spread over every settled piece. Collected = money actually received per settled piece: a COD order that comes back brings in ₹0, so it is below the selling price when there are returns. Profit = collected − total cost.</p>}
    <p className="muted">Each order&apos;s real revenue and Unitee cost (wallet charge, RTO/return fees, credit notes) is split between its products by selling price and Unitee&apos;s per-item cost, so the products add up to the Finance totals. Units and orders leave out cancelled orders. Margin needs 3+ settled units and the return rate 5+ delivered or returned units; otherwise it shows —. A product is one Shopify product with all its sizes and variants, named as in the store; the small text under it is Unitee&apos;s SKU. Click a product to see it on its own: pieces sold, revenue, profit, margin, sizes, months and its orders.</p>
  </>;
}
