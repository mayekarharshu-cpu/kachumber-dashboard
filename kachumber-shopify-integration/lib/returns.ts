// Exchange & returns portal: customer side. Served at kachumber.in/apps/returns through
// Shopify's app proxy, which signs every request and strips cookies.
import { createHmac, randomInt, timingSafeEqual } from "crypto";
import { ensureSchema, getState, query } from "./db";
import { shopifyGraphql } from "./shopify";

export type ReturnType_ = "exchange" | "return";
export type Settings = { windowHours: number; exchangeCharge: number; returnDeductionPrepaid: number; returnDeductionCod: number; whatsapp: string };

/** Defaults follow the refund policy linked in the store's footer (Dec 2026). Editable on the Returns page. */
export const DEFAULT_SETTINGS: Settings = { windowHours: 48, exchangeCharge: 120, returnDeductionPrepaid: 120, returnDeductionCod: 220, whatsapp: "918989682795" };
export async function getSettings(): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...(await getState<Partial<Settings>>("returns_settings") ?? {}) };
}

/** `fault`: our mistake, so the customer pays nothing and may get the same size again. */
export const REASONS: Record<string, { label: string; fault?: boolean }> = {
  too_small: { label: "Too small" },
  too_large: { label: "Too large" },
  not_as_expected: { label: "Not what I expected" },
  changed_mind: { label: "Changed my mind" },
  damaged: { label: "Damaged or defective", fault: true },
  wrong_item: { label: "Wrong item received", fault: true },
  other: { label: "Something else" }
};

export const STATUSES: Record<string, { label: string; tone: string; customer: string }> = {
  requested: { label: "To review", tone: "warning", customer: "We've got your request and are reviewing it." },
  approved: { label: "Approved", tone: "info", customer: "Approved. We'll arrange your pickup next." },
  pickup_scheduled: { label: "Pickup arranged", tone: "info", customer: "Your pickup is arranged. Keep the item packed with its tags on." },
  picked_up: { label: "Picked up", tone: "info", customer: "Your item is on its way back to us." },
  received: { label: "Received", tone: "serious", customer: "We have your item and are checking it." },
  completed: { label: "Completed", tone: "good", customer: "All done." },
  rejected: { label: "Rejected", tone: "critical", customer: "We couldn't approve this request." },
  cancelled: { label: "Cancelled", tone: "grey2", customer: "You cancelled this request." }
};

/** Shown to the customer as written. Anything else becomes a general message. */
export class PortalError extends Error {}

// ---------- request signature (https://shopify.dev/docs/apps/build/online-store/app-proxies/authenticate-app-proxies)

export function verifyProxy(search: string, now = Date.now()): boolean {
  const secret = process.env.SHOPIFY_API_SECRET;
  const shop = process.env.SHOPIFY_STORE_DOMAIN;
  if (!secret || !shop) return false;
  const pairs: [string, string][] = [];
  try {
    for (const part of search.replace(/^\?/, "").split("&")) {
      if (!part) continue;
      const at = part.indexOf("=");
      const dec = (v: string) => decodeURIComponent(v.replace(/\+/g, " "));
      pairs.push(at < 0 ? [dec(part), ""] : [dec(part.slice(0, at)), dec(part.slice(at + 1))]);
    }
  } catch { return false; }
  const all = (k: string) => pairs.filter(([key]) => key === k).map(([, v]) => v);
  for (const k of ["signature", "shop", "timestamp"]) if (all(k).length !== 1) return false;
  for (const k of ["path_prefix", "logged_in_customer_id"]) if (all(k).length > 1) return false;
  const merged = new Map<string, string[]>();
  for (const [k, v] of pairs) if (k !== "signature") merged.set(k, [...(merged.get(k) ?? []), v]);
  const message = [...merged].map(([k, v]) => `${k}=${v.join(",")}`)
    .sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))).join("");
  const expected = createHmac("sha256", secret).update(message).digest();
  const given = Buffer.from(/^[0-9a-f]{64}$/.test(all("signature")[0]) ? all("signature")[0] : "", "hex");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false;
  const ts = all("timestamp")[0];
  return all("shop")[0] === shop && /^\d+$/.test(ts) && Math.abs(now / 1000 - Number(ts)) <= 90;
}

// ---------- customer session: a signed token kept by the page, since cookies don't pass the proxy

const TOKEN_MINUTES = 30;
function hmac(purpose: string, value: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters");
  return createHmac("sha256", secret).update(`returns:${purpose}:${value}`).digest("hex");
}
export function createToken(orderId: string, now = Date.now()) {
  const body = `${orderId}.${now + TOKEN_MINUTES * 60_000}`;
  return `${body}.${hmac("token", body)}`;
}
export function readToken(token: unknown, now = Date.now()): string {
  const m = typeof token === "string" ? /^(\d{1,20})\.(\d{13})\.([0-9a-f]{64})$/.exec(token) : null;
  if (m && timingSafeEqual(Buffer.from(m[3], "hex"), Buffer.from(hmac("token", `${m[1]}.${m[2]}`), "hex")) && Number(m[2]) > now) return m[1];
  throw new PortalError("Your session has ended. Please find your order again.");
}

// ---------- order lookup

const ORDER_FIELDS = `id name email phone createdAt cancelledAt paymentGatewayNames
  shippingAddress { name phone address1 address2 city province zip } billingAddress { phone }
  fulfillments(first: 10) { deliveredAt }
  lineItems(first: 50) { nodes { id title variantTitle sku currentQuantity image { url }
    discountedUnitPriceAfterAllDiscountsSet { shopMoney { amount } } variant { id } product { id } } }`;

export type ShopOrder = {
  id: string; name: string; email: string | null; phone: string | null; createdAt: string; cancelledAt: string | null; paymentGatewayNames: string[];
  shippingAddress: { name: string | null; phone: string | null; address1: string | null; address2: string | null; city: string | null; province: string | null; zip: string | null } | null;
  billingAddress: { phone: string | null } | null;
  fulfillments: { deliveredAt: string | null }[];
  lineItems: { nodes: { id: string; title: string; variantTitle: string | null; sku: string | null; currentQuantity: number; image: { url: string } | null;
    discountedUnitPriceAfterAllDiscountsSet: { shopMoney: { amount: string } }; variant: { id: string } | null; product: { id: string } | null }[] };
};
const tail = (gid: string) => gid.replace(/^.*\//, "");

export async function orderById(id: string): Promise<ShopOrder | null> {
  const d = await shopifyGraphql<{ order: ShopOrder | null }>(`query ReturnOrder($id: ID!) { order(id: $id) { ${ORDER_FIELDS} } }`, { id: `gid://shopify/Order/${id}` });
  return d.order;
}

const digits = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "").slice(-10);
export function contactMatches(order: Pick<ShopOrder, "email" | "phone" | "shippingAddress" | "billingAddress">, contact: string) {
  const c = contact.trim().toLowerCase();
  if (c.includes("@")) return !!order.email && order.email.trim().toLowerCase() === c;
  const d = digits(c);
  return d.length === 10 && [order.phone, order.shippingAddress?.phone, order.billingAddress?.phone].some((p) => digits(p) === d);
}

const NOT_FOUND = "We couldn't match that order number with that email or phone. Check both and try again.";
const MAX_FAILS = 5;

/** Order number + email/phone. Wrong order and wrong contact give the same answer. */
export async function verifyCustomer(orderInput: unknown, contactInput: unknown) {
  await ensureSchema();
  const number = /^#?(\d{3,10})$/.exec(String(orderInput ?? "").trim())?.[1];
  const contact = String(contactInput ?? "").trim().slice(0, 200);
  if (!number) throw new PortalError("Enter your order number, like #17700.");
  if (contact.includes("@") ? contact.length < 6 : digits(contact).length !== 10) throw new PortalError("Enter the email or 10-digit phone number used on the order.");
  const keys = [hmac("order", number), hmac("contact", contact.includes("@") ? contact.toLowerCase() : digits(contact))];

  // Counted as failed first, so many tries sent at once can't slip past the limit.
  const mine = (await query<{ id: string }>("INSERT INTO return_attempts (order_key, contact_key) VALUES ($1, $2) RETURNING id", keys)).rows[0].id;
  const c = (await query<{ o: number; c: number }>(`SELECT COUNT(*) FILTER (WHERE order_key = $1)::int AS o, COUNT(*) FILTER (WHERE contact_key = $2)::int AS c
    FROM return_attempts WHERE failed AND at > NOW() - INTERVAL '15 minutes' AND (order_key = $1 OR contact_key = $2)`, keys)).rows[0];
  if (c.o > MAX_FAILS || c.c > MAX_FAILS) {
    await query("DELETE FROM return_attempts WHERE id = $1", [mine]);
    throw new PortalError("Too many tries. Please wait 15 minutes, or message us on WhatsApp.");
  }
  let order: ShopOrder | undefined;
  try {
    const d = await shopifyGraphql<{ orders: { nodes: ShopOrder[] } }>(`query FindReturnOrder($q: String!) { orders(first: 5, query: $q) { nodes { ${ORDER_FIELDS} } } }`, { q: `name:${number}` });
    order = d.orders.nodes.find((o) => o.name === `#${number}`);
  } catch (e) {
    await query("DELETE FROM return_attempts WHERE id = $1", [mine]); // our problem, not a wrong guess
    throw e;
  }
  if (!order || !contactMatches(order, contact)) throw new PortalError(NOT_FOUND);
  await query("UPDATE return_attempts SET failed = FALSE WHERE id = $1", [mine]);
  return { token: createToken(tail(order.id)), ...(await orderView(order)) };
}

// ---------- what this order can do

type Delivery = { delivered: boolean; at: Date | null; isCod: boolean };
async function delivery(order: ShopOrder): Promise<Delivery> {
  const u = (await query<{ stage: string; at: string | null; payment_method: string | null }>(
    "SELECT stage, last_status_at AS at, payment_method FROM unitee_orders WHERE order_id = $1", [tail(order.id)])).rows[0];
  const shop = order.fulfillments.map((f) => f.deliveredAt).filter((d): d is string => !!d).sort().at(-1);
  const isCod = u?.payment_method ? /cod|cash/i.test(u.payment_method) : order.paymentGatewayNames.some((g) => /cod|cash on delivery/i.test(g));
  if (u?.stage === "delivered") return { delivered: true, at: u.at ? new Date(u.at) : shop ? new Date(shop) : null, isCod };
  return { delivered: !!shop, at: shop ? new Date(shop) : null, isCod };
}

function blockedReason(order: ShopOrder, d: Delivery, s: Settings): string | null {
  if (order.cancelledAt) return "This order was cancelled, so it can't be exchanged or returned.";
  if (!d.delivered) return "This order isn't marked delivered yet. Requests open once it reaches you. If you already have it, message us on WhatsApp.";
  if (d.at && Date.now() > d.at.getTime() + s.windowHours * 3_600_000) return `The ${s.windowHours}-hour window after delivery has closed for this order. If something is wrong with it, message us on WhatsApp.`;
  return null;
}

type Size = { id: string; title: string; available: boolean };
async function sizesFor(productIds: string[]): Promise<Map<string, { id: string; title: string; available: boolean; price: number }[]>> {
  if (!productIds.length) return new Map();
  const d = await shopifyGraphql<{ nodes: ({ id: string; variants: { nodes: { id: string; title: string; availableForSale: boolean; price: string }[] } } | null)[] }>(
    `query ReturnSizes($ids: [ID!]!) { nodes(ids: $ids) { ... on Product { id variants(first: 50) { nodes { id title availableForSale price } } } } }`, { ids: productIds });
  return new Map(d.nodes.filter((p): p is NonNullable<typeof p> => !!p?.variants).map((p) => [p.id, p.variants.nodes.map((v) => ({ id: v.id, title: v.title, available: v.availableForSale, price: Number(v.price) }))]));
}

type Piece = { key: string; line: string; unit: number; title: string; variantTitle: string | null; variantId: string | null; sku: string | null; image: string | null; price: number; sizes: Size[] };
async function pieces(order: ShopOrder): Promise<Piece[]> {
  const lines = order.lineItems.nodes.filter((l) => l.currentQuantity > 0);
  const sizes = await sizesFor([...new Set(lines.map((l) => l.product?.id).filter((x): x is string => !!x))]);
  return lines.flatMap((l) => {
    const all = (l.product && sizes.get(l.product.id)) || [];
    // Only same-price variants: this portal doesn't handle price differences.
    const own = all.find((v) => v.id === l.variant?.id);
    const options = all.filter((v) => !own || v.price === own.price).map(({ id, title, available }) => ({ id, title, available }));
    return Array.from({ length: Math.min(l.currentQuantity, 20) }, (_, i) => ({
      key: `${tail(l.id)}-${i + 1}`, line: tail(l.id), unit: i + 1, title: l.title, variantTitle: l.variantTitle, variantId: l.variant?.id ?? null, sku: l.sku,
      image: l.image?.url ?? null, price: Number(l.discountedUnitPriceAfterAllDiscountsSet.shopMoney.amount), sizes: options
    }));
  });
}

async function customerRequests(orderId: string) {
  const [r, i, e] = await Promise.all([
    query(`SELECT id, ref, type, status, charge::float AS charge, charge_status, payment_link, credit_estimate::float AS credit_estimate, credit_issued::float AS credit_issued,
      credit_reference, to_char(pickup_date, 'YYYY-MM-DD') AS pickup_date, pickup_details, replacement_ref, created_at FROM return_requests WHERE order_id = $1 ORDER BY id DESC`, [orderId]),
    query("SELECT request_id, title, variant_title, new_variant_title FROM return_items WHERE request_id IN (SELECT id FROM return_requests WHERE order_id = $1) ORDER BY id", [orderId]),
    query("SELECT request_id, at, status, message FROM return_events WHERE request_id IN (SELECT id FROM return_requests WHERE order_id = $1) ORDER BY id", [orderId])
  ]);
  return r.rows.map(({ id, ...x }: any) => ({
    ...x, statusLabel: STATUSES[x.status].label === "To review" ? "In review" : STATUSES[x.status].label, statusText: STATUSES[x.status].customer,
    items: i.rows.filter((y: any) => y.request_id === id).map((y: any) => ({ title: y.title, from: y.variant_title, to: y.new_variant_title })),
    events: e.rows.filter((y: any) => y.request_id === id).map((y: any) => ({ at: y.at, label: y.status === "requested" ? "Requested" : STATUSES[y.status]?.label ?? y.status, message: y.message }))
  }));
}

/** Everything the page shows. Never includes the customer's own email, phone or address. */
export async function orderView(order: ShopOrder) {
  const s = await getSettings();
  const d = await delivery(order);
  const [items, requests, used] = await Promise.all([
    pieces(order), customerRequests(tail(order.id)),
    query<{ line_item_id: string; unit: number }>("SELECT i.line_item_id, i.unit FROM return_items i JOIN return_requests r ON r.id = i.request_id WHERE r.order_id = $1 AND i.active", [tail(order.id)])
  ]);
  const taken = new Set(used.rows.map((u) => `${u.line_item_id}-${u.unit}`));
  return {
    order: { name: order.name, placedAt: order.createdAt, deliveredAt: d.at?.toISOString() ?? null, closesAt: d.at ? new Date(d.at.getTime() + s.windowHours * 3_600_000).toISOString() : null, blocked: blockedReason(order, d, s) },
    charges: { exchange: s.exchangeCharge, deduction: d.isCod ? s.returnDeductionCod : s.returnDeductionPrepaid },
    items: items.map(({ line, unit, sku, ...p }) => ({ ...p, taken: taken.has(p.key) })),
    requests
  };
}

export async function viewByToken(token: unknown) {
  const order = await orderById(readToken(token));
  if (!order) throw new PortalError(NOT_FOUND);
  return orderView(order);
}

// ---------- new request

const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 900_000;
/** Accepts only real JPEG / PNG / WebP data, whatever the sender calls it. */
export function readPhoto(input: unknown): { mime: string; data: string } {
  const b64 = typeof input === "string" ? input.replace(/^data:[^,]*,/, "") : "";
  if (!b64 || b64.length > MAX_PHOTO_BYTES * 1.4 || !/^[A-Za-z0-9+/]+=*$/.test(b64)) throw new PortalError("One of the photos couldn't be read. Try another photo.");
  const b = Buffer.from(b64, "base64");
  const mime = b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? "image/jpeg"
    : b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? "image/png"
    : b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP" ? "image/webp" : null;
  if (!mime || b.length > MAX_PHOTO_BYTES) throw new PortalError("Photos must be JPG, PNG or WebP.");
  return { mime, data: b.toString("base64") };
}

const REF_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const newRef = () => "KR-" + Array.from({ length: 6 }, () => REF_LETTERS[randomInt(REF_LETTERS.length)]).join("");

export async function createRequest(token: unknown, body: any) {
  await ensureSchema();
  const orderId = readToken(token);
  const order = await orderById(orderId);
  if (!order) throw new PortalError(NOT_FOUND);
  const type: ReturnType_ = body?.type === "return" ? "return" : body?.type === "exchange" ? "exchange" : (() => { throw new PortalError("Choose exchange or store credit."); })();
  const s = await getSettings();
  const d = await delivery(order);
  const blocked = blockedReason(order, d, s);
  if (blocked) throw new PortalError(blocked);

  const picked: any[] = Array.isArray(body.items) ? body.items.slice(0, 50) : [];
  if (!picked.length) throw new PortalError("Choose at least one item.");
  if (new Set(picked.map((p) => p?.key)).size !== picked.length) throw new PortalError("An item was sent twice. Please try again.");
  const available = new Map((await pieces(order)).map((p) => [p.key, p]));
  // Prices, titles and charges all come from Shopify and the settings, never from the page.
  let charge = 0, credit = 0;
  const rows = picked.map((p) => {
    const piece = available.get(String(p?.key));
    if (!piece) throw new PortalError("One of those items isn't on this order any more. Please refresh.");
    const reason = Object.hasOwn(REASONS, String(p.reason)) ? REASONS[String(p.reason)] : null;
    if (!reason) throw new PortalError(`Choose a reason for ${piece.title}.`);
    let to: Size | undefined;
    if (type === "exchange") {
      to = piece.sizes.find((v) => v.id === p.size);
      if (!to) throw new PortalError(`Choose a new size for ${piece.title}.`);
      if (!to.available) throw new PortalError(`${piece.title} in ${to.title} just sold out. Please choose another size.`);
      if (to.id === piece.variantId && !reason.fault) throw new PortalError(`Choose a different size for ${piece.title}.`);
      if (!reason.fault) charge += s.exchangeCharge;
    } else {
      credit += Math.max(0, piece.price - (reason.fault ? 0 : d.isCod ? s.returnDeductionCod : s.returnDeductionPrepaid));
    }
    return { line_item_id: piece.line, unit: piece.unit, title: piece.title.slice(0, 200), variant_title: piece.variantTitle, variant_id: piece.variantId, sku: piece.sku,
      image_url: piece.image, price: piece.price, reason: String(p.reason), new_variant_id: to?.id ?? null, new_variant_title: to?.title ?? null };
  });
  const photos = (Array.isArray(body.photos) ? body.photos : []).slice(0, MAX_PHOTOS).map(readPhoto);
  const note = String(body.note ?? "").trim().slice(0, 1000) || null;

  const ref = newRef();
  try {
    // One statement, so a request is saved completely or not at all.
    await query(`WITH r AS (
        INSERT INTO return_requests (ref, order_id, order_name, type, is_cod, note, delivered_at, charge, charge_status, credit_estimate)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8::numeric, $9, $10::numeric) RETURNING id
      ), i AS (
        INSERT INTO return_items (request_id, line_item_id, unit, title, variant_title, variant_id, sku, image_url, price, reason, new_variant_id, new_variant_title)
        SELECT r.id, x.line_item_id, x.unit, x.title, x.variant_title, x.variant_id, x.sku, x.image_url, x.price, x.reason, x.new_variant_id, x.new_variant_title
        FROM r, jsonb_to_recordset($11::jsonb) AS x(line_item_id text, unit int, title text, variant_title text, variant_id text, sku text, image_url text, price numeric, reason text, new_variant_id text, new_variant_title text)
      ), p AS (
        INSERT INTO return_photos (request_id, mime, data) SELECT r.id, x.mime, decode(x.data, 'base64') FROM r, jsonb_to_recordset($12::jsonb) AS x(mime text, data text)
      ), e AS (INSERT INTO return_events (request_id, status) SELECT id, 'requested' FROM r)
      SELECT id FROM r`,
      [ref, orderId, order.name, type, d.isCod, note, d.at?.toISOString() ?? null, charge, charge > 0 ? "unpaid" : "none", type === "return" ? credit : null, JSON.stringify(rows), JSON.stringify(photos)]);
  } catch (e: any) {
    if (e?.code === "23505" && /one_open/.test(String(e.constraint ?? e.message))) throw new PortalError("There's already an open request for one of those items. Refresh to see it.");
    throw e;
  }
  // Housekeeping: old sign-in tries, and photos of requests closed over 90 days ago.
  await query("DELETE FROM return_attempts WHERE at < NOW() - INTERVAL '1 day'").catch(() => {});
  await query(`DELETE FROM return_photos p USING return_requests r WHERE r.id = p.request_id AND r.status IN ('completed', 'rejected', 'cancelled') AND r.updated_at < NOW() - INTERVAL '90 days'`).catch(() => {});
  return { ref, ...(await orderView(order)) };
}

/** Customers can cancel only until the team starts on it. */
export async function cancelRequest(token: unknown, ref: unknown) {
  const orderId = readToken(token);
  const r = await query(`WITH r AS (UPDATE return_requests SET status = 'cancelled', updated_at = NOW() WHERE ref = $1 AND order_id = $2 AND status = 'requested' RETURNING id),
    i AS (UPDATE return_items SET active = FALSE WHERE request_id IN (SELECT id FROM r)),
    e AS (INSERT INTO return_events (request_id, status) SELECT id, 'cancelled' FROM r) SELECT id FROM r`, [String(ref ?? ""), orderId]);
  if (!r.rows.length) throw new PortalError("This request can't be cancelled any more. Message us on WhatsApp.");
  return viewByToken(token);
}
