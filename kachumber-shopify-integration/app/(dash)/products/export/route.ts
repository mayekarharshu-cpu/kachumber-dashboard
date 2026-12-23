import { hasDashboardSession } from "@/lib/auth";
import { ensureSchema, query } from "@/lib/db";
import { productsFilter, toCsv, csvResponse } from "@/lib/filters";

export const dynamic = "force-dynamic";

/** Per-product totals as a CSV file, with the same filters as the Products page. */
export async function GET(req: Request) {
  if (!await hasDashboardSession()) return new Response("Not logged in", { status: 401 });
  await ensureSchema();
  const f = productsFilter(Object.fromEntries(new URL(req.url).searchParams));
  const r = await query(`${f.sql} ORDER BY ${f.orderBy} LIMIT 5000`, f.args);
  const num = (v: unknown) => (v === null || v === undefined ? null : Math.round(Number(v) * 100) / 100);
  const header = ["product", "sku", "units_sold", "orders", "avg_selling_price", "settled_units", "revenue_collected",
    "unitee_cost", "profit", "margin_pct", "rto_return_units", "delivered_rto_return_units", "rto_return_rate_pct"];
  const rows = r.rows.map((p) => {
    const revenue = Number(p.revenue), closed = Number(p.closed_units);
    return [p.name, p.product_key, num(p.units), num(p.orders), num(p.avg_price), num(p.settled_units), num(p.revenue),
      num(p.cost), num(p.profit), revenue > 0 ? Math.round((Number(p.profit) / revenue) * 1000) / 10 : null,
      num(p.returned_units), closed, closed > 0 ? Math.round((Number(p.returned_units) / closed) * 1000) / 10 : null];
  });
  return csvResponse("products", toCsv(header, rows));
}
