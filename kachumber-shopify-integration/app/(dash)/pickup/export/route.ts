import { query, ensureSchema } from "@/lib/db";
import { hasDashboardSession } from "@/lib/auth";
import { pickupFilter, toCsv, csvResponse } from "@/lib/filters";
import type { Params } from "@/lib/format";

export const dynamic = "force-dynamic";

const num = (v: unknown) => (v === null || v === undefined ? "" : Math.round(Number(v) * 100) / 100);
const ist = (v: string | null) => (v ? new Date(v).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "");

export async function GET(req: Request) {
  if (!await hasDashboardSession()) return new Response("Not signed in", { status: 401 });
  await ensureSchema();
  const sp = Object.fromEntries(new URL(req.url).searchParams) as Params;
  const f = pickupFilter(sp);
  const rows = (await query(`${f.select} WHERE ${f.whereSql} ORDER BY ${f.orderBy} LIMIT 5000`, f.args)).rows;
  const csv = toCsv(
    ["shopify_order", "unitee_order_id", "ordered_ist", "payment", "order_value", "products", "awb", "courier", "pickup_deadline_ist", "deadline_passed", "reason", "exchange"],
    rows.map((o: any) => [o.order_name, o.order_id, ist(o.order_date), o.payment_method ?? "", num(o.gross), o.products ?? "", o.awb ?? "",
      o.courier ?? "", ist(o.pickup_deadline), o.pickup_deadline && new Date(o.pickup_deadline) < new Date() ? "yes" : "no",
      o.reason ?? o.tracking_status ?? "", o.is_exchange ? "yes" : "no"])
  );
  return csvResponse("pickup-pending", csv);
}
