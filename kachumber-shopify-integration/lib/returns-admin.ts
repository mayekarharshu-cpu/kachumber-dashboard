// Exchange & returns portal: team side.
import { ensureSchema, query, setState } from "./db";
import { shopifyGraphql } from "./shopify";
import { getSettings, STATUSES, type Settings } from "./returns";

/** From each status, the steps the team can take next. */
export const NEXT: Record<string, string[]> = {
  requested: ["approved", "rejected"],
  approved: ["pickup_scheduled", "rejected"],
  pickup_scheduled: ["pickup_scheduled", "picked_up", "rejected"],
  picked_up: ["received"],
  received: ["completed", "rejected"],
  completed: [], rejected: [], cancelled: []
};

export type StepInput = { status: string; from: string; message?: string; internalNote?: string; pickupDate?: string; pickupDetails?: string; replacementRef?: string; creditIssued?: string; creditReference?: string };
const clean = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max) || null;

/** Moves a request on. Returns a message to show when it can't. */
export async function moveRequest(id: string, input: StepInput): Promise<string | null> {
  await ensureSchema();
  if (!/^\d{1,18}$/.test(id)) return "Request not found.";
  const { from, status } = input;
  if (!NEXT[from]?.includes(status)) return "That step isn't possible from the current status.";
  const r = (await query("SELECT type, charge::float AS charge, charge_status, (SELECT SUM(price)::float FROM return_items WHERE request_id = $1) AS paid FROM return_requests WHERE id = $1", [id])).rows[0];
  if (!r) return "Request not found.";
  const message = clean(input.message, 500);
  const date = clean(input.pickupDate, 10);
  let credit: number | null = null;
  const creditRef = clean(input.creditReference, 100);
  const replacement = clean(input.replacementRef, 60);
  if (status === "rejected" && !message) return "Write the customer a reason for the rejection.";
  if (status === "pickup_scheduled" && !(date && /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)))) return "Choose the pickup date.";
  if (status === "completed" && r.type === "exchange") {
    if (!replacement) return "Enter the replacement order number.";
    if (r.charge > 0 && r.charge_status === "unpaid") return "Mark the exchange charge as paid or waived first.";
  }
  if (status === "completed" && r.type === "return") {
    credit = Number(input.creditIssued);
    if (!clean(input.creditIssued, 12) || !Number.isFinite(credit) || credit < 0 || credit > r.paid) return `Enter the store credit you issued, up to ₹${r.paid}.`;
    if (!creditRef) return "Enter how the credit was given, e.g. the gift card's last 4 characters.";
  }
  // Only moves it if nobody else has in the meantime.
  const done = await query(`WITH r AS (UPDATE return_requests SET status = $2, updated_at = NOW(),
        pickup_date = CASE WHEN $2 = 'pickup_scheduled' THEN $4::date ELSE pickup_date END,
        pickup_details = CASE WHEN $2 = 'pickup_scheduled' THEN $5 ELSE pickup_details END,
        replacement_ref = COALESCE($6, replacement_ref), credit_issued = COALESCE($7::numeric, credit_issued), credit_reference = COALESCE($8, credit_reference)
      WHERE id = $1 AND status = $3 RETURNING id),
    i AS (UPDATE return_items SET active = FALSE WHERE $2 = 'rejected' AND request_id IN (SELECT id FROM r)),
    e AS (INSERT INTO return_events (request_id, status, message, internal_note) SELECT id, $2, $9, $10 FROM r) SELECT id FROM r`,
    [id, status, from, status === "pickup_scheduled" ? date : null, status === "pickup_scheduled" ? clean(input.pickupDetails, 200) : null,
      status === "completed" && r.type === "exchange" ? replacement : null, credit, credit === null ? null : creditRef, message, clean(input.internalNote, 500)]);
  return done.rows.length ? null : "Someone else just updated this request. The page now shows the latest.";
}

export async function setCharge(id: string, status: string, link: string): Promise<string | null> {
  await ensureSchema();
  if (!/^\d{1,18}$/.test(id) || !["unpaid", "paid", "waived"].includes(status)) return "Choose a charge status.";
  const url = link.trim();
  if (url) {
    let ok = false;
    try { const u = new URL(url); ok = u.protocol === "https:" && /(^|\.)(rzp\.io|razorpay\.com)$/.test(u.hostname) && !u.username; } catch { /* not a link */ }
    if (!ok) return "The payment link must be a Razorpay link (https://rzp.io/… or razorpay.com).";
  }
  const r = await query("UPDATE return_requests SET charge_status = $2, payment_link = $3, updated_at = NOW() WHERE id = $1 AND charge > 0 AND status NOT IN ('completed', 'rejected', 'cancelled') RETURNING id", [id, status, url || null]);
  return r.rows.length ? null : "This request's charge can't be changed.";
}

export async function saveSettings(input: Record<string, unknown>): Promise<string | null> {
  await ensureSchema();
  const num = (k: string, max: number) => { const v = Number(input[k]); return String(input[k] ?? "").trim() !== "" && Number.isFinite(v) && v >= 0 && v <= max ? v : null; };
  const windowHours = num("windowHours", 2160), exchangeCharge = num("exchangeCharge", 5000), a = num("returnDeductionPrepaid", 5000), b = num("returnDeductionCod", 5000);
  const whatsapp = String(input.whatsapp ?? "").replace(/\D/g, "");
  if (windowHours === null || windowHours < 1 || exchangeCharge === null || a === null || b === null) return "Enter a number in every box.";
  if (!/^\d{10,15}$/.test(whatsapp)) return "Enter the WhatsApp number with its country code, like 91XXXXXXXXXX.";
  await setState("returns_settings", { windowHours, exchangeCharge, returnDeductionPrepaid: a, returnDeductionCod: b, whatsapp: whatsapp.length === 10 ? `91${whatsapp}` : whatsapp } satisfies Settings);
  return null;
}

/** What still has to be switched on in Shopify, or [] when all is well. */
export async function setupProblems(): Promise<string[]> {
  try {
    const d = await shopifyGraphql<{ currentAppInstallation: { accessScopes: { handle: string }[] } }>("{ currentAppInstallation { accessScopes { handle } } }");
    const have = new Set(d.currentAppInstallation.accessScopes.map((s) => s.handle));
    const has = (s: string) => have.has(s) || have.has(s.replace("read_", "write_"));
    const missing = ["read_orders", "read_products", "write_app_proxy"].filter((s) => !has(s));
    if (missing.length) return [`The Shopify app is missing these permissions: ${missing.join(", ")}.`];
    await shopifyGraphql("{ orders(first: 1) { nodes { email phone shippingAddress { name phone address1 } } } }");
    return [];
  } catch (e) {
    return [`Shopify check failed. ${e instanceof Error ? e.message : ""} If it mentions "not approved", turn on protected customer data access for the app.`];
  }
}

/** Is each requested size still in stock? Missing = couldn't check. */
export async function stockNow(variantIds: string[]): Promise<Record<string, boolean>> {
  if (!variantIds.length) return {};
  const d = await shopifyGraphql<{ nodes: ({ id: string; availableForSale: boolean } | null)[] }>("query ReturnStock($ids: [ID!]!) { nodes(ids: $ids) { ... on ProductVariant { id availableForSale } } }", { ids: variantIds });
  return Object.fromEntries(d.nodes.filter((v): v is NonNullable<typeof v> => !!v?.id).map((v) => [v.id, v.availableForSale]));
}
export { getSettings, STATUSES };
