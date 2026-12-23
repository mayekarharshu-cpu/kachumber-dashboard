// Queries for the single-product page. The product key and filters are bound parameters.
import { pickRange, PAYMENTS, type Params } from "./format";
import { PRODUCT_AGG } from "./filters";

const SIZE_ORDER = "ARRAY['XXS','XS','S','M','L','XL','XXL','2XL','XXXL','3XL','4XL','5XL']";

export function productDetail(sp: Params) {
  const id = (sp.id ?? "").slice(0, 200);
  const range = pickRange(sp.range, "all", ["30d", "90d", "all"]);
  const pay = sp.pay && PAYMENTS[sp.pay] ? sp.pay : "all";
  const params: Params = { id: id || undefined, range: range.key === "all" ? undefined : range.key, pay: pay === "all" ? undefined : pay };

  const args: unknown[] = [id, range.since];
  const where = ["product_key = $1", "order_date >= $2"];
  if (pay !== "all") { args.push(pay); where.push(`payment_method = $${args.length}`); }
  const w = where.join(" AND ");

  return {
    id, range, pay, params, args,
    summary: `${PRODUCT_AGG} WHERE ${w} GROUP BY product_key`,
    // Where the pieces are now (units by stage).
    stages: `SELECT stage, SUM(units)::int AS units FROM product_lines WHERE ${w} GROUP BY stage`,
    sizes: `SELECT COALESCE(size, '—') AS size_label,
        COALESCE(SUM(units) FILTER (WHERE stage <> 'cancelled'), 0)::int AS units,
        COALESCE(SUM(units) FILTER (WHERE stage IN ('rto','returned')), 0)::int AS returned,
        COALESCE(SUM(units) FILTER (WHERE stage IN ('delivered','rto','returned')), 0)::int AS closed
      FROM product_lines WHERE ${w} GROUP BY size
      ORDER BY COALESCE(array_position(${SIZE_ORDER}, size), 99), size`,
    months: `SELECT to_char(date_trunc('month', order_date AT TIME ZONE 'Asia/Kolkata'), 'Mon YYYY') AS month,
        date_trunc('month', order_date AT TIME ZONE 'Asia/Kolkata') AS m,
        COALESCE(SUM(units) FILTER (WHERE stage <> 'cancelled'), 0)::int AS units,
        COALESCE(SUM(revenue) FILTER (WHERE settled), 0) AS revenue,
        COALESCE(SUM(revenue - cost) FILTER (WHERE settled), 0) AS profit,
        COALESCE(SUM(units) FILTER (WHERE settled AND stage <> 'cancelled'), 0)::int AS settled_units
      FROM product_lines WHERE ${w} GROUP BY 1, 2 ORDER BY 2 DESC LIMIT 12`,
    orders: (limit: number, offset: number) => `SELECT order_id, order_name, order_date, payment_method, stage, size, units,
        unit_price, revenue, cost, settled
      FROM product_lines WHERE ${w} ORDER BY order_date DESC NULLS LAST, order_id, line_no LIMIT ${limit} OFFSET ${offset}`,
    orderCount: `SELECT COUNT(*)::int AS c FROM product_lines WHERE ${w}`,
    // Every product sold in the period, for the product picker (no payment filter).
    picker: {
      sql: `SELECT product_key,
          COALESCE((ARRAY_AGG(product_name ORDER BY order_date DESC) FILTER (WHERE product_name IS NOT NULL))[1],
            'Unitee SKU ' || (ARRAY_AGG(sku_base ORDER BY order_date DESC) FILTER (WHERE sku_base IS NOT NULL))[1], 'Unknown product') AS name,
          COALESCE(SUM(units) FILTER (WHERE stage <> 'cancelled'), 0)::int AS units
        FROM product_lines WHERE order_date >= $1 GROUP BY product_key ORDER BY units DESC, name LIMIT 400`,
      args: [range.since]
    }
  };
}

/** Link to one product's page. */
export const productHref = (key: string) => `/products/item?id=${encodeURIComponent(key)}`;
