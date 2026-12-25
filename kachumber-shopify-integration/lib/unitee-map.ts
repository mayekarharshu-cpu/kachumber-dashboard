// Pure mapping helpers for Unitee data. No network or database access here, so
// they can be tested on their own. Customer names, phones, emails and addresses
// are deliberately never copied out of Unitee records.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Raw = Record<string, any>;

export type Stage = "pending" | "in_transit" | "delivered" | "ndr" | "lost" | "rto" | "returned" | "cancelled";

export type UniteeOrderRow = {
  order_id: string;
  parent_order_id: string | null; // set for exchange / replacement shipments (EXC_123 -> 123)
  store_order_name: string | null;
  order_date: string | null;
  payment_method: string | null;
  status: string | null;
  tracking_status: string | null;
  stage: Stage;
  awb: string | null;
  courier: string | null;
  shipped_at: string | null;
  last_status_at: string | null;
  last_scan_status: string | null;
  last_scan_location: string | null;
  sub_total: number | null;
  total: number | null;
  unitee_total_price: number | null;
  unitee_shipping: number | null;
  items: UniteeItem[];
  units: number;
  pickup_pending_reason: string | null;
  /** Unitee's deadline for the courier to pick the parcel up (pending orders). */
  pickup_deadline: string | null;
  shipping_failed_reason: string | null;
  shipping_attempts: number | null;
  updated_at: string | null;
};

export type TicketRow = {
  ticket_id: string;
  order_ref: string | null;
  category: string | null;
  status: string | null;
  expected_resolution: string | null;
  priority: string | null;
  summary: string | null;
  affected_skus: string[];
  has_admin_reply: boolean;
  created_at: string | null;
  updated_at: string | null;
  resolved_at: string | null;
};

export type WalletKind =
  | "deposit" | "order_charge" | "exchange_charge" | "rto_fee" | "return_fee" | "credit_note"
  | "adjustment" // money in/out not tied to an order (debit notes, neck labels, refunds)
  | "other";

export type WalletLine = {
  txn_id: string;
  line_no: number;
  kind: WalletKind;
  order_id: string | null;
  amount_signed: number; // + money into the wallet, - money taken out
  occurred_at: string | null;
  raw_type: string;
};

/**
 * One product line of a Unitee order. `name` is the store's product title and
 * `product_id` the Shopify product, which is how products are grouped. `price`
 * is the store's selling price per unit;
 * `cost` is what Unitee charges per unit (blank + print, or the cheaper
 * re-pack price when it reuses RTO stock). Both are only used to split an
 * order's real revenue and wallet cost between its products.
 */
export type UniteeItem = {
  sku: string | null; size: string | null; units: number;
  name: string | null; design: string | null; product_id: string | null; price: number | null; cost: number | null;
  /** Unitee's price for the blank garment and for printing it (per unit). */
  blank: number | null; print: number | null;
};

/** "WHITE BRAT OVERSIZED TEE - M" -> "WHITE BRAT OVERSIZED TEE"; "VEERE TEE - black / Oversized / L" -> "VEERE TEE". */
export function productTitle(v: unknown): string | null {
  const s = str(v, 200);
  if (!s) return null;
  const cut = s.lastIndexOf(" - ");
  return (cut > 0 ? s.slice(0, cut) : s).trim().slice(0, 160) || null;
}

export function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[₹,\s]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function str(v: unknown, max = 300): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
}

/** Accepts ISO strings, Firestore {_seconds}/{seconds} objects, epoch ms, and
 *  Unitee's "YYYY-MM-DD HH:mm:ss" courier times (which are IST). */
export function toIso(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "object") {
    const o = v as Raw;
    const secs = o._seconds ?? o.seconds;
    if (typeof secs === "number") return new Date(secs * 1000).toISOString();
    return null;
  }
  if (typeof v === "number") return new Date(v).toISOString();
  const s = String(v).trim();
  const local = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/.exec(s);
  const d = new Date(local ? `${local[1]}T${local[2]}+05:30` : s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function normalisePayment(v: unknown): string | null {
  const s = String(v ?? "").trim().toUpperCase();
  if (!s) return null;
  if (s.includes("COD") || s.includes("CASH")) return "COD";
  if (s.includes("PREPAID") || s.includes("PAID")) return "PREPAID";
  return s;
}

export function stageFor(o: Raw): Stage {
  const status = String(o.status ?? "").toLowerCase();
  const t = String(o.tracking_status ?? o.current_status ?? "").toLowerCase().trim();
  if (status.includes("cancel") || t.includes("cancel")) return "cancelled";
  // No courier scan yet: Unitee lists these under "pending" even when an AWB is assigned.
  if (!t) return "pending";
  if (t.includes("rto") || t.includes("return to origin")) return "rto";
  if (t.includes("return")) return "returned";
  if (t.startsWith("delivered")) return "delivered";
  if (/\blost\b/.test(t)) return "lost";
  if (t.includes("undelivered") || t.includes("ndr") || t.includes("exception")) return "ndr";
  if (/transit|out.for.delivery|pickup completed|picked|shipped|dispatched|reached|received|rescheduled/.test(t)) return "in_transit";
  if (t.includes("pickup pending") || t.includes("pending")) return "pending";
  if (o.awb_code || o.awbNumber) return "in_transit";
  return "pending";
}

function latestScan(o: Raw): { status: string | null; location: string | null; at: string | null } {
  const scans: Raw[] = Array.isArray(o.scan_detail) ? o.scan_detail : [];
  let best: Raw | null = null;
  let bestAt = "";
  for (const s of scans) {
    const at = toIso(s?.date) ?? "";
    if (!best || at > bestAt) { best = s; bestAt = at; }
  }
  return { status: str(best?.status), location: str(best?.location), at: bestAt || null };
}

export function mapOrder(o: Raw): UniteeOrderRow | null {
  const id = str(o.id ?? o.order_id ?? o.unitee_id, 64);
  if (!id) return null;
  const items: UniteeItem[] = (Array.isArray(o.order_items) ? o.order_items : []).map((i: Raw) => {
    const d: Raw = i?.design && typeof i.design === "object" ? i.design : {};
    const units = Math.max(1, Math.min(999, Math.round(Number(i?.units ?? i?.quantity ?? 1) || 1)));
    const price = num(i?.selling_price) ?? num(d.sellingPrice);
    const cost = num(i?.itemTotalPrice) ?? num(d.totalPrice);
    return {
      sku: str(i?.sku, 120),
      size: str(i?.size ?? i?.selectedSize, 20),
      units,
      // The store's product title: Unitee copies Shopify's line-item name ("WHITE BRAT OVERSIZED
      // TEE - M"); the variant after the last " - " is dropped. productName (item or design) is
      // the blank tee ("Black Oversized T-shirt"), so it is never used; designName is Unitee's
      // own label for the artwork and only a fallback.
      name: productTitle(i?.name), design: str(d.designName, 160),
      // Shopify's product (one per design). Unitee's own productId is the blank tee, so it isn't used.
      product_id: str(d.shopifyProductId, 80)?.replace(/^gid:\/\/shopify\/Product\//, "") ?? null,
      price: price !== null && price >= 0 ? price : null,
      cost: cost !== null && cost >= 0 ? cost : null,
      blank: num(d.baseCost ?? d.productBaseCost),
      print: num(d.PrintCost)
    };
  });
  const scan = latestScan(o);
  const root = rootOrderId(id);
  return {
    order_id: id,
    parent_order_id: root && root !== id ? root : null,
    store_order_name: str(o.Storeorder_id, 64),
    order_date: toIso(o.order_date) ?? toIso(o.createdAt) ?? toIso(o.processedAt),
    payment_method: normalisePayment(o.payment_method ?? o.originalPaymentMethod),
    status: str(o.status, 40),
    tracking_status: str(o.tracking_status ?? o.current_status, 80),
    stage: stageFor(o),
    awb: str(o.awb_code || o.awbNumber, 64),
    courier: str(o.courier_info ?? o.courierPreference, 80),
    shipped_at: toIso(o.shippedAt),
    last_status_at: toIso(o.status_time) ?? scan.at ?? toIso(o.tracking_last_updated),
    last_scan_status: scan.status,
    last_scan_location: scan.location,
    sub_total: num(o.sub_total),
    total: num(o.total) ?? num(o.sub_total),
    unitee_total_price: num(o.UniteeTotalPrice),
    unitee_shipping: num(o.UniteeShipping),
    items,
    units: items.reduce((s: number, i: { units: number }) => s + i.units, 0),
    pickup_pending_reason: str(o.pickup_pending_reason),
    pickup_deadline: toIso(o.pickup_pending_deadline),
    shipping_failed_reason: str(o.shippingFailedReason),
    shipping_attempts: num(o.shippingAttemptedCount),
    updated_at: toIso(o.updatedAt)
  };
}

export function mapTicket(t: Raw): TicketRow | null {
  const id = str(t.ticketId ?? t.id, 64);
  if (!id) return null;
  const skus = new Set<string>();
  for (const i of Array.isArray(t.affectedItems) ? t.affectedItems : []) if (i?.sku) skus.add(String(i.sku));
  return {
    ticket_id: id,
    order_ref: str(t.orderIdOrAwb, 64),
    category: str(t.category ?? t.userCategory, 80),
    status: str(t.status, 40),
    expected_resolution: str(t.expectedResolution, 200),
    priority: str(t.priority, 20),
    summary: str(t.comment, 500),
    affected_skus: Array.from(skus),
    has_admin_reply: Boolean(t.hasAdminReply),
    created_at: toIso(t.createdAt),
    updated_at: toIso(t.updatedAt),
    resolved_at: toIso(t.resolvedAt)
  };
}

/** Decode a Firestore REST "Value" into plain JSON. */
export function fsValue(v: Raw | undefined): any {
  if (!v || typeof v !== "object") return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("booleanValue" in v) return v.booleanValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("nullValue" in v) return null;
  if ("referenceValue" in v) return v.referenceValue;
  if ("mapValue" in v) return fsFields(v.mapValue?.fields);
  if ("arrayValue" in v) return (v.arrayValue?.values ?? []).map(fsValue);
  return null;
}

export function fsFields(fields: Raw | undefined): Raw {
  const out: Raw = {};
  for (const [k, v] of Object.entries(fields ?? {})) out[k] = fsValue(v as Raw);
  return out;
}

/** Exchange / replacement / edited shipments carry prefixed ids such as
 *  EXC_123, REP_123, R_edit_123 or edit_123. Their costs belong to order 123. */
export function rootOrderId(id: string | null): string | null {
  if (!id) return null;
  const root = id.replace(/^(?:(?:edit|EXC|REP|R)_)+/i, "");
  return root || id;
}

/** One wallet transaction can cover several orders (bulk confirmations), so it
 *  maps to one or more lines, each tied to at most one (root) order. */
export function mapWalletTxn(txnId: string, d: Raw): WalletLine[] {
  const rawType = String(d.type ?? "").trim();
  const amount = Math.abs(num(d.amount) ?? 0);
  const before = num(d.balanceBefore);
  const after = num(d.balanceAfter);
  const at = toIso(d.timestamp);
  const orderField = str(d.orderId, 64);
  const type = rawType.slice(0, 80);
  let m: RegExpExecArray | null;

  let sign = 0;
  if (before !== null && after !== null && before !== after) sign = after > before ? 1 : -1;
  else if (d.isDebit === true) sign = -1;

  if (/^bulk_confirmation/i.test(rawType) && Array.isArray(d.orderDetails) && d.orderDetails.length) {
    const s = sign || -1;
    return d.orderDetails.map((od: Raw, i: number) => ({
      txn_id: txnId, line_no: i, kind: "order_charge" as WalletKind,
      order_id: rootOrderId(str(od?.orderId, 64)), amount_signed: s * Math.abs(num(od?.amount) ?? 0),
      occurred_at: at, raw_type: type
    }));
  }

  let kind: WalletKind;
  let orderId: string | null = orderField;
  if (/^(manual )?deposit$/i.test(rawType) || /recharge/i.test(rawType)) { kind = "deposit"; orderId = null; }
  else if ((m = /^InstantExchangeOrder_(.+)$/i.exec(rawType))) { kind = "exchange_charge"; orderId = m[1]; }
  else if ((m = /^(?:InstantExchangeReturn_|Return_)(.+)$/i.exec(rawType))) { kind = "return_fee"; orderId = m[1]; }
  else if ((m = /^((?:EXC|REP)_.+)$/i.exec(rawType))) { kind = "exchange_charge"; orderId = m[1]; }
  else if ((m = /^R_(.+)$/i.exec(rawType))) { kind = "return_fee"; orderId = m[1]; }
  else if (/rto/i.test(rawType)) kind = "rto_fee";
  else if (/^\d+$/.test(rawType)) { kind = "order_charge"; orderId = rawType; }
  else if (/cancellation|credit|refund/i.test(rawType) && (sign || 1) > 0 && orderId) kind = "credit_note";
  // Anything else with no order: debit notes, neck labels, manual credits,
  // reversals, un-itemised bulk charges. Listed on the dashboard, not guessed at.
  else kind = orderId ? "other" : "adjustment";

  if (!sign) sign = kind === "deposit" || kind === "credit_note" ? 1 : -1;
  return [{ txn_id: txnId, line_no: 0, kind, order_id: kind === "deposit" ? null : rootOrderId(orderId), amount_signed: sign * amount, occurred_at: at, raw_type: type }];
}
