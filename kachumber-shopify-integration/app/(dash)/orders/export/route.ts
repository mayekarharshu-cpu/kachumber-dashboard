import { hasDashboardSession } from "@/lib/auth";
import { ensureSchema, query } from "@/lib/db";
import { ordersFilter, toCsv, csvResponse } from "@/lib/filters";

export const dynamic = "force-dynamic";
const MAX_ROWS = 50_000;

/** The Orders list as a CSV file, with the same filters as the page. */
export async function GET(req: Request) {
  if (!await hasDashboardSession()) return new Response("Not logged in", { status: 401 });
  await ensureSchema();
  const f = ordersFilter(Object.fromEntries(new URL(req.url).searchParams));
  const r = await query(`SELECT order_name, order_id, order_date, payment_method, stage, tracking_status, delayed, delay_reason,
      awb, courier, units, gross, refunded, revenue, fulfilment_cost, return_cost, credits, profit, settled, cost_from_wallet, cod_pending
    FROM order_facts WHERE ${f.whereSql} ORDER BY ${f.orderBy} LIMIT ${MAX_ROWS}`, f.args);
  const num = (v: unknown) => (v === null || v === undefined ? null : Math.round(Number(v) * 100) / 100);
  const header = ["order", "unitee_order_id", "ordered_at", "payment", "stage", "unitee_status", "delayed", "delay_reason",
    "awb", "courier", "units", "order_value", "refunded", "revenue_collected", "unitee_cost", "rto_return_fees", "credit_notes",
    "profit", "settled", "cost_is_exact", "cod_to_collect"];
  const rows = r.rows.map((o) => [o.order_name, o.order_id, o.order_date, o.payment_method, o.stage, o.tracking_status, o.delayed,
    o.delay_reason, o.awb, o.courier, num(o.units), num(o.gross), num(o.refunded), num(o.revenue), num(o.fulfilment_cost),
    num(o.return_cost), num(o.credits), o.settled ? num(o.profit) : null, o.settled, o.cost_from_wallet, num(o.cod_pending)]);
  return csvResponse("orders", toCsv(header, rows));
}
