import { notFound } from "next/navigation";
import { query } from "@/lib/db";
import { day, type Params } from "@/lib/format";
import { orderById, REASONS, STATUSES, type ShopOrder } from "@/lib/returns";
import { NEXT, stockNow } from "@/lib/returns-admin";
import { prepare, PageHeader } from "../../../ui";
import { chargeAction, moveAction } from "../actions";

export const dynamic = "force-dynamic";

const BUTTON: Record<string, string> = { approved: "Approve", rejected: "Reject", pickup_scheduled: "Save pickup", picked_up: "Mark picked up", received: "Mark received", completed: "Complete" };
const rs = (v: number) => `₹${v.toLocaleString("en-IN", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const time = (v: string) => new Date(v).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export default async function ReturnPage({ params, searchParams = {} }: { params: { id: string }; searchParams?: Params }) {
  await prepare();
  if (!/^\d{1,18}$/.test(params.id)) notFound();
  const id = params.id;
  const [rq, items, photos, events] = await Promise.all([
    query(`SELECT *, charge::float AS charge, credit_estimate::float AS credit_estimate, credit_issued::float AS credit_issued, to_char(pickup_date, 'YYYY-MM-DD') AS pickup_date FROM return_requests WHERE id = $1`, [id]),
    query("SELECT *, price::float AS price FROM return_items WHERE request_id = $1 ORDER BY id", [id]),
    query<{ id: string }>("SELECT id FROM return_photos WHERE request_id = $1 ORDER BY id", [id]),
    query("SELECT * FROM return_events WHERE request_id = $1 ORDER BY id DESC", [id])
  ]);
  const r = rq.rows[0];
  if (!r) notFound();
  // Contact details and stock come live from Shopify and aren't saved.
  const [order, stock] = await Promise.all([
    orderById(r.order_id).catch((): ShopOrder | null => null),
    stockNow(items.rows.map((i) => i.new_variant_id).filter(Boolean)).catch((): Record<string, boolean> => ({}))
  ]);
  const a = order?.shippingAddress;
  const shop = (process.env.SHOPIFY_STORE_DOMAIN ?? "").replace(/\.myshopify\.com$/, "");
  const steps = NEXT[r.status] ?? [];
  const open = steps.length > 0;

  return <>
    <PageHeader title={r.ref} kicker={`${r.type === "exchange" ? "Exchange" : "Store credit"} · order ${r.order_name}`} />
    <p className="crumbs"><a href="/returns">← All requests</a></p>
    {searchParams.problem && <div className="notice returnGap" role="alert">{searchParams.problem.slice(0, 300)}</div>}
    {searchParams.ok && <div className="notice soft returnGap" role="status">{searchParams.ok.slice(0, 200)}</div>}

    <div className="statusGrid returnGap">
      <div className="stack">
        <section className="panel"><h2>Items</h2>
          <div className="returnItems">{items.rows.map((i) => <div key={i.id}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {i.image_url ? <img src={i.image_url} alt="" /> : <span />}
            <div><b>{i.title}</b><div>{i.variant_title ?? "—"}{i.new_variant_title && <> → <b>{i.new_variant_title}</b> {stock[i.new_variant_id] === false ? <span className="flag">sold out now</span> : stock[i.new_variant_id] ? <span className="muted">in stock</span> : <span className="muted">stock not checked</span>}</>}</div>
              <div className="muted">{REASONS[i.reason]?.label ?? i.reason} · paid {rs(i.price)}{i.sku ? ` · ${i.sku}` : ""}</div></div>
          </div>)}</div>
          {r.note && <p><b>Customer note:</b> {r.note}</p>}
          {photos.rows.length > 0 && <div className="returnPhotos">{photos.rows.map((p, i) => <a key={p.id} href={`/returns/photo/${p.id}`} target="_blank" rel="noopener">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/returns/photo/${p.id}`} alt={`Customer photo ${i + 1}`} /></a>)}</div>}
        </section>
        <section className="panel"><h2>History</h2>
          <ul className="returnHistory">{events.rows.map((e) => <li key={e.id}><span className="muted">{time(e.at)}</span><div><b>{STATUSES[e.status]?.label === "To review" ? "Requested" : STATUSES[e.status]?.label}</b>
            {e.message && <div>To customer: {e.message}</div>}{e.internal_note && <div className="muted">Team note: {e.internal_note}</div>}</div></li>)}</ul>
        </section>
      </div>
      <div className="stack">
        <section className="panel"><h2>{STATUSES[r.status].label}</h2>
          {r.pickup_date && <p>Pickup {day(r.pickup_date)}{r.pickup_details ? ` · ${r.pickup_details}` : ""}</p>}
          {r.type === "return" && <p>{r.credit_issued !== null ? <>Credit given <b>{rs(r.credit_issued)}</b> · {r.credit_reference}</> : <>Estimated credit <b>{rs(r.credit_estimate)}</b>{r.is_cod ? " · COD order" : ""}</>}</p>}
          {r.replacement_ref && <p>Replacement order <b>{r.replacement_ref}</b></p>}
          {steps.map((s) => <form key={s} action={moveAction} className="returnStep">
            <input type="hidden" name="id" value={id} /><input type="hidden" name="from" value={r.status} /><input type="hidden" name="status" value={s} />
            {s === "pickup_scheduled" && <><label className="field"><span>Pickup date</span><input type="date" name="pickupDate" required defaultValue={r.pickup_date ?? ""} /></label>
              <label className="field"><span>Courier, time or AWB (customer sees this)</span><input name="pickupDetails" maxLength={200} defaultValue={r.pickup_details ?? ""} /></label></>}
            {s === "completed" && r.type === "exchange" && <label className="field"><span>Replacement order number</span><input name="replacementRef" required maxLength={60} /></label>}
            {s === "completed" && r.type === "return" && <><label className="field"><span>Store credit given ₹ (issue it in Shopify first)</span><input name="creditIssued" type="number" step="0.01" min="0" required defaultValue={r.credit_estimate} /></label>
              <label className="field"><span>Gift card or credit reference</span><input name="creditReference" required maxLength={100} /></label></>}
            <label className="field"><span>{s === "rejected" ? "Reason (customer sees this)" : "Message to customer (optional)"}</span><input name="message" maxLength={500} required={s === "rejected"} /></label>
            <button className={s === "rejected" ? "quiet" : undefined}>{s === "pickup_scheduled" && r.status === "pickup_scheduled" ? "Change pickup" : BUTTON[s]}</button>
          </form>)}
          {!open && <p className="muted">This request is closed.</p>}
        </section>
        {r.charge > 0 && <section className="panel"><h2>Exchange charge · ₹{r.charge}</h2>
          {open ? <form action={chargeAction} className="returnStep"><input type="hidden" name="id" value={id} />
            <label className="field"><span>Status</span><select name="chargeStatus" defaultValue={r.charge_status}><option value="unpaid">Unpaid</option><option value="paid">Paid</option><option value="waived">Waived</option></select></label>
            <label className="field"><span>Razorpay payment link (customer gets a Pay button)</span><input name="paymentLink" type="url" placeholder="https://rzp.io/…" defaultValue={r.payment_link ?? ""} /></label>
            <button>Save charge</button></form> : <p>{r.charge_status}</p>}
        </section>}
        <section className="panel"><h2>Pickup from</h2>
          {order ? <address className="returnAddress">{[a?.name, a?.address1, a?.address2, [a?.city, a?.province, a?.zip].filter(Boolean).join(", ")].filter(Boolean).map((l, i) => <div key={i}>{l}</div>)}
            <div>{a?.phone || order.phone || "No phone on the order"}</div><div>{order.email}</div></address> : <p className="flag">Couldn't load the address from Shopify. Refresh to try again.</p>}
          <p><a href={`https://admin.shopify.com/store/${shop}/orders/${r.order_id}`} target="_blank" rel="noopener">Open order in Shopify ↗</a></p>
          <p className="muted">Delivered {r.delivered_at ? time(r.delivered_at) : "date unknown: check it yourself"}</p>
        </section>
      </div>
    </div>
  </>;
}
