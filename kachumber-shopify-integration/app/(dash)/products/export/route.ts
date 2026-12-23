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
  const header = ["product", "shopify_product_id", "unitee_skus", "units_sold", "orders", "avg_selling_price", "settled_units", "revenue_collected",
    "unitee_cost", "profit", "margin_pct", "rto_return_units", "delivered_rto_return_units", "rto_return_rate_pct",
    "blank_cost_per_piece", "print_cost_per_piece", "unitee_making_cost_per_piece", "shipping_and_return_fees_per_piece",
    "total_cost_per_piece", "revenue_per_piece", "profit_per_piece"];
  const rows = r.rows.map((p) => {
    const revenue = Number(p.revenue), closed = Number(p.closed_units), settled = Number(p.settled_units);
    return [p.name, p.shopify_id, p.skus, num(p.units), num(p.orders), num(p.avg_price), num(p.settled_units), num(p.revenue),
      num(p.cost), num(p.profit), revenue > 0 ? Math.round((Number(p.profit) / revenue) * 1000) / 10 : null,
      num(p.returned_units), closed, closed > 0 ? Math.round((Number(p.returned_units) / closed) * 1000) / 10 : null,
      num(p.blank_cost), num(p.print_cost), num(p.make_cost),
      settled > 0 && p.make_cost !== null ? num(Number(p.cost) / settled - Number(p.make_cost)) : null,
      settled > 0 ? num(Number(p.cost) / settled) : null, settled > 0 ? num(revenue / settled) : null,
      settled > 0 ? num(Number(p.profit) / settled) : null];
  });
  return csvResponse("products", toCsv(header, rows));
}
