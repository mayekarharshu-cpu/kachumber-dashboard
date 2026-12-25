// Filters shared by a page and its CSV download, so both always show the same rows.
// Every value that reaches SQL text comes from a fixed list; user text is a bound parameter.
import { pickRange, searchTerm, STAGE_FILTERS, PAYMENTS, type Params } from "./format";

export const ORDER_SORTS: Record<string, { label: string; sql: string }> = {
  newest: { label: "Newest first", sql: "order_date DESC NULLS LAST, order_id" },
  oldest: { label: "Oldest first", sql: "order_date ASC NULLS LAST, order_id" },
  value: { label: "Highest value", sql: "gross DESC, order_date DESC" },
  profit: { label: "Lowest profit (settled)", sql: "CASE WHEN settled AND in_unitee THEN profit END ASC NULLS LAST, order_date DESC" }
};

export function ordersFilter(sp: Params) {
  const range = pickRange(sp.range, "30d");
  const stage = sp.stage && STAGE_FILTERS[sp.stage] ? sp.stage : "all";
  const pay = sp.pay && PAYMENTS[sp.pay] ? sp.pay : "all";
  const sort = sp.sort && ORDER_SORTS[sp.sort] ? sp.sort : "newest";
  const q = (sp.q ?? "").trim();
  const params: Params = { range: range.key === "30d" ? undefined : range.key, stage: stage === "all" ? undefined : stage,
    pay: pay === "all" ? undefined : pay, sort: sort === "newest" ? undefined : sort, q: q || undefined };

  const where = ["NOT is_exchange", "order_date >= $1"];
  const args: unknown[] = [range.since];
  if (STAGE_FILTERS[stage].sql) where.push(`(${STAGE_FILTERS[stage].sql})`);
  if (pay !== "all") { args.push(pay); where.push(`payment_method = $${args.length}`); }
  const term = searchTerm(q);
  if (term) { args.push(term); const i = args.length; where.push(`(order_name ILIKE $${i} OR order_id ILIKE $${i} OR awb ILIKE $${i})`); }
  return { range, stage, pay, sort, q, params, whereSql: where.join(" AND "), args, orderBy: ORDER_SORTS[sort].sql,
    hasFilters: stage !== "all" || pay !== "all" || !!q || range.key !== "30d" || sort !== "newest" };
}

// Margin sorts skip products with too few settled units to say anything.
const MARGIN_OK = "settled_units >= 3 AND revenue > 0";
export const PRODUCT_SORTS: Record<string, { label: string; sql: string }> = {
  units: { label: "Most sold", sql: "units DESC, revenue DESC NULLS LAST" },
  piece_profit: { label: "Highest profit per piece", sql: "CASE WHEN settled_units >= 3 THEN profit / settled_units END DESC NULLS LAST, units DESC" },
  revenue: { label: "Highest revenue", sql: "revenue DESC NULLS LAST, units DESC" },
  profit: { label: "Highest profit", sql: "profit DESC NULLS LAST, units DESC" },
  margin_high: { label: "Highest margin", sql: `CASE WHEN ${MARGIN_OK} THEN profit / revenue END DESC NULLS LAST, units DESC` },
  margin_low: { label: "Lowest margin", sql: `CASE WHEN ${MARGIN_OK} THEN profit / revenue END ASC NULLS LAST, units DESC` },
  returns: { label: "Most returned (RTO + returns)", sql: "CASE WHEN closed_units >= 5 THEN returned_units / closed_units END DESC NULLS LAST, units DESC" }
};

/**
 * Per-product totals over product_lines. Units and orders leave out cancelled
 * orders; revenue, cost, profit and margin use settled orders only, like the
 * Finance page.
 */
export const PRODUCT_AGG = `SELECT product_key,
    COALESCE((ARRAY_AGG(product_name ORDER BY order_date DESC) FILTER (WHERE product_name IS NOT NULL))[1],
      'Unitee SKU ' || (ARRAY_AGG(sku_base ORDER BY order_date DESC) FILTER (WHERE sku_base IS NOT NULL))[1], 'Unknown product') AS name,
    STRING_AGG(DISTINCT sku_base, ', ') AS skus,
    (ARRAY_AGG(shopify_product_id ORDER BY order_date DESC) FILTER (WHERE shopify_product_id IS NOT NULL))[1] AS shopify_id,
    COALESCE(SUM(units) FILTER (WHERE stage <> 'cancelled'), 0) AS units,
    COUNT(DISTINCT order_id) FILTER (WHERE stage <> 'cancelled') AS orders,
    COALESCE(SUM(units) FILTER (WHERE settled AND stage <> 'cancelled'), 0) AS settled_units,
    COALESCE(SUM(revenue) FILTER (WHERE settled), 0) AS revenue,
    COALESCE(SUM(cost) FILTER (WHERE settled), 0) AS cost,
    COALESCE(SUM(revenue - cost) FILTER (WHERE settled), 0) AS profit,
    COALESCE(SUM(units) FILTER (WHERE stage IN ('rto','returned')), 0) AS returned_units,
    COALESCE(SUM(units) FILTER (WHERE stage IN ('delivered','rto','returned')), 0) AS closed_units,
    -- Per piece, weighted by units: the store price and what Unitee charges to make one.
    ROUND(SUM(unit_price * units) FILTER (WHERE unit_price IS NOT NULL) / NULLIF(SUM(units) FILTER (WHERE unit_price IS NOT NULL), 0), 0) AS avg_price,
    ROUND(SUM(unit_blank * units) FILTER (WHERE unit_blank IS NOT NULL) / NULLIF(SUM(units) FILTER (WHERE unit_blank IS NOT NULL), 0), 0) AS blank_cost,
    ROUND(SUM(unit_print * units) FILTER (WHERE unit_print IS NOT NULL) / NULLIF(SUM(units) FILTER (WHERE unit_print IS NOT NULL), 0), 0) AS print_cost,
    ROUND(SUM(unit_cost * units) FILTER (WHERE unit_cost IS NOT NULL) / NULLIF(SUM(units) FILTER (WHERE unit_cost IS NOT NULL), 0), 0) AS make_cost
  FROM product_lines`;

export function productsFilter(sp: Params) {
  const range = pickRange(sp.range, "90d", ["30d", "90d", "all"]);
  const pay = sp.pay && PAYMENTS[sp.pay] ? sp.pay : "all";
  const sort = sp.sort && PRODUCT_SORTS[sp.sort] ? sp.sort : "units";
  const q = (sp.q ?? "").trim();
  const view = sp.view === "totals" ? "totals" : "piece";
  const params: Params = { range: range.key === "90d" ? undefined : range.key, pay: pay === "all" ? undefined : pay,
    sort: sort === "units" ? undefined : sort, q: q || undefined, view: view === "piece" ? undefined : view };

  const lineWhere = ["order_date >= $1"];
  const args: unknown[] = [range.since];
  if (pay !== "all") { args.push(pay); lineWhere.push(`payment_method = $${args.length}`); }
  // Search applies to the product (latest name or SKU), after grouping.
  let productWhere = "TRUE";
  const term = searchTerm(q);
  if (term) { args.push(term); productWhere = `(name ILIKE $${args.length} OR skus ILIKE $${args.length})`; }
  const sql = `WITH agg AS (${PRODUCT_AGG} WHERE ${lineWhere.join(" AND ")} GROUP BY product_key)
    SELECT * FROM agg WHERE ${productWhere}`;
  return { range, pay, sort, q, view, params, sql, lineWhere: lineWhere.join(" AND "), args, orderBy: PRODUCT_SORTS[sort].sql,
    hasFilters: pay !== "all" || !!q || range.key !== "90d" || sort !== "units" || view !== "piece" };
}

/** CSV text. Text cells that a spreadsheet would run as a formula get a leading quote. */
export function toCsv(header: string[], rows: unknown[][]) {
  const cell = (v: unknown) => {
    if (v === null || v === undefined) return "";
    if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
    let s = v instanceof Date ? v.toISOString() : String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "\uFEFF" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

export function csvResponse(name: string, body: string) {
  const date = new Date().toISOString().slice(0, 10);
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="kachumber-${name}-${date}.csv"`,
      "Cache-Control": "no-store"
    }
  });
}

// ---- Pickup pending: Unitee's pending list (no courier scan yet), all dates by default.
export const PICKUP_DUE: Record<string, { label: string; sql: string | null }> = {
  all: { label: "All", sql: null },
  overdue: { label: "Deadline passed", sql: "o.pickup_deadline < NOW()" },
  today: { label: "Deadline today", sql: "(o.pickup_deadline AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date AND o.pickup_deadline >= NOW()" },
  later: { label: "Deadline later", sql: "(o.pickup_deadline AT TIME ZONE 'Asia/Kolkata')::date > (NOW() AT TIME ZONE 'Asia/Kolkata')::date" },
  no_courier: { label: "No courier / AWB yet", sql: "o.awb IS NULL" },
  // Not part of the pending list: orders Unitee still calls "Pickup Pending" but no longer lists.
  dropped: { label: "Dropped from Unitee's list", sql: null }
};
const DROPPED = "o.stage = 'unknown' AND o.tracking_status ILIKE '%pickup pending%'";
export const PICKUP_SORTS: Record<string, { label: string; sql: string }> = {
  deadline: { label: "Deadline (earliest first)", sql: "o.pickup_deadline ASC NULLS FIRST, o.order_date ASC" },
  oldest: { label: "Oldest order first", sql: "o.order_date ASC NULLS LAST, o.order_id" },
  newest: { label: "Newest order first", sql: "o.order_date DESC NULLS LAST, o.order_id" }
};

/** Pickup-pending orders with their products, shared by /pickup and its CSV. */
export function pickupFilter(sp: Params) {
  const range = pickRange(sp.range, "all", ["today", "7d", "30d", "90d", "all"]);
  const due = sp.due && PICKUP_DUE[sp.due] ? sp.due : "all";
  const pay = sp.pay && PAYMENTS[sp.pay] ? sp.pay : "all";
  const sort = sp.sort && PICKUP_SORTS[sp.sort] ? sp.sort : "deadline";
  const q = (sp.q ?? "").trim();
  const params: Params = { range: range.key === "all" ? undefined : range.key, due: due === "all" ? undefined : due,
    pay: pay === "all" ? undefined : pay, sort: sort === "deadline" ? undefined : sort, q: q || undefined };

  const common = ["o.order_date >= $1"];
  const args: unknown[] = [range.since];
  if (pay !== "all") { args.push(pay); common.push(`o.payment_method = $${args.length}`); }
  const term = searchTerm(q);
  if (term) { args.push(term); const i = args.length; common.push(`(o.order_name ILIKE $${i} OR o.order_id ILIKE $${i} OR o.awb ILIKE $${i})`); }
  const commonSql = common.join(" AND ");
  const pendingSql = `o.stage = 'pending' AND ${commonSql}`;
  const whereSql = due === "dropped" ? `${DROPPED} AND ${commonSql}`
    : PICKUP_DUE[due].sql ? `${pendingSql} AND ${PICKUP_DUE[due].sql}` : pendingSql;
  const select = `SELECT o.order_id, o.order_name, o.order_date, o.payment_method, o.gross, o.awb, o.courier, o.pickup_deadline,
      o.is_exchange, COALESCE(o.pickup_pending_reason, o.shipping_failed_reason) AS reason, o.tracking_status, pl.products
    FROM order_facts o
    LEFT JOIN LATERAL (
      SELECT STRING_AGG(COALESCE(p.product_name, p.sku_base, p.sku, '?') || COALESCE(' · ' || p.size, '')
        || CASE WHEN p.units > 1 THEN ' ×' || p.units::int ELSE '' END, ', ' ORDER BY p.line_no) AS products
      FROM product_lines p WHERE p.order_id = o.order_id) pl ON TRUE`;
  // Summary counts ignore the deadline filter, so the chips always show the whole list.
  const P = "o.stage = 'pending'";
  const summarySql = `SELECT COUNT(*) FILTER (WHERE ${P})::int AS total,
      COUNT(*) FILTER (WHERE ${P} AND o.pickup_deadline < NOW())::int AS overdue,
      COUNT(*) FILTER (WHERE ${P} AND (o.pickup_deadline AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date AND o.pickup_deadline >= NOW())::int AS today,
      COUNT(*) FILTER (WHERE ${P} AND o.awb IS NULL)::int AS no_courier,
      COALESCE(SUM(o.gross) FILTER (WHERE ${P} AND o.payment_method = 'COD'), 0) AS cod_value,
      COUNT(*) FILTER (WHERE ${P} AND o.payment_method = 'COD')::int AS cod,
      COUNT(*) FILTER (WHERE ${DROPPED})::int AS dropped
    FROM order_facts o WHERE (${P} OR ${DROPPED}) AND ${commonSql}`;
  return { range, due, pay, sort, q, params, args, whereSql, select, summarySql, orderBy: PICKUP_SORTS[sort].sql,
    hasFilters: due !== "all" || pay !== "all" || !!q || range.key !== "all" || sort !== "deadline" };
}
