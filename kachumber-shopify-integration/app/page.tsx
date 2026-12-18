import { redirect } from "next/navigation";
import { hasDashboardSession } from "@/lib/auth";
import { ensureSchema, query } from "@/lib/db";
import SyncButton from "./sync-button";

export const dynamic = "force-dynamic";
type Order = {order_name:string; created_at:string; financial_status:string|null; fulfillment_status:string|null; total_amount:string; currency_code:string};
export default async function Home() {
  if (!await hasDashboardSession()) redirect("/login");
  let orders: Order[] = [];
  let dbError = "";
  try {
    await ensureSchema();
    const result = await query<Order>(`SELECT order_name, created_at, financial_status, fulfillment_status, total_amount, currency_code
      FROM shopify_orders ORDER BY created_at DESC NULLS LAST LIMIT 100`);
    orders = result.rows;
  } catch (e) { dbError = e instanceof Error ? e.message : "Database error"; }
  const total = orders.reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
  const paid = orders.filter(o => (o.financial_status || "").toUpperCase() === "PAID").length;
  const pending = orders.filter(o => (o.financial_status || "").toUpperCase() === "PENDING").length;
  const unfulfilled = orders.filter(o => (o.fulfillment_status || "").toUpperCase() === "UNFULFILLED").length;
  const currency = orders[0]?.currency_code || "INR";
  return <main className="shell">
    <header className="top"><div className="brand">KACHUMBER / OPERATIONS</div><div className="topActions"><span className="pill">Private dashboard</span><form action="/api/auth/logout" method="post"><button className="secondary">Log out</button></form></div></header>
    <section className="hero"><h1>Order<br/>Control.</h1><p>Shopify order operations · Read-only</p></section>
    <div className="toolbar"><div className="muted">{orders.length} most recently synced orders</div><SyncButton /></div>
    <section className="grid">
      <article className="card"><div className="label">Orders synced</div><div className="value">{orders.length}</div></article>
      <article className="card"><div className="label">Gross total in synced set</div><div className="value">{currency} {total.toLocaleString("en-IN",{maximumFractionDigits:0})}</div></article>
      <article className="card"><div className="label">Paid orders</div><div className="value">{paid}</div></article>
      <article className="card"><div className="label">COD / pending payment</div><div className="value">{pending}</div></article>
      <article className="card"><div className="label">Unfulfilled</div><div className="value">{unfulfilled}</div></article>
    </section>
    {dbError && <div className="notice">Database error: {dbError}</div>}
    <section className="section"><h2>Recent Shopify orders</h2><div className="tableWrap"><table><thead><tr><th>Order</th><th>Created</th><th>Payment</th><th>Fulfilment</th><th>Total</th></tr></thead><tbody>
    {orders.map(o=><tr key={o.order_name}><td>{o.order_name}</td><td>{o.created_at ? new Date(o.created_at).toLocaleString("en-IN") : "—"}</td><td>{o.financial_status || "—"}</td><td>{o.fulfillment_status || "—"}</td><td>{o.currency_code || ""} {Number(o.total_amount || 0).toLocaleString("en-IN",{maximumFractionDigits:2})}</td></tr>)}
    {!orders.length && <tr><td colSpan={5}>No orders synced yet. Use “Sync Shopify orders” to fetch the latest 100.</td></tr>}
    </tbody></table></div></section>
    <p className="muted foot">Initial read-only sync. RTO classification and automatic webhooks are not enabled yet.</p>
  </main>;
}
